import { app, BrowserWindow, nativeTheme, session } from 'electron'
import path from 'path'
import { registerAllHandlers } from './ipc'
import { cleanupAll } from './services/download/downloadManager'
import { loadSettings } from './services/settings/settingsStore'

const rendererUrl = process.env.ELECTRON_RENDERER_URL

let mainWindow: BrowserWindow | null = null

function createWindow(): void {
  nativeTheme.themeSource = 'dark'

  mainWindow = new BrowserWindow({
    width: 960,
    height: 680,
    minWidth: 800,
    minHeight: 560,
    frame: false,           // 自定义标题栏
    backgroundColor: '#0f172a',
    titleBarStyle: 'hidden',
    show: false,            // 等内容加载完再显示
    icon: app.isPackaged ? path.join(process.resourcesPath, 'icon.ico') : path.join(app.getAppPath(), 'resources', 'icon.ico'),
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })

  mainWindow.webContents.on('will-navigate', event => event.preventDefault())
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))

  mainWindow.on('ready-to-show', () => {
    mainWindow?.show()
  })

  // 加载页面
  if (rendererUrl && !app.isPackaged) {
    mainWindow.loadURL(rendererUrl)
    mainWindow.webContents.openDevTools()
  } else {
    mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(async () => {
  // 加载持久化设置
  loadSettings()
  registerAllHandlers()
  // 注入 Referer 头，解决 B站/抖音等平台 CDN 防盗链问题
  session.defaultSession.webRequest.onBeforeSendHeaders(
    { urls: ['https://*/*', 'http://*/*'] },
    (details, callback) => {
      if (details.resourceType === 'image') {
        try {
          const url = new URL(details.url)
          if (!details.requestHeaders['Referer'] && !details.requestHeaders['referer']) {
            details.requestHeaders['Referer'] = `${url.protocol}//${url.hostname}/`
          }
        } catch {
          // 忽略无效 URL
        }
      }
      callback({ requestHeaders: details.requestHeaders })
    }
  )

  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    cleanupAll()
    app.quit()
  }
})

app.on('before-quit', () => {
  cleanupAll()
})
