/**
 * What a Counting by part holds (counting by CB1): one chain of additions on
 * the real abacus, from a start value, cut into stretches; each stretch ends
 * at a cue ("until you pass 20", "add up to 10") where the kid checks in by
 * typing what the abacus shows. Pure, client-safe: the screen, the server's
 * kind and the planner read it.
 */

import type { TryPayload } from '@/db/schema/session-plans'
import type { StoredPart } from '../kind'

export const COUNTING_KIND = 'counting_by'
export const COUNTING_PRESENTATION = 'chain'

/** How the numbers added run: the same one every time, or 1, 2, 3, … */
export type ChainShape =
  /** step ≥ 1; the sign is the content's `direction` */
  | { shape: 'same'; step: number }
  /** the n-th number added is n */
  | { shape: 'running' }

export type Direction = 'up' | 'down'

/** The kid's cue to stop and check in */
export type Cue =
  /** "until you pass 20" (up) / "until you go below 10" (down) */
  | { cue: 'pass'; target: number }
  /** "add up to 10" / "take away down to 1" (running sum): `n` is the item's `count` */
  | { cue: 'count'; n: number }

export interface CountingItem {
  itemId: string
  /** Additions since the chain's start at this check-in (the chain's index, CB2) */
  count: number
  /** The index the stretch starts from (the previous item's `count`, or 0) */
  from: number
  cue: Cue
}

export interface CountingContent {
  level: number
  chain: ChainShape
  direction: Direction
  /** The value on the abacus before the first addition */
  start: number
  /** The kid's pace the timer budgets from (CB5.2), seconds per addition */
  secondsPerAddition: number
  /** The skills the chain's additions use, in chain order (the song and the report; CB6) */
  skills: string[]
  /** True when no allowed chain existed and the skill filter was relaxed (CB6.3) */
  relaxed?: boolean
  items: CountingItem[]
}

export interface CountingPart extends StoredPart {
  kind: 'counting_by'
  presentation: 'chain'
  content: CountingContent
}

/** Where a typed value sits on the chain, if anywhere (CB2) */
export type Placement = { on: true; index: number } | { on: false }

/** What a check-in's value says (CB3) */
export type Slip = 'right' | 'too-many' | 'too-few' | 'bead-astray'

export interface Diagnosis {
  slip: Slip
  by?: number
}

/** A timed check-in as the server stores it: the screen's value, the server's placement (CB5.4) */
export interface TimedCheckIn {
  atMs: number
  value: number
  placement: Placement
}

/** The stretch as shown, on every stored try (CB3) */
export interface CountingPayloadItem {
  from: number
  count: number
  cue: Cue
  startValue: number
  expected: number
  /** termAt(from + 1 … count) */
  terms: number[]
}

/** A try's payload, built by the server from the part (CB3) */
export interface CountingPayload extends TryPayload {
  kind: 'counting_by'
  presentation: 'chain'
  level: number
  item: CountingPayloadItem
  /** The server's reading of an answered check-in; absent on a skip */
  slip?: Diagnosis
  /** The timed check-ins the screen carried, each re-judged by the server; absent when none well formed */
  timed?: TimedCheckIn[]
  secondsPerAddition: number
}

const EMPTY: CountingContent = {
  level: 1,
  chain: { shape: 'same', step: 1 },
  direction: 'up',
  start: 0,
  secondsPerAddition: 6,
  skills: [],
  items: [],
}

/** A stored part's content; an absent or malformed one has no items */
export function countingContentOf(part: StoredPart): CountingContent {
  const content = (part as Partial<CountingPart>).content
  if (
    !content ||
    !Array.isArray(content.items) ||
    typeof content.chain !== 'object' ||
    content.chain === null ||
    typeof content.start !== 'number'
  ) {
    return EMPTY
  }
  return Array.isArray(content.skills) ? content : { ...content, skills: [] }
}

/** A stored try's stretch, when its payload holds one */
export function countingPayloadItem(payload: unknown): CountingPayloadItem | null {
  const item = (payload as { item?: unknown } | null | undefined)?.item as
    | Partial<CountingPayloadItem>
    | undefined
  return item &&
    typeof item.from === 'number' &&
    typeof item.count === 'number' &&
    typeof item.startValue === 'number' &&
    typeof item.expected === 'number' &&
    Array.isArray(item.terms) &&
    typeof item.cue === 'object' &&
    item.cue !== null
    ? (item as CountingPayloadItem)
    : null
}

/** A stored try's timed check-ins (the server's), empty when it has none */
export function countingPayloadTimed(payload: unknown): TimedCheckIn[] {
  const timed = (payload as { timed?: unknown } | null | undefined)?.timed
  return Array.isArray(timed)
    ? timed.filter(
        (t): t is TimedCheckIn =>
          typeof t === 'object' &&
          t !== null &&
          typeof (t as TimedCheckIn).value === 'number' &&
          typeof (t as TimedCheckIn).placement === 'object' &&
          (t as TimedCheckIn).placement !== null
      )
    : []
}
