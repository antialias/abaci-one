/**
 * When number size opens for a presentation (number size N3): the kid has
 * solid skills (Flash's test, a skill linear-ready before the teacher's
 * vetoes) and handles length at today's width (9 of the newest 10 first
 * tries on problems of `minTerms` or more numbers, in this presentation,
 * right). Pure: the planner hands it what it loaded.
 */

import { tryKindOfRow } from '@/db/schema/legacy-try-fields'
import { isCountedTry, isExcludedTry } from '@/db/schema/session-plan-helpers'
import type { SlotResult } from '@/db/schema/session-plans'
import type { LinearReadinessExplanation } from '../../../linear-readiness'
import { LADDER } from '../../ladder'

export const SIZE_FLAG = 'practice_kinds.number_size'

/** The flag's config; minTerms 0 turns the length rule off */
export interface SizeConfig {
  stretchShare: number
  minTerms: number
}

export const DEFAULT_SIZE_CONFIG: SizeConfig = { stretchShare: 0.2, minTerms: 5 }

/** The flag's stored config, each field its default when absent or out of range */
export function parseSizeConfig(value: unknown): SizeConfig {
  const v = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
  const share = v.stretchShare
  const minTerms = v.minTerms
  return {
    stretchShare:
      typeof share === 'number' && Number.isFinite(share) && share >= 0 && share <= 1
        ? share
        : DEFAULT_SIZE_CONFIG.stretchShare,
    minTerms:
      typeof minTerms === 'number' && Number.isInteger(minTerms) && minTerms >= 0
        ? minTerms
        : DEFAULT_SIZE_CONFIG.minTerms,
  }
}

export type SizePresentation = 'abacus' | 'visualization' | 'linear'
export const SIZE_PRESENTATIONS: readonly SizePresentation[] = ['abacus', 'visualization', 'linear']

export function isSizePresentation(presentation: string): presentation is SizePresentation {
  return (SIZE_PRESENTATIONS as readonly string[]).includes(presentation)
}

export type SizeEntry =
  | { ready: true }
  | {
      ready: false
      code: 'no-solid-skills' | 'length' | 'classic-mode'
      reason: string
      progress: { done: number; of: number }
    }

/** What the entry reads of a history row (`HistoryTry`) */
export type SizeHistoryTry = Pick<
  SlotResult,
  'isCorrect' | 'problem' | 'kind' | 'round' | 'isRetry' | 'epochNumber' | 'isManualRedo' | 'source'
> &
  Partial<Pick<SlotResult, 'practiceOnly' | 'voided'>> & { presentation: string }

/** C87: the frontier's sentence (Flash's C44), "Wider numbers open when" in front */
function noSolidSkills(frontier: LinearReadinessExplanation['frontier']): SizeEntry {
  if (!frontier) {
    return {
      ready: false,
      code: 'no-solid-skills',
      reason: 'Wider numbers open once some skills are practiced and mastered.',
      progress: { done: 0, of: 0 },
    }
  }
  return {
    ready: false,
    code: 'no-solid-skills',
    reason: `Wider numbers open when ${frontier.name} are practiced and mastered. ${frontier.solidCount} of ${frontier.total} there.`,
    progress: { done: frontier.solidCount, of: frontier.total },
  }
}

/**
 * C88c: the `classic` generation mode reads no history, so no window can
 * fill. The app has no grown-up-facing name for that mode (the start screen
 * always asks for `adaptive-bkt`; `classic` comes only through the plans
 * API), so the sentence says what it does instead of naming it.
 */
const CLASSIC_MODE: SizeEntry = {
  ready: false,
  code: 'classic-mode',
  reason:
    'Wider numbers come in only when practice is picked from recent answers, and this practice is not.',
  progress: { done: 0, of: 0 },
}

/** A counted first try (not a retry, a do-over, practice-only or excluded) */
function isFirstTry(row: SizeHistoryTry): boolean {
  return (
    tryKindOfRow(row) === 'first' &&
    isCountedTry(row) &&
    !isExcludedTry(row) &&
    row.source !== 'recency-refresh'
  )
}

/**
 * The entry for one presentation. `history` is arithmetic's recent counted
 * tries, newest first; null when the load read none (the `classic`
 * generation mode, which picks problems without the kid's history), which is
 * not ready (`classic-mode`, C88c).
 */
export function sizeEntry(input: {
  presentation: SizePresentation
  solidSkillIds: ReadonlySet<string>
  frontier: LinearReadinessExplanation['frontier']
  history: readonly SizeHistoryTry[] | null
  config: SizeConfig
}): SizeEntry {
  const { presentation, solidSkillIds, frontier, history, config } = input
  if (solidSkillIds.size === 0) return noSolidSkills(frontier)
  if (history === null) return CLASSIC_MODE
  if (config.minTerms <= 0) return { ready: true }
  const { count, right } = lengthWindowOf(history, presentation, config.minTerms)
  if (count >= LADDER.window && right >= LADDER.up) return { ready: true }
  return lengthEntry(count, right, config.minTerms)
}

/**
 * The length rule's window: the newest `LADDER.window` counted first tries in
 * the presentation on problems of `minTerms` or more numbers, and how many
 * were right
 */
export function lengthWindowOf(
  history: readonly SizeHistoryTry[],
  presentation: SizePresentation,
  minTerms: number
): { count: number; right: number } {
  let count = 0
  let right = 0
  for (const row of history) {
    if (count >= LADDER.window) break
    if (row.presentation !== presentation || !isFirstTry(row)) continue
    const terms = row.problem?.terms
    if (!Array.isArray(terms) || terms.length < minTerms) continue
    count++
    if (row.isCorrect === true) right++
  }
  return { count, right }
}

const NUMBER_WORDS: Record<number, string> = {
  2: 'two',
  3: 'three',
  4: 'four',
  5: 'five',
  6: 'six',
  7: 'seven',
  8: 'eight',
}

/** C88a (fewer than the window) / C88b (enough, under the mark) */
function lengthEntry(count: number, right: number, minTerms: number): SizeEntry {
  const long = `problems of ${NUMBER_WORDS[minTerms] ?? minTerms} or more numbers`
  if (count < LADDER.window) {
    return {
      ready: false,
      code: 'length',
      reason: `Wider numbers open once ${long} go well. ${count} of ${LADDER.window} so far.`,
      progress: { done: count, of: LADDER.window },
    }
  }
  return {
    ready: false,
    code: 'length',
    reason: `Wider numbers open once ${long} go well. ${right} of the last ${LADDER.window} right; ${LADDER.up} needed.`,
    progress: { done: right, of: LADDER.up },
  }
}
