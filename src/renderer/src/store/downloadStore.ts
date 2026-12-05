import { create } from 'zustand'
import type { DownloadProgress, DownloadStatus } from '../../../preload/types'

export interface DownloadItem {
  taskId: string
  title: string
  thumbnail: string
  formatLabel: string
  status: DownloadStatus
  percent: number
  speed: string
  eta: string
  filename: string
  filePath: string
  fileSize: number
  error?: string
  historySaved?: boolean
}

interface DownloadStore {
  items: Map<string, DownloadItem>

  addItem: (item: Omit<DownloadItem, 'status' | 'percent' | 'speed' | 'eta' | 'filename' | 'filePath' | 'fileSize'>) => void
  setStarted: (taskId: string) => void
  updateProgress: (taskId: string, updates: Omit<DownloadProgress, 'taskId'>) => void
  setCompleted: (taskId: string, filePath: string, fileSize: number, historySaved?: boolean) => void
  setFailed: (taskId: string, error: string) => void
  setCancelled: (taskId: string) => void
  removeItem: (taskId: string) => void
  clearCompleted: () => void
  getItems: () => DownloadItem[]
}

function isTerminal(status: DownloadStatus): boolean {
  return status === 'completed' || status === 'failed' || status === 'cancelled'
}

export const useDownloadStore = create<DownloadStore>((set, get) => {
  const updateItem = (taskId: string, updates: Partial<DownloadItem>) => set((state) => {
    const existing = state.items.get(taskId)
    if (!existing || isTerminal(existing.status)) return state
    const newItems = new Map(state.items)
    newItems.set(taskId, { ...existing, ...updates })
    return { items: newItems }
  })

  return {
    items: new Map(),

    addItem: (item) =>
      set((state) => {
        const newItems = new Map(state.items)
        newItems.set(item.taskId, {
          ...item,
          status: 'pending',
          percent: 0,
          speed: '',
          eta: '',
          filename: '',
          filePath: '',
          fileSize: 0
        })
        return { items: newItems }
      }),

    setStarted: (taskId) => {
      if (get().items.get(taskId)?.status === 'pending') updateItem(taskId, { status: 'downloading' })
    },
    updateProgress: updateItem,
    setCompleted: (taskId, filePath, fileSize, historySaved) =>
      updateItem(taskId, { status: 'completed', percent: 100, filePath, fileSize, historySaved }),
    setFailed: (taskId, error) => updateItem(taskId, { status: 'failed', error }),
    setCancelled: (taskId) => updateItem(taskId, { status: 'cancelled' }),

    removeItem: (taskId) =>
      set((state) => {
        const newItems = new Map(state.items)
        newItems.delete(taskId)
        return { items: newItems }
      }),

    clearCompleted: () =>
      set((state) => {
        const newItems = new Map(state.items)
        newItems.forEach((item, key) => {
          if (isTerminal(item.status)) {
            newItems.delete(key)
          }
        })
        return { items: newItems }
      }),

    getItems: () => Array.from(get().items.values())
  }
})
