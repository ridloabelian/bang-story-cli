import { describe, expect, it } from 'vitest'
import {
  WHISPER_TIMING,
  captionAt,
  captionNeedsSync,
  chunkWords,
  displayWord,
  estimateWordTimings,
  layoutCaptionLines,
  replaceCaptionWords,
  resolveCaption,
  roundedRectPath,
  timelineChunks
} from '../src/shared/captions'
import {
  DEFAULT_IMAGE_MODEL,
  DEFAULT_VIDEO_MODEL,
  fitDuration,
  getImageModel,
  getVideoModel,
  imageBody,
  maxRefs,
  videoBody
} from '../src/shared/higgsfield'
import { cameraAt, cameraCss, cameraPerspective, transitionSecOf } from '../src/shared/motion'
import { anchorOffset, anchorPoint, contrastColor, overlayEnd, overlayVisible, textEffects } from '../src/shared/overlays'
import { estimateNarrationMs, needsVisual, visualSourceOf, wordCount } from '../src/shared/script'
import { spokenWords, stripVoiceTags, tagPauseSec, toElevenLabsText } from '../src/shared/speech'
import { clipCaptionWords, musicSpan, splitNarration, voiceSpan, wordGapNear } from '../src/shared/timeline'

describe('speech & script helpers', () => {
  it('strips vocal tags and counts spoken words accurately', () => {
    const line = 'Suatu malam <short pause> angin bertiup kencang <chuckles> di samudra.'
    expect(stripVoiceTags(line)).toBe('Suatu malam angin bertiup kencang di samudra.')
    expect(spokenWords(line)).toEqual(['Suatu', 'malam', 'angin', 'bertiup', 'kencang', 'di', 'samudra.'])
    expect(wordCount(line)).toBe(7)
    expect(tagPauseSec('A <short pause> B <long pause> C')).toBeCloseTo(1.4)
  })

  it('converts vocal tags appropriately for ElevenLabs v2 vs v3 models', () => {
    const line = 'Halo <short pause> dunia <sigh>'
    expect(toElevenLabsText(line, 'eleven_multilingual_v2')).toContain('<break time="0.4s" />')
    expect(toElevenLabsText(line, 'eleven_multilingual_v2')).not.toContain('<sigh>')
    expect(toElevenLabsText(line, 'eleven_v3')).toBe('Halo [short pause] dunia [sigh]')
  })

  it('estimates narration duration and visual dirtiness', () => {
    expect(estimateNarrationMs('Satu dua')).toBeGreaterThanOrEqual(3000)
    const clip = { story: 'Kapal berlayar', narration: 'Kapal berlayar.', visualPrompt: 'Setting: Ocean', visualSource: 'Kapal berlayar' }
    expect(visualSourceOf(clip)).toBe('Kapal berlayar')
    expect(needsVisual(clip)).toBe(false)
    expect(needsVisual({ ...clip, story: 'Kapal karam' })).toBe(true)
    expect(needsVisual({ ...clip, visualPrompt: '  ' })).toBe(true)
  })
})

describe('captions helpers', () => {
  it('estimates timings monotonically within duration', () => {
    const words = estimateWordTimings('Halo dunia, ini cerita singkat!', 3.0)
    expect(words).toHaveLength(5)
    expect(words[0].start).toBeGreaterThan(0)
    expect(words[words.length - 1].end).toBeLessThan(3.0)
    for (let i = 1; i < words.length; i++) {
      expect(words[i].start).toBeCloseTo(words[i - 1].end, 5)
    }
  })

  it('chunks words on sentence end or long pauses and maps onto timeline', () => {
    const words = [
      { text: 'Pertama.', start: 0.1, end: 0.5 },
      { text: 'Kedua', start: 0.6, end: 1.0 },
      { text: 'ketiga', start: 1.7, end: 2.1 }
    ]
    const chunks = chunkWords(words, 5, 30, 'a1', 0)
    expect(chunks).toHaveLength(3)
    const tl = timelineChunks([{ start: 2.0, words, key: 'a1', offset: 0 }])
    expect(tl[0].start).toBeCloseTo(2.1)
    expect(captionAt(tl, 2.2)?.word).toBe(0)
  })

  it('breaks lines balanced, resolves custom caption styles, and formats ASS rounded rect', () => {
    const lines = layoutCaptionLines(['satu', 'dua', 'tiga', 'empat'], (t) => t.length * 10, 140)
    expect(lines).toHaveLength(2)
    expect(roundedRectPath(0, 0, 100, 40, 8)).toContain('m 8 0')

    const resolved = resolveCaption({ captionStyle: 'tebal', captionFont: 'anton', captionBg: null })
    expect(resolved?.fontInfo.id).toBe('anton')
    expect(resolved?.outline).toBeGreaterThan(0)
    expect(displayWord('indonesia', resolved!)).toBe('INDONESIA')
    expect(resolveCaption({ captionStyle: 'none' })).toBeNull()
  })

  it('detects sync needs and replaces caption words preserving time span', () => {
    expect(captionNeedsSync({ provider: 'gemini', meta: { estimatedTimings: true } })).toBe(true)
    expect(captionNeedsSync({ provider: 'gemini', meta: { estimatedTimings: false, timedBy: 'old' } })).toBe(true)
    expect(captionNeedsSync({ provider: 'gemini', meta: { estimatedTimings: false, timedBy: WHISPER_TIMING } })).toBe(false)
    expect(captionNeedsSync({ provider: 'elevenlabs', meta: { estimatedTimings: false } })).toBe(false)

    const updated = replaceCaptionWords(
      [
        { text: 'satu', start: 0, end: 0.5 },
        { text: 'dua', start: 0.5, end: 1.0 }
      ],
      0,
      2,
      'tiga empat lima'
    )
    expect(updated).toHaveLength(3)
    expect(updated[0].start).toBe(0)
    expect(updated[2].end).toBeCloseTo(1.0)
  })
})

