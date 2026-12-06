#!/usr/bin/env node
import { Command } from 'commander'
import * as p from '@clack/prompts'
import pc from 'picocolors'
import ora from 'ora'
import { existsSync, readFileSync } from 'node:fs'
import dotenv from 'dotenv'

import { createProgressUI, formatDuration, printJson, type ProgressUI } from './cli/format'
import {
  ValidationError,
  parseAspect,
  parseCaptionFont,
  parseCaptionPosition,
  parseCaptionSize,
  parseCaptionStyle,
  parseDuration,
  parseEstimateKind,
  parseFps,
  parseImageModelId,
  parseLanguage,
  parseLlmProvider,
  parseModelSource,
  parseMusicVolume,
  parseProvider,
  parseResolution,
  parseStopAfter,
  parseStyle,
  parseTtsProvider,
  parseVideoModelId,
  validateFilePath
} from './cli/validate'
import { closeDb } from './main/db'
import { estimateCredits } from './main/generation'
import { exportProject, runStoryPipeline, type ProjectExportOptions } from './main/pipeline'
import { duplicateProject, getBundle, getProject, listProjects, removeProject, updateProject } from './main/repo'
import {
  PROVIDER_ENV_VARS,
  PROVIDER_NAMES,
  clearSecret,
  keyStatuses,
  recordCheck,
  secretSource,
  setSecret
} from './main/secrets'
import { listVoices as elevenListVoices, testKey as testElevenKey } from './main/services/elevenlabs'
import { listVoices as geminiListVoices } from './main/services/gemini'
import { testCredentials as testHiggsfieldKey } from './main/services/higgsfield'
import { listModels, testLlm } from './main/services/llm'
import { getSettings, setSettings } from './main/settings'
import { generateMusicPrompt } from './main/story'
import {
  cliPath,
  downloadModel,
  modelPath,
  removeModel,
  whisperBinaryReady,
  whisperReady,
  whisperStatus
} from './main/whisper'
import { CAPTION_FONTS, CAPTION_POSITIONS, CAPTION_STYLES } from './shared/captions'
import { DEFAULT_IMAGE_MODEL, DEFAULT_VIDEO_MODEL, HF_IMAGE_MODELS, HF_VIDEO_MODELS } from './shared/higgsfield'
import { GEMINI_LIBRARY_VOICES, GEMINI_VOICES, LANGUAGES, LLM_PROVIDERS } from './shared/models'
import { STYLE_CATEGORIES, VISUAL_STYLES } from './shared/styles'
import type { ApiProvider, AppSettings, AspectRatio, KeyTestResult, TtsProvider } from './shared/types'

dotenv.config({ quiet: true })

let activeAbort: AbortController | null = null
let activeUi: ProgressUI | null = null

async function withAbort<T>(fn: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const ctrl = new AbortController()
  activeAbort = ctrl
  try {
    return await fn(ctrl.signal)
  } finally {
    if (activeAbort === ctrl) activeAbort = null
  }
}

function handleSignal(sig: 'SIGINT' | 'SIGTERM', exitCode: number): void {
  if (sig === 'SIGINT' && activeAbort && !activeAbort.signal.aborted) {
    activeUi?.stop()
    process.stderr.write(pc.yellow('\nMembatalkan proses, membersihkan file sementara...\n'))
    activeAbort.abort()
    setTimeout(() => {
      closeDb()
      process.exit(exitCode)
    }, 3000).unref()
    return
  }
  activeUi?.stop()
  activeAbort?.abort()
  closeDb()
  process.exit(exitCode)
}

process.on('SIGINT', () => handleSignal('SIGINT', 130))
process.on('SIGTERM', () => handleSignal('SIGTERM', 143))

function exitWithError(err: unknown, jsonMode = false): never {
  const message = err instanceof Error ? err.message : String(err)
  if (jsonMode) {
    process.stderr.write(JSON.stringify({ error: message }) + '\n')
  } else {
    console.error(pc.red('✗ ' + message))
  }
  closeDb()
  process.exit(1)
}

function addExportOptions(cmd: Command): Command {
  return cmd
    .option('-o, --output <filename>', 'Nama file atau path video output')
    .option('--folder <folder>', 'Folder tempat menyimpan file hasil ekspor')
    .option('-r, --res <resolution>', 'Resolusi video: 720, 1080, 2160', '1080')
    .option('--fps <fps>', 'Frame rate ekspor: 30 atau 60', '30')
    .option('--caption-style <style>', 'Gaya caption: karaoke, tebal, minimal, subtitle, none')
    .option('--caption-pos <pos>', 'Posisi caption: atas, tengah, bawah')
    .option('--caption-size <size>', 'Ukuran caption: kecil, sedang, besar')
    .option('--caption-font <fontId>', 'Font caption (lihat: bang-story captions)')
    .option('--no-captions', 'Matikan pembakaran caption dan sinkronisasi Whisper')
    .option('--no-srt', 'Jangan tulis file subtitle .srt')
    .option('--music <path>', 'File audio musik latar lokal (mp3/wav/m4a)')
    .option('--music-volume <dB>', 'Volume musik latar dalam dB (misal -18)')
    .option('--no-duck', 'Matikan audio ducking otomatis saat narasi berbicara')
    .option('--no-normalize', 'Matikan normalisasi loudness audio (EBU R128)')
    .option('--watermark <path>', 'Gambar logo/watermark overlay (png/jpg/webp)')
    .option('--json', 'Cetak hasil akhir dalam format JSON bersih ke stdout', false)
}

function parseSharedExportOpts(opts: Record<string, any>): ProjectExportOptions {
  const captionsEnabled = opts.captions !== false
  const captionStyle = !captionsEnabled
    ? 'none'
    : opts.captionStyle
      ? parseCaptionStyle(String(opts.captionStyle))
      : undefined

  return {
    outputFileName: opts.output ? String(opts.output) : undefined,
    outputFolder: opts.folder ? String(opts.folder) : undefined,
    resolution: parseResolution(String(opts.res ?? '1080')),
    fps: parseFps(String(opts.fps ?? '30')),
    captionStyle,
    captionPosition: opts.captionPos ? parseCaptionPosition(String(opts.captionPos)) : undefined,
    captionSize: opts.captionSize ? parseCaptionSize(String(opts.captionSize)) : undefined,
    captionFont: opts.captionFont ? parseCaptionFont(String(opts.captionFont)) : undefined,
    burnCaptions: captionsEnabled ? undefined : false,
    writeSrt: opts.srt !== false,
    musicPath: opts.music ? validateFilePath(String(opts.music), 'musik') : undefined,
    musicVolumeDb: opts.musicVolume !== undefined ? parseMusicVolume(String(opts.musicVolume)) : undefined,
    duckMusic: opts.duck !== false,
    normalizeAudio: opts.normalize !== false,
    watermarkPath: opts.watermark ? validateFilePath(String(opts.watermark), 'watermark') : undefined
  }
}

