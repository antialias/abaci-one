/**
 * What a Counting by part holds (counting by CB1, amended 2026-11-30): one
 * or more runs, each a chain of additions on the real abacus from its own
 * start value, cut into stretches; each stretch ends at a cue ("until you
 * pass 20", "add up to 10") where the kid checks in by typing what the
 * abacus shows. A run's first item is where the kid sets its start, so a
 * part may ask for a start more than once. Pure, client-safe: the screen,
 * the server's kind and the planner read it.
 */

import type { TryPayload } from '@/db/schema/session-plans'
import type { StoredPart } from '../kind'

export const COUNTING_KIND = 'counting_by'
export const COUNTING_PRESENTATION = 'chain'

/** How the numbers added run: the same one every time, or 1, 2, 3, … */
export type ChainShape =
  /** step ≥ 1; the sign is the run's `direction` */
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

/** One chain: its shape, direction and start; the chain functions read only these */
export interface ChainRun {
  chain: ChainShape
  direction: Direction
  /** The value on the abacus before the run's first addition */
  start: number
}

export interface CountingRun extends ChainRun {
  /** The skills the run's additions use, in chain order (the song and the report; CB6) */
  skills: string[]
}

export interface CountingItem {
  itemId: string
  /** The run the stretch belongs to (an index into `runs`) */
  run: number
  /** Additions since the run's start at this check-in (the chain's index, CB2) */
  count: number
  /** The index the stretch starts from: the previous item's `count` in the same run, 0 for a run's first */
  from: number
  cue: Cue
}

export interface CountingContent {
  level: number
  /** In the order the kid counts them; every run has at least one item */
  runs: CountingRun[]
  /** The kid's pace the timer budgets from (CB5.2), seconds per addition */
  secondsPerAddition: number
  /** True when no run inside the kid's skills existed and the skill filter was relaxed (CB6.3) */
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
export interface CountingPayloadItem extends ChainRun {
  /** The item's run (its index in the part) */
  run: number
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
  runs: [],
  secondsPerAddition: 6,
  items: [],
}

/** Whether a stored run (or a payload item's chain) holds a chain, a direction and a start */
const isRun = (run: unknown): boolean => {
  const r = run as Partial<CountingRun> | null
  return (
    typeof r === 'object' &&
    r !== null &&
    typeof r.chain === 'object' &&
    r.chain !== null &&
    typeof r.start === 'number' &&
    (r.direction === 'up' || r.direction === 'down')
  )
}

/** An item's run, when the content holds it */
export function runOf(content: CountingContent, item: CountingItem): CountingRun | undefined {
  return Number.isInteger(item.run) ? content.runs[item.run] : undefined
}

/** A stored part's content; an absent or malformed one has no items */
export function countingContentOf(part: StoredPart): CountingContent {
  const content = (part as Partial<CountingPart>).content
  if (!content || !Array.isArray(content.items) || !Array.isArray(content.runs)) return EMPTY
  if (!content.runs.every(isRun)) return EMPTY
  return content.runs.every((r) => Array.isArray(r.skills))
    ? content
    : {
        ...content,
        runs: content.runs.map((r) => (Array.isArray(r.skills) ? r : { ...r, skills: [] })),
      }
}

/** A stored try's stretch, when its payload holds one */
export function countingPayloadItem(payload: unknown): CountingPayloadItem | null {
  const item = (payload as { item?: unknown } | null | undefined)?.item as
    | Partial<CountingPayloadItem>
    | undefined
  return item &&
    typeof item.run === 'number' &&
    isRun(item) &&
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
