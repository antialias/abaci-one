/**
 * Session Summary Utilities
 *
 * Utilities for filtering and organizing session results for display.
 */

import { countedTries, isExcludedTry } from '@/db/schema/session-plan-helpers'
import type { ProblemSlot, SessionPart, SessionPlan, SlotResult } from '@/db/schema/session-plans'
import {
  itemDotsIndexOf,
  summarySlotsOf,
  tryGaveUpOf,
  trySlipOnTheWayOf,
} from '@/lib/curriculum/parts/browser-registry'
import { isSelfPacedTry } from '@/lib/curriculum/parts/presentations'
import { partItemsOf } from '@/lib/curriculum/parts/registry'

// ============================================================================
// Types
// ============================================================================

/**
 * A problem result with its associated slot and part information
 */
export interface ProblemWithContext {
  /** The result data (if completed) */
  result: SlotResult
  /** Arithmetic's slot of the problem; null for an item of another kind */
  slot: ProblemSlot | null
  /** The item's place in its part: its slot's `index`, else its position in `items()` (its tries' `slotIndex`) */
  index: number
  /** The session part this problem belongs to */
  part: SessionPart
  /** Global problem number (1-based, across all parts) */
  problemNumber: number
}

/**
 * Reason why a problem needs attention
 */
export type AttentionReason = 'incorrect' | 'slow' | 'help-used' | 'gave-up' | 'slip-on-the-way'

/**
 * A problem that needs the student's attention
 */
export interface ProblemNeedingAttention extends ProblemWithContext {
  /** Why this problem needs attention */
  reasons: AttentionReason[]
  /** The kind's words for a slip on the way (`slip-on-the-way`): listed greyed, not a miss */
  slipOnTheWay?: string
}

// ============================================================================
// Functions
// ============================================================================

/**
 * Each problem's verdict row: the latest counted try per (partNumber,
 * slotIndex), with its position among the counted tries. A practice-only
 * do-over never becomes a problem's verdict.
 */
export function buildResultMap(
  results: readonly SlotResult[]
): Map<string, { result: SlotResult; position: number }> {
  const map = new Map<string, { result: SlotResult; position: number }>()
  countedTries(results).forEach((result, position) => {
    map.set(`${result.partNumber}-${result.slotIndex}`, { result, position })
  })
  return map
}

/**
 * The latest counted try for one problem (results are appended in order, so
 * the last match is the most recent, e.g. a redo after the original).
 */
export function getResultForProblem(
  results: readonly SlotResult[],
  partNumber: number,
  slotIndex: number
): SlotResult | undefined {
  const counted = countedTries(results)
  for (let i = counted.length - 1; i >= 0; i--) {
    const r = counted[i]
    if (r.partNumber === partNumber && r.slotIndex === slotIndex) return r
  }
  return undefined
}

/**
 * Build a list of all completed problems with their context: every item of
 * every part (`items()`), whatever its kind, numbered as the dots number it.
 */
export function getProblemsWithContext(plan: SessionPlan): ProblemWithContext[] {
  const resultMap = new Map<string, SlotResult>()
  for (const [key, { result }] of buildResultMap(plan.results as SlotResult[])) {
    resultMap.set(key, result)
  }

  const problems: ProblemWithContext[] = []

  plan.parts.forEach((part, partIndex) => {
    const slots = summarySlotsOf(part)
    partItemsOf(part).forEach((_item, position) => {
      const slot = slots[position] ?? null
      const index = slot ? slot.index : position
      const result = resultMap.get(`${part.partNumber}-${index}`)

      if (result) {
        problems.push({
          result,
          slot,
          index,
          part,
          // The dots' number: every part's items before it count, whatever their kind
          problemNumber: itemDotsIndexOf(plan.parts, partIndex, position) + 1,
        })
      }
    })
  })

  return problems
}