async function testProviderKey(provider: ApiProvider): Promise<KeyTestResult> {
  let result: KeyTestResult
  if (provider === 'higgsfield') result = await testHiggsfieldKey()
  else if (provider === 'elevenlabs') result = await testElevenKey()
  else result = await testLlm(provider)
  recordCheck(provider, result.ok, result.message)
  return result
}

function readPipedOrPromptKey(provider: ApiProvider): Promise<string> {
  if (!process.stdin.isTTY) {
    const raw = readFileSync(0, 'utf8').trim()
    if (!raw) throw new ValidationError('Tidak ada kunci yang dibaca dari stdin.')
    return Promise.resolve(raw)
  }
  return (async () => {
    const val = await p.password({
      message: `Masukkan kunci API untuk ${PROVIDER_NAMES[provider]}:`,
      validate: (v) => (!v?.trim() ? 'Kunci API tidak boleh kosong!' : undefined)
    })
    if (p.isCancel(val)) {
      p.cancel('Dibatalkan.')
      closeDb()
      process.exit(0)
    }
    return String(val).trim()
  })()
}

const program = new Command()

program
  .name('bang-story')
  .description('CLI version of Bang Story — Ubah ide cerita jadi video YouTube dengan AI langsung dari terminal')
  .version('1.0.0')

// ---------- Command: create (Interactive Wizard) ----------
program
  .command('create')
  .description('Jalankan wizard interaktif untuk membuat video cerita dari awal sampai akhir')
  .action(async () => {
    p.intro(pc.bgMagenta(pc.black(' 🎬 BANG STORY CLI — Video Generator ')))

    const settings = getSettings()
    const statuses = keyStatuses()
    const hfStatus = statuses.find((s) => s.provider === 'higgsfield')
    const llmStatus = statuses.find((s) => s.provider === settings.llmProvider)
    const geminiStatus = statuses.find((s) => s.provider === 'gemini')

    if (!hfStatus?.configured || !llmStatus?.configured) {
      p.log.warn(pc.yellow('⚠️ Kunci API penting belum lengkap:'))
      if (!hfStatus?.configured) p.log.error('- Higgsfield API key diperlukan untuk gambar/video.')
      if (!llmStatus?.configured) p.log.error(`- ${PROVIDER_NAMES[settings.llmProvider]} API key diperlukan untuk naskah.`)
      if (!geminiStatus?.configured) p.log.warn('- Gemini API key belum ada (diperlukan jika memilih Gemini TTS).')
      p.log.info(pc.cyan('Atur lewat file .env atau: bang-story config set-key <provider> <key>\n'))
    }

    const synopsis = await p.text({
      message: 'Masukkan ide cerita atau sinopsis:',
      placeholder: 'Misal: Kisah misteri hilangnya kapal Mary Celeste di tengah samudra Atlantik...',
      validate: (value) => (!value.trim() ? 'Sinopsis tidak boleh kosong!' : undefined)
    })
    if (p.isCancel(synopsis)) {
      p.cancel('Dibatalkan.')
      return
    }

    const language = await p.select({
      message: 'Bahasa naskah dan narasi:',
      options: LANGUAGES.map((l) => ({ value: l.code, label: `${l.label} (${l.code})` })),
      initialValue: settings.defaultLanguage
    })
    if (p.isCancel(language)) {
      p.cancel('Dibatalkan.')
      return
    }

    const durationSec = await p.select({
      message: 'Target durasi video:',
      options: [
        { value: 30, label: '30 detik (~5-6 adegan, cocok untuk YouTube Shorts)' },
        { value: 60, label: '60 detik (~10-11 adegan, standar cerita pendek)' },
        { value: 90, label: '90 detik (~16 adegan, cerita lebih lengkap)' },
        { value: 120, label: '120 detik (~22 adegan, cerita mendalam)' },
        { value: 180, label: '180 detik (~33 adegan, dokumenter panjang)' }
      ],
      initialValue: 60
    })
    if (p.isCancel(durationSec)) {
      p.cancel('Dibatalkan.')
      return
    }

    const aspectRatio = (await p.select({
      message: 'Format rasio video:',
      options: [
        { value: '16:9', label: '16:9 Landscape (YouTube biasa, monitor)' },
        { value: '9:16', label: '9:16 Portrait (YouTube Shorts, TikTok, Reels)' }
      ],
      initialValue: '16:9'
    })) as AspectRatio
    if (p.isCancel(aspectRatio)) {
      p.cancel('Dibatalkan.')
      return
    }

    const styleId = await p.select({
      message: 'Pilih gaya visual:',
      options: VISUAL_STYLES.map((s) => ({
        value: s.id,
        label: `${s.name} (${s.niche})`
      })),
      initialValue: 'stickman'
    })
    if (p.isCancel(styleId)) {
      p.cancel('Dibatalkan.')
      return
    }

    const ttsProvider = (await p.select({
      message: 'Penyedia suara narator:',
      options: [
        { value: 'gemini', label: 'Google Gemini TTS (Cepat, banyak pilihan karakter suara)' },
        { value: 'elevenlabs', label: 'ElevenLabs (Presisi tinggi, butuh kunci ElevenLabs)' }
      ],
      initialValue: settings.defaultTtsProvider
    })) as TtsProvider
    if (p.isCancel(ttsProvider)) {
      p.cancel('Dibatalkan.')
      return
    }

    let ttsVoice = ''
    if (ttsProvider === 'gemini') {
      const voice = await p.select({
        message: 'Pilih suara narator Gemini:',
        options: [
          { value: 'Charon', label: 'Charon — informatif (bawaan klasik)' },
          { value: 'Kore', label: 'Kore — tegas (klasik)' },
          { value: 'Puck', label: 'Puck — ceria (klasik)' },
          { value: 'Fenrir', label: 'Fenrir — bersemangat (klasik)' },
          ...GEMINI_LIBRARY_VOICES.map((v) => ({ value: v.id, label: `${v.name} — ${v.tone}` }))
        ],
        initialValue: 'Charon'
      })
      if (p.isCancel(voice)) {
        p.cancel('Dibatalkan.')
        return
      }
      ttsVoice = String(voice)
    } else {
      const voice = await p.text({
        message: 'Masukkan Voice ID ElevenLabs (lihat daftar lewat "bang-story voices elevenlabs"):',
        validate: (v) => (!v.trim() ? 'Voice ID ElevenLabs tidak boleh kosong!' : undefined)
      })
      if (p.isCancel(voice)) {
        p.cancel('Dibatalkan.')
        return
      }
      ttsVoice = String(voice).trim()
    }

    const captionStyle = await p.select({
      message: 'Gaya caption di video:',
      options: [
        ...CAPTION_STYLES.map((c) => ({ value: c.id, label: `${c.name}` })),
        { value: 'none' as const, label: 'Tanpa caption' }
      ],
      initialValue: 'karaoke'
    })
    if (p.isCancel(captionStyle)) {
      p.cancel('Dibatalkan.')
      return
    }

    const generateVideo = await p.confirm({
      message: 'Animasikan klip jadi video AI (Higgsfield)? (Jika tidak, memakai gambar statis + gerak kamera halus)',
      initialValue: false
    })
    if (p.isCancel(generateVideo)) {
      p.cancel('Dibatalkan.')
      return
    }

    const musicInput = await p.text({
      message: 'Path file musik latar opsional (tekan Enter untuk tanpa musik):',
      placeholder: '/path/to/backsound.mp3',
      validate: (v) => {
        if (!v?.trim()) return undefined
        if (!existsSync(v.trim())) return `File musik tidak ditemukan: ${v}`
        return undefined
      }
    })
    if (p.isCancel(musicInput)) {
      p.cancel('Dibatalkan.')
      return
    }

    const resolution = await p.select({
      message: 'Resolusi ekspor MP4:',
      options: [
        { value: 1080, label: '1080p Full HD (Direkomendasikan)' },
        { value: 720, label: '720p HD (Lebih cepat)' },
        { value: 2160, label: '4K / 2160p Ultra HD' }
      ],
      initialValue: 1080
    })
    if (p.isCancel(resolution)) {
      p.cancel('Dibatalkan.')
      return
    }

    const outputFileName = await p.text({
      message: 'Nama file atau path output (opsional, Enter untuk otomatis):',
      placeholder: 'cerita-saya.mp4'
    })
    if (p.isCancel(outputFileName)) {
      p.cancel('Dibatalkan.')
      return
    }

    p.log.info(pc.green('Memulai pipeline pembuatan video...\n'))
    const ui = createProgressUI('Menyiapkan proyek...', false)
    activeUi = ui

    try {
      const result = await withAbort((signal) =>
        runStoryPipeline({
          synopsis: String(synopsis),
          language: String(language),
          durationSec: Number(durationSec),
          aspectRatio,
          styleId: String(styleId),
          ttsProvider,
          ttsVoice,
          captionStyle: captionStyle as any,
          burnCaptions: captionStyle !== 'none',
          generateVideo: Boolean(generateVideo),
          musicPath: String(musicInput || '').trim() || undefined,
          resolution: Number(resolution) as 720 | 1080 | 2160,
          outputFileName: String(outputFileName || '').trim() || undefined,
          signal,
          onStep: ui.onStep,
          onProgress: ui.onProgress
        })
      )

      ui.succeed('Video berhasil dibuat!')
      p.note(
        `File Video : ${pc.bold(pc.white(result.videoPath ?? '-'))}\n` +
          `Subtitle   : ${pc.bold(pc.white(result.srtPath ?? '-'))}\n` +
          `ID Proyek  : ${result.project.id}`,
        'Hasil Ekspor'
      )
      p.outro(pc.green('Selesai! Tonton videomu sekarang. 🚀'))
    } catch (err) {
      ui.fail('Terjadi kesalahan!')
      p.log.error((err as Error).message)
      p.outro(pc.red('Gagal menyelesaikan pipeline.'))
      closeDb()
      process.exit(1)
    } finally {
      activeUi = null
    }
  })

