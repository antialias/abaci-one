/**
 * Divide's planner (multiply-divide §3.4, §4.3, §5 L3, §6): its one history
 * query, its standing (not yet until Multiply reaches level 6, then until
 * the three subtraction skills are solid; looks mastered only at the full
 * top), its level on the shared ladder bounded by the kid's rods, its pace,
 * and its parts. Reads `KidFacts.multiplyLevel` (Multiply's planner
 * publishes it; absent = level 1), `solidSkillIds`, `practisingSkillIds`,
 * `tableFacts` and `abacusRods`. Server-only: it reads the database.
 */

import { and, desc, eq } from 'drizzle-orm'
import { db, schema } from '@/db'
import { abacusRodsOf } from '../../abacus-rods'
import { slimPartsSql } from '../../session-report-batch'
import type { KidFacts, LevelInfo, Standing } from '../kind'
import { heldTop, type LevelSession, nextLevel } from '../ladder'
import type { PartOutline, PartPlanner, PlannedPart } from '../planner-registry'
import { DIVIDE_NEEDS } from '../soroban/levels'
import { DIVIDE_KIND, DIVIDE_PRESENTATION, type DividePart } from './content'
import { capNote, HELD_TOP_DETAIL, notYetByMultiply, notYetByRods, notYetBySkills } from './copy'
import { divideSessionsOf, type HistoryRow } from './history'
import { DIVIDE_LEVELS, DIVIDE_STEPS, divideLevel } from './levels'
import { divideContent, divideFit, rodsOfFacts } from './plan'
import { parseDivideSettings } from './presentations'

export const DIVIDE_FLAG = 'practice_kinds.divide'

/** Multiply's "1×2" step: the kid has done 2×1 with carries (§4.3) */
export const DIVIDE_NEEDS_MULTIPLY_LEVEL = 6

/** The plans the history query reads (A28.8) */
const HISTORY_PLANS = 30

export interface DivideContext {
  /** The sessions of the Divide part, newest first */
  history: LevelSession[]
  /** The kid's name, for the cap note (SH1) */
  name: string
  /** The rods of the kid's abacus (`abacusRodsOf`), which every answer below is for */
  rods: number
}

/** The facts with the rods the context read: the level offered, its note, pace and part agree */
const withRods = (ctx: DivideContext, facts: KidFacts): KidFacts => ({
  ...facts,
  abacusRods: ctx.rods,
})

async function loadHistory(playerId: string): Promise<LevelSession[]> {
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
  return divideSessionsOf(rows as HistoryRow[])
}

async function loadName(playerId: string): Promise<string> {
  const [row] = await db
    .select({ name: schema.players.name })
    .from(schema.players)
    .where(eq(schema.players.id, playerId))
    .limit(1)
  return row?.name ?? 'This'
}

/**
 * Where the kid stands (§4.3), pure: Multiply's level first, then the three
 * subtraction skills; looks mastered only on holding the full top (a capped
 * top stays ready, and the panel's note says why, §3.4)
 */
export function divideStanding(history: readonly LevelSession[], facts: KidFacts): Standing {
  // An abacus too narrow for level 1: nothing to run, whatever else stands
  const fit = divideFit(rodsOfFacts(facts))
  if (fit === 0) {
    return { state: 'not-yet', code: 'not-ready', reason: notYetByRods(DIVIDE_LEVELS[0].rodsFor) }
  }
  const multiplyLevel = facts.multiplyLevel ?? 1
  if (multiplyLevel < DIVIDE_NEEDS_MULTIPLY_LEVEL) {
    return {
      state: 'not-yet',
      code: 'not-ready',
      reason: notYetByMultiply(multiplyLevel),
      progress: {
        done: Math.min(multiplyLevel, DIVIDE_NEEDS_MULTIPLY_LEVEL),
        of: DIVIDE_NEEDS_MULTIPLY_LEVEL,
      },
    }
  }
  const solid = DIVIDE_NEEDS.filter((id) => facts.solidSkillIds?.includes(id)).length
  if (solid < DIVIDE_NEEDS.length) {
    return {
      state: 'not-yet',
      code: 'not-ready',
      reason: notYetBySkills(solid),
      progress: { done: solid, of: DIVIDE_NEEDS.length },
    }
  }
  return fit === DIVIDE_STEPS && heldTop(history, DIVIDE_STEPS)
    ? { state: 'looks-mastered', detail: HELD_TOP_DETAIL }
    : { state: 'ready' }
}

