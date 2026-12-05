import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { IPC_CHANNELS } from '../../preload/types'
import type { DownloadRequest, VideoInfo, VideoFormat } from '../../preload/types'
import { runYtdlpCollect } from '../services/ytdlp/ytdlpRunner'
import { startDownload, cancelDownload } from '../services/download/downloadManager'
import { getDefaultDownloadDir } from '../utils/pathUtils'
import { getCookieArgs, getProxyArgs } from '../services/settings/settingsStore'
import { initYtdlp } from '../services/ytdlp/ytdlpManager'

function validateSender(event: IpcMainInvokeEvent): void {
  if (!event.senderFrame || event.senderFrame !== event.sender.mainFrame) {
    throw new Error('无效的下载请求来源')
  }
}

function validateUrl(value: unknown): string {
  if (typeof value === 'string' && value.length <= 4096) {
    try {
      const url = new URL(value)
      if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) return url.href
    } catch { /* The input is not a URL. */ }
  }
  throw new Error('请输入有效的 HTTP 或 HTTPS 视频链接')
}

function validateTaskId(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value)
}

async function ensureTools(): Promise<void> {
  const result = await initYtdlp()
  if (result.status !== 'ready') throw new Error(result.error)
}

/** 格式化秒数为 MM:SS 或 HH:MM:SS */
function formatDuration(seconds: number): string {
  if (!seconds || isNaN(seconds)) return '未知'
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = Math.floor(seconds % 60)
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  return `${m}:${String(s).padStart(2, '0')}`
}

/** 将 yt-dlp 格式数组转换为应用内格式 */
function parseFormats(rawFormats: unknown[]): VideoFormat[] {
  if (!Array.isArray(rawFormats)) return []

  // 过滤出有效格式
  const formats: VideoFormat[] = rawFormats
    .filter((f: unknown) => {
      const fmt = f as Record<string, unknown>
      return (
        fmt.format_id &&
        fmt.ext &&
        // 排除 storyboard 等非视频格式
        !String(fmt.format_id).includes('storyboard') &&
        !String(fmt.format_note ?? '').toLowerCase().includes('storyboard')
      )
    })
    .map((f: unknown) => {
      const fmt = f as Record<string, unknown>
      const isAudioOnly = !fmt.vcodec || fmt.vcodec === 'none'
      const width = (fmt.width as number) ?? 0
      const height = (fmt.height as number) ?? 0
      const ext = String(fmt.ext ?? 'mp4')
      const acodec = String(fmt.acodec ?? 'none')
      const vcodec = String(fmt.vcodec ?? 'none')
      const tbr = (fmt.tbr as number) ?? 0
      const filesizeApprox = (fmt.filesize ?? fmt.filesize_approx ?? 0) as number

      let label: string
      if (isAudioOnly) {
        label = `仅音频 · ${ext.toUpperCase()} · ${Math.round(tbr || 0)}kbps`
      } else {
        const res = height > 0 ? `${height}p` : (fmt.format_note as string) ?? '未知画质'
        label = `${res} · ${ext.toUpperCase()}`
        if (tbr > 0) label += ` · ${Math.round(tbr)}kbps`
      }

      // B站等平台视频流和音频流分开，需要自动拼接最佳音频
      const formatId = (!isAudioOnly && acodec === 'none')
        ? `${String(fmt.format_id)}+bestaudio`
        : String(fmt.format_id)

      return {
        id: formatId,
        label,
        ext,
        resolution: height > 0 ? `${width}x${height}` : '',
        width,
        height,
        filesizeApprox,
        acodec,
        vcodec,
        isAudioOnly,
        tbr
      }
    })

  // 去重（按高度分组，每组保留 tbr 最高的）
  const videoFormats = formats.filter((f) => !f.isAudioOnly)
  const audioFormats = formats.filter((f) => f.isAudioOnly)

  const heightGroups = new Map<number, VideoFormat>()
  videoFormats.forEach((f) => {
    const key = f.height ?? 0
    const existing = heightGroups.get(key)
    if (!existing || (f.tbr ?? 0) > (existing.tbr ?? 0)) {
      heightGroups.set(key, f)
    }
  })

  const deduplicatedVideo = Array.from(heightGroups.values())
    .sort((a, b) => (b.height ?? 0) - (a.height ?? 0))

  // 音频只保留前 2 种
  const topAudio = audioFormats
    .sort((a, b) => (b.tbr ?? 0) - (a.tbr ?? 0))
    .slice(0, 2)

  return [...deduplicatedVideo, ...topAudio]
}

export function registerVideoHandlers(): void {
  // 解析视频信息
  ipcMain.handle(IPC_CHANNELS.VIDEO_PARSE, async (event, request: { url?: unknown } | null) => {
    validateSender(event)
    const url = validateUrl(request?.url)
    await ensureTools()

    const output = await runYtdlpCollect([
      '--dump-json',
      '--ignore-config',
      '--encoding', 'utf-8',
      '--no-download',
      '--no-playlist',
      ...getCookieArgs(),
      ...getProxyArgs(),
      '--',
      url
    ], 60000)

    let data: Record<string, unknown>
    try {
      // 取第一行（可能有多行 JSON，每行一个视频）
      const firstLine = output.trim().split('\n')[0]
      data = JSON.parse(firstLine)
    } catch {
      throw new Error('无法解析视频信息，请确认链接是否正确')
    }

    const videoInfo: VideoInfo = {
      title: String(data.title ?? '未知标题'),
      thumbnail: String(data.thumbnail ?? ''),
      duration: Number(data.duration ?? 0),
      durationStr: formatDuration(Number(data.duration ?? 0)),
      uploader: String(data.uploader ?? data.channel ?? '未知上传者'),
      webpage_url: String(data.webpage_url ?? url),
      formats: parseFormats(data.formats as unknown[] ?? [])
    }

    return videoInfo
  })

  // 开始下载
  ipcMain.handle(
    IPC_CHANNELS.VIDEO_DOWNLOAD,
    async (event, request: Partial<DownloadRequest> | null) => {
      validateSender(event)
      const { taskId, url, formatId, outputDir, title, thumbnail, formatLabel } = request ?? {}
      if (!validateTaskId(taskId) || typeof formatId !== 'string' || !/^[A-Za-z0-9_.:+-]{1,200}$/.test(formatId)) {
        throw new Error('无效的任务编号或下载格式')
      }
      const mediaUrl = validateUrl(url)
      if (typeof outputDir !== 'string' || (outputDir && (!path.isAbsolute(outputDir) || outputDir.includes('\0')))) {
        throw new Error('请选择有效的下载目录')
      }
      if (typeof title !== 'string' || !title.trim() || title.length > 4096 || typeof formatLabel !== 'string' || formatLabel.length > 512 || typeof thumbnail !== 'string' || thumbnail.length > 8192) {
        throw new Error('缺少有效的视频信息，请重新解析')
      }
      await ensureTools()
      const dir = outputDir || getDefaultDownloadDir()
      try {
        await fs.mkdir(dir, { recursive: true })
      } catch {
        throw new Error('无法创建下载目录，请换一个可写的目录')
      }
      startDownload({ taskId, url: mediaUrl, formatId, outputDir: dir, title, thumbnail, formatLabel }, event.sender)
    }
  )

  // 取消下载
  ipcMain.handle(IPC_CHANNELS.VIDEO_CANCEL, (event, request: { taskId?: unknown } | null) => {
    validateSender(event)
    const taskId = request?.taskId
    const success = validateTaskId(taskId) && cancelDownload(taskId, event.sender.id)
    return { success }
  })
}