// ---------- Command: run / generate (Non-Interactive) ----------
const generateCmd = program
  .command('generate')
  .alias('run')
  .description('Generate video secara otomatis dari parameter baris perintah (cocok untuk scripting / automation)')
  .requiredOption('-i, --idea <synopsis>', 'Ide cerita atau sinopsis')
  .option('-d, --duration <seconds>', 'Target durasi video dalam detik (10-1800)', '60')
  .option('-s, --style <styleId>', 'Gaya visual (stickman, anime, documentary, dll)', 'stickman')
  .option('-a, --aspect <ratio>', 'Aspek rasio: 16:9 atau 9:16', '16:9')
  .option('-l, --lang <code>', 'Bahasa naskah (id, en, ms, jv, su, es, ar)', 'id')
  .option('--tts <provider>', 'Provider TTS: gemini atau elevenlabs')
  .option('--voice <id>', 'ID suara narator TTS (misal Charon, en-us-enzo, atau ElevenLabs voice_id)')
  .option('--llm <provider>', 'Override provider LLM: gemini, openrouter, groq, custom')
  .option('--llm-model <model>', 'Override nama model LLM untuk eksekusi ini')
  .option('--image-model <id>', 'Override model gambar Higgsfield')
  .option('--video-model <id>', 'Override model video Higgsfield')
  .option('--video-res <res>', 'Resolusi video AI Higgsfield (misal 720p, 1080p)')
  .option('--video', 'Generate video AI Higgsfield (bukan hanya gambar statis)', false)
  .option('--no-whisper', 'Lewati sinkronisasi caption Whisper (tetap pakai perkiraan waktu)')
  .option('--stop-after <stage>', 'Hentikan pipeline setelah tahap: script, visuals, media, export', 'export')

addExportOptions(generateCmd).action(async (opts) => {
  const jsonMode = Boolean(opts.json)
  let ui: ProgressUI | null = null
  try {
    const durationSec = parseDuration(String(opts.duration))
    const styleId = parseStyle(String(opts.style))
    const aspectRatio = parseAspect(String(opts.aspect))
    const language = parseLanguage(String(opts.lang))
    const ttsProvider = opts.tts ? parseTtsProvider(String(opts.tts)) : undefined
    const llmProvider = opts.llm ? parseLlmProvider(String(opts.llm)) : undefined
    const imageModel = opts.imageModel ? parseImageModelId(String(opts.imageModel)) : undefined
    const videoModel = opts.videoModel ? parseVideoModelId(String(opts.videoModel)) : undefined
    const stopAfter = parseStopAfter(String(opts.stopAfter ?? 'export'))
    const exportOpts = parseSharedExportOpts(opts)
    const syncCaptions = opts.captions !== false && opts.whisper !== false

    if (!jsonMode) console.log(pc.bold(pc.magenta('=== BANG STORY AUTOMATION RUNNER ===\n')))
    ui = createProgressUI('Menyiapkan proyek...', jsonMode)
    activeUi = ui

    const result = await withAbort((signal) =>
      runStoryPipeline({
        synopsis: String(opts.idea),
        durationSec,
        styleId,
        aspectRatio,
        language,
        ttsProvider,
        ttsVoice: opts.voice ? String(opts.voice) : undefined,
        llmProvider,
        llmModel: opts.llmModel ? String(opts.llmModel) : undefined,
        imageModel,
        videoModel,
        videoResolution: opts.videoRes ? String(opts.videoRes) : undefined,
        generateVideo: Boolean(opts.video),
        syncCaptions,
        stopAfter,
        ...exportOpts,
        signal,
        onStep: ui?.onStep,
        onProgress: ui?.onProgress
      })
    )

    ui.succeed('Selesai!')
    if (jsonMode) {
      printJson({
        projectId: result.project.id,
        title: result.project.title,
        status: result.project.status,
        step: result.project.step,
        videoPath: result.videoPath ?? null,
        srtPath: result.srtPath ?? null
      })
    } else {
      console.log('\n' + pc.bold(pc.cyan('✓ ID Proyek:')) + ' ' + result.project.id)
      if (result.videoPath) console.log(pc.bold(pc.green('✓ Video siap:')) + ' ' + result.videoPath)
      if (result.srtPath) console.log(pc.bold(pc.blue('✓ Subtitle:')) + ' ' + result.srtPath)
    }
  } catch (err) {
    ui?.fail('Gagal: ' + (err as Error).message)
    exitWithError(err, jsonMode)
  } finally {
    activeUi = null
  }
})

