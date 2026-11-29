/**
 * Friends of 5 and 10's planner (A28.7, A28.8, A34.1): its one history
 * query, its standing (not yet with no target, else ready or looks
 * mastered), its level on the shared ladder, its pace, and its parts. The
 * kid's targets come from `KidFacts.practisingSkillIds`, which arithmetic
 * publishes. Server-only: it reads the database.
 */

import { and, desc, eq } from 'drizzle-orm'
import { db, schema } from '@/db'
import { slimPartsSql } from '../../session-report-batch'
import type { KidFacts, LevelInfo, Standing } from '../kind'
import { nextLevel } from '../ladder'
import type { PartOutline, PartPlanner, PlannedPart, PlanSpec } from '../planner-registry'
import { FRIENDS_KIND, FRIENDS_PRESENTATION, type FriendsPart } from './content'
import { friendsTargetsOf } from './facts'
import {
  type FriendsSession,
  friendsLooksMastered,
  friendsSessionsOf,
  type HistoryRow,
} from './history'
import { FRIENDS_LEVELS, FRIENDS_STEPS, friendsLevel } from './levels'
import { friendsItems } from './plan'
import { parseFriendsSettings } from './presentations'

export const FRIENDS_FLAG = 'practice_kinds.friends'

/** C54 */
const NOT_READY_REASON = 'opens when a friends-of-5 or friends-of-10 skill is in practice.'

/** C15 */
const HELD_TOP_DETAIL = 'At the top level for three sessions in a row.'

/** The plans the history query reads (A28.8) */
const HISTORY_PLANS = 30

export interface FriendsContext {
  /** The sessions of `quickfire`, newest first */
  history: FriendsSession[]
}

async function loadHistory(playerId: string): Promise<FriendsSession[]> {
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
  return friendsSessionsOf(rows as HistoryRow[], FRIENDS_PRESENTATION)
}

/** The level the next session runs at: placed at 1, a nudge, then the ladder */
function levelNow(ctx: FriendsContext, settings: unknown): number {
  const nudge = parseFriendsSettings(settings)?.level
  return nextLevel(ctx.history, 1, FRIENDS_STEPS, nudge)
}

function itemCount(spec: PlanSpec, override?: number): number {
  const { secondsPerItem } = friendsLevel(spec.level?.level ?? 1)
  return override ?? Math.max(2, Math.floor((spec.minutes * 60) / secondsPerItem))
}

export const friendsPlanner: PartPlanner<FriendsContext, FriendsPart> = {
  kind: FRIENDS_KIND,
  flag: FRIENDS_FLAG,

  async loadContext(playerId) {
    return { history: await loadHistory(playerId) }
  },

  standing(ctx, _presentation, facts: KidFacts): Standing {
    const targets = friendsTargetsOf(facts.practisingSkillIds)
    if (targets.length === 0) {
      return { state: 'not-yet', reason: NOT_READY_REASON, code: 'not-ready' }
    }
    return friendsLooksMastered(ctx.history, FRIENDS_STEPS, targets)
      ? { state: 'looks-mastered', detail: HELD_TOP_DETAIL }
      : { state: 'ready' }
  },

  level(ctx, _presentation, settings): LevelInfo {
    const level = levelNow(ctx, settings)
    return {
      level,
      of: FRIENDS_STEPS,
      label: friendsLevel(level).label,
      labels: FRIENDS_LEVELS.map((l) => l.label),
    }
  },

  secondsPerItem: (ctx, _presentation, settings) =>
    friendsLevel(levelNow(ctx, settings)).secondsPerItem,

  outline(spec, _ctx, request): PartOutline[] {
    return [
      {
        type: FRIENDS_PRESENTATION,
        problemCount: itemCount(spec, request.overrideProblemsPerPart),
      },
    ]
  },

  async plan(spec, _ctx, request): Promise<PlannedPart<FriendsPart>[]> {
    const start = performance.now()
    const level = friendsLevel(spec.level?.level ?? 1).level
    const targets = friendsTargetsOf(request.facts.practisingSkillIds)
    const items = friendsItems(targets, itemCount(spec, request.overrideProblemsPerPart))
    request.onProgress?.({
      type: 'plan_part_complete',
      partType: FRIENDS_PRESENTATION,
      problemCount: items.length,
      durationMs: performance.now() - start,
    })
    return [
      {
        kind: FRIENDS_KIND,
        presentation: FRIENDS_PRESENTATION,
        partNumber: spec.firstPartNumber,
        estimatedMinutes: Math.round(spec.minutes),
        gameAfter: spec.part.gameAfter,
        content: { level, targets, items },
      },
    ]
  },
}
