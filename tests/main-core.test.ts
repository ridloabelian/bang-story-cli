import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { alignWords, splitHeard } from '../src/main/align'
import { chooseCuts, cutsFromWords } from '../src/main/cuts'
import { closeDb } from '../src/main/db'
import { fontsDir, packageRoot, resolveFfmpegPath } from '../src/main/paths'
import { resolveOutputTarget } from '../src/main/pipeline'
import { createProject, getBundle, listProjects, updateProject } from '../src/main/repo'
import { clearSecret, getSecret, keyStatuses, secretSource, setSecret } from '../src/main/secrets'
import { extractJson } from '../src/main/services/json'
import { getSettings, setSettings } from '../src/main/settings'

const PROVIDER_ENV_KEYS = [
  'HIGGSFIELD_API_KEY',
  'HF_API_KEY',
  'GEMINI_API_KEY',
  'GOOGLE_API_KEY',
  'ELEVENLABS_API_KEY',
  'ELEVEN_API_KEY',
  'OPENROUTER_API_KEY',
  'GROQ_API_KEY',
  'CUSTOM_API_KEY',
  'OPENAI_API_KEY'
] as const

describe('align, cuts & json extractor', () => {
  it('extracts JSON wrapped in think tags, markdown fences, or prose', () => {
    const raw = `<think>reasoning here</think>\nBerikut hasilnya:\n\`\`\`json\n{"title": "Kapal Hantu", "count": 3}\n\`\`\``
    expect(extractJson(raw)).toEqual({ title: 'Kapal Hantu', count: 3 })
  })

  it('aligns heard words to script text and interpolates missing words', () => {
    const heard = splitHeard([
      { text: 'Kapal berlayar', start: 0.2, end: 1.0 },
      { text: 'malam', start: 1.5, end: 1.9 }
    ])
    const aligned = alignWords(['Kapal', 'berlayar', 'di', 'malam'], heard, 2.2)
    expect(aligned).toHaveLength(4)
    expect(aligned[0].text).toBe('Kapal')
    expect(aligned[2].start).toBeGreaterThanOrEqual(aligned[1].end - 0.001)
    expect(aligned[2].end).toBeLessThanOrEqual(aligned[3].start + 0.001)
  })

  it('chooses ordered cuts inside silences from weights or word gaps', () => {
    const silences = [
      { start: 2.8, end: 3.4 },
      { start: 6.1, end: 6.7 }
    ]
    const cuts = chooseCuts(10, [10, 10, 10], silences)
    expect(cuts).toHaveLength(2)
    expect(cuts[0]).toBeCloseTo(3.1)
    expect(cuts[1]).toBeCloseTo(6.4)

    const gapCuts = cutsFromWords(
      [
        { end: 2.9, start: 3.3 },
        { end: 6.2, start: 6.5 }
      ],
      silences
    )
    expect(gapCuts[0]).toBeGreaterThanOrEqual(2.8)
    expect(gapCuts[0]).toBeLessThanOrEqual(3.4)
  })
})

describe('paths, fontsDir & resolveOutputTarget', () => {
  it('locates packageRoot, bundled fonts without polluting cwd, and working FFmpeg', () => {
    const root = packageRoot()
    expect(existsSync(join(root, 'package.json'))).toBe(true)

    const originalCwd = process.cwd()
    const cleanCwd = mkdtempSync(join(tmpdir(), 'bs-cwd-'))
    try {
      process.chdir(cleanCwd)
      const dir = fontsDir()
      expect(existsSync(join(dir, 'Poppins-Bold.ttf'))).toBe(true)
      expect(existsSync(join(cleanCwd, 'resources'))).toBe(false)
    } finally {
      process.chdir(originalCwd)
      rmSync(cleanCwd, { recursive: true, force: true })
    }

    expect(resolveFfmpegPath()).toBeTruthy()
  })

  it('preserves directory components in output path without flattening slashes', () => {
    const nested = resolveOutputTarget('out/sub/video.mp4', undefined, 'Judul')
    expect(nested.folder).toBe(resolve('out/sub'))
    expect(nested.fileName).toBe('video.mp4')

    const withFolder = resolveOutputTarget('clip.mp4', '/tmp/exports', 'Judul')
    expect(withFolder.folder).toBe(resolve('/tmp/exports'))
    expect(withFolder.fileName).toBe('clip.mp4')

    const noExt = resolveOutputTarget('hasil-ku', undefined, 'Judul')
    expect(noExt.fileName).toBe('hasil-ku.mp4')
  })
})

