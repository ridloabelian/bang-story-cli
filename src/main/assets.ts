import { randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { dirname, extname } from 'node:path'
import type { Asset } from '@shared/types'
import { emit } from './events'
import { assetAbsPath } from './paths'
import { insertAsset } from './repo'
import { probeDurationMs, probeSize } from './services/audio'

/** Imports a local background music file into the project folder and registers it as a music asset. */
export async function importLocalAudio(projectId: string, filePath: string): Promise<Asset> {
  if (!existsSync(filePath)) {
    throw new Error(`File audio tidak ditemukan: ${filePath}`)
  }
  const ext = extname(filePath).toLowerCase() || '.mp3'
  const rel = `music/${randomUUID()}${ext}`
  const abs = assetAbsPath(projectId, rel)
  mkdirSync(dirname(abs), { recursive: true })
  copyFileSync(filePath, abs)

  const durationMs = await probeDurationMs(abs)
  const asset = insertAsset({
    projectId,
    kind: 'music',
    provider: 'local',
    localPath: rel,
    durationMs
  })
  emit.asset(asset)
  return asset
}

/** Imports a local image/logo file into the project folder and registers it as an overlay asset. */
export async function importLocalImage(projectId: string, filePath: string): Promise<Asset> {
  if (!existsSync(filePath)) {
    throw new Error(`File gambar overlay tidak ditemukan: ${filePath}`)
  }
  const ext = extname(filePath).toLowerCase() || '.png'
  const rel = `overlays/${randomUUID()}${ext}`
  const abs = assetAbsPath(projectId, rel)
  mkdirSync(dirname(abs), { recursive: true })
  copyFileSync(filePath, abs)

  const size = await probeSize(abs)
  const asset = insertAsset({
    projectId,
    kind: 'overlay',
    provider: 'local',
    localPath: rel,
    width: size?.width ?? null,
    height: size?.height ?? null
  })
  emit.asset(asset)
  return asset
}
