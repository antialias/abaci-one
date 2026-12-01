/**
 * What a Read the abacus part holds (practice-kinds §5.2, A28.8): its level
 * and its items, each a number on the abacus. Pure, client-safe: the screen,
 * the server's kind and the planner read it.
 */

import type { TryPayload } from '@/db/schema/session-plans'
import type { StoredPart } from '../kind'

export const READ_ABACUS_KIND = 'read_abacus'

/** The place-value tags of an item's columns, ones first (§7 Q7) */
export const PLACE_SKILLS = ['place.ones', 'place.tens', 'place.hundreds', 'place.thousands']

export interface ReadAbacusItem {
  itemId: string
  columns: number
  /** Each column's digit, the leftmost column first */
  beads: number[]
  value: number
  skills: string[]
}

export interface ReadAbacusContent {
  level: number
  items: ReadAbacusItem[]
}

export interface ReadAbacusPart extends StoredPart {
  kind: 'read_abacus'
  presentation: 'static'
  content: ReadAbacusContent
}

/**
 * A try's payload (§5.2): the item as shown, the level it ran at, and how
 * many times the kid tapped Again to see the picture once more (A38; absent
 * when none, and on every try made before Again existed)
 */
export interface ReadAbacusPayload extends TryPayload {
  kind: 'read_abacus'
  item: Omit<ReadAbacusItem, 'itemId'>
  level: number
  again?: number
}

/** The most looks again a payload may claim */
export const MAX_AGAIN = 99

/**
 * A payload's count of looks again, when it is an integer from 1 to
 * `MAX_AGAIN`; anything else (absent, 0, a fraction, a string) is none
 */
export function readAbacusAgainOf(payload: unknown): number | undefined {
  const again = (payload as { again?: unknown } | null | undefined)?.again
  return Number.isInteger(again) && (again as number) >= 1 && (again as number) <= MAX_AGAIN
    ? (again as number)
    : undefined
}

const EMPTY: ReadAbacusContent = { level: 1, items: [] }

/** A stored part's content; an absent or malformed one has no items */
export function readAbacusContentOf(part: StoredPart): ReadAbacusContent {
  const content = (part as Partial<ReadAbacusPart>).content
  if (!content || !Array.isArray(content.items)) return EMPTY
  return content
}

/** A stored try's item, when its payload holds one */
export function readAbacusPayloadItem(payload: unknown): ReadAbacusPayload['item'] | null {
  const item = (payload as { item?: unknown } | null | undefined)?.item as
    | ReadAbacusPayload['item']
    | undefined
  return item && typeof item.value === 'number' && Array.isArray(item.beads) ? item : null
}

/** A number as the screen writes it: 1,247 */
export function formatReadValue(n: number): string {
  return n.toLocaleString('en-US')
}
