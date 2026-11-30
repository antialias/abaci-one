/**
 * Multiply's planner (multiply-divide §3.4, §4.2, §5, §6, A28.7, A28.8): its
 * one history query, its standing (not yet until three named addition
 * skills are solid; looks mastered only at the full top), its level on the
 * shared ladder capped where the kid's rods or bead skills stop (amendment
 * 11), its pace, its parts, and the one fact it tells Divide
 * (`multiplyLevel`). The kid's skills and rods come from `KidFacts`, which
 * arithmetic publishes; this folder loads none of them. Server-only: it
 * reads the database.
 */

import { and, desc, eq } from 'drizzle-orm'
import { db, schema } from '@/db'
import { slimPartsSql } from '../../session-report-batch'
import type { KidFacts, LevelInfo, Standing } from '../kind'
import { heldTop, nextLevel } from '../ladder'
import type { PartOutline, PartPlanner, PlannedPart } from '../planner-registry'
import { abacusRodsOfFacts, MULTIPLY_NEEDS } from '../soroban/levels'
import { MULTIPLY_KIND, MULTIPLY_PRESENTATION, type MultiplyPart } from './content'
import { type HistoryRow, multiplySessionsOf } from './history'
import { MULTIPLY_LEVELS, MULTIPLY_STEPS, multiplyLevel } from './levels'
import {
  drawMultiplyContent,
  type MultiplyFacts,
  MULTIPLY_MIN_RODS,
  multiplyItemCount,
  multiplyTopOf,
  rodsOf,
  rodsTopOf,
  skillsTopOf,
  tooFewRods,
} from './plan'
import { parseMultiplySettings } from './presentations'

export const MULTIPLY_FLAG = 'practice_kinds.multiply'

/** MU2 */
const notReadyReason = (done: number) =>
  `opens when adding on the abacus is solid: ${done} of 3 skills.`

/** MU7 (amended 2026-11-30): an abacus too narrow for level 1 */
export const tooFewRodsReason = (name: string, rods: number) =>
  `Multiply needs an abacus with at least ${MULTIPLY_MIN_RODS} rods; ${name}'s has ${rods}.`

/** MU7 when the kid's abacus is too narrow for level 1 (no part can be built); else undefined */
export const tooFewRodsOf = (facts: MultiplyFacts, name: string): string | undefined =>
  tooFewRods(facts) ? tooFewRodsReason(name, rodsOf(facts)) : undefined

/** SH2 = C15 */
const HELD_TOP_DETAIL = 'At the top level for three sessions in a row.'

/** The plans the history query reads (A28.8) */
const HISTORY_PLANS = 30

/** The kid's name in a note, when the row has none */
const NO_NAME = 'This child'

/**
 * SH1: the rods hold the ladder (§3.4). The rods and the control to set
 * them are the level panel's own line (`LevelInfo.rods`), right under it
 */
export const rodsCapNote = (top: number) => `Levels past ${top} need a wider abacus.`

/** MU6 (amendment 11, a new copy row): the kid's bead skills hold the ladder */
export const skillsCapNote = (top: number, name: string) =>
  `Levels past ${top} carry into the next rod. They open once ${name} is practising a carry on the abacus, like +9 as +10 − 1.`

export interface MultiplyContext {
  /** The sessions of `abacus`, newest first */
  history: ReturnType<typeof multiplySessionsOf>
  /** The kid's name, for the level panel's note */
  name: string
}

async function loadHistory(playerId: string) {
  const rows = await db
    .select({
      id: schema.sessionPlans.id,
      completedAt: schema.sessionPlans.completedAt,
      parts: slimPartsSql(),
      results: schema.sessionPlans.results,
    })
    .from(schema.sessionPlans)
    .where(
      and(eq(schema.sessionPlans.playerId, playerId), eq(schema.sessionPlans.status, 'completed'))
    )
    .orderBy(desc(schema.sessionPlans.completedAt))
    .limit(HISTORY_PLANS)
  return multiplySessionsOf(rows as HistoryRow[], MULTIPLY_PRESENTATION)
}

async function loadName(playerId: string): Promise<string> {
  const [row] = await db
    .select({ name: schema.players.name })
    .from(schema.players)
    .where(eq(schema.players.id, playerId))
    .limit(1)
  return row?.name || NO_NAME
}

/** The level the next session runs at: level 1, a nudge, then the ladder, up to `top` */
function levelNow(ctx: MultiplyContext, settings: unknown, top: number): number {
  const nudge = parseMultiplySettings(settings)?.level
  return nextLevel(ctx.history, 1, top, nudge)
}

/** The three gate skills that are solid (§4.2) */
const solidNeeds = (facts: KidFacts) =>
  MULTIPLY_NEEDS.filter((id) => facts.learnedSkillIds?.includes(id)).length

/**
 * Why the ladder stops below its top, for the level panel (§3.4, amendment
 * 11); undefined at the full top. The rods' note when they hold it, else the
 * skills'.
 */
