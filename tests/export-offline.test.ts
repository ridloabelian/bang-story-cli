import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { closeDb } from '../src/main/db'
import { assetAbsPath, resolveFfmpegPath } from '../src/main/paths'
import { exportProject } from '../src/main/pipeline'
import { clipsOf, createProject, insertAsset, patchClip, replaceStory, updateProject } from '../src/main/repo'
import { pcmToWav, probeDurationMs, probeSize } from '../src/main/services/audio'
import { estimateWordTimings } from '../src/shared/captions'

function makeSineWav(durationSec: number, freqHz: number): Buffer {
  const sampleRate = 24000
  const samples = Math.round(sampleRate * durationSec)
  const pcm = Buffer.alloc(samples * 2)
  for (let i = 0; i < samples; i++) {
    const val = Math.round(Math.sin((2 * Math.PI * freqHz * i) / sampleRate) * 8000)
    pcm.writeInt16LE(val, i * 2)
  }
  return pcmToWav(pcm, sampleRate, 1, 16)
}

function makePngWithFfmpeg(ffmpeg: string, outPath: string, filter: string): void {
  mkdirSync(dirname(outPath), { recursive: true })
  execFileSync(ffmpeg, ['-hide_banner', '-y', '-f', 'lavfi', '-i', filter, '-frames:v', '1', outPath], {
    stdio: 'ignore',
    windowsHide: true
  })
}

