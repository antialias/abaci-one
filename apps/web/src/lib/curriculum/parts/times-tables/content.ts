/**
 * What a Times tables part holds (multiply-divide §12.3): its level and its
 * items, each a kuku line `3 × 4 = ▢` (3 fours, the multiplicand first).
 * Pure, client-safe: the screen, the server's kind and the planner read it.
 */

import type { TryPayload } from '@/db/schema/session-plans'
import type { StoredPart } from '../kind'

export const TIMES_TABLES_KIND = 'times_tables'
export const TIMES_TABLES_PRESENTATION = 'quickfire'

/** One line of the tables: `a × b`, both 2 to 9 */
export interface TimesTablesFact {
  a: number
  b: number
}

export interface TimesTablesItem extends TimesTablesFact {
  itemId: string
}

export interface TimesTablesContent {
  level: number
  items: TimesTablesItem[]
}

export interface TimesTablesPart extends StoredPart {
  kind: 'times_tables'
  presentation: 'quickfire'
  content: TimesTablesContent
}

/**
 * A try's payload, built by the server from the part (§12.3): the line as
 * shown, the level and its clock (null = none), and the times the clock
 * started again because the item was covered (the screen's, when well formed)
 */
export interface TimesTablesPayload extends TryPayload {
  kind: 'times_tables'
  presentation: 'quickfire'
  item: TimesTablesFact
  level: number
  limitMs: number | null
  replays?: number
}

const EMPTY: TimesTablesContent = { level: 1, items: [] }

/** A stored part's content; an absent or malformed one has no items */
export function timesTablesContentOf(part: StoredPart): TimesTablesContent {
  const content = (part as Partial<TimesTablesPart>).content
  if (!content || !Array.isArray(content.items)) return EMPTY
  return content
}

/** The product */
export const timesTablesAnswerOf = (fact: TimesTablesFact): number => fact.a * fact.b

/** A table number: an integer 2 to 9 */
const isTableNumber = (v: unknown): v is number =>
  Number.isInteger(v) && (v as number) >= 2 && (v as number) <= 9

/** A stored try's line, when its payload holds one */
export function timesTablesPayloadItem(payload: unknown): TimesTablesFact | null {
  const item = (payload as { item?: unknown } | null | undefined)?.item as
    | Partial<TimesTablesFact>
    | undefined
  return item && isTableNumber(item.a) && isTableNumber(item.b) ? { a: item.a, b: item.b } : null
}

/** The line as text: `3 × 4`, or with its answer, `3 × 4 = 12` */
export function timesTablesLine(fact: TimesTablesFact, answer: number | null = null): string {
  return answer === null ? `${fact.a} × ${fact.b}` : `${fact.a} × ${fact.b} = ${answer}`
}
