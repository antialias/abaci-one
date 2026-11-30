/**
 * Number size's half of arithmetic's planner (number size N1, N3, N5): what
 * the size level of the Abacus, Visualize and Linear parts is, why it does or
 * does not stretch, and the request a part is built with. Arithmetic's
 * planner loads the inputs (when the flag is on) and calls these; pure.
 *
 * - The ladder runs on the stretch tries alone (`history.ts`).
 * - Abacus is capped by the kid's rods: a term may have at most `rods − 1`
 *   digits. Visualize and Linear are capped by the level Abacus's own
 *   history gives (no nudge), and stretch only while below it.
 * - A presentation stretches when its entry is ready (`entry.ts`) and its
 *   level is under its cap.
 */

import type { PlayerSkillMastery } from '@/db/schema/player-skill-mastery'
import type { ProblemConstraints } from '@/db/schema/session-plans'
import { widestTermDigitsOf } from '../../../abacus-rods'
import type { LinearReadinessExplanation } from '../../../linear-readiness'
import type { LevelInfo } from '../../kind'
import { type LevelSession, nextLevel } from '../../ladder'
import type { PacedHistoryRow } from '../presentations/paced/history'
import type { PartSizeRequest } from './build'
import {
  SIZE_PRESENTATIONS,
  type SizeConfig,
  type SizeEntry,
  type SizeHistoryTry,
  type SizePresentation,
  sizeEntry,
} from './entry'
import { sizeLevelSessionsOf } from './history'
import {
  levelCapForDigits,
  SIZE_LABELS,
  SIZE_STEPS,
  sizeDigitsAt,
  sizeLabel,
  stretchDigitsAt,
} from './levels'
import { sizeNudgeOf } from './settings'

/** Number size's part of arithmetic's context; null when its flag is off */
export interface SizeContext {
  config: SizeConfig
  /** The kid's rods (`abacusRodsOf`) */
  rods: number
  /** Linear-ready before the teacher's vetoes, and in practice: what a stretch problem uses */
  solidSkillIds: ReadonlySet<string>
  entries: Readonly<Record<SizePresentation, SizeEntry>>
  /** Each presentation's ladder sessions, newest first */
  histories: Readonly<Record<SizePresentation, LevelSession[]>>
}

/** The solid set: `readyBeforeVetoSkillIds` ∩ the skills in practice (N2) */
export function solidSkillIdsOf(
  explanation: Pick<LinearReadinessExplanation, 'readyBeforeVetoSkillIds'>,
  activeSkillIds: Iterable<string>
): Set<string> {
  const active = new Set(activeSkillIds)
  return new Set([...explanation.readyBeforeVetoSkillIds].filter((id) => active.has(id)))
}

export function sizeContextOf(params: {
  config: SizeConfig
  rods: number
  rows: readonly PacedHistoryRow[]
  explanation: Pick<LinearReadinessExplanation, 'readyBeforeVetoSkillIds' | 'frontier'>
  activeSkills: readonly Pick<PlayerSkillMastery, 'skillId'>[]
  /** Arithmetic's recent counted tries, newest first; null when the load read none */
  history: readonly SizeHistoryTry[] | null
}): SizeContext {
  const { config, rods, rows, explanation, history } = params
  const solidSkillIds = solidSkillIdsOf(
    explanation,
    params.activeSkills.map((s) => s.skillId)
  )
  const entries = {} as Record<SizePresentation, SizeEntry>
  const histories = {} as Record<SizePresentation, LevelSession[]>
  for (const presentation of SIZE_PRESENTATIONS) {
    entries[presentation] = sizeEntry({
      presentation,
      solidSkillIds,
      frontier: explanation.frontier,
      history,
      config,
    })
    histories[presentation] = sizeLevelSessionsOf(rows, presentation)
  }
  return { config, rods, solidSkillIds, entries, histories }
}

/** How a presentation stands on the size ladder, and what its part is built with */
export interface SizePlan {
  info: LevelInfo
  level: number
  /** The highest level it may run at: rods for Abacus, Abacus's history for the head */
  cap: number
  /** The stretch problems' width; null when the part does not stretch */
  stretchDigits: number | null
}

const ORDINALS: Record<number, string> = {
  2: 'second',
  3: 'third',
  4: 'fourth',
  5: 'fifth',
  6: 'sixth',
  7: 'seventh',
  8: 'eighth',
  9: 'ninth',
  10: 'tenth',
}