describe('offline FFmpeg export & CLI integration', () => {
  let tempDataDir: string
  let tempOutDir: string
  let tempCwd: string
  let prevDataDir: string | undefined
  let projectId: string

  beforeAll(() => {
    closeDb()
    prevDataDir = process.env.BANG_STORY_DATA_DIR
    tempDataDir = mkdtempSync(join(tmpdir(), 'bs-exp-data-'))
    tempOutDir = mkdtempSync(join(tmpdir(), 'bs-exp-out-'))
    tempCwd = mkdtempSync(join(tmpdir(), 'bs-exp-cwd-'))
    process.env.BANG_STORY_DATA_DIR = tempDataDir

    const ffmpeg = resolveFfmpegPath()
    const proj = createProject({
      synopsis: 'Uji ekspor offline',
      durationSec: 4,
      language: 'id',
      aspectRatio: '16:9',
      styleId: 'stickman',
      ttsProvider: 'gemini'
    })
    projectId = proj.id

    replaceStory(proj.id, 'Uji Ekspor Offline', [], [
      {
        title: 'Adegan Satu',
        story: 'Layar biru muncul.',
        visualPrompt: 'Blue test scene',
        narration: 'Ini adalah adegan pertama.',
        durationMs: 2000,
        characterNames: [],
        motionType: 'camera',
        cameraPreset: 'zoomin',
        motionStrength: 'sedang',
        videoPrompt: '',
        transition: 'fade'
      },
      {
        title: 'Adegan Dua',
        story: 'Layar hijau muncul.',
        visualPrompt: 'Green test scene',
        narration: 'Dan ini adegan kedua.',
        durationMs: 2000,
        characterNames: [],
        motionType: 'camera',
        cameraPreset: 'panleft',
        motionStrength: 'halus',
        videoPrompt: '',
        transition: 'cut'
      }
    ])

    const img1Rel = 'images/clip1.png'
    const img2Rel = 'images/clip2.png'
    makePngWithFfmpeg(ffmpeg, assetAbsPath(proj.id, img1Rel), 'color=c=navy:s=1280x720:d=1')
    makePngWithFfmpeg(ffmpeg, assetAbsPath(proj.id, img2Rel), 'color=c=forestgreen:s=1280x720:d=1')

    const aud1Rel = 'audio/clip1.wav'
    const aud2Rel = 'audio/clip2.wav'
    const musRel = 'music/bg.wav'
    mkdirSync(dirname(assetAbsPath(proj.id, aud1Rel)), { recursive: true })
    mkdirSync(dirname(assetAbsPath(proj.id, musRel)), { recursive: true })
    writeFileSync(assetAbsPath(proj.id, aud1Rel), makeSineWav(1.8, 440))
    writeFileSync(assetAbsPath(proj.id, aud2Rel), makeSineWav(1.8, 554))
    writeFileSync(assetAbsPath(proj.id, musRel), makeSineWav(5.0, 220))

    const musAsset = insertAsset({ projectId: proj.id, kind: 'music', provider: 'local', localPath: musRel, durationMs: 5000 })

    const bundle = clipsOf(proj.id)
    const [c1, c2] = bundle

    const img1 = insertAsset({ projectId: proj.id, clipId: c1.id, kind: 'image', localPath: img1Rel, width: 1280, height: 720 })
    const img2 = insertAsset({ projectId: proj.id, clipId: c2.id, kind: 'image', localPath: img2Rel, width: 1280, height: 720 })
    const aud1 = insertAsset({
      projectId: proj.id,
      clipId: c1.id,
      kind: 'audio',
      provider: 'gemini',
      localPath: aud1Rel,
      durationMs: 1800,
      meta: { words: estimateWordTimings('Ini adalah adegan pertama.', 1.8), estimatedTimings: false }
    })
    const aud2 = insertAsset({
      projectId: proj.id,
      clipId: c2.id,
      kind: 'audio',
      provider: 'gemini',
      localPath: aud2Rel,
      durationMs: 1800,
      meta: { words: estimateWordTimings('Dan ini adegan kedua.', 1.8), estimatedTimings: false }
    })

    patchClip(c1.id, { imageAssetId: img1.id, audioAssetId: aud1.id, durationMs: 2000 })
    patchClip(c2.id, { imageAssetId: img2.id, audioAssetId: aud2.id, durationMs: 2000 })

    updateProject(proj.id, {
      editor: {
        captionStyle: 'karaoke',
        captionPosition: 'bawah',
        captionSize: 'sedang',
        musicAssetId: musAsset.id,
        musicVolumeDb: -20,
        duckMusic: true,
        overlays: [
          {
            id: 'ov-text-1',
            kind: 'text',
            text: 'DEMO',
            anchor: 7,
            x: 0.04,
            y: 0.06,
            size: 0.05,
            color: '#FFFFFF',
            style: 'box',
            bold: true,
            start: 0,
            end: 3.5
          }
        ]
      }
    })
  })

  afterAll(() => {
    closeDb()
    if (prevDataDir === undefined) delete process.env.BANG_STORY_DATA_DIR
    else process.env.BANG_STORY_DATA_DIR = prevDataDir
    rmSync(tempDataDir, { recursive: true, force: true })
    rmSync(tempOutDir, { recursive: true, force: true })
    rmSync(tempCwd, { recursive: true, force: true })
  })

  it('exports MP4 with camera motion, xfade, burned ASS captions, overlay, music ducking, and SRT', async () => {
    const res = await exportProject(projectId, {
      outputFolder: tempOutDir,
      outputFileName: 'offline-test.mp4',
      resolution: 720,
      fps: 30,
      burnCaptions: true,
      writeSrt: true,
      normalizeAudio: true,
      duckMusic: true
    })

    expect(existsSync(res.videoPath)).toBe(true)
    expect(statSync(res.videoPath).size).toBeGreaterThan(10_000)

    expect(res.srtPath).toBeTruthy()
    expect(existsSync(res.srtPath!)).toBe(true)
    const srt = readFileSync(res.srtPath!, 'utf8')
    expect(srt).toContain('-->')
    expect(srt).toContain('adegan')

    const size = await probeSize(res.videoPath)
    expect(size).toEqual({ width: 1280, height: 720 })

    const durationMs = await probeDurationMs(res.videoPath)
    expect(Math.abs(durationMs - 4000)).toBeLessThanOrEqual(500)
  })

  it('re-exports via built CLI from a clean cwd with nested output and --json without creating resources/', async () => {
    const cliEntry = resolve(process.cwd(), 'dist/cli.js')
    expect(existsSync(cliEntry)).toBe(true)

    closeDb()
    const stdout = execFileSync(
      process.execPath,
      [
        cliEntry,
        'projects',
        'export',
        projectId,
        '--res',
        '720',
        '--no-captions',
        '--no-srt',
        '--output',
        'nested/no-cap.mp4',
        '--json'
      ],
      {
        cwd: tempCwd,
        env: { ...process.env, BANG_STORY_DATA_DIR: tempDataDir },
        encoding: 'utf8',
        windowsHide: true
      }
    )

    const parsed = JSON.parse(stdout) as { projectId: string; videoPath: string; srtPath: string | null }
    expect(parsed.projectId).toBe(projectId)
    expect(parsed.videoPath).toBe(join(tempCwd, 'nested', 'no-cap.mp4'))
    expect(parsed.srtPath).toBeNull()
    expect(existsSync(parsed.videoPath)).toBe(true)
    expect(existsSync(parsed.videoPath.replace(/\.mp4$/, '.srt'))).toBe(false)
    expect(existsSync(join(tempCwd, 'resources'))).toBe(false)

    const size = await probeSize(parsed.videoPath)
    expect(size).toEqual({ width: 1280, height: 720 })
  })
})

