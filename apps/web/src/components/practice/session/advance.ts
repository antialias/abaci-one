/**
 * Where the screen goes after a try (practice-kinds plan §4 K5a-3a, §6.14),
 * kind-blind (K5a-3b): the item a plan shows is the kind's `expectedItem`
 * over the part's state, read through the registry
 * (`expectedItemOf(part, partStateOf(plan, i))`), the same pure call the
 * server makes when it attributes the try. Moved from `redoReturnTarget.ts`,
 * which read arithmetic's `getCurrentProblemInfo`; the decisions are the same.
 */

import { partStateOf } from '@/db/schema/session-plan-normalize'
import type { SessionPlan } from '@/db/schema/session-plans'
import { expectedItemOf, partItemAfter } from '@/lib/curriculum/parts/registry'
import type { PendingTry } from './outbox'
import type { ItemPosition, ShownItem } from './sessionKind'

/** The item the plan's current part shows, with its position; null when it shows none. */
export function shownItemOf(
  plan: Pick<SessionPlan, 'parts' | 'currentPartIndex' | 'partStates'>
): ShownItem | null {
  const partIndex = plan.currentPartIndex
  const part = plan.parts[partIndex]
  if (!part) return null
  const expected = expectedItemOf(part, partStateOf(plan, partIndex))
  return expected ? { partIndex, ...expected } : null
}

/** A try the outbox holds or landed in this tab; `landed` once its reply is in */
export type ProjectedTry = PendingTry & { landed?: boolean }

/** The item the screen shows: the plan's, moved past the tries it cannot show yet. */
export interface ProjectedItem {
  shown: ShownItem | null
  /**
   * A pending try at a step the server decides (a retry round's item, a
   * part's last item, a skip, a do-over): the screen holds on it until it
   * lands (A23.1 G4). Null when nothing holds.
   */
  held: PendingTry | null
}

/**
 * The item the screen shows (A23.4, A25): the plan's `shownItemOf`, moved on
 * past each try the plan does not show yet (its `tryId` is not in
 * `plan.results`) the way K5a-3a's optimistic advance moves the screen: a
 * first-round answered try of the item shown, mid-part, goes to the part's
 * next item (`partItemAfter`). Any other pending try of the item shown (a
 * retry, a skip, a part's last item) or a pending do-over holds the screen.
 *
 * Pure over the plan and the tries in submit order, so the screen's item does
 * not depend on whether the outbox or the cache heard of a reply first, and a
 * reply's plan lands on the key already on screen. `tries` are the outbox's
 * pending tries after the ones it landed in this tab. A plan with no try
 * pending is `shownItemOf(plan)`.
 */
export function projectShownItem(
  plan: Pick<SessionPlan, 'parts' | 'currentPartIndex' | 'partStates' | 'results'>,
  tries: readonly ProjectedTry[]
): ProjectedItem {
  let shown = shownItemOf(plan)
  if (tries.length === 0) return { shown, held: null }
  const recorded = new Set<string>()
  for (const r of plan.results) if (r.tryId) recorded.add(r.tryId)
  let held: PendingTry | null = null
  for (const t of tries) {
    if (recorded.has(t.tryId)) continue
    if (t.mode === 'do_over') {
      // A do-over returns to the position it left; it holds until its reply
      if (!t.landed) held = t
      continue
    }
    if (!shown || held) continue
    if (t.partIndex !== shown.partIndex || t.itemId !== shown.itemId || t.round !== shown.round) {
      continue
    }
    const part = plan.parts[t.partIndex]
    const following = t.round === 0 && !t.skipped && part ? partItemAfter(part, t.itemId) : null
    if (following) {
      shown = { partIndex: t.partIndex, itemId: following.itemId, round: 0, item: following.item }
    } else if (!t.landed) {
      held = t
    }
  }
  return { shown, held }
}

/** What became of the do-over's write. */
export type RedoWriteOutcome =
  /** Not sent (the part has no such item) */
  | { recorded: false }
  /** Sent; `plan` is the server's answer, or null when the write failed or was dropped */
  | { recorded: true; plan: SessionPlan | null }

/**
 * Where to return after a do-over. A recorded do-over can redeem the current
 * retry item, start the next round, end the part or complete the session, so
 * the target comes from the server's plan, not the one on screen at submit.
 * Null means hand off to the session state (load whatever the plan shows).
 */
export function chooseRedoReturnTarget(
  before: Pick<SessionPlan, 'currentPartIndex' | 'flowState'>,
  outcome: RedoWriteOutcome,
  targetAtSubmit: ShownItem | null
): ShownItem | null {
  if (!outcome.recorded) return targetAtSubmit
  const after = outcome.plan
  if (!after) return null
  if (after.currentPartIndex !== before.currentPartIndex) return null
  if ((after.flowState ?? 'practicing') !== (before.flowState ?? 'practicing')) return null
  return shownItemOf(after)
}

/**
 * Where a try that waited for its write goes next (a retry round's item, a
 * part's last item, a skip): the item the server's plan shows, when it is
 * another item in the answered item's part and round. Derived from the
 * returned plan alone, so the screen never waits for a render to learn where
 * the kid is (practice-kinds §6.14).
 *
 * Null hands off to the session state (load whatever the plan shows): the
 * write was dropped or failed (`after` null; the page resyncs), the part
 * ended (a transition, a break, the end), a new round starts (its own screen
 * first), or the plan shows the answered item again.
 */
export function chooseAdvanceTarget(
  answered: ItemPosition,
  after: SessionPlan | null
): ShownItem | null {
  if (!after) return null
  if (after.currentPartIndex !== answered.partIndex) return null
  if ((after.flowState ?? 'practicing') !== 'practicing') return null
  const shown = shownItemOf(after)
  if (!shown || shown.round !== answered.round) return null
  if (shown.itemId === answered.itemId) return null
  return shown
}
