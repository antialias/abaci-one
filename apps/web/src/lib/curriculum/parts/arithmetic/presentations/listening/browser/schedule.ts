/**
 * When each piece of an item is played (A36): after the lead-in, the clips
 * of one utterance 60 ms apart, then exactly `gapMs` of silence after the
 * word before the next utterance. Every time is on the audio clock, all
 * worked out before the first sound. Pure.
 */

import type { WordSpan } from './trim'

/** Between two clips of one number (`twenty` · `three`, `minus` · `seven`) */
export const INNER_GAP_MS = 60

export interface ScheduledPiece {
  /** The clip played */
  clipId: string
  utterance: number
  /** Audio-clock time it starts (s) */
  at: number
  /** Where in the clip (s) */
  offset: number
  duration: number
}

export interface Schedule {
  pieces: ScheduledPiece[]
  /** Each utterance's first sound (s) */
  starts: number[]
  /** Each utterance's last sound's end (s) */
  ends: number[]
}

/**
 * The schedule from `startAt` (the audio clock now plus the lead-in): each
 * utterance a list of clip ids, each clip's word span.
 */
export function scheduleOf(
  utterances: readonly (readonly string[])[],
  spans: ReadonlyMap<string, WordSpan>,
  startAt: number,
  gapMs: number,
  innerGapMs = INNER_GAP_MS
): Schedule {
  const pieces: ScheduledPiece[] = []
  const starts: number[] = []
  const ends: number[] = []
  let t = startAt
  utterances.forEach((clipIds, utterance) => {
    starts.push(t)
    clipIds.forEach((clipId, j) => {
      const span = spans.get(clipId)
      if (!span) throw new Error(`no word span for ${clipId}`)
      if (j > 0) t += innerGapMs / 1000
      const duration = span.end - span.start
      pieces.push({ clipId, utterance, at: t, offset: span.start, duration })
      t += duration
    })
    ends.push(t)
    t += gapMs / 1000
  })
  return { pieces, starts, ends }
}