// ---------- Command: config ----------
const configCmd = program.command('config').description('Kelola kunci API dan pengaturan aplikasi')

configCmd
  .command('list')
  .description('Tampilkan status kunci API dan pengaturan aktif')
  .option('--json', 'Cetak dalam format JSON', false)
  .action((opts) => {
    const statuses = keyStatuses().map((s) => ({
      ...s,
      source: secretSource(s.provider)
    }))
    const settings = getSettings()
    if (opts.json) {
      printJson({ keys: statuses, settings })
      return
    }
    console.log(pc.bold('\nStatus Kunci API:\n'))
    for (const s of statuses) {
      const name = PROVIDER_NAMES[s.provider] || s.provider
      const envVars = (PROVIDER_ENV_VARS[s.provider] ?? []).join(', ')
      const statusIcon = s.configured ? pc.green('✓ Dikonfigurasi') : pc.red('✗ Belum ada')
      const sourceBadge = s.source ? pc.gray(`[${s.source}]`) : ''
      const preview = s.preview ? pc.gray(`(${s.preview})`) : ''
      console.log(`  ${pc.bold(name.padEnd(18))} ${statusIcon} ${sourceBadge} ${preview}`.trimEnd())
      if (!s.configured) {
        console.log(pc.gray(`    Variabel env: ${envVars}`))
      }
    }
    console.log(pc.bold('\nPengaturan Aktif:\n'))
    console.log(`  LLM Provider    : ${pc.cyan(settings.llmProvider)} (model: ${settings.llmModels[settings.llmProvider] || '-'})`)
    if (settings.customBaseUrl) console.log(`  Custom Base URL : ${settings.customBaseUrl}`)
    console.log(`  TTS Default     : ${settings.defaultTtsProvider} (Gemini: ${settings.geminiTtsModel}, ElevenLabs: ${settings.elevenModel})`)
    console.log(`  Bahasa Default  : ${settings.defaultLanguage}`)
    console.log(`  Model Gambar    : ${settings.imageModel}`)
    console.log(`  Model Video     : ${settings.videoModel}`)
    console.log(`  Whisper Auto    : ${settings.whisperAuto ? 'aktif' : 'nonaktif'}`)
    console.log(`  Folder Ekspor   : ${settings.exportFolder ?? '(direktori kerja saat ini)'}\n`)
  })

configCmd
  .command('set-key <provider> [key]')
  .description('Simpan kunci API untuk provider tertentu (higgsfield, gemini, elevenlabs, openrouter, groq, custom)')
  .option('--test', 'Uji kunci segera setelah disimpan', false)
  .action(async (rawProvider, rawKey, opts) => {
    try {
      const provider = parseProvider(String(rawProvider))
      const key = rawKey !== undefined ? String(rawKey) : await readPipedOrPromptKey(provider)
      setSecret(provider, key)
      console.log(pc.green(`✓ Kunci untuk ${PROVIDER_NAMES[provider]} berhasil disimpan di database lokal.`))
      if (opts.test) {
        const res = await testProviderKey(provider)
        if (res.ok) console.log(pc.green(`✓ Tes kunci berhasil: ${res.message}`))
        else {
          console.error(pc.red(`✗ Tes kunci gagal: ${res.message}`))
          closeDb()
          process.exit(1)
        }
      }
    } catch (err) {
      exitWithError(err)
    }
  })

configCmd
  .command('clear-key <provider>')
  .description('Hapus kunci API untuk provider tertentu')
  .action((rawProvider) => {
    try {
      const provider = parseProvider(String(rawProvider))
      clearSecret(provider)
      console.log(pc.yellow(`✓ Kunci untuk ${PROVIDER_NAMES[provider]} dihapus dari database lokal.`))
    } catch (err) {
      exitWithError(err)
    }
  })

configCmd
  .command('test [provider]')
  .description('Uji konektivitas kunci API untuk satu atau semua provider yang terkonfigurasi')
  .option('--json', 'Cetak hasil dalam format JSON', false)
  .action(async (rawProvider, opts) => {
    const jsonMode = Boolean(opts.json)
    try {
      if (rawProvider) {
        const provider = parseProvider(String(rawProvider))
        const res = await testProviderKey(provider)
        if (jsonMode) printJson({ provider, ...res })
        else if (res.ok) console.log(pc.green(`✓ ${PROVIDER_NAMES[provider]}: ${res.message}`))
        else console.error(pc.red(`✗ ${PROVIDER_NAMES[provider]}: ${res.message}`))
        if (!res.ok) {
          closeDb()
          process.exit(1)
        }
        return
      }

      const targets = keyStatuses().filter((s) => s.configured)
      if (targets.length === 0) {
        throw new ValidationError('Belum ada kunci API yang terkonfigurasi untuk diuji.')
      }
      const results: { provider: ApiProvider; ok: boolean; message: string }[] = []
      let allOk = true
      for (const t of targets) {
        const res = await testProviderKey(t.provider)
        results.push({ provider: t.provider, ...res })
        if (!res.ok) allOk = false
        if (!jsonMode) {
          const line = `${PROVIDER_NAMES[t.provider]}: ${res.message}`
          console.log(res.ok ? pc.green('✓ ' + line) : pc.red('✗ ' + line))
        }
      }
      if (jsonMode) printJson(results)
      if (!allOk) {
        closeDb()
        process.exit(1)
      }
    } catch (err) {
      exitWithError(err, jsonMode)
    }
  })

configCmd
  .command('get [key]')
  .description('Lihat seluruh pengaturan atau satu kunci pengaturan tertentu')
  .option('--json', 'Cetak dalam format JSON', false)
  .action((rawKey, opts) => {
    const jsonMode = Boolean(opts.json)
    try {
      const settings = getSettings()
      if (!rawKey) {
        if (jsonMode) printJson(settings)
        else console.log(JSON.stringify(settings, null, 2))
        return
      }
      const key = String(rawKey)
      let val: unknown
      if (key === 'llmModel') val = settings.llmModels[settings.llmProvider]
      else if (key.startsWith('llmModels.')) {
        const pName = parseLlmProvider(key.slice('llmModels.'.length))
        val = settings.llmModels[pName]
      } else if (key in settings) {
        val = (settings as unknown as Record<string, unknown>)[key]
      } else {
        throw new ValidationError(`Kunci pengaturan "${key}" tidak dikenal.`)
      }
      if (jsonMode) printJson({ key, value: val })
      else console.log(typeof val === 'object' ? JSON.stringify(val, null, 2) : String(val ?? ''))
    } catch (err) {
      exitWithError(err, jsonMode)
    }
  })

