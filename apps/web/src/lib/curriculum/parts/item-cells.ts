/**
 * The result grids' cells (session architecture §7 Phase 5c; K7): one cell
 * per item of every part, in part order (the dots' order), whatever its
 * kind. Every verdict and count comes from the session report: a cell's
 * tries are the report's tries of its item (`itemId`, the normalizer's
 * identity), and its status follows the report's rules (`firstTryRows`,
 * `isVerdictTryRow`), so a grid's cells add up to the report's totals. What
 * a cell shows of its item is its kind's (`ItemCard`, through the browser
 * registry).
 *
 * Client-safe: no drizzle, no server imports.
 */

import { itemSlotIndexOfRow } from '@/db/schema/legacy-try-fields'
import { tryIdOf } from '@/db/schema/session-plan-normalize'
import type { ProblemSlot, SessionPart, SessionPlan, SlotResult } from '@/db/schema/session-plans'
import {
  firstTryRows,
  isVerdictTryRow,
  type SessionReport,
  type TryRow,
} from '@/lib/curriculum/session-report'
import { partItemsOf } from './registry'

/** One of an item's tries: the report's row joined to the stored try. */
export interface ItemTry {
  row: TryRow
  /** The stored try (content, help, timing); null when the plan no longer holds it */
  result: SlotResult | null
  /** Its index in `plan.results` (review edits address it); -1 when not joined */
  resultIndex: number
}

/**
 * How a cell counts in the report: `correct` / `incorrect` = attempted, by the
 * item's final verdict (`finalCorrect` / `unresolved`); `not-counted` = its
 * first try was excluded by an adult; `practice-only` = its only tries are
 * practice-only (its counted first try was voided); `unanswered` = no try.
 * Only the first two count in `problems`.
 */
export type ItemStatus = 'correct' | 'incorrect' | 'not-counted' | 'practice-only' | 'unanswered'

export interface ItemCell {
  itemId: string
  partIndex: number
  part: SessionPart
  /** The item's position in its part's `items()` */
  slotIndex: number
  /** Arithmetic's slot of the item (its problem); null for an item of another kind */
  slot: ProblemSlot | null
  /** The item's 1-based number across the plan (the dots' numbering) */
  number: number
  /** Every try of the item in recorded order (practice-only do-overs included: they are tries) */
  tries: ItemTry[]
  /** The try the item's first-try verdict is read from (the totals' rule), when it has one */
  firstTry: ItemTry | null
  /** The try carrying the item's final verdict, when the item is attempted */
  verdict: ItemTry | null
  status: ItemStatus
  /**
   * The stored try the cell shows: the verdict's; for a not-counted item its
   * latest try that is not practice-only; for a practice-only item its latest
   * try. Null when unanswered.
   */
  shown: SlotResult | null
}

/** The plan fields the cells read. */
export type CellsPlan = Pick<SessionPlan, 'id' | 'parts' | 'results'>

/**
 * The item id of an item, as the normalizer resolves it (`resolveItemId`):
 * its own id when its tries carry it; else the item whose tries were
 * recorded at its place (an item written without an id, a try naming
 * another); else the legacy id an id-less try of it would get.
 */
function cellItemIdOf(
  partIndex: number,
  part: SessionPart,
  ownId: string | undefined,
  index: number,
  tried: ReadonlyMap<string, unknown>,
  byPlace: ReadonlyMap<string, string>
): string {
  if (ownId && tried.has(ownId)) return ownId
  return (
    byPlace.get(`${partIndex}:${index}`) ?? (ownId || `legacy-item:${part.partNumber}:${index}`)
  )
}

/**
 * One cell per item, per part (`items()`, so a part of a kind this image
 * does not know has none), with the report's tries of each item. Without a
 * report (a plan not started, a report still loading) every cell is
 * unanswered: nothing is recounted from `results`.
 */
export function itemCells(
  plan: CellsPlan,
  report: Pick<SessionReport, 'tries'> | null | undefined,
  /** A part's arithmetic slots (the browser registry's; none for another kind) */
  slotsOf: (part: SessionPart) => readonly ProblemSlot[]
): ItemCell[][] {
  const results = plan.results ?? []
  const stored = new Map<string, { result: SlotResult; index: number }>()
  results.forEach((result, index) => {
    if (result) stored.set(tryIdOf(result, index, plan.id), { result, index })
  })

  const rows = report?.tries ?? []
  const firsts = firstTryRows(rows)
  const byItem = new Map<string, ItemTry[]>()
  const byPlace = new Map<string, string>()
  for (const row of rows) {
    const joined = stored.get(row.tryId)
    if (joined) {
      const place = `${row.partIndex}:${itemSlotIndexOfRow(joined.result)}`
      if (!byPlace.has(place)) byPlace.set(place, row.itemId)
    }
    const t: ItemTry = {
      row,
      result: joined?.result ?? null,
      resultIndex: joined?.index ?? -1,
    }
    const group = byItem.get(row.itemId)
    if (group) group.push(t)
    else byItem.set(row.itemId, [t])
  }

  let number = 0
  return (plan.parts ?? []).map((part, partIndex) => {
    const slots = slotsOf(part)
    return partItemsOf(part).map((ref, slotIndex): ItemCell => {
      number++
      const itemId = cellItemIdOf(partIndex, part, ref.itemId, slotIndex, byItem, byPlace)
      const tries = byItem.get(itemId) ?? []
      const firstTry = tries.find((t) => firsts.first.has(t.row.tryId)) ?? null
      const attempted = firstTry !== null && firsts.verdict.has(firstTry.row.tryId)
      const weighted = tries.filter((t) => isVerdictTryRow(t.row))
      const verdict = attempted ? (weighted[weighted.length - 1] ?? null) : null
      const status: ItemStatus = verdict
        ? verdict.row.isCorrect
          ? 'correct'
          : 'incorrect'
        : firstTry?.row.excluded
          ? 'not-counted'
          : tries.length > 0
            ? 'practice-only'
            : 'unanswered'
      const latestCounted = [...tries].reverse().find((t) => !t.row.practiceOnly)
      return {
        itemId,
        partIndex,
        part,
        slotIndex,
        slot: slots[slotIndex] ?? null,
        number,
        tries,
        firstTry,
        verdict,
        status,
        shown: verdict?.result ?? latestCounted?.result ?? tries[tries.length - 1]?.result ?? null,
      }
    })
  })
}

/**
 * The stored tries recorded before an item was first answered (all of them
 * for an item not answered yet): the history its auto-pause threshold was
 * computed from. Readers pass it to `calculateAutoPauseInfo`, which keeps only
 * counted tries (`isCountedTry`).
 */
export function triesBeforeItem(
  plan: Pick<SessionPlan, 'results'>,
  cell: Pick<ItemCell, 'firstTry' | 'tries'>
): SlotResult[] {
  const results = plan.results ?? []
  const first = cell.firstTry ?? cell.tries[0]
  return first && first.resultIndex >= 0 ? results.slice(0, first.resultIndex) : [...results]
}
