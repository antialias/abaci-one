/**
 * Times tables' planner (multiply-divide §2, §4.1, L1, §6.4): its one
 * history query, its standing (always ready; looks mastered after three
 * sessions at the top), its level on the shared ladder, its pace, its
 * parts, and the fact it publishes for Multiply and Divide: the kuku lines
 * the kid knows and the lines the drill shows shaky (`KidFacts.tableFacts`).
 * Server-only: it reads the database.
 */

import { and, desc, eq } from 'drizzle-orm'
import { db, schema } from '@/db'
import { slimPartsSql } from '../../session-report-batch'
import type { KidFacts, LevelInfo, Standing } from '../kind'
import { heldTop, nextLevel } from '../ladder'
import type { PartOutline, PartPlanner, PlannedPart } from '../planner-registry'
import { TIMES_TABLES_KIND, TIMES_TABLES_PRESENTATION, type TimesTablesPart } from './content'
import {
  type HistoryRow,
  type TimesTablesSession,
  tableFactsOf,
  timesTablesAllSessionsOf,
  timesTablesSessionsOf,
} from './history'
import { TIMES_TABLES_LEVELS, TIMES_TABLES_STEPS, timesTablesLevel } from './levels'
import { timesTablesItems } from './plan'
import { parseTimesTablesSettings } from './presentations'

export const TIMES_TABLES_FLAG = 'practice_kinds.times_tables'

/** SH2 = C15 */
const HELD_TOP_DETAIL = 'At the top level for three sessions in a row.'

/** The plans the history query reads (A28.8) */
const HISTORY_PLANS = 30

export interface TimesTablesContext {
  /** The ladder's sessions of `quickfire`, newest first (at most 12) */
  history: TimesTablesSession[]
  /** The kuku lines by standing over every session read; null with none */
  tableFacts: { known: string[]; shaky: string[] } | null
}

/** The context from the history rows, newest first (pure: the tests build it from rows) */
export function timesTablesContextOf(rows: readonly HistoryRow[]): TimesTablesContext {
  const all = timesTablesAllSessionsOf(rows, TIMES_TABLES_PRESENTATION)
  return { history: timesTablesSessionsOf(all), tableFacts: tableFactsOf(all) }
}

async function loadContext(playerId: string): Promise<TimesTablesContext> {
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
  return timesTablesContextOf(rows as HistoryRow[])
}

/** The standing (§4.1): always ready; looks mastered when the top was held three sessions */
export function timesTablesStanding(ctx: Pick<TimesTablesContext, 'history'>): Standing {
  return heldTop(ctx.history, TIMES_TABLES_STEPS)
    ? { state: 'looks-mastered', detail: HELD_TOP_DETAIL }
    : { state: 'ready' }
}

/** The level the next session runs at: placed at 1, a nudge, then the ladder */
function levelNow(ctx: TimesTablesContext, settings: unknown): number {
  const nudge = parseTimesTablesSettings(settings)?.level
  return nextLevel(ctx.history, 1, TIMES_TABLES_STEPS, nudge)
}

/** Items for `minutes` at the level's pace (§6.4), or the caller's count */
function itemCount(level: number, minutes: number, override?: number): number {
  const { secondsPerItem } = timesTablesLevel(level)
  return override ?? Math.max(2, Math.floor((minutes * 60) / secondsPerItem))
}

export interface TimesTablesBuild {
  level: number
  minutes: number
  partNumber: number
  gameAfter: boolean
  /** The line ids to deal three times a pass */
  shaky?: readonly string[]
  itemCount?: number
  random?: () => number
}

/** One Times tables part (the planner's build; the debug route builds one directly, §12.2) */
export function buildTimesTablesPart(build: TimesTablesBuild): PlannedPart<TimesTablesPart> {
  const level = timesTablesLevel(build.level).level
  const items = timesTablesItems(
    level,
    itemCount(level, build.minutes, build.itemCount),
    new Set(build.shaky ?? []),
    build.random
  )
  return {
    kind: TIMES_TABLES_KIND,
    presentation: TIMES_TABLES_PRESENTATION,
    partNumber: build.partNumber,
    estimatedMinutes: Math.round(build.minutes),
    gameAfter: build.gameAfter,
    content: { level, items },
  }
}

/** The ladder's top, for the debug route's check of a requested level */
export { TIMES_TABLES_STEPS }

export const timesTablesPlanner: PartPlanner<TimesTablesContext, TimesTablesPart> = {
  kind: TIMES_TABLES_KIND,
  flag: TIMES_TABLES_FLAG,

  async loadContext(playerId) {
    return loadContext(playerId)
  },

  facts(ctx): KidFacts {
    return ctx.tableFacts ? { tableFacts: ctx.tableFacts } : {}
  },

  standing(ctx): Standing {
    return timesTablesStanding(ctx)
  },

  level(ctx, _presentation, settings): LevelInfo {
    const level = levelNow(ctx, settings)
    return {
      level,
      of: TIMES_TABLES_STEPS,
      label: timesTablesLevel(level).label,
      labels: TIMES_TABLES_LEVELS.map((l) => l.label),
    }
  },

  secondsPerItem: (ctx, _presentation, settings) =>
    timesTablesLevel(levelNow(ctx, settings)).secondsPerItem,

  outline(spec, _ctx, request): PartOutline[] {
    return [
      {
        type: TIMES_TABLES_PRESENTATION,
        problemCount: itemCount(
          spec.level?.level ?? 1,
          spec.minutes,
          request.overrideProblemsPerPart
        ),
      },
    ]
  },

  async plan(spec, ctx, request): Promise<PlannedPart<TimesTablesPart>[]> {
    const start = performance.now()
    const part = buildTimesTablesPart({
      level: spec.level?.level ?? 1,
      minutes: spec.minutes,
      partNumber: spec.firstPartNumber,
      gameAfter: spec.part.gameAfter,
      shaky: ctx.tableFacts?.shaky,
      itemCount: request.overrideProblemsPerPart,
    })
    request.onProgress?.({
      type: 'plan_part_complete',
      partType: TIMES_TABLES_PRESENTATION,
      problemCount: part.content.items.length,
      durationMs: performance.now() - start,
    })
    return [part]
  },
}