configCmd
  .command('set <key> <value>')
  .description('Ubah pengaturan aplikasi (llmProvider, llmModel, llmModels.<p>, imageModel, videoModel, defaultLanguage, defaultTtsProvider, customBaseUrl, geminiTtsModel, elevenModel, exportFolder, whisperAuto)')
  .action((rawKey, rawValue) => {
    try {
      const key = String(rawKey).trim()
      const value = String(rawValue)
      const current = getSettings()
      const patch: Partial<AppSettings> = {}

      if (key === 'llmProvider') {
        patch.llmProvider = parseLlmProvider(value)
      } else if (key === 'llmModel') {
        const model = value.trim()
        if (!model) throw new ValidationError('Nama model LLM tidak boleh kosong.')
        patch.llmModels = { ...current.llmModels, [current.llmProvider]: model }
      } else if (key.startsWith('llmModels.')) {
        const pName = parseLlmProvider(key.slice('llmModels.'.length))
        patch.llmModels = { ...current.llmModels, [pName]: value.trim() }
      } else if (key === 'customBaseUrl') {
        patch.customBaseUrl = value === 'null' || value === '""' ? '' : value.trim()
      } else if (key === 'geminiTtsModel') {
        if (!value.trim()) throw new ValidationError('Model Gemini TTS tidak boleh kosong.')
        patch.geminiTtsModel = value.trim()
      } else if (key === 'elevenModel') {
        if (!value.trim()) throw new ValidationError('Model ElevenLabs tidak boleh kosong.')
        patch.elevenModel = value.trim()
      } else if (key === 'imageModel') {
        patch.imageModel = parseImageModelId(value)
      } else if (key === 'videoModel') {
        patch.videoModel = parseVideoModelId(value)
      } else if (key === 'defaultTtsProvider') {
        patch.defaultTtsProvider = parseTtsProvider(value)
      } else if (key === 'defaultLanguage') {
        patch.defaultLanguage = parseLanguage(value)
      } else if (key === 'exportFolder') {
        patch.exportFolder = value === 'null' || value === '""' || value === '' ? null : value.trim()
      } else if (key === 'whisperAuto') {
        const norm = value.trim().toLowerCase()
        if (norm === 'true' || norm === '1') patch.whisperAuto = true
        else if (norm === 'false' || norm === '0') patch.whisperAuto = false
        else throw new ValidationError('Nilai whisperAuto harus true atau false.')
      } else {
        throw new ValidationError(`Kunci pengaturan "${key}" tidak dikenal.`)
      }

      const updated = setSettings(patch)
      const shown = key === 'llmModel' ? updated.llmModels[updated.llmProvider] : key.startsWith('llmModels.') ? value.trim() : (updated as unknown as Record<string, unknown>)[key]
      console.log(pc.green(`✓ Pengaturan ${key} diperbarui menjadi: ${String(shown ?? '(kosong)')}`))
    } catch (err) {
      exitWithError(err)
    }
  })

// ---------- Command: whisper ----------
const whisperCmd = program.command('whisper').description('Kelola model Whisper lokal untuk caption presisi')

whisperCmd
  .command('status')
  .description('Cek status kesiapan biner dan model Whisper')
  .option('--json', 'Cetak dalam format JSON', false)
  .action((opts) => {
    const s = whisperStatus()
    const bin = cliPath()
    const binOk = whisperBinaryReady()
    const ready = whisperReady()
    if (opts.json) {
      printJson({ binaryPath: bin, binaryReady: binOk, modelPath: modelPath(), ready, ...s })
      return
    }
    console.log(pc.bold('\nStatus Whisper Lokal:\n'))
    console.log(`  Binary CLI : ${bin} (${binOk ? pc.green('Siap') : pc.yellow('Tidak ditemukan')})`)
    console.log(`  Model File : ${modelPath()}`)
    console.log(`  Status     : ${s.state === 'ready' ? pc.green('Model tersedia') : pc.yellow(s.state)}`)
    console.log(`  Ukuran     : ${(s.received / 1024 / 1024).toFixed(1)} MB / ${(s.total / 1024 / 1024).toFixed(1)} MB`)
    if (ready) {
      console.log(pc.green('\n✓ Whisper siap digunakan untuk caption akurat.\n'))
    } else {
      if (s.state !== 'ready') {
        console.log(pc.yellow('\n• Jalankan "bang-story whisper download" untuk mengunduh model Whisper Small (~488 MB).'))
      }
      if (!binOk) {
        const hint =
          process.platform === 'darwin'
            ? 'brew install whisper-cpp'
            : process.platform === 'win32'
              ? 'Pastikan resources/whisper/whisper-cli.exe tersedia atau atur WHISPER_PATH'
              : 'Pasang whisper-cli di PATH atau atur env WHISPER_PATH=/path/to/whisper-cli'
        console.log(pc.yellow(`• Biner whisper-cli belum siap (${hint}).`))
      }
      console.log()
    }
  })

whisperCmd
  .command('download')
  .description('Unduh model Whisper Small (~488 MB) dari HuggingFace')
  .action(async () => {
    const spinner = ora('Mengunduh model Whisper Small...').start()
    try {
      await downloadModel((rec, tot) => {
        const pct = Math.round((rec / tot) * 100)
        spinner.text = `Mengunduh model Whisper Small: ${pct}% (${(rec / 1024 / 1024).toFixed(1)} MB / ${(tot / 1024 / 1024).toFixed(1)} MB)`
      })
      spinner.succeed(pc.green('Model Whisper Small berhasil diunduh dan diverifikasi!'))
    } catch (err) {
      spinner.fail(pc.red('Gagal mengunduh: ' + (err as Error).message))
      closeDb()
      process.exit(1)
    }
  })

whisperCmd
  .command('remove')
  .description('Hapus model Whisper dari disk')
  .action(() => {
    removeModel()
    console.log(pc.yellow('✓ Model Whisper dihapus dari disk.'))
  })

// ---------- Command: styles ----------
program
  .command('styles')
  .description('Tampilkan daftar 16 gaya visual yang tersedia')
  .option('--category <cat>', 'Filter kategori: 2d, 3d, realistis')
  .option('--json', 'Cetak dalam format JSON', false)
  .action((opts) => {
    try {
      let styles = VISUAL_STYLES
      if (opts.category) {
        const cat = String(opts.category).toLowerCase()
        if (!['2d', '3d', 'realistis'].includes(cat)) {
          throw new ValidationError(
            `Kategori "${opts.category}" tidak dikenal. Pilihan: ${STYLE_CATEGORIES.filter((c) => c.id !== 'all')
              .map((c) => c.id)
              .join(', ')}.`
          )
        }
        styles = VISUAL_STYLES.filter((s) => s.category === cat)
      }
      if (opts.json) {
        printJson(styles)
        return
      }
      console.log(pc.bold('\nDaftar Gaya Visual Bang Story:\n'))
      for (const style of styles) {
        console.log(`  ${pc.bold(pc.cyan(style.id.padEnd(16)))} ${pc.white(style.name.padEnd(26))} [${style.category.toUpperCase()}]`)
        console.log(`    ${pc.gray(style.niche)}`)
      }
      console.log()
    } catch (err) {
      exitWithError(err, Boolean(opts.json))
    }
  })

