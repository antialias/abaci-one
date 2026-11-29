/**
 * Listening's half of arithmetic's planner (A36, K10): its flag, its
 * standing on Flash's, its level on the shared ladder over its own history,
 * its pace and its parts. Arithmetic's planner calls these for the
 * `listening` presentation; nothing else names them. Server-only (the
 * builder generates problems).
 *
 * - Standing: ready when the kid passes Flash's test (some skill is
 *   linear-ready before the vetoes) and Flash's ladder puts them at level 3
 *   or above (`nextLevel` over Flash's history, no nudge; none is level 1).
 *   Not yet for one reason at a time: no skill passing the test says what
 *   Flash says for that kid (C44, `noReadySkillStanding`, one function);
 *   only a Flash level below 3 says C58 with the level they are at. Looks
 *   mastered when held at its own top step three sessions running.
 * - Problems as Flash's: the ready skills only, exactly the level's count.
 */

import type { PlayerSkillMastery } from '@/db/schema/player-skill-mastery'
import type { SkillCostCalculator } from '@/utils/skillComplexity'
import type { LinearReadinessExplanation } from '../../../../linear-readiness'
import type { LevelInfo, Standing } from '../../../kind'
import { heldTop, type LevelSession, nextLevel } from '../../../ladder'
import type { PartOutline, PlannedPart, PlanSpec } from '../../../planner-registry'
import { FLASH_STEPS } from '../flash-anzan/levels'
import { noReadySkillStanding } from '../flash-anzan/planner'
import { buildPacedPart, type PacedLadder, pacedItemCount } from '../paced/build'
import { HELD_TOP_DETAIL } from '../paced/settings'
import {
  LISTENING_LEVELS,
  LISTENING_STEPS,
  listeningLevel,
  listeningSecondsPerItem,
} from './levels'
import {
  LISTENING,
  type ListeningPacing,
  type ListeningPart,
  parseListeningSettings,
} from './presentation'

export const LISTENING_FLAG = 'practice_kinds.listening'

/** The Flash level Listening opens at (A36) */
export const OPENS_AT_FLASH_LEVEL = 3

/** Listening's part of arithmetic's context; null when its flag is off */
export interface ListeningContext {
  /** The ladder's sessions of Listening, newest first */
  history: LevelSession[]
  /** Where Flash's ladder puts the kid now (no nudge; no Flash history is 1) */
  flashLevel: number
  /** Flash's test: linear-ready skills before the vetoes; the problems use only these */
  readySkillIds: ReadonlySet<string>
  /** Where the skills stand when none passes it: Flash's sentence */
  frontier: LinearReadinessExplanation['frontier']
  /** The skills' records, for the constraints */
  readySkills: PlayerSkillMastery[]
}

export function listeningContextOf(
  history: LevelSession[],
  flashHistory: readonly LevelSession[],
  explanation: Pick<LinearReadinessExplanation, 'readyBeforeVetoSkillIds' | 'frontier'>,
  skillMastery: readonly PlayerSkillMastery[]
): ListeningContext {
  const readySkillIds = explanation.readyBeforeVetoSkillIds
  return {
    history,
    flashLevel: nextLevel(flashHistory, 1, FLASH_STEPS),
    readySkillIds,
    frontier: explanation.frontier,
    readySkills: skillMastery.filter((s) => readySkillIds.has(s.skillId)),
  }
}

/** C58, with the Flash level the kid is at: only when the level is what is missing */
function belowFlashLevel(flashLevel: number): Standing {
  return {
    state: 'not-yet',
    code: 'not-ready',
    reason: `opens when Flash reaches level ${OPENS_AT_FLASH_LEVEL}. Flash is at level ${flashLevel}.`,
    progress: { done: Math.min(flashLevel, OPENS_AT_FLASH_LEVEL), of: OPENS_AT_FLASH_LEVEL },
  }
}

export function listeningStanding(ctx: ListeningContext | null): Standing {
  if (!ctx) return belowFlashLevel(1)
  if (ctx.readySkillIds.size === 0) return noReadySkillStanding(ctx.frontier)
  if (ctx.flashLevel < OPENS_AT_FLASH_LEVEL) return belowFlashLevel(ctx.flashLevel)
  return heldTop(ctx.history, LISTENING_STEPS)
    ? { state: 'looks-mastered', detail: HELD_TOP_DETAIL }
    : { state: 'ready' }
}

/** The ladder's level (starts at 1), a grown-up's nudge applied */
export function listeningLevelInfo(ctx: ListeningContext | null, settings: unknown): LevelInfo {
  const nudge = parseListeningSettings(settings)?.level
  const level = nextLevel(ctx?.history ?? [], 1, LISTENING_STEPS, nudge)
  return {
    level,
    of: LISTENING_STEPS,
    label: listeningLevel(level).label,
    labels: LISTENING_LEVELS.map((l) => l.label),
  }
}

/** Seconds an item takes at the level the settings give: numbers × (900 + gap) ms + 6 s */
export function listeningSecondsPerItemOf(ctx: ListeningContext | null, settings: unknown): number {
  return listeningSecondsPerItem(listeningLevelInfo(ctx, settings).level)
}

/** Listening's ladder as its part is built: the numbers and pacing of each level */
export const LISTENING_LADDER: PacedLadder<{ pacing: ListeningPacing }> = {
  presentation: LISTENING,
  steps: LISTENING_STEPS,
  termsAt: (level) => listeningLevel(level).terms,
  secondsPerItemAt: listeningSecondsPerItem,
  extraAt: (level) => {
    const { gapMs, perTermMs } = listeningLevel(level)
    return { pacing: { gapMs, perTermMs } }
  },
}

/** The progress preview's count, at the level asked (as Flash's) */
export function listeningOutline(spec: PlanSpec, override?: number): PartOutline[] {
  return [
    {
      type: LISTENING,
      problemCount: pacedItemCount(spec, LISTENING_LADDER, spec.level?.level ?? 1, override),
    },
  ]
}

/** The part at the highest level, at most the one asked, the ready skills can make (A33 F1) */
export function buildListeningPart(
  spec: PlanSpec,
  readySkills: readonly PlayerSkillMastery[],
  costCalculator: SkillCostCalculator | undefined,
  override?: number
): PlannedPart<ListeningPart> {
  return buildPacedPart(
    spec,
    readySkills,
    costCalculator,
    LISTENING_LADDER,
    override
  ) as PlannedPart<ListeningPart>
}
