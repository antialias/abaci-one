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

import type { PlayerSkillMastery } from '@/db/schema/player-skill-mastery'
import type { SkillCostCalculator } from '@/utils/skillComplexity'
import type { LinearReadinessExplanation } from '../../../../linear-readiness'
import type { LevelInfo, Standing } from '../../../kind'
import { heldTop, type LevelSession, nextLevel } from '../../../ladder'
import type { PartOutline, PlannedPart, PlanSpec } from '../../../planner-registry'
import { buildPacedPart, type PacedLadder, pacedItemCount } from '../paced/build'
import { loadPacedHistoryRows } from '../paced/history-query'
import { HELD_TOP_DETAIL } from '../paced/settings'
import { flashLevelSessionsOf } from './history'
import { FLASH_LEVELS, FLASH_STEPS, flashLevel, flashSecondsPerItem } from './levels'
import { FLASH_ANZAN, type FlashPacing, type FlashPart, parseFlashSettings } from './presentation'

export const FLASH_FLAG = 'practice_kinds.flash_anzan'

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
  return flashLevelSessionsOf(await loadPacedHistoryRows(playerId))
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

/**
 * C44 (= C41): no skill passes Flash's test. The frontier's sentence and
 * progress; Listening, which needs the same test passed, says the same
 * through this (K10).
 */
export function noReadySkillStanding(
  frontier: LinearReadinessExplanation['frontier'] | undefined
): Standing {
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

/** C44 (= C41) when no skill passes its test; C15 for looks-mastered (`HELD_TOP_DETAIL`) */
export function flashStanding(flash: FlashContext | null): Standing {
  if (flash && flash.readySkillIds.size > 0) {
    // Held at the top step three sessions running: Read the abacus's offer and words
    return heldTop(flash.history, FLASH_STEPS)
      ? { state: 'looks-mastered', detail: HELD_TOP_DETAIL }
      : { state: 'ready' }
  }
  return noReadySkillStanding(flash?.frontier)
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

/** Flash's ladder as its part is built: the numbers and pacing of each level */
export const FLASH_LADDER: PacedLadder<{ pacing: FlashPacing }> = {
  presentation: FLASH_ANZAN,
  steps: FLASH_STEPS,
  termsAt: (level) => flashLevel(level).terms,
  secondsPerItemAt: flashSecondsPerItem,
  extraAt: (level) => ({ pacing: { perTermMs: flashLevel(level).perTermMs } }),
}

/**
 * The session's progress preview counts the part at the level asked; a part
 * that runs lower (`buildFlashPart`) holds more items than it said. Only the
 * "Generating N problems" message reads this count; the plan's own counts
 * come from the parts built.
 */
export function flashOutline(spec: PlanSpec, override?: number): PartOutline[] {
  return [
    {
      type: FLASH_ANZAN,
      problemCount: pacedItemCount(spec, FLASH_LADDER, spec.level?.level ?? 1, override),
    },
  ]
}

/**
 * The part at the highest level, at most the one asked, that the kid's ready
 * skills can make (review F1): the paced presentations' one builder
 * (`../paced/build.ts`) on Flash's ladder.
 */
export function buildFlashPart(
  spec: PlanSpec,
  flash: FlashContext,
  costCalculator: SkillCostCalculator | undefined,
  override?: number
): PlannedPart<FlashPart> {
  return buildPacedPart(
    spec,
    flash.readySkills,
    costCalculator,
    FLASH_LADDER,
    override
  ) as PlannedPart<FlashPart>
}