// ---------- Command: captions ----------
program
  .command('captions')
  .description('Tampilkan daftar gaya, posisi, dan font caption yang didukung')
  .option('--json', 'Cetak dalam format JSON', false)
  .action((opts) => {
    if (opts.json) {
      printJson({ styles: CAPTION_STYLES, positions: CAPTION_POSITIONS, fonts: CAPTION_FONTS })
      return
    }
    console.log(pc.bold('\n1. Gaya Caption (--caption-style):'))
    for (const s of CAPTION_STYLES) {
      console.log(`  - ${pc.cyan(s.id.padEnd(12))} ${s.name}`)
    }
    console.log(`  - ${pc.cyan('none'.padEnd(12))} Tanpa caption`)

    console.log(pc.bold('\n2. Posisi Caption (--caption-pos):'))
    for (const pos of CAPTION_POSITIONS) {
      console.log(`  - ${pc.cyan(pos.id.padEnd(12))} ${pos.label}`)
    }

    console.log(pc.bold('\n3. Font Caption (--caption-font):'))
    for (const f of CAPTION_FONTS) {
      console.log(`  - ${pc.cyan(f.id.padEnd(14))} ${f.name.padEnd(20)} [${f.group}]`)
    }
    console.log()
  })

// ---------- Command: models ----------
program
  .command('models')
  .description('Tampilkan model AI yang didukung (LLM, Higgsfield Gambar/Video, Suara Gemini)')
  .option('--all', 'Tampilkan semua model tanpa dipotong', false)
  .option('--kind <kind>', 'Filter jenis katalog: llm, image, video, tts')
  .option('--live <source>', 'Ambil daftar model langsung dari API: gemini, openrouter, groq, custom, gemini-tts, elevenlabs')
  .option('--refresh', 'Paksa muat ulang cache saat memakai --live', false)
  .option('--json', 'Cetak dalam format JSON', false)
  .action(async (opts) => {
    const jsonMode = Boolean(opts.json)
    try {
      if (opts.live) {
        const source = parseModelSource(String(opts.live))
        const list = await listModels(source, Boolean(opts.refresh))
        if (jsonMode) {
          printJson(list)
          return
        }
        console.log(pc.bold(`\nModel Live dari ${source} (${list.models.length} model):\n`))
        const shown = opts.all ? list.models : list.models.slice(0, 25)
        for (const m of shown) {
          const tags = m.tags.length ? pc.gray(` [${m.tags.join(', ')}]`) : ''
          console.log(`  - ${pc.cyan(m.id.padEnd(36))} ${m.name}${tags}`)
        }
        if (!opts.all && list.models.length > shown.length) {
          console.log(pc.gray(`    ...dan ${list.models.length - shown.length} model lainnya (pakai --all untuk melihat semua)`))
        }
        console.log()
        return
      }

      const kind = opts.kind ? String(opts.kind).toLowerCase() : null
      if (kind && !['llm', 'image', 'video', 'tts'].includes(kind)) {
        throw new ValidationError(`Jenis --kind "${opts.kind}" tidak dikenal. Pilihan: llm, image, video, tts.`)
      }

      if (jsonMode) {
        printJson({
          ...(kind && kind !== 'llm' ? {} : { llmProviders: LLM_PROVIDERS }),
          ...(kind && kind !== 'image' ? {} : { imageModels: HF_IMAGE_MODELS }),
          ...(kind && kind !== 'video' ? {} : { videoModels: HF_VIDEO_MODELS }),
          ...(kind && kind !== 'tts' ? {} : { geminiVoices: GEMINI_LIBRARY_VOICES })
        })
        return
      }

      if (!kind || kind === 'llm') {
        console.log(pc.bold('\n1. Provider LLM (Penyusun Naskah):'))
        for (const lp of LLM_PROVIDERS) {
          console.log(`  - ${pc.cyan(lp.id.padEnd(14))} ${lp.name}: ${pc.gray(lp.note)}`)
        }
      }

      if (!kind || kind === 'image') {
        console.log(pc.bold('\n2. Model Gambar Higgsfield:'))
        const slice = opts.all ? HF_IMAGE_MODELS : HF_IMAGE_MODELS.slice(0, 5)
        for (const m of slice) {
          const rec = m.id === DEFAULT_IMAGE_MODEL ? pc.green(' [Default]') : ''
          console.log(`  - ${pc.cyan(m.id.padEnd(38))} ${m.name}${rec}`)
        }
        if (!opts.all && HF_IMAGE_MODELS.length > slice.length) {
          console.log(pc.gray(`    ...dan ${HF_IMAGE_MODELS.length - slice.length} model lainnya (pakai --all untuk semua)`))
        }
      }

      if (!kind || kind === 'video') {
        console.log(pc.bold('\n3. Model Video Higgsfield:'))
        const slice = opts.all ? HF_VIDEO_MODELS : HF_VIDEO_MODELS.slice(0, 5)
        for (const m of slice) {
          const rec = m.id === DEFAULT_VIDEO_MODEL ? pc.green(' [Default]') : ''
          console.log(`  - ${pc.cyan(m.id.padEnd(38))} ${m.name}${rec}`)
        }
        if (!opts.all && HF_VIDEO_MODELS.length > slice.length) {
          console.log(pc.gray(`    ...dan ${HF_VIDEO_MODELS.length - slice.length} model lainnya (pakai --all untuk semua)`))
        }
      }

      if (!kind || kind === 'tts') {
        console.log(pc.bold('\n4. Contoh Suara Gemini TTS:'))
        const slice = opts.all ? GEMINI_LIBRARY_VOICES : GEMINI_LIBRARY_VOICES.slice(0, 6)
        for (const v of slice) {
          console.log(`  - ${pc.cyan(v.id.padEnd(16))} ${v.name} (${v.tone})`)
        }
        if (!opts.all && GEMINI_LIBRARY_VOICES.length > slice.length) {
          console.log(pc.gray(`    ...dan ${GEMINI_LIBRARY_VOICES.length - slice.length} suara lainnya (pakai "bang-story voices" untuk daftar penuh)`))
        }
      }
      console.log()
    } catch (err) {
      exitWithError(err, jsonMode)
    }
  })

