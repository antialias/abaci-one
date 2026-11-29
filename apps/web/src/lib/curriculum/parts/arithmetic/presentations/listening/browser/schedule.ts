/**
 * When each piece of an item is played (A36, A37.1): after the lead-in, the
 * clips of one utterance 60 ms apart, then `gapMs` from the loud part of one
 * number to the loud part of the next. A piece is the whole word, quiet
 * edges included, so a hiss or a fading vowel sits inside the gap and the
 * beat stays even; a number never starts before the one before has ended.
 * Every time is on the audio clock, all worked out before the first sound.
 * Pure.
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
  // Where the next sound may start, and where the last loud part ended
  let t = startAt
  let loudEnd: number | null = null
  utterances.forEach((clipIds, utterance) => {
    clipIds.forEach((clipId, j) => {
      const span = spans.get(clipId)
      if (!span) throw new Error(`no word span for ${clipId}`)
      if (j > 0) {
        t += innerGapMs / 1000
      } else if (loudEnd !== null) {
        // The gap, loud part to loud part; never over the sound before
        t = Math.max(t, loudEnd + gapMs / 1000 - (span.coreStart - span.start))
      }
      if (j === 0) starts.push(t)
      const duration = span.end - span.start
      pieces.push({ clipId, utterance, at: t, offset: span.start, duration })
      loudEnd = t + (span.coreEnd - span.start)
      t += duration
    })
    ends.push(t)
  })
  return { pieces, starts, ends }
}
