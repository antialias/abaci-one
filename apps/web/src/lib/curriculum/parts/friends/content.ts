/**
 * What a Friends of 5 and 10 part holds (practice-kinds A34.1, K9): its
 * level, the targets the kid had when it was built, and its items, each a
 * number sentence with a gap (`3 + ▢ = 5`). Pure, client-safe: the screen,
 * the server's kind and the planner read it.
 */

import type { TryPayload } from '@/db/schema/session-plans'
import type { StoredPart } from '../kind'

export const FRIENDS_KIND = 'friends'
export const FRIENDS_PRESENTATION = 'quickfire'

/** A number the friends make */
export type FriendsTarget = 5 | 10

/** One fact: the number shown and the target; the answer is the gap */
export interface FriendsFact {
  target: FriendsTarget
  shown: number
}

export interface FriendsItem extends FriendsFact {
  itemId: string
}

export interface FriendsContent {
  level: number
  /** The kid's targets when the part was built (its standing reads them) */
  targets: FriendsTarget[]
  items: FriendsItem[]
}

export interface FriendsPart extends StoredPart {
  kind: 'friends'
  presentation: 'quickfire'
  content: FriendsContent
}

/**
 * A try's payload, built by the server from the part (A34.1): the item as
 * shown, the level and its clock (null = none), and the times the clock
 * started again because the item was covered (the screen's, when well formed)
 */
export interface FriendsPayload extends TryPayload {
  kind: 'friends'
  presentation: 'quickfire'
  item: FriendsFact
  level: number
  limitMs: number | null
  replays?: number
}

const EMPTY: FriendsContent = { level: 1, targets: [], items: [] }

/** A stored part's content; an absent or malformed one has no items */
export function friendsContentOf(part: StoredPart): FriendsContent {
  const content = (part as Partial<FriendsPart>).content
  if (!content || !Array.isArray(content.items)) return EMPTY
  return Array.isArray(content.targets) ? content : { ...content, targets: [] }
}

/** The digit that fills the gap */
export const friendsAnswerOf = (fact: FriendsFact): number => fact.target - fact.shown

/** A stored try's item, when its payload holds one */
export function friendsPayloadItem(payload: unknown): FriendsFact | null {
  const item = (payload as { item?: unknown } | null | undefined)?.item as
    | Partial<FriendsFact>
    | undefined
  return item && typeof item.shown === 'number' && (item.target === 5 || item.target === 10)
    ? { target: item.target, shown: item.shown }
    : null
}

/** The sentence as a line of text: `3 + ▢ = 5`, or filled, `3 + 2 = 5` */
export function friendsSentence(fact: FriendsFact, gap: number | null = null): string {
  return `${fact.shown} + ${gap === null ? '▢' : gap} = ${fact.target}`
}