// ---------- Command: voices ----------
program
  .command('voices [provider]')
  .description('Tampilkan daftar suara narator (gemini atau elevenlabs)')
  .option('--live', 'Ambil daftar suara langsung dari API Gemini', false)
  .option('--json', 'Cetak dalam format JSON', false)
  .action(async (rawProvider, opts) => {
    const jsonMode = Boolean(opts.json)
    try {
      const provider = rawProvider ? parseTtsProvider(String(rawProvider)) : 'gemini'
      if (provider === 'elevenlabs') {
        const voices = await elevenListVoices()
        if (jsonMode) {
          printJson(voices)
          return
        }
        console.log(pc.bold(`\nDaftar Suara ElevenLabs (${voices.length} suara):\n`))
        for (const v of voices) {
          console.log(`  - ${pc.cyan(v.id.padEnd(24))} ${pc.bold(v.name)} ${v.description ? pc.gray(`(${v.description})`) : ''}`)
        }
        console.log()
        return
      }

      if (opts.live) {
        const voices = await geminiListVoices()
        if (jsonMode) {
          printJson(voices)
          return
        }
        console.log(pc.bold(`\nDaftar Suara Gemini Live (${voices.length} suara):\n`))
        for (const v of voices) {
          console.log(`  - ${pc.cyan(v.id.padEnd(20))} ${v.name} ${v.description ? pc.gray(`(${v.description})`) : ''}`)
        }
        console.log()
        return
      }

      const staticVoices = [
        ...GEMINI_LIBRARY_VOICES.map((v) => ({ id: v.id, name: v.name, description: v.tone, group: 'library' })),
        ...GEMINI_VOICES.map((v) => ({ id: v.id, name: v.id, description: v.tone, group: 'classic' }))
      ]
      if (jsonMode) {
        printJson(staticVoices)
        return
      }
      console.log(pc.bold('\nSuara Gemini Library (3.8):'))
      for (const v of GEMINI_LIBRARY_VOICES) {
        console.log(`  - ${pc.cyan(v.id.padEnd(16))} ${v.name.padEnd(10)} ${pc.gray(v.tone)}`)
      }
      console.log(pc.bold('\nSuara Gemini Klasik:'))
      for (const v of GEMINI_VOICES) {
        console.log(`  - ${pc.cyan(v.id.padEnd(16))} ${pc.gray(v.tone)}`)
      }
      console.log()
    } catch (err) {
      exitWithError(err, jsonMode)
    }
  })

// ---------- Command: estimate ----------
program
  .command('estimate')
  .description('Estimasi kredit Higgsfield untuk 1 gambar atau 1 video')
  .requiredOption('--kind <kind>', 'Jenis aset: image atau video')
  .option('--model <id>', 'ID model Higgsfield (default dari pengaturan)')
  .option('--aspect <ratio>', 'Aspek rasio: 16:9 atau 9:16', '16:9')
  .option('--seconds <n>', 'Durasi video dalam detik (untuk --kind video)', '5')
  .option('--res <res>', 'Resolusi model (misal 720p, 1080p)')
  .option('--json', 'Cetak dalam format JSON', false)
  .action(async (opts) => {
    const jsonMode = Boolean(opts.json)
    try {
      const kind = parseEstimateKind(String(opts.kind))
      const aspect = parseAspect(String(opts.aspect))
      const settings = getSettings()
      const modelId = opts.model
        ? kind === 'image'
          ? parseImageModelId(String(opts.model))
          : parseVideoModelId(String(opts.model))
        : kind === 'image'
          ? settings.imageModel
          : settings.videoModel
      const seconds = Number(opts.seconds ?? '5')
      if (!Number.isFinite(seconds) || seconds <= 0) {
        throw new ValidationError(`Durasi --seconds "${opts.seconds}" tidak valid.`)
      }
      const est = await estimateCredits(kind, modelId, aspect, seconds, opts.res ? String(opts.res) : null)
      if (!est) {
        throw new Error('Gagal mendapatkan estimasi kredit (pastikan kunci Higgsfield sudah diatur dan valid).')
      }
      if (jsonMode) {
        printJson({ kind, modelId, aspect, seconds, ...est })
        return
      }
      const usdText = est.usd != null ? ` ($${est.usd.toFixed(4)})` : ''
      console.log(pc.green(`\n✓ Estimasi ${kind} [${modelId}]: ${pc.bold(String(est.credits))} kredit${usdText}\n`))
    } catch (err) {
      exitWithError(err, jsonMode)
    }
  })

// ---------- Command: projects ----------
const projectsCmd = program.command('projects').description('Kelola proyek yang tersimpan')

projectsCmd
  .command('list')
  .description('Daftar semua proyek yang pernah dibuat')
  .option('--json', 'Cetak dalam format JSON', false)
  .action((opts) => {
    const list = listProjects()
    if (opts.json) {
      printJson(list)
      return
    }
    if (list.length === 0) {
      console.log(pc.yellow('\nBelum ada proyek. Jalankan "bang-story create" untuk membuat baru.\n'))
      return
    }
    console.log(pc.bold('\nDaftar Proyek:\n'))
    for (const proj of list) {
      const date = new Date(proj.updatedAt).toLocaleString('id-ID')
      console.log(`  ID     : ${pc.cyan(proj.id)}`)
      console.log(`  Judul  : ${pc.bold(proj.title || '(Tanpa judul)')}`)
      console.log(`  Info   : ${proj.status} | Langkah ${proj.step} | ${proj.clipCount} klip (${formatDuration(proj.totalMs)}) | Update: ${date}`)
      console.log()
    }
  })

projectsCmd
  .command('show <id>')
  .description('Tampilkan rincian naskah, karakter, dan status aset proyek')
  .option('--json', 'Cetak dalam format JSON', false)
  .action((id, opts) => {
    const jsonMode = Boolean(opts.json)
    try {
      const bundle = getBundle(String(id))
      if (jsonMode) {
        printJson(bundle)
        return
      }
      const totalMs = bundle.clips.reduce((acc, c) => acc + c.durationMs, 0)
      console.log(pc.bold(`\nProyek: ${bundle.project.title || '(Tanpa judul)'} [${bundle.project.id}]\n`))
      console.log(`Sinopsis : ${bundle.project.synopsis}`)
      console.log(
        `Info     : ${bundle.project.status} | Rasio: ${bundle.project.aspectRatio} | Gaya: ${bundle.project.styleId} | Bahasa: ${bundle.project.language}`
      )
      console.log(`Durasi   : Target ${bundle.project.durationSec}d | Aktual ${formatDuration(totalMs)} | TTS: ${bundle.project.ttsProvider} (${bundle.project.ttsVoice || '-'})`)

      if (bundle.characters.length > 0) {
        console.log(pc.bold('\nKarakter:'))
        for (const c of bundle.characters) {
          const sheet = c.sheetAssetId ? pc.green('[sheet ✓]') : pc.yellow('[sheet -]')
          console.log(`  - ${pc.bold(c.name)} ${sheet}: ${pc.gray(c.description)}`)
        }
      }

      console.log(pc.bold('\nAdegan:'))
      for (const [i, clip] of bundle.clips.entries()) {
        const flags = [
          clip.imageAssetId ? pc.green('img✓') : pc.gray('img-'),
          clip.videoAssetId ? pc.green('vid✓') : pc.gray('vid-'),
          clip.audioAssetId ? pc.green('aud✓') : pc.gray('aud-')
        ].join(' ')
        console.log(`  [Adegan ${i + 1}] ${pc.bold(clip.title)} (${(clip.durationMs / 1000).toFixed(1)}d) [${flags}]`)
        console.log(`  Narasi : "${clip.narration}"`)
        console.log(`  Visual : ${clip.visualPrompt || clip.story || '-'}`)
        console.log()
      }
    } catch (err) {
      exitWithError(err, jsonMode)
    }
  })

