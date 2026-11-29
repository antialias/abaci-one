/**
 * Where the word is in a recorded clip (A36): the first and the last 10 ms
 * window louder than −40 dBFS (its RMS, on the loudest channel), with 20 ms
 * kept either side. A clip is 1.4 to 2.7 s with up to 1.9 s of silence
 * after the word; played untrimmed, the pace is uneven and `twenty … three`
 * has a hole in it. Pure: samples in, seconds out.
 */

export interface TrimOptions {
  /** A window is the word when its RMS is above this (dBFS) */
  thresholdDb?: number
  windowMs?: number
  /** Kept before the first loud window and after the last */
  padMs?: number
}

/** The word's span in the clip, seconds from its start */
export interface WordSpan {
  start: number
  end: number
}

export const TRIM_DEFAULTS = { thresholdDb: -40, windowMs: 10, padMs: 20 } as const

/**
 * The word's span, or null when no window is loud enough (a clip of
 * silence: nothing to say). `channels` are the clip's samples, one array a
 * channel, all of one length.
 */
export function wordSpanOf(
  channels: readonly Float32Array[],
  sampleRate: number,
  options: TrimOptions = {}
): WordSpan | null {
  const { thresholdDb, windowMs, padMs } = { ...TRIM_DEFAULTS, ...options }
  const length = channels[0]?.length ?? 0
  if (length === 0 || sampleRate <= 0) return null
  const window = Math.max(1, Math.round((windowMs / 1000) * sampleRate))
  const threshold = 10 ** (thresholdDb / 20)
  const windows = Math.ceil(length / window)

  const loud = (w: number): boolean => {
    const from = w * window
    const to = Math.min(length, from + window)
    for (const samples of channels) {
      let sum = 0
      for (let i = from; i < to; i++) sum += samples[i] * samples[i]
      if (Math.sqrt(sum / (to - from)) > threshold) return true
    }
    return false
  }

  let first = -1
  for (let w = 0; w < windows; w++) {
    if (loud(w)) {
      first = w
      break
    }
  }
  if (first < 0) return null
  let last = first
  for (let w = windows - 1; w > first; w--) {
    if (loud(w)) {
      last = w
      break
    }
  }

  const duration = length / sampleRate
  const pad = padMs / 1000
  return {
    start: Math.max(0, (first * window) / sampleRate - pad),
    end: Math.min(duration, Math.min(length, (last + 1) * window) / sampleRate + pad),
  }
}
