/**
 * Where the word is in a recorded clip (A36, retuned in A37 on the
 * production clips). A clip is 0.6 to 2.7 s with up to 1.9 s of silence
 * around the word; played untrimmed, the pace is uneven and `twenty … three`
 * has a hole in it. But a word's quiet edges (the hiss of "four", "fourteen",
 * "forty", "thirty", the "v" ending "five") are 20 to 40 dB below its vowel
 * and barely above the recording's own noise, so a cut at the loud part says
 * "orty". So:
 *
 * 1. The core: the first to the last 10 ms window above −40 dBFS (RMS, on
 *    the loudest channel). No such window: no word.
 * 2. The clip's noise: the median level of its first and last 150 ms,
 *    leaving out digital silence and anything loud. The floor is 5 dB above
 *    it, kept between −60 and −46 dBFS: a clean clip's floor is −60, a
 *    noisy clip's floor rises with its noise, so its noise is never a word.
 * 3. From the core, the span grows outward through every window whose level
 *    (smoothed over 30 ms) is above the floor, across dips of up to 40 ms
 *    inside a word, and at most 300 ms each way: a clip whose silence never
 *    falls below the floor still comes out as its word, not the whole clip.
 * 4. 10 ms kept either side, in which the player fades in and out
 *    (`FADE_MS`), so a cut never clicks.
 *
 * The span is what is played. The core is kept beside it (`coreStart`,
 * `coreEnd`), because the pace between two numbers is counted from loud part
 * to loud part (`schedule.ts`): a word's quiet edges differ by up to 300 ms
 * from clip to clip, and a gap counted from them is neither even nor short.
 *
 * Pure: samples in, seconds out.
 */

export interface TrimOptions {
  /** A window louder than this (dBFS) is the word's core */
  coreDb?: number
  /** The floor is this far (dB) above the clip's noise… */
  marginDb?: number
  /** …and never below this (dBFS)… */
  minFloorDb?: number
  /** …nor above this (dBFS) */
  maxFloorDb?: number
  windowMs?: number
  /** Where the noise is measured: this much at each end of the clip */
  edgeMs?: number
  /** A dip below the floor this long or shorter does not end the word */
  bridgeMs?: number
  /** The span grows at most this far beyond the core, each way */
  maxGrowMs?: number
  /** Kept beyond the grown span, either side */
  padMs?: number
}

/** The word's span in the clip, seconds from its start */
export interface WordSpan {
  /** What is played: the word with its quiet edges and the padding */
  start: number
  end: number
  /** The loud part inside it (above `coreDb`): what the pace is counted from */
  coreStart: number
  coreEnd: number
}

export const TRIM_DEFAULTS = {
  coreDb: -40,
  marginDb: 5,
  minFloorDb: -60,
  maxFloorDb: -46,
  windowMs: 10,
  edgeMs: 150,
  bridgeMs: 40,
  maxGrowMs: 300,
  padMs: 10,
} as const

/** The player's fade in and out at each end of a span (inside its padding) */
export const FADE_MS = 10

/** Below this a window is digital silence, not the recording's noise */
const DIGITAL_SILENCE_DB = -120

const dbOf = (power: number) => 10 * Math.log10(power + 1e-20)

/** Each window's mean power, on the loudest channel */
function powersOf(channels: readonly Float32Array[], length: number, window: number): number[] {
  const powers: number[] = []
  for (let from = 0; from < length; from += window) {
    const to = Math.min(length, from + window)
    let loudest = 0
    for (const samples of channels) {
      let sum = 0
      for (let i = from; i < to; i++) sum += samples[i] * samples[i]
      loudest = Math.max(loudest, sum / (to - from))
    }
    powers.push(loudest)
  }
  return powers
}

