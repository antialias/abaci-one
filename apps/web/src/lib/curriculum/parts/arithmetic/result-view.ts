/**
 * What the plan overview and the dots read of an arithmetic part (session
 * architecture §7 Phase 5c): its slots and their purposes. The result grids'
 * cells are every kind's (`../item-cells.ts`).
 *
 * The screens under `components/practice`, `app/practice` and `hooks` never
 * read an arithmetic part's slots or the legacy encoding of its cursor
 * (`currentSlotIndex`, `retryState`; the import gate,
 * `src/test/session-view-import-gate.test.ts`).
 *
 * Client-safe: no drizzle, no server imports.
 */

import type { ProblemSlot, SessionPart } from '@/db/schema/session-plans'
import { kindIdOf } from '../registry'
import { arithmeticKind } from './server'

/** A part's slots; none for a part of another kind or a slot-less (offline) part. */
export function arithmeticSlotsOf(part: SessionPart | undefined): readonly ProblemSlot[] {
  if (!part || kindIdOf(part) !== arithmeticKind.id) return []
  return Array.isArray(part.slots) ? part.slots : []
}

// ============================================================================
// Plan overview
// ============================================================================

export type ArithmeticPurpose = ProblemSlot['purpose']

/** What the plan overview shows of a part besides its count (which is the report's). */
export interface ArithmeticPartOverview {
  purposeCounts: Record<ArithmeticPurpose, number>
  /** The comfort level the planner chose the part's term counts by, when it recorded one */
  comfortLevel?: number
}

export function arithmeticPartOverview(part: SessionPart): ArithmeticPartOverview {
  const purposeCounts: Record<ArithmeticPurpose, number> = {
    focus: 0,
    reinforce: 0,
    review: 0,
    challenge: 0,
  }
  const slots = arithmeticSlotsOf(part)
  for (const slot of slots) {
    if (slot.purpose in purposeCounts) purposeCounts[slot.purpose]++
  }
  const comfortLevel = slots[0]?.termCountExplanation?.comfortLevel
  return comfortLevel === undefined ? { purposeCounts } : { purposeCounts, comfortLevel }
}
