/**
 * Number size's half of arithmetic's planner (number size N1, N3, N5): what
 * the size level of the Abacus, Visualize and Linear parts is, why it does or
 * does not stretch, and the request a part is built with. Arithmetic's
 * planner loads the inputs (when the flag is on) and calls these; pure.
 *
 * - The ladder runs on the stretch tries alone (`history.ts`).
 * - Abacus is capped by the kid's rods: a term may have at most `rods − 1`
 *   digits. Visualize and Linear are capped by Abacus's effective level (its
 *   history, its nudge in this plan, its rods cap), so they are never wider
 *   than Abacus, and stretch only while below it.
 * - A presentation stretches when its entry is ready (`entry.ts`), its level
 *   is under its cap, the share is above 0 and some solid skill is one its
 *   part practises. `sizePlanOf` decides that once: the note and the build
 *   request both read its answer.
 */

import { isActive, isVisualReady, type PlayerSkillMastery } from '@/db/schema/player-skill-mastery'
import type { ProblemConstraints } from '@/db/schema/session-plans'
import { widestTermDigitsOf } from '../../../abacus-rods'
import type { LinearReadinessExplanation } from '../../../linear-readiness'
import type { LevelInfo } from '../../kind'
import { type LevelSession, nextLevel } from '../../ladder'
import type { PacedHistoryRow } from '../presentations/paced/history'
import type { PartSizeRequest, StretchRequest } from './build'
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
  /** Whether the rods are saved for this kid (`abacusRodsOf`'s `saved`); absent: not saved */
  rodsSaved?: boolean
  /** Linear-ready before the teacher's vetoes, and in practice: what a stretch problem uses */
  solidSkillIds: ReadonlySet<string>
  entries: Readonly<Record<SizePresentation, SizeEntry>>
  /** Each presentation's ladder sessions, newest first */
  histories: Readonly<Record<SizePresentation, LevelSession[]>>
  /**
   * The skills a stretch problem of each presentation may use: the solid set
   * within the skills that presentation's part practises; null when none
   */
  stretchSkills: Readonly<Record<SizePresentation, AllowedSkills | null>>
  /** The plan's Abacus part's settings (its nudge), when the plan has one */
  abacusSettings: unknown
}

type AllowedSkills = NonNullable<ProblemConstraints['allowedSkills']>

/** The solid set: `readyBeforeVetoSkillIds` ∩ the skills in practice (N2) */
export function solidSkillIdsOf(
  explanation: Pick<LinearReadinessExplanation, 'readyBeforeVetoSkillIds'>,
  activeSkillIds: Iterable<string>
): Set<string> {
  const active = new Set(activeSkillIds)
  return new Set([...explanation.readyBeforeVetoSkillIds].filter((id) => active.has(id)))
}

/**
 * The skill ids each presentation's part practises, as the session load
 * builds its constraints: Abacus the active skills; Visualize the
 * visual-ready ones (the active ones when there are none); Linear the
 * linear-ready ones when the linear-readiness flag is on, Visualize's when
 * it is off
 */
function partSkillIdsOf(
  skillMastery: readonly Pick<PlayerSkillMastery, 'skillId' | 'practiceLevel'>[],
  linearReadySkillIds: ReadonlySet<string> | null
): Record<SizePresentation, Set<string>> {
  const abacus = new Set(
    skillMastery.filter((s) => isActive(s.practiceLevel)).map((s) => s.skillId)
  )
  const visual = skillMastery.filter((s) => isVisualReady(s.practiceLevel)).map((s) => s.skillId)
  const visualization = visual.length > 0 ? new Set(visual) : abacus
  const linear = linearReadySkillIds
    ? new Set(skillMastery.map((s) => s.skillId).filter((id) => linearReadySkillIds.has(id)))
    : visualization
  return { abacus, visualization, linear }
}

/** The solid skills within a part's skills, as allowed skills; null when none */
function stretchSkillsOf(
  solidSkillIds: ReadonlySet<string>,
  partSkillIds: ReadonlySet<string>
): AllowedSkills | null {
  const skills: Record<string, Record<string, boolean>> = {}
  let any = false
  for (const id of solidSkillIds) {
    if (!partSkillIds.has(id)) continue
    const [category, key] = id.split('.')
    if (!category || !key) continue
    skills[category] ??= {}
    skills[category][key] = true
    any = true
  }
  return any ? (skills as AllowedSkills) : null
}