/** C86: how the level moves while it stretches */
function stretchingNote(digits: number, share: number): string {
  const every = Math.max(2, Math.round(1 / share))
  return `Every ${ORDINALS[every] ?? `${every}th`} problem or so reaches into ${digits}-digit numbers. Nine right out of ten makes that the usual size.`
}

/** C90: the kid's rods hold Abacus where it is */
function rodsNote(rods: number): string {
  const digits = widestTermDigitsOf(rods)
  return `Numbers wider than ${digits} digits need an abacus with more than ${rods} rods. The abacus is set to ${rods} rods; a grown-up can change it in Abacus Studio.`
}

/** C91: the head never goes wider than the beads */
const BEHIND_ABACUS: Record<Exclude<SizePresentation, 'abacus'>, string> = {
  visualization: 'Visualize goes wider once Abacus has.',
  linear: 'Linear goes wider once Abacus has.',
}

/** C89 */
const AT_TOP = 'The widest numbers this practice has.'

/** The level, its cap and its stretch for one presentation, a grown-up's nudge applied */
export function sizePlanOf(
  size: SizeContext,
  presentation: SizePresentation,
  settings: unknown
): SizePlan {
  const own = nextLevel(size.histories[presentation], 1, SIZE_STEPS, sizeNudgeOf(settings))
  const cap =
    presentation === 'abacus'
      ? levelCapForDigits(widestTermDigitsOf(size.rods))
      : nextLevel(size.histories.abacus, 1, SIZE_STEPS)
  const level = Math.min(own, cap)
  const entry = size.entries[presentation]
  const stretchDigits = entry.ready && level < cap ? stretchDigitsAt(level) : null
  const note =
    level >= SIZE_STEPS
      ? AT_TOP
      : level >= cap
        ? presentation === 'abacus'
          ? rodsNote(size.rods)
          : BEHIND_ABACUS[presentation]
        : !entry.ready
          ? entry.reason
          : stretchingNote(stretchDigits ?? sizeDigitsAt(level + 1), size.config.stretchShare)
  return {
    info: {
      level,
      of: SIZE_STEPS,
      label: sizeLabel(level),
      labels: SIZE_LABELS,
      note,
      ...(cap < SIZE_STEPS ? { max: cap } : {}),
    },
    level,
    cap,
    stretchDigits,
  }
}

/** The solid skills a part may stretch with: the solid set within the part's own allowed skills */
function stretchSkillsOf(
  solidSkillIds: ReadonlySet<string>,
  partAllowed: ProblemConstraints['allowedSkills']
): NonNullable<ProblemConstraints['allowedSkills']> | null {
  const skills: Record<string, Record<string, boolean>> = {}
  let any = false
  for (const id of solidSkillIds) {
    const [category, key] = id.split('.')
    if (!category || !key) continue
    const allowed = (partAllowed as Record<string, Record<string, boolean>> | undefined)?.[
      category
    ]?.[key]
    if (allowed !== true) continue
    skills[category] ??= {}
    skills[category][key] = true
    any = true
  }
  return any ? (skills as NonNullable<ProblemConstraints['allowedSkills']>) : null
}

/**
 * What the part is built with, or undefined for today's part (level 1, no
 * stretch): the ordinary width, and the stretch when the plan stretches and
 * some solid skill is one the part itself allows
 */
export function partSizeRequestOf(
  plan: SizePlan,
  size: SizeContext,
  partAllowed: ProblemConstraints['allowedSkills']
): PartSizeRequest | undefined {
  const skills =
    plan.stretchDigits !== null ? stretchSkillsOf(size.solidSkillIds, partAllowed) : null
  if (plan.level === 1 && !skills) return undefined
  return {
    digits: sizeDigitsAt(plan.level),
    ...(skills && plan.stretchDigits !== null
      ? {
          stretch: {
            digits: plan.stretchDigits,
            share: size.config.stretchShare,
            allowedSkills: skills,
          },
        }
      : {}),
  }
}

/** The stored part's `size`, from what was built; undefined when it is today's */
export function partSizeOf(
  plan: SizePlan,
  request: PartSizeRequest | undefined,
  slots: readonly { stretch?: { digits: number } }[]
):
  | { level: number; digits: number; stretch: { digits: number; count: number } | null }
  | undefined {
  const count = slots.filter((s) => s.stretch).length
  if (plan.level === 1 && count === 0) return undefined
  return {
    level: plan.level,
    digits: sizeDigitsAt(plan.level),
    stretch: count > 0 && request?.stretch ? { digits: request.stretch.digits, count } : null,
  }
}
