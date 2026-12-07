/**
 * Flash's half of arithmetic's planner (K8, A47): its flag, its one history
 * query, its standing, its level as three dials, its pace and its part.
 * Arithmetic's planner calls these for the `flash_anzan` presentation;
 * nothing else names them. Server-only: it reads the database.
 *
 * - Standing: ready when some skill is linear-ready before the teacher's
 *   vetoes (`explainLinearReadiness`), whatever `linear_readiness.enabled`
 *   says; else not-yet with C44 (= C41), the frontier's sentence. Looks
 *   mastered when the newest three finished Flash sessions all ended at the
 *   top of every dial this kid's skills offer (A47 §3.6).
 * - Problems use only those skills, at the dials of each slot (`./build.ts`).
 * - The start of the next session (`flashStartOf`) is `findingOf` over the
 *   kid's Flash sessions, finished or left unfinished (A49), and the
 *   grown-up's settings: whether finding the
 *   level is on and why, and the dials the part starts at. The start
 *   screen's `LevelInfo` shows the same start (`flashLevelInfo`).
 */

import type { PlayerSkillMastery } from '@/db/schema/player-skill-mastery'
import type { LinearReadinessExplanation } from '../../../../linear-readiness'
import { settingsOf } from '../../../../plan/practice-plan'
import type { LevelFinding, LevelFindingText, LevelInfo, Standing } from '../../../kind'
import type { PartOutline, PlannedPart, PlanSpec } from '../../../planner-registry'
import { loadPacedHistoryRows } from '../paced/history-query'
import { HELD_TOP_DETAIL } from '../paced/settings'
import { buildFlashPart as buildFlashPartAt, flashItemCount } from './build'
import {
  boundsOf,
  dialOptionsOf,
  dialsOfLegacyLevel,
  FLASH_DIALS,
  type FlashBounds,
  type FlashDialId,
  type FlashDials,
  type FlashReason,
  legacyLevelOf,
  secondsPerItemOf,
} from './dials'
import { type FlashHistorySession, type FlashStart, findingOf } from './finding'
import { flashHistoryOf } from './history'
import { FLASH_LEVELS, FLASH_STEPS, flashLevel } from './levels'
import { FLASH_ANZAN, type FlashPart, parseFlashSettings } from './presentation'

export const FLASH_FLAG = 'practice_kinds.flash_anzan'

/** Flash's part of arithmetic's context; null when its flag is off */
export interface FlashContext {
  /** The kid's Flash sessions as the next start reads them, newest first */
  sessions: FlashHistorySession[]
  /** Linear-ready skills before the teacher's vetoes: Flash's problems use only these */
  readySkillIds: ReadonlySet<string>
  frontier: LinearReadinessExplanation['frontier']
  /** The skills' records, for the constraints (session load only) */
  readySkills: PlayerSkillMastery[]
  /** What those skills let Flash ask (A47): the start screen and the part read the same */
  bounds: FlashBounds
}

export async function loadFlashHistory(playerId: string): Promise<FlashHistorySession[]> {
  return flashHistoryOf(await loadPacedHistoryRows(playerId))
}