export function sizeContextOf(params: {
  config: SizeConfig
  rods: number
  /** Whether the rods are saved for this kid (absent: not saved) */
  rodsSaved?: boolean
  rows: readonly PacedHistoryRow[]
  explanation: Pick<LinearReadinessExplanation, 'readyBeforeVetoSkillIds' | 'frontier'>
  skillMastery: readonly Pick<PlayerSkillMastery, 'skillId' | 'practiceLevel'>[]
  /** Linear's skills when the linear-readiness flag is on (`readySkillIds`); null when off */
  linearReadySkillIds: ReadonlySet<string> | null
  /** Arithmetic's recent counted tries, newest first; null when the load read none */
  history: readonly SizeHistoryTry[] | null
  /** The plan's Abacus part's settings, when the plan has one */
  abacusSettings?: unknown
}): SizeContext {
  const { config, rods, rows, explanation, history } = params
  const solidSkillIds = solidSkillIdsOf(
    explanation,
    params.skillMastery.filter((s) => isActive(s.practiceLevel)).map((s) => s.skillId)
  )
  const partSkills = partSkillIdsOf(params.skillMastery, params.linearReadySkillIds)
  const entries = {} as Record<SizePresentation, SizeEntry>
  const histories = {} as Record<SizePresentation, LevelSession[]>
  const stretchSkills = {} as Record<SizePresentation, AllowedSkills | null>
  for (const presentation of SIZE_PRESENTATIONS) {
    entries[presentation] = sizeEntry({
      presentation,
      solidSkillIds,
      frontier: explanation.frontier,
      history,
      config,
    })
    histories[presentation] = sizeLevelSessionsOf(rows, presentation)
    stretchSkills[presentation] = stretchSkillsOf(solidSkillIds, partSkills[presentation])
  }
  return {
    config,
    rods,
    rodsSaved: params.rodsSaved ?? false,
    solidSkillIds,
    entries,
    histories,
    stretchSkills,
    abacusSettings: params.abacusSettings,
  }
}

/** How a presentation stands on the size ladder, and what its part is built with */
export interface SizePlan {
  info: LevelInfo
  level: number
  /** The highest level it may run at: rods for Abacus, Abacus's history for the head */
  cap: number
  /** The stretch problems' width; null when the part does not stretch */
  stretchDigits: number | null
  /** What the builder makes the stretch slots with; null when the part does not stretch */
  stretch: StretchRequest | null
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
  return `Numbers wider than ${digits} digits need an abacus with more than ${rods} rods.`
}

/** C91: the head never goes wider than the beads */
const BEHIND_ABACUS: Record<Exclude<SizePresentation, 'abacus'>, string> = {
  visualization: 'Visualize goes wider once Abacus has.',
  linear: 'Linear goes wider once Abacus has.',
}

/** C89 */
const AT_TOP = 'The widest numbers this practice has.'

/** C86b: the level, no wider problems promised (the share is 0) */
function levelOnlyNote(level: number): string {
  return `${capitalized(sizeLabel(level))} for now.`
}

/** C86c: the level, and why no wider problems come yet (no solid skill this part practises) */
function noStretchSkillsNote(level: number): string {
  return `${capitalized(sizeLabel(level))} for now. Wider ones come in once a skill this practice uses is solid.`
}

function capitalized(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** Abacus's effective level: its history, its nudge in this plan, its rods cap */
function abacusLevelOf(size: SizeContext, settings: unknown): { level: number; cap: number } {
  const own = nextLevel(size.histories.abacus, 1, SIZE_STEPS, sizeNudgeOf(settings))
  const cap = levelCapForDigits(widestTermDigitsOf(size.rods))
  return { level: Math.min(own, cap), cap }
}

/**
 * The level, its cap and its stretch for one presentation, a grown-up's
 * nudge applied; the one place that decides whether the part stretches, so
 * the note says only what is built
 */
export function sizePlanOf(
  size: SizeContext,
  presentation: SizePresentation,
  settings: unknown
): SizePlan {
  const { level, cap } =
    presentation === 'abacus'
      ? abacusLevelOf(size, settings)
      : (() => {
          const own = nextLevel(size.histories[presentation], 1, SIZE_STEPS, sizeNudgeOf(settings))
          const abacus = abacusLevelOf(size, size.abacusSettings).level
          return { level: Math.min(own, abacus), cap: abacus }
        })()
  const entry = size.entries[presentation]
  const share = size.config.stretchShare
  const skills = size.stretchSkills[presentation]
  const digits = stretchDigitsAt(level)
  const stretch: StretchRequest | null =
    entry.ready && level < cap && share > 0 && skills && digits !== null
      ? { digits, share, allowedSkills: skills }
      : null
  const note =
    level >= SIZE_STEPS
      ? AT_TOP
      : level >= cap
        ? presentation === 'abacus'
          ? rodsNote(size.rods)
          : BEHIND_ABACUS[presentation]
        : !entry.ready
          ? entry.reason
          : stretch
            ? stretchingNote(stretch.digits, stretch.share)
            : share > 0
              ? noStretchSkillsNote(level)
              : levelOnlyNote(level)
  return {
    info: {
      level,
      of: SIZE_STEPS,
      label: sizeLabel(level),
      labels: SIZE_LABELS,
      note,
      ...(cap < SIZE_STEPS ? { max: cap } : {}),
      // Abacus's ladder stops at the rods; the head's follows Abacus, not the rods
      ...(presentation === 'abacus'
        ? { rods: { count: size.rods, saved: size.rodsSaved ?? false } }
        : {}),
    },
    level,
    cap,
    stretchDigits: stretch?.digits ?? null,
    stretch,
  }
}

/** What the part is built with, or undefined for today's part (level 1, no stretch) */
export function partSizeRequestOf(plan: SizePlan): PartSizeRequest | undefined {
  if (plan.level === 1 && !plan.stretch) return undefined
  return {
    digits: sizeDigitsAt(plan.level),
    ...(plan.stretch ? { stretch: plan.stretch } : {}),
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
