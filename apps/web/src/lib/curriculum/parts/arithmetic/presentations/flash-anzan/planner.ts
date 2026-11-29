/**
 * Flash's half of arithmetic's planner (K8): its flag, its one history
 * query, its standing, its level on the shared ladder, its pace and its
 * parts. Arithmetic's planner calls these for the `flash_anzan`
 * presentation; nothing else names them. Server-only: it reads the database.
 *
 * - Standing: ready when some skill is linear-ready before the teacher's
 *   vetoes (`explainLinearReadiness`), whatever `linear_readiness.enabled`
 *   says; else not-yet with C44 (= C41), the frontier's sentence.
 * - Problems use only those skills, with exactly the level's term count.
 */

import { and, desc, eq } from 'drizzle-orm'
import { db, schema } from '@/db'
import type { PlayerSkillMastery } from '@/db/schema/player-skill-mastery'
import type { ProblemSlot } from '@/db/schema/session-plans'
import type { SkillCostCalculator } from '@/utils/skillComplexity'
import type { LinearReadinessExplanation } from '../../../../linear-readiness'
import { generateProblemFromConstraints } from '../../../../problem-generator'
import { slimPartsSql } from '../../../../session-report-batch'
import type { LevelInfo, Standing } from '../../../kind'
import { heldTop, type LevelSession, nextLevel } from '../../../ladder'
import type { PartOutline, PlannedPart, PlanSpec } from '../../../planner-registry'
import { buildConstraintsFromPracticingSkills } from '../../plan'
import { type FlashHistoryRow, flashLevelSessionsOf } from './history'
import { FLASH_LEVELS, FLASH_STEPS, flashLevel, flashSecondsPerItem } from './levels'
import { FLASH_ANZAN, type FlashPart, parseFlashSettings } from './presentation'

export const FLASH_FLAG = 'practice_kinds.flash_anzan'

/** The plans the history query reads (A28.8) */
const HISTORY_PLANS = 30

/** Flash's part of arithmetic's context; null when its flag is off */
export interface FlashContext {
  /** The ladder's sessions of Flash, newest first */
  history: LevelSession[]
  /** Linear-ready skills before the teacher's vetoes: Flash's problems use only these */
  readySkillIds: ReadonlySet<string>
  frontier: LinearReadinessExplanation['frontier']
  /** The skills' records, for the constraints (session load only) */
  readySkills: PlayerSkillMastery[]
}

export async function loadFlashHistory(playerId: string): Promise<LevelSession[]> {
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
  return flashLevelSessionsOf(rows as FlashHistoryRow[])
}

export function flashContextOf(
  history: LevelSession[],
  explanation: LinearReadinessExplanation,
  skillMastery: readonly PlayerSkillMastery[]
): FlashContext {
  const readySkillIds = explanation.readyBeforeVetoSkillIds
  return {
    history,
    readySkillIds,
    frontier: explanation.frontier,
    readySkills: skillMastery.filter((s) => readySkillIds.has(s.skillId)),
  }
}

/** C44 (= C41): the frontier's sentence and progress */
/** Read the abacus's detail for the same offer (C15) */
const HELD_TOP_DETAIL = 'At the top level for three sessions in a row.'

export function flashStanding(flash: FlashContext | null): Standing {
  if (flash && flash.readySkillIds.size > 0) {
    // Held at the top step three sessions running: Read the abacus's offer and words
    return heldTop(flash.history, FLASH_STEPS)
      ? { state: 'looks-mastered', detail: HELD_TOP_DETAIL }
      : { state: 'ready' }
  }
  const frontier = flash?.frontier
  if (!frontier) {
    return { state: 'not-yet', code: 'not-ready', reason: 'no skill is marked ready for it yet.' }
  }
  return {
    state: 'not-yet',
    code: 'not-ready',
    reason: `opens when ${frontier.name} are practiced and mastered. ${frontier.solidCount} of ${frontier.total} there.`,
    progress: { done: frontier.solidCount, of: frontier.total },
  }
}

/** The ladder's level (starts at 1), a grown-up's nudge applied */
export function flashLevelInfo(flash: FlashContext | null, settings: unknown): LevelInfo {
  const nudge = parseFlashSettings(settings)?.level
  const level = nextLevel(flash?.history ?? [], 1, FLASH_STEPS, nudge)
  return {
    level,
    of: FLASH_STEPS,
    label: flashLevel(level).label,
    labels: FLASH_LEVELS.map((l) => l.label),
  }
}

/** Seconds an item takes at the level the settings give: numbers × seconds each + 6 */
export function flashSecondsPerItemOf(flash: FlashContext | null, settings: unknown): number {
  return flashSecondsPerItem(flashLevelInfo(flash, settings).level)
}

function itemCount(spec: PlanSpec, override?: number): number {
  const level = spec.level?.level ?? 1
  return override ?? Math.max(2, Math.floor((spec.minutes * 60) / flashSecondsPerItem(level)))
}

export function flashOutline(spec: PlanSpec, override?: number): PartOutline[] {
  return [{ type: FLASH_ANZAN, problemCount: itemCount(spec, override) }]
}

/**
 * The part: `count` problems of exactly the level's terms, on the ready
 * skills alone, at arithmetic's digit range; its level and pacing stored on it
 */
export function buildFlashPart(
  spec: PlanSpec,
  flash: FlashContext,
  costCalculator: SkillCostCalculator | undefined,
  override?: number
): PlannedPart<FlashPart> {
  const level = flashLevel(spec.level?.level ?? 1)
  const base = buildConstraintsFromPracticingSkills(flash.readySkills)
  const constraints = {
    allowedSkills: base.allowedSkills,
    targetSkills: base.targetSkills,
    forbiddenSkills: base.forbiddenSkills,
    termCount: { min: level.terms, max: level.terms },
    digitRange: { min: 1, max: 2 },
  }
  const count = itemCount(spec, override)
  const slots: ProblemSlot[] = Array.from({ length: count }, (_, index) => ({
    slotId: crypto.randomUUID(),
    index,
    purpose: 'focus',
    constraints,
    problem: generateProblemFromConstraints(constraints, costCalculator),
  }))
  return {
    kind: 'arithmetic',
    partNumber: spec.firstPartNumber,
    type: FLASH_ANZAN,
    presentation: FLASH_ANZAN,
    format: 'vertical',
    useAbacus: false,
    slots,
    estimatedMinutes: Math.round(spec.minutes),
    gameAfter: spec.part.gameAfter,
    level: level.level,
    pacing: { perTermMs: level.perTermMs },
  }
}
