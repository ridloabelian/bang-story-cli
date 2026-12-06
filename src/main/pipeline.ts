import { existsSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { captionNeedsSync } from '@shared/captions'
import { getImageModel, maxRefs } from '@shared/higgsfield'
import { newImageOverlay } from '@shared/overlays'
import { needsVisual } from '@shared/script'
import type {
  AspectRatio,
  CaptionPosition,
  CaptionSize,
  CaptionStyleId,
  EditorSettings,
  ExportOptions,
  LlmProvider,
  Project,
  TtsProvider
} from '@shared/types'
import { importLocalAudio, importLocalImage } from './assets'
import { startExport } from './exporter'
import { generateCharacterSheet, generateMissingImages, generateMissingVideos } from './generation'
import { awaitJob, awaitJobs } from './jobs'
import { generateNarration, syncCaptions } from './narration'
import { charactersOf, clipsOf, createProject, getAsset, getProject, updateProject } from './repo'
import { getSettings } from './settings'
import { generateScript, generateVisuals } from './story'
import { whisperReady } from './whisper'

export type PipelineStage = 'script' | 'visuals' | 'media' | 'export'

export interface ProjectExportOptions {
  outputFileName?: string
  outputFolder?: string
  resolution?: 720 | 1080 | 2160
  fps?: 30 | 60
  captionStyle?: CaptionStyleId
  captionPosition?: CaptionPosition
  captionSize?: CaptionSize
  captionFont?: string
  burnCaptions?: boolean
  writeSrt?: boolean
  normalizeAudio?: boolean
  duckMusic?: boolean
  musicPath?: string
  musicVolumeDb?: number
  watermarkPath?: string
  signal?: AbortSignal
  onProgress?: (progress: number, message?: string) => void
}

export interface PipelineOptions extends Omit<ProjectExportOptions, 'onProgress'> {
  projectId?: string
  synopsis?: string
  durationSec?: number
  language?: string
  aspectRatio?: AspectRatio
  styleId?: string
  ttsProvider?: TtsProvider
  ttsVoice?: string
  imageModel?: string
  videoModel?: string
  videoResolution?: string
  llmProvider?: LlmProvider
  llmModel?: string
  generateVideo?: boolean
  syncCaptions?: boolean
  stopAfter?: PipelineStage
  onStep?: (step: string, details?: string) => void
  onProgress?: (step: string, progress: number, message?: string) => void
}

export interface ExportResult {
  project: Project
  videoPath: string
  srtPath?: string
}

export interface PipelineResult {
  project: Project
  videoPath?: string
  srtPath?: string
}

/** Resolves an output folder and sanitized .mp4 filename without flattening directory components. */
export function resolveOutputTarget(
  outputFileName?: string,
  outputFolder?: string,
  fallbackTitle?: string
): { folder: string; fileName: string } {
  const defaultFolder = outputFolder ?? getSettings().exportFolder ?? process.cwd()
  const trimmed = outputFileName?.trim()
  if (trimmed) {
    const dir = dirname(trimmed)
    const hasDir = isAbsolute(trimmed) || dir !== '.'
    const folder = resolve(outputFolder ?? (hasDir ? dir : defaultFolder))
    const rawBase = basename(trimmed).replace(/[<>:"/\\|?*]+/g, '-').trim()
    const cleanBase = rawBase && rawBase !== '.' && rawBase !== '..' ? rawBase : 'bang-story'
    const fileName = /\.mp4$/i.test(cleanBase) ? cleanBase : `${cleanBase}.mp4`
    return { folder, fileName }
  }
  const safeTitle = (fallbackTitle || 'bang-story')
    .replace(/[<>:"/\\|?*]+/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 50) || 'bang-story'
  return {
    folder: resolve(defaultFolder),
    fileName: `${safeTitle}.mp4`
  }
}

function buildEditorPatch(options: Omit<ProjectExportOptions, 'onProgress'>): Partial<EditorSettings> {
  const patch: Partial<EditorSettings> = {}
  if (options.captionStyle !== undefined) patch.captionStyle = options.captionStyle
  if (options.captionPosition !== undefined) patch.captionPosition = options.captionPosition
  if (options.captionSize !== undefined) patch.captionSize = options.captionSize
  if (options.captionFont !== undefined) patch.captionFont = options.captionFont
  if (options.musicVolumeDb !== undefined) patch.musicVolumeDb = options.musicVolumeDb
  if (options.duckMusic !== undefined) patch.duckMusic = options.duckMusic
  return patch
}

async function applyMediaOverlays(projectId: string, options: ProjectExportOptions): Promise<Project> {
  let project = getProject(projectId)
  const patch = buildEditorPatch(options)

  if (options.musicPath) {
    const musicAsset = await importLocalAudio(projectId, options.musicPath)
    patch.musicAssetId = musicAsset.id
  }

  if (options.watermarkPath) {
    const imageAsset = await importLocalImage(projectId, options.watermarkPath)
    const aspect = project.aspectRatio === '9:16' ? 9 / 16 : 16 / 9
    const overlay = newImageOverlay(imageAsset.id, aspect)
    patch.overlays = [...(project.editor.overlays ?? []), overlay]
  }

  if (Object.keys(patch).length > 0) {
    project = updateProject(projectId, { editor: patch })
  }
  return project
}

/** Exports (or re-exports) an existing project to MP4 + optional SRT with full option overrides. */
export async function exportProject(projectId: string, options: ProjectExportOptions = {}): Promise<ExportResult> {
  if (options.signal?.aborted) throw new Error('Dibatalkan')
  if (options.musicPath && !existsSync(options.musicPath)) {
    throw new Error(`File musik latar tidak ditemukan: ${options.musicPath}`)
  }
  if (options.watermarkPath && !existsSync(options.watermarkPath)) {
    throw new Error(`File watermark tidak ditemukan: ${options.watermarkPath}`)
  }

  const project = await applyMediaOverlays(projectId, options)
  const { folder, fileName } = resolveOutputTarget(options.outputFileName, options.outputFolder, project.title)
  const burnCaptions = options.burnCaptions ?? project.editor.captionStyle !== 'none'
  const writeSrt = options.writeSrt ?? true

  const exportOpts: ExportOptions = {
    fileName,
    resolution: options.resolution ?? 1080,
    fps: options.fps ?? 30,
    burnCaptions,
    writeSrt,
    normalizeAudio: options.normalizeAudio ?? true,
    duckMusic: options.duckMusic ?? project.editor.duckMusic,
    folder
  }

  const exportJob = startExport(projectId, exportOpts)
  const finishedExport = await awaitJob(exportJob.id, options.onProgress, options.signal)

  const videoPath = finishedExport.message || join(folder, fileName)
  const candidateSrt = videoPath.replace(/\.mp4$/i, '.srt')
  const srtPath = writeSrt && existsSync(candidateSrt) ? candidateSrt : undefined

  return {
    project: getProject(projectId),
    videoPath,
    srtPath
  }
}

function stepProgressCallback(
  options: PipelineOptions,
  step: string
): ((progress: number, message?: string) => void) | undefined {
  if (!options.onProgress) return undefined
  return (prog, msg) => options.onProgress?.(step, prog, msg)
}

export async function runStoryPipeline(options: PipelineOptions): Promise<PipelineResult> {
  const { onStep, signal } = options
  if (signal?.aborted) throw new Error('Dibatalkan')

  if (options.musicPath && !existsSync(options.musicPath)) {
    throw new Error(`File musik latar tidak ditemukan: ${options.musicPath}`)
  }
  if (options.watermarkPath && !existsSync(options.watermarkPath)) {
    throw new Error(`File watermark tidak ditemukan: ${options.watermarkPath}`)
  }

  const existing = options.projectId ? getProject(options.projectId) : null
  if (!existing && !options.synopsis?.trim()) {
    throw new Error('Sinopsis atau ide cerita tidak boleh kosong.')
  }

  const settings = getSettings()
  const effectiveTts = options.ttsProvider ?? existing?.ttsProvider ?? settings.defaultTtsProvider
  const effectiveVoice =
    options.ttsVoice !== undefined
      ? options.ttsVoice
      : existing
        ? existing.ttsVoice
        : effectiveTts === 'gemini'
          ? 'Charon'
          : ''

  if (effectiveTts === 'elevenlabs' && !effectiveVoice.trim()) {
    throw new Error(
      'Suara ElevenLabs belum dipilih. Gunakan --voice <id> dan lihat daftar suara dengan "bang-story voices elevenlabs".'
    )
  }

  // 1. Initialize or load existing project
  let project: Project
  if (existing) {
    onStep?.('init', `Memuat proyek "${existing.title}" (${existing.id})...`)
    const patch: Parameters<typeof updateProject>[1] = {}
    if (options.ttsProvider !== undefined) patch.ttsProvider = options.ttsProvider
    if (options.ttsVoice !== undefined) patch.ttsVoice = options.ttsVoice
    if (options.imageModel !== undefined) patch.imageModel = options.imageModel
    if (options.videoModel !== undefined) patch.videoModel = options.videoModel
    if (options.videoResolution !== undefined) patch.videoResolution = options.videoResolution
    const editorPatch = buildEditorPatch(options)
    if (Object.keys(editorPatch).length > 0) patch.editor = editorPatch
    project = Object.keys(patch).length > 0 ? updateProject(existing.id, patch) : existing
  } else {
    onStep?.('init', 'Membuat proyek cerita baru...')
    const editorPatch = buildEditorPatch(options)
    project = createProject({
      synopsis: options.synopsis!.trim(),
      durationSec: options.durationSec ?? 60,
      language: options.language ?? settings.defaultLanguage,
      aspectRatio: options.aspectRatio ?? '16:9',
      styleId: options.styleId ?? 'stickman',
      ttsProvider: effectiveTts,
      ttsVoice: effectiveVoice,
      imageModel: options.imageModel,
      videoModel: options.videoModel,
      videoResolution: options.videoResolution,
      editor: Object.keys(editorPatch).length > 0 ? editorPatch : undefined
    })
  }

  const llmOverride = options.llmProvider || options.llmModel ? { provider: options.llmProvider, model: options.llmModel } : undefined

  // 2. Generate Script (skip if resuming a project that already has clips)
  let clips = clipsOf(project.id)
  if (clips.length === 0) {
    onStep?.('script', 'Menyusun naskah dan alur adegan dengan LLM...')
    await generateScript(project.id, llmOverride, signal)
    clips = clipsOf(project.id)
  }
  if (options.stopAfter === 'script') {
    return { project: getProject(project.id) }
  }

  // 3. Generate Visual Plan & Characters (only for scenes that need visuals)
  if (clips.some(needsVisual)) {
    onStep?.('visuals', 'Merancang rencana visual dan lembar karakter...')
    const hasSomeVisuals = clips.some((c) => c.visualPrompt.trim().length > 0)
    await generateVisuals(project.id, hasSomeVisuals ? 'missing' : 'all', llmOverride, signal)
    clips = clipsOf(project.id)
  }
  if (options.stopAfter === 'visuals') {
    return { project: getProject(project.id) }
  }

  // 4. Generate Character Sheets only when image model accepts references
  project = getProject(project.id)
  const imgModel = getImageModel(project.imageModel)
  if (maxRefs(imgModel) > 0) {
    const neededCharIds = new Set(clips.flatMap((c) => c.characterIds))
    const chars = charactersOf(project.id).filter((c) => neededCharIds.has(c.id) && !c.sheetAssetId)
    if (chars.length > 0) {
      onStep?.('character-sheet', `Membuat lembar karakter (${chars.length} tokoh)...`)
      const sheetProgress = stepProgressCallback(options, 'character-sheet')
      for (const char of chars) {
        if (signal?.aborted) throw new Error('Dibatalkan')
        try {
          const sheetJob = generateCharacterSheet(char.id)
          await awaitJob(sheetJob.id, sheetProgress, signal)
        } catch (err) {
          if (signal?.aborted) throw err
          console.warn(`[Peringatan] Gagal membuat lembar karakter untuk ${char.name}:`, (err as Error).message)
        }
      }
    }
  }

  // 5. Generate Missing Clip Images
  const imgJobs = generateMissingImages(project.id)
  if (imgJobs.length > 0) {
    onStep?.('images', `Membuat gambar untuk ${imgJobs.length} tugas...`)
    const imgProgress = stepProgressCallback(options, 'images')
    await awaitJobs(
      imgJobs,
      (done, total, lastJob) => {
        imgProgress?.(done / total, `Gambar ${done}/${total} selesai (${lastJob.kind})`)
      },
      signal
    )
  }

  // 6. Generate AI Videos (Optional)
  if (options.generateVideo) {
    const vidJobs = generateMissingVideos(project.id)
    if (vidJobs.length > 0) {
      onStep?.('videos', `Menganimasikan ${vidJobs.length} adegan menjadi video AI...`)
      const vidProgress = stepProgressCallback(options, 'videos')
      await awaitJobs(
        vidJobs,
        (done, total, lastJob) => {
          vidProgress?.(done / total, `Video klip ${done}/${total} selesai (${lastJob.kind})`)
        },
        signal
      )
    }
  }

  // 7. Narration (TTS continuous take for missing scenes)
  clips = clipsOf(project.id)
  const needsVoice = clips.some((c) => c.narration.trim() && !c.audioAssetId)
  if (needsVoice) {
    onStep?.('narration', 'Merekam suara narasi (continuous take) dan memotong per adegan...')
    const narrationJob = generateNarration(project.id, 'missing')
    await awaitJob(narrationJob.id, stepProgressCallback(options, 'narration'), signal)
  }

  // 8. Sync Captions with Whisper (only when stale audio exists)
  if (options.syncCaptions !== false && whisperReady()) {
    const staleExists = clipsOf(project.id).some((c) => {
      const a = getAsset(c.audioAssetId)
      return !!a && captionNeedsSync(a)
    })
    if (staleExists) {
      onStep?.('captions', 'Menyelaraskan caption kata per kata dengan Whisper DTW...')
      try {
        const syncJob = syncCaptions(project.id, 'stale')
        await awaitJob(syncJob.id, stepProgressCallback(options, 'captions'), signal)
      } catch (err) {
        if (signal?.aborted) throw err
        console.warn('[Peringatan] Sinkronisasi Whisper dilewati:', (err as Error).message)
      }
    }
  }

  if (options.stopAfter === 'media') {
    return { project: getProject(project.id) }
  }

  // 9. Export MP4 via FFmpeg
  onStep?.('export', 'Merender video final MP4 dengan FFmpeg (camera motion, transisi, caption ASS)...')
  const exportRes = await exportProject(project.id, {
    outputFileName: options.outputFileName,
    outputFolder: options.outputFolder,
    resolution: options.resolution,
    fps: options.fps,
    captionStyle: options.captionStyle,
    captionPosition: options.captionPosition,
    captionSize: options.captionSize,
    captionFont: options.captionFont,
    burnCaptions: options.burnCaptions,
    writeSrt: options.writeSrt,
    normalizeAudio: options.normalizeAudio,
    duckMusic: options.duckMusic,
    musicPath: options.musicPath,
    musicVolumeDb: options.musicVolumeDb,
    watermarkPath: options.watermarkPath,
    signal,
    onProgress: stepProgressCallback(options, 'export')
  })

  return exportRes
}
