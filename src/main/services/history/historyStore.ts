import { getHistoryFilePath } from '../../utils/pathUtils'
import { readJsonFile, writeJsonFile } from '../../utils/fileUtils'
import type { HistoryItem } from '../../../preload/types'

let pendingWrite = Promise.resolve()

function enqueueWrite(write: () => Promise<void>): Promise<void> {
  const result = pendingWrite.then(write)
  pendingWrite = result.catch(() => {})
  return result
}

/** 读取全部历史记录 */
export async function getAllHistory(): Promise<HistoryItem[]> {
  const records = await readJsonFile<HistoryItem[] | null>(getHistoryFilePath(), [])
  if (!Array.isArray(records)) return []
  return records.filter(record => typeof record?.filePath === 'string')
    .map(record => ({ ...record, title: record.title || '未知标题', formatLabel: record.formatLabel || '' }))
}

/** 添加一条历史记录 */
export async function addHistory(item: Omit<HistoryItem, 'id' | 'downloadedAt'>): Promise<void> {
  return enqueueWrite(async () => {
    const history = await getAllHistory()
    const newItem: HistoryItem = {
      ...item,
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      downloadedAt: new Date().toISOString()
    }
    await writeJsonFile(getHistoryFilePath(), [newItem, ...history].slice(0, 200))
  })
}

/** 清空历史记录 */
export async function clearHistory(): Promise<void> {
  return enqueueWrite(() => writeJsonFile(getHistoryFilePath(), []))
}
