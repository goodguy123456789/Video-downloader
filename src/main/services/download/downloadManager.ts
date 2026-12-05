import { promises as fs } from 'node:fs'
import path from 'node:path'
import type { WebContents } from 'electron'
import { IPC_CHANNELS, type DownloadRequest } from '../../../preload/types'
import { createDownloadTask } from './downloadTask'
import { runYtdlp, translateYtdlpError } from '../ytdlp/ytdlpRunner'
import { getFfmpegPath } from '../ytdlp/ytdlpManager'
import { parseProgressLine } from '../ytdlp/progressParser'
import { addHistory } from '../history/historyStore'
import { getCookieArgs, getProxyArgs } from '../settings/settingsStore'

const MAX_CONCURRENT = 3
const FINAL_FILE_PREFIX = 'VD_FINAL_FILE:'
const POSTPROCESS_PREFIX = 'VD_POSTPROCESS:'
const tasks = new Map<string, { ownerId: number; cancel: () => boolean }>()

export function startDownload(params: DownloadRequest, owner: Pick<WebContents, 'id' | 'isDestroyed' | 'send'>): void {
  if (tasks.size >= MAX_CONCURRENT) throw new Error(`最多同时下载 ${MAX_CONCURRENT} 个任务`)
  if (tasks.has(params.taskId)) throw new Error('下载任务已经存在')

  const task = createDownloadTask(params)
  const ffmpegPath = getFfmpegPath()
  const send = (channel: string, data: object) => {
    if (!owner.isDestroyed()) owner.send(channel, { taskId: task.taskId, ...data })
  }
  const outputTemplate = path.join(task.outputDir.replace(/%/g, '%%'), `%(title).120B [${task.taskId}].%(ext)s`)
  const args = [
    '--ignore-config', '--no-playlist', '--newline', '--progress', '--encoding', 'utf-8',
    '--windows-filenames', '--no-overwrites', '--ffmpeg-location', ffmpegPath,
    `--format=${task.formatId}`, '--merge-output-format', 'mp4', '-o', outputTemplate,
    '--print', `after_move:${FINAL_FILE_PREFIX}%(filepath)j`,
    '--progress-template', `postprocess:${POSTPROCESS_PREFIX}%(progress.status)s`,
    ...getCookieArgs(), ...getProxyArgs(), '--', task.url
  ]

  let released = false
  const release = () => {
    if (released) return
    released = true
    tasks.delete(task.taskId)
  }
  const isCancelled = () => task.status === 'cancelled'
  const fail = (error: string) => {
    task.status = 'failed'
    send(IPC_CHANNELS.DOWNLOAD_FAILED, { error })
  }

  const settle = async (code: number | null, startupError?: Error) => {
    try {
      if (isCancelled()) return
      if (startupError || code !== 0) {
        fail(startupError ? `无法启动 yt-dlp（${startupError.message}）` : task.error || `yt-dlp 下载失败（退出码 ${code ?? '未知'}）`)
        return
      }

      const file = await verifyFinalFile(task.outputDir, task.filePath, task.taskId)
      if (isCancelled()) return
      if (!file) {
        fail('yt-dlp 已退出，但没有找到有效的最终文件')
        return
      }

      task.status = 'completed'
      let historySaved = true
      try {
        await addHistory({
          title: task.title, thumbnail: task.thumbnail, url: task.url, formatLabel: task.formatLabel,
          ...file
        })
      } catch (error) {
        historySaved = false
        console.error('[history] 写入失败:', error)
      }
      send(IPC_CHANNELS.DOWNLOAD_COMPLETED, historySaved ? file : { ...file, historySaved })
    } finally {
      if (isCancelled()) send(IPC_CHANNELS.DOWNLOAD_CANCELLED, {})
      release()
    }
  }

  task.status = 'downloading'
  tasks.set(task.taskId, {
    ownerId: owner.id,
    cancel: () => {
      if (task.status !== 'downloading' && task.status !== 'merging') return false
      task.status = 'cancelled'
      task.runner?.kill()
      return true
    }
  })
  try {
    task.runner = runYtdlp({
      args,
      timeout: 0,
      onOutput: (line) => {
        if (isCancelled()) return
        if (line.startsWith(FINAL_FILE_PREFIX)) {
          try {
            const output: unknown = JSON.parse(line.slice(FINAL_FILE_PREFIX.length))
            if (typeof output === 'string') task.filePath = output
          } catch { /* Completion requires a valid final path. */ }
          return
        }
        const merging = line.startsWith(POSTPROCESS_PREFIX) || line.startsWith('[Merger]')
        const progress = merging ? { percent: 99, speed: '', eta: '' } : parseProgressLine(line)
        if (!progress) return

        if (merging) task.status = 'merging'
        if (progress.percent !== undefined) task.percent = Math.min(99, progress.percent)
        if (progress.speed !== undefined) task.speed = progress.speed
        if (progress.eta !== undefined) task.eta = progress.eta
        if (progress.filename !== undefined) task.filename = progress.filename
        send(IPC_CHANNELS.DOWNLOAD_PROGRESS, {
          status: task.status, percent: task.percent, speed: task.speed, eta: task.eta, filename: task.filename
        })
      },
      onError: (line) => {
        if (line.includes('ERROR:')) task.error = translateYtdlpError(line).slice(0, 1000)
      },
      onExit: (code, error) => { void settle(code, error) }
    })
  } catch (error) {
    release()
    throw error
  }
}

async function verifyFinalFile(dir: string, filePath: string, taskId: string) {
  if (!path.isAbsolute(filePath)) return null
  try {
    const [realDir, realFile, entry] = await Promise.all([fs.realpath(dir), fs.realpath(filePath), fs.lstat(filePath)])
    if (!entry.isFile() || entry.size <= 0) return null
    if (path.relative(realDir, path.dirname(realFile)) !== '') return null
    if (!path.basename(realFile, path.extname(realFile)).endsWith(` [${taskId}]`)) return null
    return { filePath: realFile, fileSize: entry.size }
  } catch {
    return null
  }
}

export function cancelDownload(taskId: string, ownerId: number): boolean {
  const task = tasks.get(taskId)
  return task?.ownerId === ownerId ? task.cancel() : false
}

export function cleanupAll(): void {
  tasks.forEach(task => task.cancel())
}
