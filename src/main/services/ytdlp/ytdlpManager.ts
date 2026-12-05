import { execFile } from 'node:child_process'
import { stat } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { getBundledMediaToolsDir, getUserMediaToolsDir } from '../../utils/pathUtils'

export type InitProgressCallback = (percent: number, status: string) => void

type MediaToolsReady = {
  status: 'ready'
  version: string
  ffmpegVersion: string
  ytdlpPath: string
  ffmpegPath: string
}

export type MediaToolsInitResult = MediaToolsReady | { status: 'error'; error: string }

type MediaTool = {
  filename: string
  versionArg: string
  versionPattern: RegExp
}

type ToolProbe = { path: string; version: string } | { error: string }

const ytDlp: MediaTool = {
  filename: 'yt-dlp.exe',
  versionArg: '--version',
  versionPattern: /^(\d{4}\.\d{1,2}\.\d{1,2}\S*)$/
}

const ffmpeg: MediaTool = {
  filename: 'ffmpeg.exe',
  versionArg: '-version',
  versionPattern: /^ffmpeg version\s+(\S+)/m
}

const execFileAsync = promisify(execFile)
const progressListeners = new Set<InitProgressCallback>()

let result: MediaToolsInitResult | undefined
let initialization: Promise<MediaToolsInitResult> | undefined
let lastProgress: { percent: number; status: string } | undefined

async function probeTool(executable: string, tool: MediaTool): Promise<ToolProbe> {
  try {
    if (!(await stat(executable)).isFile()) return { error: `${executable} 不是文件` }
    const { stdout } = await execFileAsync(executable, [tool.versionArg], {
      timeout: 15000,
      windowsHide: true,
      maxBuffer: 64 * 1024
    })
    const version = tool.versionPattern.exec(stdout.trim())?.[1]
    if (!version) return { error: `${executable} 返回了无法识别的版本信息` }
    return { path: executable, version }
  } catch (error) {
    const failure = error as NodeJS.ErrnoException & { killed?: boolean }
    if (failure.code === 'ENOENT') return { error: `${executable} 缺失` }
    if (failure.killed) return { error: `${executable} 版本检测超时` }
    return { error: `${executable} 无法运行或读取，请检查文件和访问权限` }
  }
}

async function findTool(tool: MediaTool, directories: string[]): Promise<ToolProbe> {
  const errors: string[] = []
  for (const directory of directories) {
    const probe = await probeTool(path.join(directory, tool.filename), tool)
    if (!('error' in probe)) return probe
    errors.push(probe.error)
  }
  return { error: errors.join('；') }
}

function notify(listener: InitProgressCallback, percent: number, status: string): void {
  try {
    listener(percent, status)
  } catch (error) {
    console.warn('[ytdlp] 初始化进度通知失败', error)
  }
}

function reportProgress(percent: number, status: string): void {
  lastProgress = { percent, status }
  for (const listener of [...progressListeners]) notify(listener, percent, status)
}

function readyStatus(ready: MediaToolsReady): string {
  return `yt-dlp ${ready.version} 和 FFmpeg ${ready.ffmpegVersion} 已就绪`
}

async function initialize(): Promise<MediaToolsInitResult> {
  reportProgress(0, '正在检测 yt-dlp 和 FFmpeg...')
  const userDir = getUserMediaToolsDir()
  const directories = [getBundledMediaToolsDir(), userDir]
  const [downloader, converter] = await Promise.all([
    findTool(ytDlp, directories),
    findTool(ffmpeg, directories)
  ])

  if ('error' in downloader || 'error' in converter) {
    const details = [downloader, converter].flatMap((probe) => 'error' in probe ? [probe.error] : [])
    return {
      status: 'error',
      error: `媒体工具检测失败。请重新安装应用，或将可用的 yt-dlp.exe 和 ffmpeg.exe 放到 ${userDir} 后重试。${details.join('；')}`
    }
  }

  return {
    status: 'ready',
    version: downloader.version,
    ffmpegVersion: converter.version,
    ytdlpPath: downloader.path,
    ffmpegPath: converter.path
  }
}

/** 为启动和 IPC 调用共享一次工具检测，并向后来加入的调用者重放最新进度。 */
export function initYtdlp(onProgress?: InitProgressCallback): Promise<MediaToolsInitResult> {
  if (result?.status === 'ready') {
    if (onProgress) notify(onProgress, 100, readyStatus(result))
    return Promise.resolve(result)
  }

  if (onProgress && !progressListeners.has(onProgress)) {
    progressListeners.add(onProgress)
    if (lastProgress) notify(onProgress, lastProgress.percent, lastProgress.status)
  }

  if (!initialization) {
    initialization = Promise.resolve()
      .then(initialize)
      .catch((error: unknown): MediaToolsInitResult => ({
        status: 'error',
        error: `无法检测媒体工具。${error instanceof Error ? error.message : '请重启应用后重试。'}`
      }))
      .then((initialResult) => {
        result = initialResult
        if (initialResult.status === 'ready') reportProgress(100, readyStatus(initialResult))
        return initialResult
      })
      .finally(() => {
        initialization = undefined
        progressListeners.clear()
        lastProgress = undefined
      })
  }

  return initialization
}

function requireReadyTools(): MediaToolsReady {
  if (result?.status === 'ready') return result
  throw new Error(result?.error ?? '媒体工具尚未就绪，请先初始化 yt-dlp 和 FFmpeg。')
}

export function getYtdlpPath(): string { return requireReadyTools().ytdlpPath }
export function getFfmpegPath(): string { return requireReadyTools().ffmpegPath }
export function isYtdlpReady(): boolean { return result?.status === 'ready' }
export function getYtdlpVersion(): string { return result?.status === 'ready' ? result.version : '' }
