import { execFileSync } from 'node:child_process'
import { homedir } from 'node:os'
import { existsSync, mkdirSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ffmpegStatic from 'ffmpeg-static'

const currentFile = typeof __filename !== 'undefined' ? __filename : fileURLToPath(import.meta.url)

/** Walks up from the executing module to locate the package root containing package.json or resources/fonts. */
export function packageRoot(): string {
  let dir = dirname(currentFile)
  for (let i = 0; i < 4; i++) {
    if (existsSync(join(dir, 'package.json')) || existsSync(join(dir, 'resources', 'fonts'))) {
      return dir
    }
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return resolve(dirname(currentFile), '..')
}

export function dataDir(): string {
  if (process.env.BANG_STORY_DATA_DIR) {
    mkdirSync(process.env.BANG_STORY_DATA_DIR, { recursive: true })
    return process.env.BANG_STORY_DATA_DIR
  }
  const base =
    process.platform === 'win32' && process.env.APPDATA
      ? join(process.env.APPDATA, 'Bang Story')
      : join(homedir(), '.bang-story')
  mkdirSync(base, { recursive: true })
  return base
}

export function dbPath(): string {
  return join(dataDir(), 'studio.db')
}

export function projectsRoot(): string {
  const dir = join(dataDir(), 'projects')
  mkdirSync(dir, { recursive: true })
  return dir
}

export function projectDir(projectId: string): string {
  const dir = join(projectsRoot(), projectId)
  mkdirSync(dir, { recursive: true })
  return dir
}

/** Absolute path of an asset stored relative to its project folder. */
export function assetAbsPath(projectId: string, localPath: string): string {
  return join(projectsRoot(), projectId, localPath)
}

function hasTtfFonts(dir: string): boolean {
  if (!existsSync(dir)) return false
  if (existsSync(join(dir, 'Poppins-Bold.ttf'))) return true
  try {
    return readdirSync(dir).some((f) => f.toLowerCase().endsWith('.ttf'))
  } catch {
    return false
  }
}

export function fontsDir(): string {
  const envDir = process.env.BANG_STORY_FONTS_DIR?.trim()
  if (envDir && existsSync(envDir)) return envDir

  const pkgFonts = join(packageRoot(), 'resources', 'fonts')
  const candidates = [pkgFonts, join(process.cwd(), 'resources', 'fonts')]
  for (const c of candidates) {
    if (hasTtfFonts(c)) return c
  }
  return pkgFonts
}

/** URL or path for a stored asset. */
export function assetUrl(projectId: string, localPath: string): string {
  return assetAbsPath(projectId, localPath)
}

/** Kept for backwards compatibility; prefer resolveFfmpegPath(). */
export function binPath(p: string): string {
  return p
}

let cachedFfmpeg: string | null = null

function isExecutableFfmpeg(bin: string): boolean {
  try {
    execFileSync(bin, ['-version'], { stdio: 'ignore', windowsHide: true })
    return true
  } catch {
    return false
  }
}

function findSystemFfmpeg(): string | null {
  if (isExecutableFfmpeg('ffmpeg')) return 'ffmpeg'
  try {
    const cmd = process.platform === 'win32' ? 'where' : 'which'
    const out = execFileSync(cmd, ['ffmpeg'], { stdio: ['pipe', 'pipe', 'ignore'], encoding: 'utf8', windowsHide: true })
    const found = out.trim().split(/\r?\n/)[0]?.trim()
    if (found && isExecutableFfmpeg(found)) return found
  } catch {}
  return null
}

/** Resolves a working FFmpeg binary: FFMPEG_PATH env, bundled ffmpeg-static, or system PATH fallback. */
export function resolveFfmpegPath(): string {
  const envBin = process.env.FFMPEG_PATH?.trim()
  if (envBin && isExecutableFfmpeg(envBin)) return envBin

  if (cachedFfmpeg && isExecutableFfmpeg(cachedFfmpeg)) return cachedFfmpeg

  if (typeof ffmpegStatic === 'string' && ffmpegStatic && existsSync(ffmpegStatic) && isExecutableFfmpeg(ffmpegStatic)) {
    cachedFfmpeg = ffmpegStatic
    return cachedFfmpeg
  }

  const sys = findSystemFfmpeg()
  if (sys) {
    cachedFfmpeg = sys
    return cachedFfmpeg
  }

  throw new Error('FFmpeg tidak ditemukan. Pasang ffmpeg di sistem atau atur variabel FFMPEG_PATH.')
}
