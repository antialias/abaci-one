import type { SkippedPart } from '@/db/schema/session-plans'
import { kindPresentationLabelOf, presentationLabelOf } from './parts/presentations'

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

/**
 * A sat-out part's name through its own kind, read from its key
 * (`${kind}:${presentation}`), as two kinds may share a presentation id; a
 * part without a key is named by its type.
 */
function skippedNameOf(part: SkippedPart): string {
  const at = part.key?.indexOf(':') ?? -1
  if (!part.key || at < 0) return partNameOf(part.type)
  return kindPresentationLabelOf(part.key.slice(0, at), part.key.slice(at + 1)).label
}

export const SKIP_REASONS: Record<SkippedPart['reason'], string> = {
  'not-ready': 'not ready yet',
  vetoed: "you said 'not yet'",
  'no-visual-skills': 'no visual skills yet',
  'no-skills': 'no skills turned on',
  'too-short': 'too short',
  off: 'turned off',
}

/** e.g. "Linear skipped — not ready yet", "Visualize skipped — too short at 5 min" */
export function describeSkippedPart(part: SkippedPart): string {
  return `${skippedNameOf(part)} skipped — ${part.detail ?? SKIP_REASONS[part.reason] ?? part.reason}`
}

/** The reasons the bundle before K6a-1 has words for. */
const LEGACY_REASONS: ReadonlySet<SkippedPart['reason']> = new Set([
  'not-ready',
  'vetoed',
  'no-visual-skills',
])

/**
 * The sit-outs an open tab on the previous bundle can name. That bundle looks
 * the reason up in its own table, which has no `too-short` or `off`, and would
 * print "skipped — undefined". Wire fields the previous bundle reads carry only
 * these; every sit-out travels alongside as `satOut` (and in the trace,
 * `summary.composition.satOut`).
 */
export function legacySkippedParts(parts: readonly SkippedPart[]): SkippedPart[] {
  return parts.filter((p) => LEGACY_REASONS.has(p.reason))
}