export function capNoteOf(facts: MultiplyFacts, name: string): string | undefined {
  // Too narrow for level 1: the standing says so, and no level opens past it
  if (tooFewRods(facts)) return undefined
  const top = multiplyTopOf(facts)
  if (top >= MULTIPLY_STEPS) return undefined
  return rodsTopOf(facts) <= skillsTopOf(facts) ? rodsCapNote(top) : skillsCapNote(top, name)
}

export interface MultiplyBuild {
  level: number
  minutes: number
  partNumber: number
  gameAfter?: boolean
  facts: MultiplyFacts
  /** Items, past the minutes (the dev route's override) */
  itemCount?: number
  random?: () => number
}

/**
 * A Multiply part at a level, from the kid's facts: the planner's own build,
 * and the debug route's (§12.2), which reaches this and nothing else of the
 * folder. A level past what the facts reach is clamped to it.
 */
export function buildMultiplyPart(build: MultiplyBuild): PlannedPart<MultiplyPart> {
  const count = multiplyItemCount(build.level, build.minutes, build.itemCount)
  const content = drawMultiplyContent(
    { level: build.level, count, facts: build.facts },
    build.random
  )
  return {
    kind: MULTIPLY_KIND,
    presentation: MULTIPLY_PRESENTATION,
    partNumber: build.partNumber,
    estimatedMinutes: Math.round(build.minutes),
    gameAfter: build.gameAfter,
    content,
  }
}

/** The ladder's top, for the debug route's check of a requested level */
export { MULTIPLY_STEPS }

export const multiplyPlanner: PartPlanner<MultiplyContext, MultiplyPart> = {
  kind: MULTIPLY_KIND,
  flag: MULTIPLY_FLAG,

  async loadContext(playerId) {
    const [history, name] = await Promise.all([loadHistory(playerId), loadName(playerId)])
    return { history, name }
  },

  // Divide opens on it (§4.3): the ladder's level, no nudge, never past the
  // top the newest part was built under (a level the kid has not played);
  // absent with no history
  facts(ctx): KidFacts {
    if (ctx.history.length === 0) return {}
    const level = nextLevel(ctx.history, 1, MULTIPLY_STEPS)
    const top = ctx.history[0].top
    return { multiplyLevel: top === undefined ? level : Math.min(level, top) }
  },

  standing(ctx, _presentation, facts: KidFacts): Standing {
    if (tooFewRods(facts)) {
      return {
        state: 'not-yet',
        reason: tooFewRodsReason(ctx.name, rodsOf(facts)),
        code: 'not-ready',
        // What holds it back is the rods: the start screen sets them right there
        rods: abacusRodsOfFacts(facts, rodsOf(facts)),
      }
    }
    const done = solidNeeds(facts)
    if (done < MULTIPLY_NEEDS.length) {
      return {
        state: 'not-yet',
        reason: notReadyReason(done),
        code: 'not-ready',
        progress: { done, of: MULTIPLY_NEEDS.length },
      }
    }
    // A capped top is no mastery: the next step is a wider abacus or a new skill (§3.4)
    const top = multiplyTopOf(facts)
    return top === MULTIPLY_STEPS && heldTop(ctx.history, top)
      ? { state: 'looks-mastered', detail: HELD_TOP_DETAIL }
      : { state: 'ready' }
  },

  level(ctx, _presentation, settings, facts): LevelInfo {
    const top = multiplyTopOf(facts)
    const level = levelNow(ctx, settings, top)
    const note = capNoteOf(facts, ctx.name)
    return {
      level,
      of: MULTIPLY_STEPS,
      label: multiplyLevel(level).label,
      labels: MULTIPLY_LEVELS.map((l) => l.label),
      ...(note !== undefined ? { max: top, note } : {}),
      rods: abacusRodsOfFacts(facts, rodsOf(facts)),
    }
  },

  // The level the kid will play: capped as the level panel's is
  secondsPerItem: (ctx, _presentation, settings, facts) =>
    multiplyLevel(levelNow(ctx, settings, facts ? multiplyTopOf(facts) : MULTIPLY_STEPS))
      .secondsPerItem,

  outline(spec, _ctx, request): PartOutline[] {
    return [
      {
        type: MULTIPLY_PRESENTATION,
        problemCount: multiplyItemCount(
          spec.level?.level ?? 1,
          spec.minutes,
          request.overrideProblemsPerPart
        ),
      },
    ]
  },

  async plan(spec, _ctx, request): Promise<PlannedPart<MultiplyPart>[]> {
    // Never an empty part: an abacus too narrow for level 1 builds none
    if (tooFewRods(request.facts)) return []
    const start = performance.now()
    const part = buildMultiplyPart({
      level: spec.level?.level ?? 1,
      minutes: spec.minutes,
      partNumber: spec.firstPartNumber,
      gameAfter: spec.part.gameAfter,
      facts: request.facts,
      itemCount: request.overrideProblemsPerPart,
    })
    request.onProgress?.({
      type: 'plan_part_complete',
      partType: MULTIPLY_PRESENTATION,
      problemCount: part.content.items.length,
      durationMs: performance.now() - start,
    })
    return [part]
  },
}
