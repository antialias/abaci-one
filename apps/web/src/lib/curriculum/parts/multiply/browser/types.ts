/**
 * Multiply's try items on screen (the shell's `I`, `A`, `O`). Pure.
 */

import type { TryClock, TryResult } from '@/components/practice/session/useTryLifecycle'
import type { MultiplyFact } from '../content'

/** An item the shell shows: the part's item, where it is, and its round */
export interface MultiplyTryItem {
  partIndex: number
  itemId: string
  /** The item's index in the part (`slotIndex` on the wire) */
  itemIndex: number
  round: number
  item: MultiplyFact
}

/** An attempt at an item: its clock, the digits typed, and whether Show me was opened */
export interface MultiplyAttempt extends MultiplyTryItem, TryClock {
  userAnswer: string
  helped?: boolean
}

/** An answered attempt animating out */
export interface MultiplyOutgoing {
  key: string
  attempt: MultiplyAttempt
  result: TryResult
}
