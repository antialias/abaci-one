/**
 * The debug route's `divide` preset's body options (multiply-divide §12.2):
 * `level` (1 … 10), `rods` (1 … 21, the value the part is built with; the
 * kid's own setting is not touched), `facts` (`{ solid?, practising? }`,
 * skill ids that drive the generator); anything else is an error the
 * route answers with a 400. And the part, built directly (no standing, no
 * flag) from the kid's facts with the options laid over them.
 */

import type { KidFacts } from '../kind'
import type { PlannedPart } from '../planner-registry'
import type { DividePart } from './content'
import { DIVIDE_STEPS } from './levels'
import { buildDividePart } from './planner'

export const DEBUG_MAX_RODS = 21

export interface DivideDebugOptions {
  level: number
  rods?: number
  solid?: string[]
  practising?: string[]
}

const isIntIn = (v: unknown, lo: number, hi: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi

const isIds = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((s) => typeof s === 'string')

/** The body's options for the `divide` preset, or the 400's message */
export function divideDebugOptionsOf(body: {
  level?: unknown
  rods?: unknown
  facts?: unknown
}): DivideDebugOptions | { error: string } {
  if (body.level !== undefined && !isIntIn(body.level, 1, DIVIDE_STEPS)) {
    return { error: `level: Divide has levels 1 to ${DIVIDE_STEPS}` }
  }
  if (body.rods !== undefined && !isIntIn(body.rods, 1, DEBUG_MAX_RODS)) {
    return { error: `rods: 1 to ${DEBUG_MAX_RODS}` }
  }
  const facts = body.facts
  if (facts !== undefined) {
    if (typeof facts !== 'object' || facts === null || Array.isArray(facts)) {
      return { error: 'facts: { solid?: string[], practising?: string[] }' }
    }
    const { solid, practising } = facts as { solid?: unknown; practising?: unknown }
    if (
      (solid !== undefined && !isIds(solid)) ||
      (practising !== undefined && !isIds(practising))
    ) {
      return { error: 'facts: { solid?: string[], practising?: string[] }' }
    }
  }
  const { solid, practising } = (facts ?? {}) as { solid?: string[]; practising?: string[] }
  return {
    level: (body.level as number | undefined) ?? 1,
    ...(body.rods !== undefined ? { rods: body.rods as number } : {}),
    ...(solid ? { solid } : {}),
    ...(practising ? { practising } : {}),
  }
}

/** The kid's facts with the options laid over them */
function debugFactsOf(facts: KidFacts, options: DivideDebugOptions): KidFacts {
  return {
    ...facts,
    ...(options.rods !== undefined ? { abacusRods: options.rods } : {}),
    ...(options.solid ? { solidSkillIds: options.solid } : {}),
    ...(options.practising ? { practisingSkillIds: options.practising } : {}),
  }
}

/** The `divide` preset's part, in the place a held part keeps */
export function debugDividePart(
  options: DivideDebugOptions,
  facts: KidFacts,
  held: { minutes: number; partNumber: number; gameAfter?: boolean }
): PlannedPart<DividePart> {
  return buildDividePart({ level: options.level, ...held, facts: debugFactsOf(facts, options) })
}
