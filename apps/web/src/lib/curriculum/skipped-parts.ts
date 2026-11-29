import type { SkippedPart } from '@/db/schema/session-plans'
import { presentationLabelOf } from './parts/presentations'

/**
 * Student-facing copy for a part of the plan that sat out: its readiness gate
 * dropped it, or it was under the 2-minute floor (practice-kinds A28.3).
 * Shared by the planner (its "nothing left to practise" error) and the start
 * modal (the skipped-part note while a plan generates), so both paths read
 * the same. The part is named by its registered label (A28.0: Abacus,
 * Visualize, Linear).
 */
export function partNameOf(type: string): string {
  return presentationLabelOf(type).label
}

export const SKIP_REASONS: Record<SkippedPart['reason'], string> = {
  'not-ready': 'not ready yet',
  vetoed: "you said 'not yet'",
  'no-visual-skills': 'no visual skills yet',
  'too-short': 'too short',
  off: 'turned off',
}

/** e.g. "Linear skipped — not ready yet", "Visualize skipped — too short at 5 min" */
export function describeSkippedPart(part: SkippedPart): string {
  return `${partNameOf(part.type)} skipped — ${part.detail ?? SKIP_REASONS[part.reason] ?? part.reason}`
}
