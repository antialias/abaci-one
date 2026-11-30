/**
 * Times tables' try items on screen (the shell's `I`, `A`, `O`). Pure.
 */

import type { TryClock, TryResult } from '@/components/practice/session/useTryLifecycle'
import type { TimesTablesFact } from '../content'

/** An item the shell shows: the part's line, where it is, and its round */
export interface TimesTablesTryItem {
  partIndex: number
  itemId: string
  /** The item's index in the part (`slotIndex` on the wire) */
  itemIndex: number
  round: number
  item: TimesTablesFact
}

/** An attempt at an item: its clock, the digits typed, and whether its time ran out */
export interface TimesTablesAttempt extends TimesTablesTryItem, TryClock {
  userAnswer: string
  timedOut?: boolean
}

/** An answered attempt animating out */
export interface TimesTablesOutgoing {
  key: string
  attempt: TimesTablesAttempt
  result: TryResult
}
