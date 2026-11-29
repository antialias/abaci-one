/**
 * Friends of 5 and 10's try items on screen (the shell's `I`, `A`, `O`). Pure.
 */

import type { TryClock, TryResult } from '@/components/practice/session/useTryLifecycle'
import type { FriendsFact } from '../content'

/** An item the shell shows: the part's item, where it is, and its round */
export interface FriendsTryItem {
  partIndex: number
  itemId: string
  /** The item's index in the part (`slotIndex` on the wire) */
  itemIndex: number
  round: number
  item: FriendsFact
}

/** An attempt at an item: its clock, the digit typed, and whether its time ran out */
export interface FriendsAttempt extends FriendsTryItem, TryClock {
  userAnswer: string
  timedOut?: boolean
}

/** An answered attempt animating out */
export interface FriendsOutgoing {
  key: string
  attempt: FriendsAttempt
  result: TryResult
}
