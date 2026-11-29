/**
 * Read the abacus's try items on screen (the shell's `I`, `A`, `O`). Pure.
 */

import type { TryClock, TryResult } from '@/components/practice/session/useTryLifecycle'
import type { ReadAbacusItem } from '../content'

/** An item the shell shows: the part's item, where it is, and its round */
export interface ReadTryItem {
  partIndex: number
  itemId: string
  /** The item's index in the part (`slotIndex` on the wire) */
  itemIndex: number
  round: number
  item: Omit<ReadAbacusItem, 'itemId'>
}

/** An attempt at an item: its clock and the digits typed */
export interface ReadAttempt extends ReadTryItem, TryClock {
  userAnswer: string
}

/** An answered attempt animating out */
export interface ReadOutgoing {
  key: string
  attempt: ReadAttempt
  result: TryResult
}

/** What the watcher's screen draws besides arithmetic's broadcast fields */
export interface ReadBroadcast {
  columns: number
  beads: number[]
  value: number
}
