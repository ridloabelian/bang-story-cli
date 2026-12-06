import { existsSync } from 'node:fs'
import type { PipelineStage } from '../main/pipeline'
import { PROVIDERS, isValidProvider } from '../main/secrets'
import { CAPTION_FONTS, CAPTION_POSITIONS, CAPTION_STYLES } from '../shared/captions'
import { HF_IMAGE_MODELS, HF_VIDEO_MODELS } from '../shared/higgsfield'
import { LANGUAGES, LLM_PROVIDERS } from '../shared/models'
import { VISUAL_STYLES } from '../shared/styles'
import type {
  ApiProvider,
  AspectRatio,
  CaptionPosition,
  CaptionSize,
  CaptionStyleId,
  LlmProvider,
  ModelSource,
  TtsProvider
} from '../shared/types'

export class ValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ValidationError'
  }
}

export function parseDuration(raw: string): number {
  const n = Number(raw)
  if (!Number.isInteger(n) || n < 10 || n > 1800) {
    throw new ValidationError(`Durasi tidak valid: "${raw}". Gunakan angka bulat antara 10 hingga 1800 detik.`)
  }
  return n
}

export function parseAspect(raw: string): AspectRatio {
  if (raw === '16:9' || raw === '9:16') return raw
  throw new ValidationError(`Aspek rasio tidak valid: "${raw}". Pilihan yang didukung: 16:9, 9:16.`)
}

export function parseStyle(raw: string): string {
  const hit = VISUAL_STYLES.find((s) => s.id === raw)
  if (hit) return hit.id
  throw new ValidationError(
    `Gaya visual "${raw}" tidak dikenal. Pilihan: ${VISUAL_STYLES.map((s) => s.id).join(', ')}.`
  )
}

export function parseLanguage(raw: string): string {
  const hit = LANGUAGES.find((l) => l.code === raw)
  if (hit) return hit.code
  throw new ValidationError(
    `Kode bahasa "${raw}" tidak dikenal. Pilihan: ${LANGUAGES.map((l) => l.code).join(', ')}.`
  )
}

export function parseTtsProvider(raw: string): TtsProvider {
  if (raw === 'gemini' || raw === 'elevenlabs') return raw
  throw new ValidationError(`Provider TTS "${raw}" tidak valid. Pilihan: gemini, elevenlabs.`)
}

export function parseResolution(raw: string): 720 | 1080 | 2160 {
  const n = Number(raw)
  if (n === 720 || n === 1080 || n === 2160) return n
  throw new ValidationError(`Resolusi "${raw}" tidak valid. Pilihan: 720, 1080, 2160.`)
}

export function parseFps(raw: string): 30 | 60 {
  const n = Number(raw)
  if (n === 30 || n === 60) return n
  throw new ValidationError(`FPS "${raw}" tidak valid. Pilihan: 30, 60.`)
}

const CAPTION_STYLE_IDS: CaptionStyleId[] = [...CAPTION_STYLES.map((c) => c.id), 'none']

export function parseCaptionStyle(raw: string): CaptionStyleId {
  if ((CAPTION_STYLE_IDS as string[]).includes(raw)) return raw as CaptionStyleId
  throw new ValidationError(
    `Gaya caption "${raw}" tidak dikenal. Pilihan: ${CAPTION_STYLE_IDS.join(', ')}.`
  )
}

export function parseCaptionPosition(raw: string): CaptionPosition {
  const hit = CAPTION_POSITIONS.find((p) => p.id === raw)
  if (hit) return hit.id
  throw new ValidationError(
    `Posisi caption "${raw}" tidak valid. Pilihan: ${CAPTION_POSITIONS.map((p) => p.id).join(', ')}.`
  )
}

const CAPTION_SIZE_IDS: CaptionSize[] = ['kecil', 'sedang', 'besar']

export function parseCaptionSize(raw: string): CaptionSize {
  if ((CAPTION_SIZE_IDS as string[]).includes(raw)) return raw as CaptionSize
  throw new ValidationError(`Ukuran caption "${raw}" tidak valid. Pilihan: ${CAPTION_SIZE_IDS.join(', ')}.`)
}

export function parseCaptionFont(raw: string): string {
  const hit = CAPTION_FONTS.find((f) => f.id === raw)
  if (hit) return hit.id
  throw new ValidationError(
    `Font caption "${raw}" tidak dikenal. Pilihan: ${CAPTION_FONTS.map((f) => f.id).join(', ')}.`
  )
}

export function parseLlmProvider(raw: string): LlmProvider {
  const hit = LLM_PROVIDERS.find((p) => p.id === raw)
  if (hit) return hit.id
  throw new ValidationError(
    `Provider LLM "${raw}" tidak valid. Pilihan: ${LLM_PROVIDERS.map((p) => p.id).join(', ')}.`
  )
}

const PIPELINE_STAGES: PipelineStage[] = ['script', 'visuals', 'media', 'export']

export function parseStopAfter(raw: string): PipelineStage {
  if ((PIPELINE_STAGES as string[]).includes(raw)) return raw as PipelineStage
  throw new ValidationError(
    `Tahap --stop-after "${raw}" tidak valid. Pilihan: ${PIPELINE_STAGES.join(', ')}.`
  )
}

export function parseMusicVolume(raw: string): number {
  const n = Number(raw)
  if (!Number.isFinite(n) || n < -60 || n > 12) {
    throw new ValidationError(`Volume musik "${raw}" tidak valid. Gunakan angka antara -60 hingga 12 (dB).`)
  }
  return n
}

export function validateFilePath(raw: string, label: string): string {
  const trimmed = raw.trim()
  if (!trimmed || !existsSync(trimmed)) {
    throw new ValidationError(`File ${label} tidak ditemukan: "${raw}".`)
  }
  return trimmed
}

export function parseImageModelId(raw: string): string {
  const hit = HF_IMAGE_MODELS.find((m) => m.id === raw)
  if (hit) return hit.id
  throw new ValidationError(
    `Model gambar "${raw}" tidak ada di katalog Higgsfield. Jalankan "bang-story models --kind image --all" untuk melihat daftarnya.`
  )
}

export function parseVideoModelId(raw: string): string {
  const hit = HF_VIDEO_MODELS.find((m) => m.id === raw)
  if (hit) return hit.id
  throw new ValidationError(
    `Model video "${raw}" tidak ada di katalog Higgsfield. Jalankan "bang-story models --kind video --all" untuk melihat daftarnya.`
  )
}

export function parseProvider(raw: string): ApiProvider {
  if (isValidProvider(raw)) return raw
  throw new ValidationError(`Provider "${raw}" tidak dikenal. Pilihan: ${PROVIDERS.join(', ')}.`)
}

const MODEL_SOURCES: ModelSource[] = ['gemini', 'openrouter', 'groq', 'custom', 'gemini-tts', 'elevenlabs']

export function parseModelSource(raw: string): ModelSource {
  if ((MODEL_SOURCES as string[]).includes(raw)) return raw as ModelSource
  throw new ValidationError(`Sumber model "${raw}" tidak dikenal. Pilihan: ${MODEL_SOURCES.join(', ')}.`)
}

export function parseEstimateKind(raw: string): 'image' | 'video' {
  if (raw === 'image' || raw === 'video') return raw
  throw new ValidationError(`Jenis estimasi "${raw}" tidak valid. Pilihan: image, video.`)
}
