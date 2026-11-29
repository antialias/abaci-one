/**
 * Read the abacus's planner (A28.7, A28.8): its one history query, its
 * standing (always ready, else looks-mastered), its level on the shared
 * ladder, its pace, and its parts. Server-only: it reads the database.
 */

import { and, desc, eq } from 'drizzle-orm'
import { db, schema } from '@/db'
import { getFlagConfig } from '@/lib/feature-flags'
import { slimPartsSql } from '../../session-report-batch'
import type { LevelInfo, Standing } from '../kind'
import { heldTop, type LevelSession, nextLevel } from '../ladder'
import type { PartOutline, PartPlanner, PlannedPart, PlanSpec } from '../planner-registry'
import { READ_ABACUS_KIND, type ReadAbacusPart } from './content'
import { type HistoryRow, levelSessionsOf } from './history'
import { READ_ABACUS_LEVELS, READ_ABACUS_STEPS, readAbacusLevel } from './levels'
import { readAbacusItems } from './plan'
import { parseReadAbacusSettings, readAbacusStatic } from './presentations'

export const READ_ABACUS_FLAG = 'practice_kinds.read_abacus'

/** The flag's config: the seconds one item takes (§5.2), tunable live */
const DEFAULT_SECONDS_PER_ITEM = 12

/** C45 */
const HELD_TOP_DETAIL = 'At the top level for three sessions in a row.'

/** The plans the history query reads (A28.8) */
const HISTORY_PLANS = 30

export interface ReadAbacusContext {
  /** The ladder's sessions of `static`, newest first */
  history: LevelSession[]
  secondsPerItem: number
}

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
  return levelSessionsOf(rows as HistoryRow[], readAbacusStatic.id)
}

async function secondsPerItemConfig(): Promise<number> {
  const config = await getFlagConfig<{ secondsPerItem?: unknown } | null>(READ_ABACUS_FLAG, null)
  const seconds = config?.secondsPerItem
  return typeof seconds === 'number' && seconds > 0 ? seconds : DEFAULT_SECONDS_PER_ITEM
}

function itemCount(spec: PlanSpec, ctx: ReadAbacusContext, override?: number): number {
  return override ?? Math.max(2, Math.floor((spec.minutes * 60) / ctx.secondsPerItem))
}

export const readAbacusPlanner: PartPlanner<ReadAbacusContext, ReadAbacusPart> = {
  kind: READ_ABACUS_KIND,
  flag: READ_ABACUS_FLAG,

  async loadContext(playerId) {
    const [history, secondsPerItem] = await Promise.all([
      loadHistory(playerId),
      secondsPerItemConfig(),
    ])
    return { history, secondsPerItem }
  },

  standing: (ctx): Standing =>
    heldTop(ctx.history, READ_ABACUS_STEPS)
      ? { state: 'looks-mastered', detail: HELD_TOP_DETAIL }
      : { state: 'ready' },

  level(ctx, _presentation, settings, facts): LevelInfo {
    const start = Math.min(4, facts.widestAnswerDigits ?? 1)
    const nudge = parseReadAbacusSettings(settings)?.level
    const level = nextLevel(ctx.history, start, READ_ABACUS_STEPS, nudge)
    return {
      level,
      of: READ_ABACUS_STEPS,
      label: readAbacusLevel(level).label,
      labels: READ_ABACUS_LEVELS.map((l) => l.label),
    }
  },

  secondsPerItem: (ctx) => ctx.secondsPerItem,

  outline(spec, ctx, request): PartOutline[] {
    return [
      {
        type: readAbacusStatic.id,
        problemCount: itemCount(spec, ctx, request.overrideProblemsPerPart),
      },
    ]
  },

  async plan(spec, ctx, request): Promise<PlannedPart<ReadAbacusPart>[]> {
    const start = performance.now()
    const level = spec.level?.level ?? 1
    const items = readAbacusItems(level, itemCount(spec, ctx, request.overrideProblemsPerPart))
    request.onProgress?.({
      type: 'plan_part_complete',
      partType: readAbacusStatic.id,
      problemCount: items.length,
      durationMs: performance.now() - start,
    })
    return [
      {
        kind: READ_ABACUS_KIND,
        presentation: 'static',
        partNumber: spec.firstPartNumber,
        estimatedMinutes: Math.round(spec.minutes),
        gameAfter: spec.part.gameAfter,
        content: { level, items },
      },
    ]
  },
}
