/**
 * Divide's try items on screen (the shell's `I`, `A`, `O`). Pure.
 */

import type { TryClock, TryResult } from '@/components/practice/session/useTryLifecycle'
import type { DivideSlip } from '../../soroban/slips'
import type { DivideProblem } from '../content'

/** Rounds a wrong try can be retried in (the server's cursor: two); a miss in the last shows the answer */
export const DIVIDE_MAX_ROUNDS = 2

/** An item the shell shows: the part's item, where it is, and its round */
export interface DivideTryItem {
  partIndex: number
  itemId: string
  /** The item's index in the part (`slotIndex` on the wire) */
  itemIndex: number
  round: number
  item: DivideProblem
}

/** The box the keys type into */
export type DivideBox = 'quotient' | 'remainder'

/**
 * An attempt at an item: its clock, the digits in each box, the box in
 * focus, and whether the help was opened on it
 */
export interface DivideAttempt extends DivideTryItem, TryClock {
  quotient: string
  remainder: string
  focus: DivideBox
  helped?: boolean
  /**
   * Once the server has stored this try: the slip it named (null = none).
   * The watcher's slip line reads it, never a recomputation (§7.4)
   */
  stored?: { slip: DivideSlip | null }
}

/** An answered attempt animating out */
export interface DivideOutgoing {
  key: string
  attempt: DivideAttempt
  result: TryResult
}