export function flashContextOf(
  sessions: FlashHistorySession[],
  explanation: Pick<LinearReadinessExplanation, 'readyBeforeVetoSkillIds' | 'frontier'>,
  skillMastery: readonly PlayerSkillMastery[]
): FlashContext {
  const readySkillIds = explanation.readyBeforeVetoSkillIds
  return {
    sessions,
    readySkillIds,
    frontier: explanation.frontier,
    readySkills: skillMastery.filter((s) => readySkillIds.has(s.skillId)),
    bounds: boundsOf(readySkillIds),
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

/** The hardest step of every dial these bounds offer */
function topOf(bounds: FlashBounds): FlashDials {
  const sums = bounds.sums[bounds.sums.length - 1]
  const numbers = Math.min(
    FLASH_DIALS.numbers[FLASH_DIALS.numbers.length - 1],
    bounds.numbersMaxAtSums[sums - 1]
  ) as FlashDials['numbers']
  return { numbers, perTermMs: FLASH_DIALS.perTermMs[FLASH_DIALS.perTermMs.length - 1], sums }
}

/** Whether a session ended at the top of every dial (a session from before A47: its old level's dials) */
function endedAtTop(session: FlashHistorySession, top: FlashDials): boolean {
  const dials =
    session.run?.dials ?? (session.level !== null ? dialsOfLegacyLevel(session.level) : null)
  return (
    dials !== null &&
    dials.numbers >= top.numbers &&
    dials.perTermMs <= top.perTermMs &&
    dials.sums >= top.sums
  )
}

/** C44 (= C41) when no skill passes its test; C15 for looks-mastered (`HELD_TOP_DETAIL`) */
export function flashStanding(flash: FlashContext | null): Standing {
  if (flash && flash.readySkillIds.size > 0) {
    // At the top of every dial three sessions running: Read the abacus's offer and words
    const top = topOf(flash.bounds)
    // Finished sessions only are the evidence: one left unfinished proves
    // little (A49). But a newer one that ended below the top takes the
    // standing away, since the next start is read from it: the offer and the
    // level on the same screen must not disagree
    const newest = flash.sessions[0]
    const recent = flash.sessions.filter((s) => s.finished).slice(0, 3)
    return recent.length === 3 &&
      recent.every((s) => endedAtTop(s, top)) &&
      (!newest || endedAtTop(newest, top))
      ? { state: 'looks-mastered', detail: HELD_TOP_DETAIL }
      : { state: 'ready' }
  }
  return noReadySkillStanding(flash?.frontier)
}

/** The next session's start: finding on or off and why, and the dials it starts at */
export function flashStartOf(
  flash: FlashContext | null,
  settings: unknown,
  now: Date = new Date()
): FlashStart {
  return findingOf(
    flash?.sessions ?? [],
    parseFlashSettings(settings) ?? null,
    flash?.bounds ?? boundsOf([]),
    now
  )
}

// ---------------------------------------------------------------------------
// The start screen's words (decisions §5, approved spec §2; the copy lock).
// The kid's name is the token `<Name>`, filled by the panel.
// ---------------------------------------------------------------------------

export const FLASH_FINDING_HEADING = 'On for the next session'

/** The box's text for each reason finding turned itself on */
export function flashReasonText(reason: FlashReason, gapWeeks?: number): string {
  switch (reason) {
    case 'first':
      return "<Name> hasn't done Flash yet. Flash will start easy and climb until it finds the level."
    case 'hand':
      return 'The level was changed by hand. Flash will start there and move after every answer until it fits <Name>.'
    case 'gap':
      return `It has been ${gapWeeks ?? 3} weeks since <Name>'s last Flash. Flash will start a little easier and move after every answer.`
    case 'gave-up':
      return '<Name> gave up more than once last time. Flash will start easier and move after every answer.'
    case 'unfinished':
      return 'Still finding the level from last time.'
    case 'switch':
      return 'You turned this on. Flash will start at the level below and move after every answer until it fits <Name>.'
    case 'new-dials':
      return 'Flash now finds the level in three parts. It will start where <Name> was and move after every answer until it fits.'
  }
}

export const FLASH_OFF_TEXT =
  'Off. Flash will run at the level below and move only a step at a time.'

/**
 * "Found on 5 December. It moves a step at a time by itself.": the moment as
 * the token `<Day:ISO>`, which the panel writes as the day in the viewer's
 * own time zone; the server cannot know the family's (review F5)
 */
export function flashFoundText(foundAt: string): string {
  return `Found on <Day:${foundAt}>. It moves a step at a time by itself.`
}

export const FLASH_WHY_NUMBERS = 'More than 5 numbers need harder sums.'
export const FLASH_WHY_CARRYING = 'Sums with carrying need a friend of 10 ready.'

const on = (text: string): LevelFindingText => ({ on: true, heading: FLASH_FINDING_HEADING, text })

/** The switch and its words for a start */
function levelFindingOf(start: FlashStart): LevelFinding {
  const shown: LevelFindingText = start.reason
    ? on(flashReasonText(start.reason, start.gapWeeks))
    : {
        on: false,
        text:
          start.offByHand || start.foundAt === null
            ? FLASH_OFF_TEXT
            : flashFoundText(start.foundAt),
      }
  return {
    ...shown,
    after: {
      change: on(flashReasonText('hand')),
      switchOn: on(flashReasonText('switch')),
      switchOff: { on: false, text: FLASH_OFF_TEXT },
    },
  }
}

type DialOption = ReturnType<typeof dialOptionsOf>[FlashDialId][number]

/**
 * Each step not offered with why (review F6): sums the kid's skills cannot
 * carry with need a friend of 10; any other is the numbers bound (more than
 * 5 numbers only with harder sums). The panel shows the line while the step
 * stops a stepper.
 */
function withWhy(id: FlashDialId, options: DialOption[], bounds: FlashBounds) {
  return options.map((o) =>
    o.offered
      ? o
      : {
          ...o,
          why:
            id === 'sums' && !(bounds.sums as readonly number[]).includes(o.value)
              ? FLASH_WHY_CARRYING
              : FLASH_WHY_NUMBERS,
        }
  )
}

/**
 * The start screen's level (A47): the three dials the next session starts
 * at, each step's label and whether this kid's skills offer it (display
 * order, minus side first: on SECONDS EACH minus is the harder side), why a
 * step is not offered, and the find-the-level switch with its words. `level`, `of`,
 * `label` and `labels` stay filled with the old level nearest the dials, for
 * an older bundle (whose nudge the server reads as a hand change).
 */
export function flashLevelInfo(
  flash: FlashContext | null,
  settings: unknown,
  now: Date = new Date()
): LevelInfo {
  const start = flashStartOf(flash, settings, now)
  const bounds = flash?.bounds ?? boundsOf([])
  const { dials } = start.run
  const options = dialOptionsOf(dials, bounds)
  const level = legacyLevelOf(dials)
  return {
    level,
    of: FLASH_STEPS,
    label: flashLevel(level).label,
    labels: FLASH_LEVELS.map((l) => l.label),
    dials: [
      {
        id: 'numbers',
        label: 'NUMBERS',
        value: dials.numbers,
        options: withWhy('numbers', options.numbers, bounds),
      },
      {
        id: 'perTermMs',
        label: 'SECONDS EACH',
        value: dials.perTermMs,
        options: withWhy('perTermMs', [...options.perTermMs].reverse(), bounds),
      },
      {
        id: 'sums',
        label: 'SUMS LIKE',
        value: dials.sums,
        options: withWhy('sums', options.sums, bounds),
      },
    ],
    finding: levelFindingOf(start),
  }
}

/** Seconds an item takes at the dials the next session starts at: numbers × seconds each + 6 */
export function flashSecondsPerItemOf(flash: FlashContext | null, settings: unknown): number {
  return secondsPerItemOf(flashStartOf(flash, settings).run.dials)
}

/**
 * The session's progress preview counts the part as it will be built: the
 * minutes over the start dials' seconds an item. Only the "Generating N
 * problems" message reads this count.
 */
export function flashOutline(
  spec: PlanSpec,
  flash: FlashContext | null,
  override?: number
): PartOutline[] {
  const start = flashStartOf(flash, settingsOf(spec.part))
  return [{ type: FLASH_ANZAN, problemCount: flashItemCount(spec, start.run, override) }]
}

/**
 * The part at the next session's start (`./build.ts`). No skill cost
 * calculator: a problem the server makes mid-part has none (review F8)
 */
export function buildFlashPart(
  spec: PlanSpec,
  flash: FlashContext,
  override?: number,
  now: Date = new Date()
): PlannedPart<FlashPart> {
  const start = flashStartOf(flash, settingsOf(spec.part), now)
  return buildFlashPartAt(spec, start.run, flash.readySkills, now.toISOString(), override)
}
