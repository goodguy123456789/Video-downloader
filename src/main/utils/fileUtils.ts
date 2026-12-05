import fs from 'fs'
import path from 'path'
import { randomUUID } from 'node:crypto'

/** 确保目录存在，不存在则创建 */
export async function ensureDir(dirPath: string): Promise<void> {
  await fs.promises.mkdir(dirPath, { recursive: true })
}

/** 检查文件是否存在 */
export async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fs.promises.access(filePath, fs.constants.F_OK)
    return true
  } catch {
    return false
  }
}

/** 获取文件大小（字节），文件不存在返回 0 */
export async function getFileSize(filePath: string): Promise<number> {
  try {
    const stat = await fs.promises.stat(filePath)
    return stat.size
  } catch {
    return 0
  }
}

/** 读取 JSON 文件，失败返回默认值 */
export async function readJsonFile<T>(filePath: string, defaultValue: T): Promise<T> {
  try {
    const content = await fs.promises.readFile(filePath, 'utf-8')
    return JSON.parse(content) as T
  } catch {
    return defaultValue
  }
}

/** 写入 JSON 文件 */
export async function writeJsonFile<T>(filePath: string, data: T): Promise<void> {
  const dir = path.dirname(filePath)
  await ensureDir(dir)
  const temporaryPath = path.join(dir, `.${path.basename(filePath)}.${randomUUID()}.tmp`)
  try {
    await fs.promises.writeFile(temporaryPath, JSON.stringify(data, null, 2), { encoding: 'utf-8', flag: 'wx' })
    await fs.promises.rename(temporaryPath, filePath)
  } finally {
    await fs.promises.rm(temporaryPath, { force: true }).catch(() => {})
  }
}
