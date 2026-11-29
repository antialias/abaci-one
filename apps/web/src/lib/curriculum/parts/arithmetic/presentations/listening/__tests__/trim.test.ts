/**
 * The word in a clip (A36, retuned in A37): the loud core, grown outward
 * through whatever still sounds above the clip's own floor, across short
 * dips, at most 300 ms each way; 10 ms kept either side.
 */
import { describe, expect, it } from 'vitest'
import { soundingOutside, wordSpanOf } from '../browser/trim'
import { clipSamples, RATE } from './fakeAudio'

const near = (a: number, b: number, eps = 0.011) => expect(Math.abs(a - b)).toBeLessThan(eps)

/** A made clip: pieces laid end to end, each `seconds` long at an RMS level (dBFS; null = digital silence) */
type Piece = { seconds: number; db: number | null; kind?: 'tone' | 'hiss' }

function made(pieces: Piece[], noiseDb: number | null = null): Float32Array {
  const total = pieces.reduce((s, p) => s + Math.round(p.seconds * RATE), 0)
  const out = new Float32Array(total)
  // A fixed pseudo-random hiss (uniform: RMS = amplitude / √3)
  let seed = 12345
  const random = () => {
    seed = (seed * 1103515245 + 12345) % 2 ** 31
    return (seed / 2 ** 31) * 2 - 1
  }
  let at = 0
  for (const p of pieces) {
    const n = Math.round(p.seconds * RATE)
    if (p.db !== null) {
      const rms = 10 ** (p.db / 20)
      for (let i = 0; i < n; i++) {
        out[at + i] =
          p.kind === 'hiss'
            ? rms * Math.sqrt(3) * random()
            : rms * Math.SQRT2 * Math.sin((2 * Math.PI * 220 * i) / RATE)
      }
    }
    at += n
  }
  if (noiseDb !== null) {
    const rms = 10 ** (noiseDb / 20)
    for (let i = 0; i < total; i++) out[i] += rms * Math.sqrt(3) * random()
  }
  return out
}

describe('wordSpanOf', () => {
  it('a quiet onset before a loud vowel is kept (the hiss of "four")', () => {
    // 0.4 s silence, 160 ms of −54 dB hiss, 0.4 s vowel, 0.6 s silence; the recording's noise at −64
    const clip = made(
      [
        { seconds: 0.4, db: null },
        { seconds: 0.16, db: -54, kind: 'hiss' },
        { seconds: 0.4, db: -15 },
        { seconds: 0.6, db: null },
      ],
      -64
    )
    const span = wordSpanOf([clip], RATE)!
    near(span.start, 0.4 - 0.01, 0.021)
    const outside = soundingOutside([clip], RATE, span)
    expect(outside.before).toBe(0)
    expect(outside.after).toBe(0)
  })

  it('the loud part is marked inside the span: the pace is counted from the vowel, not the hiss', () => {
    // 0.4 s silence, 160 ms of −54 dB hiss, 0.4 s vowel, 0.6 s silence
    const clip = made(
      [
        { seconds: 0.4, db: null },
        { seconds: 0.16, db: -54, kind: 'hiss' },
        { seconds: 0.4, db: -15 },
        { seconds: 0.6, db: null },
      ],
      -64
    )
    const span = wordSpanOf([clip], RATE)!
    near(span.coreStart, 0.56, 0.011)
    near(span.coreEnd, 0.96, 0.011)
    // The hiss is played, ahead of the loud part
    expect(span.coreStart - span.start).toBeGreaterThan(0.14)
    expect(span.start).toBeLessThanOrEqual(span.coreStart)
    expect(span.end).toBeGreaterThanOrEqual(span.coreEnd)
  })

  it('a quiet tail is kept (the "v" ending "five")', () => {
    const clip = made(
      [
        { seconds: 0.3, db: null },
        { seconds: 0.35, db: -16 },
        { seconds: 0.25, db: -50, kind: 'hiss' },
        { seconds: 0.8, db: null },
      ],
      -64
    )
    const span = wordSpanOf([clip], RATE)!
    near(span.end, 0.9 + 0.01, 0.021)
    expect(soundingOutside([clip], RATE, span).after).toBe(0)
  })

  it('true silence is dropped: the old cut was 20 ms beyond the vowel, the new one 10 ms beyond what sounds', () => {
    const span = wordSpanOf([clipSamples(0.3, 0.5, 1.9)], RATE)!
    near(span.start, 0.28)
    near(span.end, 0.82)
  })

  it('a short dip inside a word does not split it', () => {
    // hiss, a 30 ms gap, hiss, then the vowel: one word from the first hiss
    const clip = made(
      [
        { seconds: 0.5, db: null },
        { seconds: 0.08, db: -52, kind: 'hiss' },
        { seconds: 0.03, db: null },
        { seconds: 0.08, db: -52, kind: 'hiss' },
        { seconds: 0.3, db: -15 },
        { seconds: 0.5, db: null },
      ],
      -66
    )
    near(wordSpanOf([clip], RATE)!.start, 0.5 - 0.01, 0.021)
  })

  it('a long gap does: a breath 200 ms before the word is not the word', () => {
    const clip = made(
      [
        { seconds: 0.3, db: null },
        { seconds: 0.08, db: -50, kind: 'hiss' },
        { seconds: 0.2, db: null },
        { seconds: 0.3, db: -15 },
        { seconds: 0.5, db: null },
      ],
      -66
    )
    near(wordSpanOf([clip], RATE)!.start, 0.58 - 0.02, 0.021)
  })

  it('a noisy clip still trims: its floor rises above its noise', () => {
    // −50 dB hiss over the whole clip, as loud as a quiet onset in a clean one
    const clip = made(
      [
        { seconds: 0.6, db: null },
        { seconds: 0.4, db: -12 },
        { seconds: 0.8, db: null },
      ],
      -50
    )
    const span = wordSpanOf([clip], RATE)!
    near(span.start, 0.58, 0.021)
    near(span.end, 1.02, 0.021)
  })

  it('a clip whose silence never falls below the floor comes out as its word and at most 300 ms each side', () => {
    // A −50 dB hum around the word that the ends of the clip do not have
    const clip = made([
      { seconds: 0.3, db: null },
      { seconds: 0.7, db: -50, kind: 'hiss' },
      { seconds: 0.3, db: -12 },
      { seconds: 0.7, db: -50, kind: 'hiss' },
      { seconds: 0.3, db: null },
    ])
    const span = wordSpanOf([clip], RATE)!
    near(span.start, 1.0 - 0.3 - 0.01, 0.011)
    near(span.end, 1.3 + 0.3 + 0.01, 0.011)
    // What runs on past the bound is what the table reports
    expect(soundingOutside([clip], RATE, span).before).toBeGreaterThan(0.3)
  })

  it('all silence: no word', () => {
    expect(wordSpanOf([new Float32Array(RATE)], RATE)).toBeNull()
    expect(wordSpanOf([new Float32Array(0)], RATE)).toBeNull()
  })

  it('no silence: the whole clip, clamped to its ends', () => {
    const span = wordSpanOf([clipSamples(0, 1, 0)], RATE)!
    expect(span.start).toBe(0)
    expect(span.end).toBeCloseTo(1, 6)
  })

  it('the loudest channel decides', () => {
    const quiet = new Float32Array(2 * RATE)
    const span = wordSpanOf([quiet, clipSamples(0.5, 0.5, 1)], RATE)!
    near(span.start, 0.48)
  })
})