describe('motion, timeline & overlays helpers', () => {
  it('computes camera motion CSS and FFmpeg perspective strings', () => {
    const frame = cameraAt('zoomin', 'sedang', 1, 2)
    expect(frame.zoom).toBeCloseTo(1.15)
    expect(cameraCss(frame)).toContain('scale(1.1500)')
    expect(cameraPerspective('static', 'halus', 60, 30)).toBeNull()
    expect(cameraPerspective('kenburns', 'kuat', 90, 30)).toContain('perspective=')
    expect(transitionSecOf({ transition: 'cut', transitionMs: 500 })).toBe(0)
    expect(transitionSecOf({ transition: 'fade', transitionMs: 1000 })).toBe(1)
  })

  it('handles voice trimming, narration splitting, and music span', () => {
    const clip = { durationMs: 4000, voiceInMs: 500, voiceOutMs: 3500, voiceStartMs: 1500 }
    expect(voiceSpan(clip, 5000)).toEqual({ startMs: 1500, inMs: 500, lengthMs: 3000, playMs: 2500 })

    const words = [
      { text: 'a', start: 0.1, end: 0.4 },
      { text: 'b', start: 0.6, end: 1.0 },
      { text: 'c', start: 2.0, end: 2.5 },
      { text: 'd', start: 3.1, end: 3.4 }
    ]
    const shown = clipCaptionWords(clip, words, 5000)
    expect(shown.offset).toBe(1)
    expect(shown.words.map((w) => w.text)).toEqual(['b', 'c'])
    expect(shown.words[0].start).toBeCloseTo(1.6)

    expect(splitNarration('Satu <short pause> dua tiga', 1)).toEqual(['Satu', '<short pause> dua tiga'])
    expect(wordGapNear(words, 1.45, 0.4)).toBeCloseTo(1.5)
    expect(musicSpan({ musicStartMs: 1000, musicEndMs: null, musicInMs: 5000 }, 12)).toEqual({
      startSec: 1,
      endSec: 12,
      inSec: 5
    })
  })

  it('calculates overlay anchors, contrast ink, and visibility windows', () => {
    expect(anchorOffset(7)).toEqual({ ax: 0, ay: 0 })
    expect(anchorOffset(5)).toEqual({ ax: 0.5, ay: 0.5 })
    expect(anchorOffset(3)).toEqual({ ax: 1, ay: 1 })
    expect(anchorPoint(7, 16 / 9).x).toBeGreaterThan(0)
    expect(contrastColor('#FFFFFF')).toBe('#1F1D1A')
    expect(contrastColor('#101010')).toBe('#FFFFFF')
    expect(textEffects('box', 50).pad).toBe(14)

    const ov = { id: '1', kind: 'text' as const, text: 'Hi', anchor: 5 as const, x: 0.5, y: 0.5, size: 0.05, color: '#FFF', style: 'plain' as const, bold: true, start: 1, end: 4 }
    expect(overlayEnd(ov, 10)).toBe(4)
    expect(overlayVisible(ov, 2, 10)).toBe(true)
    expect(overlayVisible(ov, 4, 10)).toBe(false)
  })
})

describe('higgsfield catalog helpers', () => {
  it('resolves default models and builds valid image/video request bodies', () => {
    const imgModel = getImageModel(null)
    expect(imgModel.id).toBe(DEFAULT_IMAGE_MODEL)
    const imgReq = imageBody(imgModel, 'A dramatic ocean storm', '16:9', ['https://example.com/ref.png'])
    expect(imgReq.aspect_ratio).toBe('16:9')
    if (maxRefs(imgModel) > 0 && imgModel.input.field) {
      expect(imgReq[imgModel.input.field]).toEqual(['https://example.com/ref.png'])
    }

    const vidModel = getVideoModel(null)
    expect(vidModel.id).toBe(DEFAULT_VIDEO_MODEL)
    expect(fitDuration(vidModel, 4)).toBeTypeOf('number')
    const vidReq = videoBody(vidModel, 'Camera pans slowly', 'https://example.com/first.png', 5, '9:16', '720p')
    expect(String(vidReq.prompt)).toContain('Silent clip:')
    if (vidModel.input.field) {
      expect(vidReq[vidModel.input.field]).toBeDefined()
    }
  })
})