describe('repo, settings & secrets in isolated BANG_STORY_DATA_DIR', () => {
  let tempDataDir: string
  let prevDataDir: string | undefined
  const savedEnv: Record<string, string | undefined> = {}

  beforeEach(() => {
    closeDb()
    prevDataDir = process.env.BANG_STORY_DATA_DIR
    tempDataDir = mkdtempSync(join(tmpdir(), 'bs-data-'))
    process.env.BANG_STORY_DATA_DIR = tempDataDir
    for (const k of PROVIDER_ENV_KEYS) {
      savedEnv[k] = process.env[k]
      delete process.env[k]
    }
  })

  afterEach(() => {
    closeDb()
    if (prevDataDir === undefined) delete process.env.BANG_STORY_DATA_DIR
    else process.env.BANG_STORY_DATA_DIR = prevDataDir
    for (const k of PROVIDER_ENV_KEYS) {
      if (savedEnv[k] === undefined) delete process.env[k]
      else process.env[k] = savedEnv[k]
    }
    rmSync(tempDataDir, { recursive: true, force: true })
  })

  it('persists voice, model, and editor overrides on createProject and updateProject', () => {
    const proj = createProject({
      synopsis: 'Kisah Nusantara',
      durationSec: 30,
      language: 'id',
      aspectRatio: '9:16',
      styleId: 'anime',
      ttsProvider: 'elevenlabs',
      ttsVoice: 'voice-abc-123',
      imageModel: 'higgsfield-ai/soul/v2/standard',
      videoModel: 'kling-video/v3.0/pro/image-to-video',
      videoResolution: '720p',
      editor: { captionStyle: 'tebal', musicVolumeDb: -22 }
    })

    expect(proj.ttsProvider).toBe('elevenlabs')
    expect(proj.ttsVoice).toBe('voice-abc-123')
    expect(proj.imageModel).toBe('higgsfield-ai/soul/v2/standard')
    expect(proj.videoModel).toBe('kling-video/v3.0/pro/image-to-video')
    expect(proj.videoResolution).toBe('720p')
    expect(proj.editor.captionStyle).toBe('tebal')
    expect(proj.editor.musicVolumeDb).toBe(-22)

    const updated = updateProject(proj.id, {
      title: 'Nusantara Baru',
      editor: { captionPosition: 'tengah' }
    })
    expect(updated.title).toBe('Nusantara Baru')
    expect(updated.editor.captionStyle).toBe('tebal')
    expect(updated.editor.captionPosition).toBe('tengah')
    expect(listProjects()).toHaveLength(1)
    expect(getBundle(proj.id).project.id).toBe(proj.id)
  })

  it('stores settings and validates secrets with env precedence', () => {
    setSettings({ llmProvider: 'groq', llmModels: { gemini: 'gemini-3.8-flash', openrouter: '', groq: 'llama-3.3-70b-versatile', custom: '' }, whisperAuto: false })
    const s = getSettings()
    expect(s.llmProvider).toBe('groq')
    expect(s.llmModels.groq).toBe('llama-3.3-70b-versatile')
    expect(s.whisperAuto).toBe(false)

    expect(() => setSecret('invalid-provider' as never, 'abc')).toThrow()
    expect(() => setSecret('gemini', '   ')).toThrow()

    setSecret('gemini', 'db-gemini-secret-9999')
    expect(getSecret('gemini')).toBe('db-gemini-secret-9999')
    expect(secretSource('gemini')).toBe('db')

    process.env.GEMINI_API_KEY = 'env-gemini-secret-1111'
    expect(getSecret('gemini')).toBe('env-gemini-secret-1111')
    expect(secretSource('gemini')).toBe('env')
    expect(keyStatuses().find((k) => k.provider === 'gemini')?.configured).toBe(true)

    delete process.env.GEMINI_API_KEY
    clearSecret('gemini')
    expect(getSecret('gemini')).toBeNull()
    expect(secretSource('gemini')).toBeNull()
  })
})
