import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { constants, createReadStream, createWriteStream } from 'node:fs'
import { copyFile, mkdir, mkdtemp, rename, rm } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'
import { parseArgs, promisify } from 'node:util'

const ytDlp = {
  filename: 'yt-dlp.exe',
  url: 'https://github.com/yt-dlp/yt-dlp/releases/download/2026.11.23/yt-dlp.exe',
  // https://github.com/yt-dlp/yt-dlp/releases/expanded_assets/2026.11.23
  sha256: '622ed48023cac1daa52a3bf3a6ac38f03514de214b5f0fa069389fd0f6d17e5c'
}
const ffmpeg = {
  filename: 'ffmpeg-9.0.2-essentials_build.zip',
  url: 'https://github.com/GyanD/codexffmpeg/releases/download/9.0.2/ffmpeg-9.0.2-essentials_build.zip',
  // https://github.com/GyanD/codexffmpeg/releases/expanded_assets/9.0.2
  sha256: '60f467265b1e312373dbcd92200c2618a74850f98d3d078e94296bb3fa2047ba',
  archiveRoot: 'ffmpeg-9.0.2-essentials_build'
}

const preparedTools = {
  'yt-dlp.exe': ytDlp.sha256,
  'ffmpeg.exe': '3256173f3f8bffd7df12227c68adf68025edb1832273a9530688a7bb1ed8edec',
  'ffprobe.exe': 'f0d36ecbbdd3bcfac3efa078c96c7271c2e68b3810595552ac3b7f17e9a65c52',
  'ffmpeg-LICENSE.txt': '8ceb4b9ee5adedde47b31e975c1d90c73ad27b6b165a1dcd80c7c545eb65b903'
}

async function verifyHash(file, expected) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  const actual = hash.digest('hex')
  if (actual !== expected) throw new Error(`SHA-256 mismatch for ${basename(file)}. Expected ${expected}, got ${actual}.`)
}

async function stageAsset(asset, localPath, stagingDir) {
  const destination = join(stagingDir, asset.filename)
  if (localPath !== undefined) {
    await copyFile(localPath, destination, constants.COPYFILE_EXCL)
  } else {
    console.log(`Downloading ${asset.filename}`)
    const response = await fetch(asset.url, { signal: AbortSignal.timeout(600_000) })
    if (!response.ok || !response.body) {
      throw new Error(`Download failed for ${asset.filename} (HTTP ${response.status})`)
    }
    await pipeline(response.body, createWriteStream(destination, { flags: 'wx' }))
  }

  await verifyHash(destination, asset.sha256)
  return destination
}

async function prepare() {
  const { values } = parseArgs({
    options: {
      'yt-dlp': { type: 'string' },
      'ffmpeg-zip': { type: 'string' },
      check: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' }
    }
  })
  if (values.help) {
    console.log('Usage: node scripts/prepare-media-tools.mjs [--check] [--yt-dlp <exe>] [--ffmpeg-zip <zip>]')
    return
  }
  if (process.platform !== 'win32') throw new Error('Run this Windows x64 media-tools script on Windows.')

  const binDir = fileURLToPath(new URL('../resources/bin/', import.meta.url))
  if (values.check) {
    for (const [filename, sha256] of Object.entries(preparedTools)) {
      try {
        await verifyHash(join(binDir, filename), sha256)
      } catch (error) {
        throw new Error(`${error.message}\nRun npm run prepare:media before packaging.`)
      }
    }
    console.log('Verified media assets for packaging.')
    return
  }
  await mkdir(binDir, { recursive: true })
  const stagingPrefix = join(binDir, '.media-tools-')
  const stagingDir = await mkdtemp(stagingPrefix)
  try {
    const ytDlpPath = await stageAsset(ytDlp, values['yt-dlp'], stagingDir)
    const ffmpegArchive = await stageAsset(ffmpeg, values['ffmpeg-zip'], stagingDir)
    const archiveEntries = {
      'ffmpeg.exe': `${ffmpeg.archiveRoot}/bin/ffmpeg.exe`,
      'ffprobe.exe': `${ffmpeg.archiveRoot}/bin/ffprobe.exe`,
      'ffmpeg-LICENSE.txt': `${ffmpeg.archiveRoot}/LICENSE`
    }
    const tarPath = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe')
    await promisify(execFile)(tarPath, ['-xf', ffmpegArchive, '-C', stagingDir, ...Object.values(archiveEntries)], {
      windowsHide: true
    })

    for (const [filename, entry] of Object.entries(archiveEntries)) {
      await verifyHash(join(stagingDir, entry), preparedTools[filename])
    }
    await rename(ytDlpPath, join(binDir, 'yt-dlp.exe'))
    for (const [filename, entry] of Object.entries(archiveEntries)) {
      await rename(join(stagingDir, entry), join(binDir, filename))
    }
    console.log(`Prepared yt-dlp and FFmpeg for Windows x64 in ${binDir}`)
  } finally {
    if (dirname(stagingDir) === dirname(stagingPrefix) && basename(stagingDir).startsWith('.media-tools-')) {
      await rm(stagingDir, { recursive: true, force: true })
    }
  }
}

try {
  await prepare()
} catch (error) {
  console.error(`Media tools preparation failed: ${error.cause?.message ?? error.message}`)
  process.exitCode = 1
}