/** The level a span grows through (dBFS): the clip's noise plus the margin, clamped */
export function floorOf(levels: readonly number[], o: Required<TrimOptions>): number {
  const edge = Math.max(1, Math.round(o.edgeMs / o.windowMs))
  const quiet = levels
    .filter((_, w) => w < edge || w >= levels.length - edge)
    .filter((db) => db > DIGITAL_SILENCE_DB && db <= o.coreDb)
    .sort((a, b) => a - b)
  const noise = quiet.length >= 3 ? quiet[Math.floor(quiet.length / 2)] : DIGITAL_SILENCE_DB
  return Math.min(o.maxFloorDb, Math.max(o.minFloorDb, noise + o.marginDb))
}

interface Analysis {
  /** Samples a window */
  window: number
  /** Windows in the clip */
  n: number
  levels: number[]
  /** The floor a span grows through (dBFS) */
  floor: number
  /** A window's level over its neighbours too: a lone quiet window inside a hiss is not a gap */
  smoothed(w: number): number
}

function analysisOf(
  channels: readonly Float32Array[],
  length: number,
  sampleRate: number,
  o: Required<TrimOptions>
): Analysis {
  const window = Math.max(1, Math.round((o.windowMs / 1000) * sampleRate))
  const powers = powersOf(channels, length, window)
  const levels = powers.map(dbOf)
  const n = levels.length
  const smoothed = (w: number) => {
    let sum = 0
    let count = 0
    for (let k = Math.max(0, w - 1); k <= Math.min(n - 1, w + 1); k++) {
      sum += powers[k]
      count++
    }
    return dbOf(sum / count)
  }
  return { window, n, levels, floor: floorOf(levels, o), smoothed }
}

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
  const o: Required<TrimOptions> = { ...TRIM_DEFAULTS, ...options }
  const length = channels[0]?.length ?? 0
  if (length === 0 || sampleRate <= 0) return null
  const { window, n, levels, floor, smoothed } = analysisOf(channels, length, sampleRate, o)

  const first = levels.findIndex((db) => db > o.coreDb)
  if (first < 0) return null
  let last = n - 1
  while (levels[last] <= o.coreDb) last--

  const bridge = Math.round(o.bridgeMs / o.windowMs)
  const grow = Math.round(o.maxGrowMs / o.windowMs)
  const reach = (from: number, step: 1 | -1): number => {
    let edge = from
    let gap = 0
    for (let w = from + step, k = 1; w >= 0 && w < n && k <= grow; w += step, k++) {
      if (smoothed(w) > floor) {
        edge = w
        gap = 0
      } else if (++gap > bridge) break
    }
    return edge
  }
  const startWindow = reach(first, -1)
  const endWindow = reach(last, 1)

  const duration = length / sampleRate
  const pad = o.padMs / 1000
  return {
    start: Math.max(0, (startWindow * window) / sampleRate - pad),
    end: Math.min(duration, Math.min(length, (endWindow + 1) * window) / sampleRate + pad),
    coreStart: (first * window) / sampleRate,
    coreEnd: Math.min(length, (last + 1) * window) / sampleRate,
  }
}

/**
 * What a span leaves out that still sounds (seconds, before and after): the
 * windows next to it, outward, above the floor (smoothed as the span is
 * grown) until the first that is not. The measure of a trim (A37's table):
 * none, unless a word runs past `maxGrowMs`.
 */
export function soundingOutside(
  channels: readonly Float32Array[],
  sampleRate: number,
  span: WordSpan,
  options: TrimOptions = {}
): { before: number; after: number } {
  const o: Required<TrimOptions> = { ...TRIM_DEFAULTS, ...options }
  const length = channels[0]?.length ?? 0
  const { window, n, floor, smoothed } = analysisOf(channels, length, sampleRate, o)
  const seconds = window / sampleRate
  let before = 0
  for (let w = Math.floor((span.start * sampleRate) / window) - 1; w >= 0; w--) {
    if (smoothed(w) <= floor) break
    before += seconds
  }
  let after = 0
  for (let w = Math.ceil((span.end * sampleRate) / window); w < n; w++) {
    if (smoothed(w) <= floor) break
    after += seconds
  }
  return { before, after }
}