const resumeCmd = projectsCmd
  .command('resume <id>')
  .description('Lanjutkan proyek yang belum selesai dari tahap terakhir tanpa mengulang aset yang sudah ada')
  .option('--video', 'Generate video AI Higgsfield untuk klip yang belum punya video', false)
  .option('--llm <provider>', 'Override provider LLM untuk tahap yang belum selesai')
  .option('--llm-model <model>', 'Override nama model LLM')
  .option('--no-whisper', 'Lewati sinkronisasi caption Whisper')
  .option('--stop-after <stage>', 'Hentikan setelah tahap: script, visuals, media, export', 'export')

addExportOptions(resumeCmd).action(async (id, opts) => {
  const jsonMode = Boolean(opts.json)
  let ui: ProgressUI | null = null
  try {
    const llmProvider = opts.llm ? parseLlmProvider(String(opts.llm)) : undefined
    const stopAfter = parseStopAfter(String(opts.stopAfter ?? 'export'))
    const exportOpts = parseSharedExportOpts(opts)
    const syncCaptions = opts.captions !== false && opts.whisper !== false

    ui = createProgressUI(`Melanjutkan proyek ${id}...`, jsonMode)
    activeUi = ui

    const result = await withAbort((signal) =>
      runStoryPipeline({
        projectId: String(id),
        llmProvider,
        llmModel: opts.llmModel ? String(opts.llmModel) : undefined,
        generateVideo: Boolean(opts.video),
        syncCaptions,
        stopAfter,
        ...exportOpts,
        signal,
        onStep: ui?.onStep,
        onProgress: ui?.onProgress
      })
    )

    ui.succeed('Proyek selesai dilanjutkan!')
    if (jsonMode) {
      printJson({
        projectId: result.project.id,
        title: result.project.title,
        status: result.project.status,
        step: result.project.step,
        videoPath: result.videoPath ?? null,
        srtPath: result.srtPath ?? null
      })
    } else {
      if (result.videoPath) console.log('\n' + pc.bold(pc.green('✓ Video siap:')) + ' ' + result.videoPath)
      if (result.srtPath) console.log(pc.bold(pc.blue('✓ Subtitle:')) + ' ' + result.srtPath)
    }
  } catch (err) {
    ui?.fail('Gagal melanjutkan proyek: ' + (err as Error).message)
    exitWithError(err, jsonMode)
  } finally {
    activeUi = null
  }
})

const exportCmd = projectsCmd
  .command('export <id>')
  .description('Ekspor ulang proyek yang sudah ada (bisa ubah resolusi, caption, musik, atau watermark)')

addExportOptions(exportCmd).action(async (id, opts) => {
  const jsonMode = Boolean(opts.json)
  let ui: ProgressUI | null = null
  try {
    const exportOpts = parseSharedExportOpts(opts)
    ui = createProgressUI(`Mengekspor proyek ${id}...`, jsonMode)
    activeUi = ui

    const result = await withAbort((signal) =>
      exportProject(String(id), {
        ...exportOpts,
        signal,
        onProgress: ui?.onExportProgress
      })
    )

    ui.succeed('Ekspor selesai!')
    if (jsonMode) {
      printJson({
        projectId: result.project.id,
        title: result.project.title,
        status: result.project.status,
        step: result.project.step,
        videoPath: result.videoPath,
        srtPath: result.srtPath ?? null
      })
    } else {
      console.log('\n' + pc.bold(pc.green('✓ Video siap:')) + ' ' + result.videoPath)
      if (result.srtPath) console.log(pc.bold(pc.blue('✓ Subtitle:')) + ' ' + result.srtPath)
    }
  } catch (err) {
    ui?.fail('Gagal mengekspor: ' + (err as Error).message)
    exitWithError(err, jsonMode)
  } finally {
    activeUi = null
  }
})

projectsCmd
  .command('music-prompt <id>')
  .description('Buat prompt musik latar (untuk Suno / Udio) yang sesuai dengan cerita proyek')
  .option('--llm <provider>', 'Override provider LLM')
  .option('--llm-model <model>', 'Override nama model LLM')
  .option('--json', 'Cetak dalam format JSON', false)
  .action(async (id, opts) => {
    const jsonMode = Boolean(opts.json)
    let ui: ProgressUI | null = null
    try {
      const llm =
        opts.llm || opts.llmModel
          ? {
              provider: opts.llm ? parseLlmProvider(String(opts.llm)) : undefined,
              model: opts.llmModel ? String(opts.llmModel) : undefined
            }
          : undefined
      ui = createProgressUI('Menyusun prompt musik latar...', jsonMode)
      activeUi = ui
      const musicPrompt = await withAbort((signal) => generateMusicPrompt(String(id), llm, signal))
      updateProject(String(id), { editor: { musicPrompt } })
      ui.succeed('Prompt musik selesai dibuat!')
      if (jsonMode) {
        printJson(musicPrompt)
      } else {
        console.log(`\n  Judul       : ${pc.bold(musicPrompt.title)} (${musicPrompt.durationSec}d)`)
        console.log(`  Suno Style  : ${pc.cyan(musicPrompt.style)}`)
        console.log(`  Exclude     : ${musicPrompt.exclude}`)
        console.log(`  Deskripsi   : ${musicPrompt.description}`)
        console.log(`  Alasan      : ${pc.gray(musicPrompt.reason)}\n`)
      }
    } catch (err) {
      ui?.fail('Gagal membuat prompt musik: ' + (err as Error).message)
      exitWithError(err, jsonMode)
    } finally {
      activeUi = null
    }
  })

projectsCmd
  .command('duplicate <id>')
  .description('Gandakan proyek beserta aset dan pengaturannya')
  .option('--json', 'Cetak dalam format JSON', false)
  .action((id, opts) => {
    const jsonMode = Boolean(opts.json)
    try {
      const copy = duplicateProject(String(id))
      if (jsonMode) {
        printJson(copy)
      } else {
        console.log(pc.green(`✓ Proyek digandakan: ${pc.bold(copy.title)} [${copy.id}]`))
      }
    } catch (err) {
      exitWithError(err, jsonMode)
    }
  })

projectsCmd
  .command('delete <id>')
  .description('Hapus proyek beserta seluruh file medianya dari disk')
  .option('-f, --force', 'Hapus langsung tanpa konfirmasi', false)
  .action(async (id, opts) => {
    try {
      const project = getProject(String(id))
      if (!opts.force) {
        if (!process.stdin.isTTY) {
          throw new ValidationError('Gunakan flag --force untuk menghapus proyek di mode non-interaktif.')
        }
        const ok = await p.confirm({
          message: `Hapus proyek "${project.title}" (${project.id}) beserta seluruh asetnya?`,
          initialValue: false
        })
        if (p.isCancel(ok) || !ok) {
          p.cancel('Penghapusan dibatalkan.')
          return
        }
      }
      removeProject(project.id)
      console.log(pc.yellow(`✓ Proyek "${project.title}" (${project.id}) telah dihapus.`))
    } catch (err) {
      exitWithError(err)
    }
  })

async function main(): Promise<void> {
  try {
    await program.parseAsync(process.argv)
  } finally {
    closeDb()
  }
}

void main()
