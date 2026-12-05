import { app } from 'electron'
import path from 'path'
import os from 'os'

/** 随应用发布的媒体工具目录 */
export function getBundledMediaToolsDir(): string {
  const resourcesDir = app.isPackaged ? process.resourcesPath : path.join(app.getAppPath(), 'resources')
  return path.join(resourcesDir, 'bin')
}

/** 用户可以手动补充媒体工具的目录 */
export function getUserMediaToolsDir(): string {
  return path.join(app.getPath('userData'), 'bin')
}

/** 历史记录 JSON 文件路径 */
export function getHistoryFilePath(): string {
  return path.join(app.getPath('userData'), 'history.json')
}

/** 默认下载目录（用户 Downloads 文件夹） */
export function getDefaultDownloadDir(): string {
  return app.getPath('downloads')
}

/** userData 目录 */
export function getUserDataDir(): string {
  return app.getPath('userData')
}

/** 获取系统 Downloads 文件夹 */
export function getSystemDownloadsDir(): string {
  return path.join(os.homedir(), 'Downloads')
}
