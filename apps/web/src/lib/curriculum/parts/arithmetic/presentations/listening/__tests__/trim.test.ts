/**
 * The word in a clip (A36): the first and last 10 ms window above −40 dBFS,
 * 20 ms kept either side.
 */
import { describe, expect, it } from 'vitest'
import { wordSpanOf } from '../browser/trim'
import { clipSamples, RATE } from './fakeAudio'

const near = (a: number, b: number, eps = 0.011) => expect(Math.abs(a - b)).toBeLessThan(eps)

describe('wordSpanOf', () => {
  it('silence before and after: the word, 20 ms kept either side', () => {
    const span = wordSpanOf([clipSamples(0.3, 0.5, 1.9)], RATE)!
    near(span.start, 0.28)
    near(span.end, 0.82)
  })

  it('the padding is exactly 20 ms at window edges', () => {
    // 0.3 s and 0.5 s are whole windows of 80 samples at 8 kHz
    const span = wordSpanOf([clipSamples(0.3, 0.5, 1)], RATE)!
    expect(span.start).toBeCloseTo(0.28, 6)
    expect(span.end).toBeCloseTo(0.82, 6)
  })

  it('a click of noise below the threshold is silence', () => {
    const samples = clipSamples(0.3, 0.5, 1)
    // −46 dBFS RMS noise in the lead silence and a short −45 dB click after the word
    for (let i = 0; i < 0.25 * RATE; i++) samples[i] = 0.005 * (i % 2 ? 1 : -1)
    for (let i = 0; i < 40; i++) samples[Math.round(1.2 * RATE) + i] = 0.0056
    const span = wordSpanOf([samples], RATE)!
    near(span.start, 0.28)
    near(span.end, 0.82)
  })

  it('a click above it counts', () => {
    const samples = clipSamples(0.3, 0.5, 1)
    for (let i = 0; i < 80; i++) samples[Math.round(1.2 * RATE) + i] = 0.2
    near(wordSpanOf([samples], RATE)!.end, 1.23)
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
