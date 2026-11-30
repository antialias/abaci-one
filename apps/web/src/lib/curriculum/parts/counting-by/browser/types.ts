/**
 * Counting by's try items on screen (the shell's `I`, `A`, `O`), and the
 * live state the watcher reads. Pure.
 */

import type { TryClock, TryResult } from '@/components/practice/session/useTryLifecycle'
import type { CountingItem } from '../content'

/** An item the shell shows: the part's stretch, where it is, and its round */
export interface CountingTryItem {
  partIndex: number
  itemId: string
  /** The item's index in the part (`slotIndex` on the wire) */
  itemIndex: number
  round: number
  item: CountingItem
}

/**
 * Where a stretch stands on screen (CB8): the set gate, the running prompt,
 * the answer box after the cue, the timed check-in card, and its two
 * answers (on the way: C78 for a moment; off it: C79 until "It's set")
 */
export type StretchStage = 'gate' | 'prompt' | 'entry' | 'timed' | 'timed-on' | 'timed-off'

/** A timed check-in as the screen keeps it until the stretch's check-in sends it (CB5.4) */
export interface TimedEntry {
  /** Milliseconds since the stretch's prompt first showed */
  atMs: number
  value: number
}

/** An attempt at a stretch: its clock, the digits typed, and where it stands */
export interface CountingAttempt extends CountingTryItem, TryClock {
  userAnswer: string
  /** Undefined until the kid acts: the view derives the first stage from the plan (gate or prompt) */
  stage?: StretchStage
  /** The timed check-ins so far, sent with the check-in */
  timed: TimedEntry[]
  /** The chain index of the kid's last known value: `from`, or the last timed check-in's */
  lastIndex: number
  /** The last timed check-in and where the screen placed it (C78 / C79) */
  lastTimed?: { value: number; on: boolean; nearest?: number }
  /** The value the check-in asks for, set by the view from the part (the optimistic check reads it) */
  expected?: number
}

/** An answered attempt animating out */
export interface CountingOutgoing {
  key: string
  attempt: CountingAttempt
  result: TryResult
}

/** The live phase the watcher draws in step (`BroadcastState.presentationState`, CB7) */
export interface CountingLiveState {
  cue: CountingItem['cue']
  startValue: number
  /** Timed check-ins so far in the stretch */
  timed: number
  lastTimed?: { value: number; on: boolean }
  /** Where the stretch stands on the kid's screen */
  stage?: StretchStage
}
