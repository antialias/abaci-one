/**
 * Counting by's planner (counting by CB4, CB5.2, CB6, A28.7, A28.8): its one
 * history query, its standing (not yet with no skill in practice, else ready
 * or looks mastered), its level on the shared ladder, its pace, and its
 * parts. The kid's skills, weak skills and rods come from `KidFacts`, which
 * arithmetic publishes; this folder loads none of them. Server-only: it
 * reads the database.
 */

import { and, desc, eq } from 'drizzle-orm'
import { db, schema } from '@/db'
import { slimPartsSql } from '../../session-report-batch'
import type { KidFacts, LevelInfo, Standing } from '../kind'
import { heldTop, nextLevel } from '../ladder'
import type { PartOutline, PartPlanner, PlannedPart } from '../planner-registry'
import { COUNTING_KIND, COUNTING_PRESENTATION, type CountingPart } from './content'
import {
  type CountingSession,
  countingSessionsOf,
  type HistoryRow,
  secondsPerAdditionOf,
} from './history'
import { COUNTING_LEVELS, COUNTING_STEPS, countingLevel, secondsPerStretch } from './levels'
import { countingItemCount, drawCountingContent } from './plan'
import { parseCountingSettings } from './presentations'

export const COUNTING_FLAG = 'practice_kinds.counting_by'

/** C64 */
const NOT_READY_REASON = 'opens when an abacus skill is in practice.'

/** C15 */
const HELD_TOP_DETAIL = 'At the top level for three sessions in a row.'

/** The plans the history query reads (A28.8) */
const HISTORY_PLANS = 30

export interface CountingContext {
  /** The sessions of `chain`, newest first */
  history: CountingSession[]
}

async function loadHistory(playerId: string): Promise<CountingSession[]> {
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
  return countingSessionsOf(rows as HistoryRow[], COUNTING_PRESENTATION)
}

/**
 * Where a kid with no history starts (CB4, A39): level 1 ("By 2s and 5s");
 * 2 with a ten complement in practice; never higher. (Before A39 a five
 * complement placed a kid on "By 2s and 5s", which is now the first level.)
 */
export function countingPlacement(practisingSkillIds: readonly string[] | undefined): number {
  const ids = practisingSkillIds ?? []
  return ids.some((id) => id.startsWith('tenComplements.')) ? 2 : 1
}

/** The level the next session runs at: placed, a nudge, then the ladder */
function levelNow(ctx: CountingContext, settings: unknown, facts: KidFacts): number {
  const nudge = parseCountingSettings(settings)?.level
  return nextLevel(ctx.history, countingPlacement(facts.practisingSkillIds), COUNTING_STEPS, nudge)
}

export interface CountingBuild {
  level: number
  minutes: number
  partNumber: number
  gameAfter?: boolean
  facts: Pick<KidFacts, 'practisingSkillIds' | 'weakSkillIds' | 'abacusRods'>
  /** Defaults to the level's pace (no history) */
  secondsPerAddition?: number
  /** Stretches, past the minutes (the dev route's override) */
  itemCount?: number
  random?: () => number
}

/**
 * A Counting by part at a level, from the kid's facts: the planner's own
 * build, and the debug route's (counting by CB9), which reaches this and
 * nothing else of the folder. A level off the ladder is clamped to it.
 */
export function buildCountingPart(build: CountingBuild): PlannedPart<CountingPart> {
  const level = countingLevel(build.level).level
  const secondsPerAddition =
    build.secondsPerAddition ?? countingLevel(level).defaultSecondsPerAddition
  const content = drawCountingContent(
    {
      level,
      itemCount: countingItemCount(level, build.minutes, secondsPerAddition, build.itemCount),
      secondsPerAddition,
      facts: build.facts,
    },
    build.random
  )
  return {
    kind: COUNTING_KIND,
    presentation: COUNTING_PRESENTATION,
    partNumber: build.partNumber,
    estimatedMinutes: Math.round(build.minutes),
    gameAfter: build.gameAfter,
    content,
  }
}

/** The ladder's top, for the debug route's check of a requested level */
export { COUNTING_STEPS }

export const countingPlanner: PartPlanner<CountingContext, CountingPart> = {
  kind: COUNTING_KIND,
  flag: COUNTING_FLAG,

  async loadContext(playerId) {
    return { history: await loadHistory(playerId) }
  },

  standing(ctx, _presentation, facts: KidFacts): Standing {
    if (!facts.practisingSkillIds || facts.practisingSkillIds.length === 0) {
      return { state: 'not-yet', reason: NOT_READY_REASON, code: 'not-ready' }
    }
    return heldTop(ctx.history, COUNTING_STEPS)
      ? { state: 'looks-mastered', detail: HELD_TOP_DETAIL }
      : { state: 'ready' }
  },

  level(ctx, _presentation, settings, facts): LevelInfo {
    const level = levelNow(ctx, settings, facts)
    return {
      level,
      of: COUNTING_STEPS,
      label: countingLevel(level).label,
      labels: COUNTING_LEVELS.map((l) => l.label),
    }
  },

  // `secondsPerItem` has no facts, so it reads the level without placement:
  // the nudge, else the ladder from level 1 (the estimate only)
  secondsPerItem(ctx, _presentation, settings) {
    const level = levelNow(ctx, settings, {})
    return secondsPerStretch(countingLevel(level), secondsPerAdditionOf(ctx.history, level))
  },

  outline(spec, ctx, request): PartOutline[] {
    const level = countingLevel(spec.level?.level ?? 1).level
    return [
      {
        type: COUNTING_PRESENTATION,
        problemCount: countingItemCount(
          level,
          spec.minutes,
          secondsPerAdditionOf(ctx.history, level),
          request.overrideProblemsPerPart
        ),
      },
    ]
  },

  async plan(spec, ctx, request): Promise<PlannedPart<CountingPart>[]> {
    const start = performance.now()
    const level = countingLevel(spec.level?.level ?? 1).level
    const part = buildCountingPart({
      level,
      minutes: spec.minutes,
      partNumber: spec.firstPartNumber,
      gameAfter: spec.part.gameAfter,
      facts: request.facts,
      secondsPerAddition: secondsPerAdditionOf(ctx.history, level),
      itemCount: request.overrideProblemsPerPart,
    })
    request.onProgress?.({
      type: 'plan_part_complete',
      partType: COUNTING_PRESENTATION,
      problemCount: part.content.items.length,
      durationMs: performance.now() - start,
    })
    return [part]
  },
}
