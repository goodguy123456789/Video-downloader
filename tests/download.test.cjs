const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { EventEmitter } = require('node:events')
const { PassThrough } = require('node:stream')
const { createRequire } = require('node:module')
const { test } = require('node:test')
const ts = require('typescript')

function loadSource(file, mocks, cache = new Map()) {
  const absolute = path.resolve(__dirname, '../src', file)
  if (cache.has(absolute)) return cache.get(absolute).exports
  const module = { exports: {} }
  cache.set(absolute, module)
  const localRequire = createRequire(absolute)
  function requireSource(id) {
    if (Object.hasOwn(mocks, id)) return mocks[id]
    if (id.startsWith('.')) {
      const dependency = path.resolve(path.dirname(absolute), `${id}.ts`)
      if (fs.existsSync(dependency)) return loadSource(dependency, mocks, cache)
    }
    return localRequire(id)
  }
  const compiled = ts.transpileModule(fs.readFileSync(absolute, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true }
  })
  new Function('require', 'module', 'exports', compiled.outputText)(requireSource, module, module.exports)
  return module.exports
}

async function fixture(t) {
  const outputDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'video-downloader-test-'))
  t.after(() => fs.promises.rm(outputDir, { recursive: true, force: true }))
  const events = []
  const history = []
  const processes = []
  const owner = { id: 1, isDestroyed: () => false, send: (channel, data) => events.push([channel, data]) }
  const manager = loadSource('main/services/download/downloadManager.ts', {
    electron: { BrowserWindow: { getAllWindows: () => [] } },
    '../history/historyStore': { addHistory: async (entry) => { history.push(entry) } },
    '../settings/settingsStore': { getCookieArgs: () => [], getProxyArgs: () => [] },
    '../ytdlp/ytdlpManager': { getFfmpegPath: () => '/ffmpeg.exe' },
    './ytdlpManager': { getYtdlpPath: () => '/yt-dlp.exe' },
    '../../utils/pathUtils': { getYtdlpPath: () => '/yt-dlp.exe' },
    child_process: {
      spawn(_exe, args) {
        const child = new EventEmitter()
        child.stdout = new PassThrough()
        child.stderr = new PassThrough()
        child.kill = () => true
        processes.push({ child, args })
        return child
      }
    }
  })
  async function start() {
    const taskId = randomUUID()
    await manager.startDownload({ taskId, url: 'https://example.com/video', formatId: '18', outputDir, title: 'Example', thumbnail: '', formatLabel: '720p' }, owner)
    return { taskId, ...processes.at(-1) }
  }
  const terminal = () => events.filter(([name]) => /^download:(completed|failed|cancelled)$/.test(name))
  return { manager, owner, start, terminal, outputDir, history }
}

async function waitForTerminal(state) {
  for (let i = 0; i < 40; i++) {
    if (state.terminal().length) return
    await new Promise(resolve => setTimeout(resolve, 5))
  }
}

test('100% followed by failed merge never writes successful history', async t => {
  const state = await fixture(t)
  const { child } = await state.start()
  child.stdout.write('[download] 100% of 1MiB at 1MiB/s ETA 00:00\n[Merger] Merging formats into "output.mp4"\n')
  child.stderr.write('ERROR: ffmpeg failed\n')
  child.emit('close', 1)
  await waitForTerminal(state)
  assert.deepEqual(state.terminal().map(([channel]) => channel), ['download:failed'])
  assert.deepEqual(state.history, [])
})

test('successful exit requires the final regular file and records complete metadata', async t => {
  const state = await fixture(t)
  const { child, taskId } = await state.start()
  const filePath = path.join(state.outputDir, `示例 [${taskId}].mp4`)
  await fs.promises.writeFile(filePath, 'media')
  const marker = Buffer.from(`VD_FINAL_FILE:${JSON.stringify(filePath)}\n`)
  const split = marker.indexOf(Buffer.from('示')) + 1
  child.stdout.write(marker.subarray(0, split))
  child.stdout.write(marker.subarray(split))
  child.emit('close', 0)
  await waitForTerminal(state)
  const finalPath = await fs.promises.realpath(filePath)
  assert.deepEqual(state.terminal(), [['download:completed', { taskId, filePath: finalPath, fileSize: 5 }]])
  assert.deepEqual(state.history, [{ title: 'Example', thumbnail: '', url: 'https://example.com/video', filePath: finalPath, fileSize: 5, formatLabel: '720p' }])
})

test('successful exit without a final path fails', async t => {
  const state = await fixture(t)
  const { child } = await state.start()
  child.emit('close', 0)
  await waitForTerminal(state)
  assert.deepEqual(state.terminal().map(([channel]) => channel), ['download:failed'])
  assert.deepEqual(state.history, [])
})

test('startup error and subsequent close only emit one failure', async t => {
  const state = await fixture(t)
  const { child } = await state.start()
  child.emit('error', new Error('ENOENT'))
  child.emit('close', -1)
  await waitForTerminal(state)
  assert.deepEqual(state.terminal().map(([channel]) => channel), ['download:failed'])
})

test('cancellation owns the terminal state and ignores trailing process output', async t => {
  const state = await fixture(t)
  const { child, taskId } = await state.start()
  assert.equal(state.manager.cancelDownload(taskId, state.owner.id + 1), false)
  assert.equal(state.manager.cancelDownload(taskId, state.owner.id), true)
  assert.deepEqual(state.terminal(), [])
  child.stdout.write('[download] 100% of 1MiB at 1MiB/s ETA 00:00\n')
  child.emit('close', 0)
  assert.deepEqual(state.terminal(), [['download:cancelled', { taskId }]])
  assert.deepEqual(state.history, [])
})