/**
 * The level the next session runs at: placed at 1, a nudge, then the
 * ladder, never past what the rods fit (`steps` = fit, §3.4)
 */
function levelNow(history: readonly LevelSession[], settings: unknown, steps: number): number {
  const nudge = parseDivideSettings(settings)?.level
  return nextLevel(history, 1, Math.max(1, steps), nudge)
}

/** Where the ladder stands, its cap and the cap's note (§3.4) */
export function divideLevelInfo(
  history: readonly LevelSession[],
  settings: unknown,
  facts: KidFacts,
  name: string
): LevelInfo {
  const rods = rodsOfFacts(facts)
  const fit = divideFit(rods)
  const level = levelNow(history, settings, fit)
  return {
    level,
    of: DIVIDE_STEPS,
    label: divideLevel(level).label,
    labels: DIVIDE_LEVELS.map((l) => l.label),
    ...(fit < DIVIDE_STEPS ? { max: Math.max(1, fit), note: capNote(fit, name, rods) } : {}),
  }
}

function itemCount(level: number, minutes: number, override?: number): number {
  const { secondsPerItem } = divideLevel(level)
  return override ?? Math.max(2, Math.floor((minutes * 60) / secondsPerItem))
}

/** What a Divide part is built from */
export interface DivideBuild {
  level: number
  minutes: number
  partNumber: number
  gameAfter?: boolean
  facts: KidFacts
  itemCount?: number
  random?: () => number
}

/**
 * One Divide part (the planner's, and the debug route's `divide` preset,
 * which builds it directly: no standing, no flag, §12.2)
 */
export function buildDividePart(build: DivideBuild): PlannedPart<DividePart> {
  const rods = rodsOfFacts(build.facts)
  const content = divideContent(
    {
      level: build.level,
      rods,
      count: itemCount(build.level, build.minutes, build.itemCount),
      facts: build.facts,
    },
    build.random
  )
  return {
    kind: DIVIDE_KIND,
    presentation: DIVIDE_PRESENTATION,
    partNumber: build.partNumber,
    estimatedMinutes: Math.round(build.minutes),
    gameAfter: build.gameAfter,
    content,
  }
}

/** The ladder's top, for the debug route's check of a requested level */
export { DIVIDE_STEPS }

export const dividePlanner: PartPlanner<DivideContext, DividePart> = {
  kind: DIVIDE_KIND,
  flag: DIVIDE_FLAG,
  // Divide opens on Multiply's level (§4.3): without Multiply it never could
  needs: ['multiply'],

  async loadContext(playerId) {
    const [history, name, rods] = await Promise.all([
      loadHistory(playerId),
      loadName(playerId),
      abacusRodsOf(playerId),
    ])
    return { history, name, rods }
  },

  standing: (ctx, _presentation, facts) => divideStanding(ctx.history, withRods(ctx, facts)),

  level: (ctx, _presentation, settings, facts) =>
    divideLevelInfo(ctx.history, settings, withRods(ctx, facts), ctx.name),

  // The level the part will run: the ladder's, held at what the rods fit
  secondsPerItem: (ctx, _presentation, settings) =>
    divideLevel(levelNow(ctx.history, settings, divideFit(ctx.rods))).secondsPerItem,

  outline(spec, ctx, request): PartOutline[] {
    // Never an empty part: an abacus too narrow for level 1 has none
    if (divideFit(ctx.rods) === 0) return []
    const level = spec.level?.level ?? 1
    return [
      {
        type: DIVIDE_PRESENTATION,
        problemCount: itemCount(level, spec.minutes, request.overrideProblemsPerPart),
      },
    ]
  },

  async plan(spec, ctx, request): Promise<PlannedPart<DividePart>[]> {
    if (divideFit(ctx.rods) === 0) return []
    const start = performance.now()
    const part = buildDividePart({
      level: spec.level?.level ?? 1,
      minutes: spec.minutes,
      partNumber: spec.firstPartNumber,
      gameAfter: spec.part.gameAfter,
      facts: withRods(ctx, request.facts),
      itemCount: request.overrideProblemsPerPart,
    })
    request.onProgress?.({
      type: 'plan_part_complete',
      partType: DIVIDE_PRESENTATION,
      problemCount: part.content.items.length,
      durationMs: performance.now() - start,
    })
    return [part]
  },
}