/**
 * The problems the session report counts (§4): an item is attempted when its
 * first counted try (its `first` try, else its earliest counted one) is not
 * teacher-excluded. Keeps a list's count inside the report's `problems`.
 */
export function reportedProblems<T extends ProblemWithContext>(
  problems: readonly T[],
  results: readonly SlotResult[]
): T[] {
  const firstTry = new Map<string, SlotResult>()
  for (const r of countedTries(results)) {
    const key = `${r.partNumber}-${r.slotIndex}`
    const held = firstTry.get(key)
    if (!held || (r.kind === 'first' && held.kind !== 'first')) firstTry.set(key, r)
  }
  return problems.filter((p) => {
    const first = firstTry.get(`${p.part.partNumber}-${p.index}`)
    return first !== undefined && !isExcludedTry(first)
  })
}

/**
 * Filter problems that need the student's attention.
 *
 * Criteria:
 * - Incorrect answer
 * - Slow response (would have triggered auto-pause threshold)
 * - Used significant help (level 3+)
 */
export function filterProblemsNeedingAttention(
  problems: ProblemWithContext[],
  autoPauseThresholdMs: number
): ProblemNeedingAttention[] {
  const needsAttention: ProblemNeedingAttention[] = []

  for (const problem of problems) {
    const reasons: AttentionReason[] = []

    // Check if incorrect
    if (!problem.result.isCorrect) {
      reasons.push('incorrect')
    }

    // Check if slow (would have triggered auto-pause; a self-paced try never would)
    if (!isSelfPacedTry(problem.result) && problem.result.responseTimeMs > autoPauseThresholdMs) {
      reasons.push('slow')
    }

    // A give-up (A48) says so (A50 §2); any other try with help, help used
    if (tryGaveUpOf(problem.result)) {
      reasons.push('gave-up')
    } else if (problem.result.hadHelp) {
      reasons.push('help-used')
    }

    // A right try its kind saw a slip in on the way (listed greyed, not a miss)
    const slipOnTheWay = problem.result.isCorrect
      ? trySlipOnTheWayOf(problem.part, problem.result)
      : null
    if (slipOnTheWay) {
      reasons.push('slip-on-the-way')
    }

    // Only include if there's at least one reason
    if (reasons.length > 0) {
      needsAttention.push({
        ...problem,
        reasons,
        ...(slipOnTheWay ? { slipOnTheWay } : {}),
      })
    }
  }

  // Sort by severity: incorrect first, then by multiple reasons
  return needsAttention.sort((a, b) => {
    // Incorrect problems always first
    const aIncorrect = a.reasons.includes('incorrect') ? 0 : 1
    const bIncorrect = b.reasons.includes('incorrect') ? 0 : 1
    if (aIncorrect !== bIncorrect) return aIncorrect - bIncorrect

    // Then by number of reasons (more = more attention needed)
    if (b.reasons.length !== a.reasons.length) {
      return b.reasons.length - a.reasons.length
    }

    // Finally by problem number
    return a.problemNumber - b.problemNumber
  })
}

/**
 * Group problems by part for display.
 */
export function groupProblemsByPart(
  problems: ProblemWithContext[]
): Map<SessionPart, ProblemWithContext[]> {
  const grouped = new Map<SessionPart, ProblemWithContext[]>()

  for (const problem of problems) {
    const existing = grouped.get(problem.part) ?? []
    existing.push(problem)
    grouped.set(problem.part, existing)
  }

  return grouped
}

/**
 * Check if a problem is from a vertical part (abacus/visualization)
 */
export function isVerticalPart(type: SessionPart['type']): boolean {
  return type === 'abacus' || type === 'visualization'
}

/**
 * Get a human-readable label for part type
 */
export function getPartTypeLabel(type: SessionPart['type']): string {
  switch (type) {
    case 'abacus':
      return 'Abacus'
    case 'visualization':
      return 'Visualize'
    case 'linear':
      return 'Mental Math'
    default:
      return type
  }
}
