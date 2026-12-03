/**
 * Counting by's try items on screen (the shell's `I`, `A`, `O`), and the
 * live state the watcher reads. Pure.
 */

import type { TryClock, TryResult } from '@/components/practice/session/useTryLifecycle'
import type { ChainRun, CountingItem } from '../content'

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
 * Where a stretch stands on screen (A39): `trail`, the trail taking digits;
 * `fix`, the stretch before it held, finished, after a wrong try, until the
 * kid taps the tick (A39 D3)
 */
export type StretchStage = 'trail' | 'fix'

/** A check-in on the way as the screen keeps it until the stretch's try sends it (A39 D5) */
export interface OnTheWayEntry {
  /** Milliseconds since the stretch's clock started */
  atMs: number
  value: number
}

/** An attempt at a stretch: its clock, the digits typed, and where it stands */
export interface CountingAttempt extends CountingTryItem, TryClock {
  userAnswer: string
  /** Undefined until the view decides it from the plan, once */
  stage?: StretchStage
  /** The start's abacus picture shows (a run's first stretch, or after a wrong or skipped one) */
  picture?: boolean
  /** In `fix`: the value the kid typed for the stretch before, which was wrong */
  heldTyped?: number
  /** The check-ins on the way so far, at most twelve, sent with the try */
  onTheWay: OnTheWayEntry[]
  /** The chain index the last check-in on the way put the kid at (the marker); none before one */
  here?: number
  /** The value the stretch's try asks for, set by the view from the part (the optimistic check reads it) */
  expected?: number
  /**
   * Since the review: the chain index the stretch starts at on screen, when
   * a right try past the last end moved it on from the planned start
   */
  startAt?: number
  /** In `fix`: where the held stretch started on screen, when not its planned start */
  heldFrom?: number
  /** What the screen's check reads with the chain's rule (`landingOf`): the run, and its next stretch */
  judgeBy?: { run: ChainRun; next?: CountingItem }
}

/** An answered attempt animating out */
export interface CountingOutgoing {
  key: string
  attempt: CountingAttempt
  result: TryResult
}

/**
 * The stage names on the wire (`CountingLiveState.stage`). A watcher on the
 * bundle before A39 knows these six and draws `gate` as "set your abacus to
 * the start" and `entry` as the answer box with the digits typed, so the
 * trail sends `entry` and the held stretch `gate`; the other four come only
 * from a kid's tab on that bundle.
 */
export type WireStage = 'gate' | 'prompt' | 'entry' | 'timed' | 'timed-on' | 'timed-off'

/** A held wrong stretch on the wire (A39 D11): what the kid's screen draws */
export interface HeldOnTheWire {
  startValue: number
  terms: number[]
  typed: number
  /** The held stretch's run's pips, when its trail is zoomed out */
  pips?: { labels: number[]; at: number }
}

/** The live phase the watcher draws in step (`BroadcastState.presentationState`, CB7) */
export interface CountingLiveState {
  /** The item's cue: a watcher before A39 needs it to draw anything */
  cue: CountingItem['cue']
  startValue: number
  /** Check-ins on the way so far in the stretch (`timed`: the name from when a timer asked for them) */
  timed: number
  /** The last one: on the trail (`on`) since A39 */
  lastTimed?: { value: number; on: boolean }
  /** Where the stretch stands on the kid's screen */
  stage?: WireStage
  /** Since A39: the start's picture shows */
  picture?: boolean
  /** Since A39: the rods of the pictures */
  columns?: number
  /** Since A39: this run's pips, when the trail is zoomed out */
  pips?: { labels: number[]; at: number }
  /** Since A39: the stretch before, held after a wrong try (with stage `gate`) */
  held?: HeldOnTheWire
  /**
   * Since the review: this stretch ends its run, so a wrong try here is not
   * held (no picture, no set-back)
   */
  ends?: boolean
}
