/**
 * The summary's problems to review name a give-up (A50 §2): its reason badge
 * and its expanded detail say "Gave up", where any other skip still says
 * help was used. The views ask the kind (`tryGaveUpOf`), never a payload.
 */

import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { ProblemSlot, SessionPart, SlotResult } from '@/db/schema/session-plans'
import { tryGaveUpOf } from '@/lib/curriculum/parts/browser-registry'
import { ProblemToReview } from '../ProblemToReview'
import { filterProblemsNeedingAttention, type ProblemWithContext } from '../sessionSummaryUtils'

vi.mock('../../../../styled-system/css', () => ({
  css: vi.fn(() => 'mocked-css-class'),
}))

const slot = {
  slotId: 's0',
  index: 0,
  purpose: 'focus',
  constraints: {},
  problem: { terms: [3, 4], answer: 7, skillsRequired: [] },
} as unknown as ProblemSlot

const part = {
  partNumber: 1,
  type: 'abacus',
  format: 'vertical',
  useAbacus: true,
  slots: [slot],
  estimatedMinutes: 5,
} as unknown as SessionPart

function skipOf(payload: object): SlotResult {
  return {
    slotId: 's0',
    partNumber: 1,
    slotIndex: 0,
    problem: slot.problem,
    studentAnswer: 7,
    isCorrect: false,
    responseTimeMs: 3000,
    skillsExercised: [],
    usedOnScreenAbacus: false,
    timestamp: new Date('2026-12-05T10:00:00Z'),
    hadHelp: true,
    incorrectAttempts: 0,
    outcome: 'skipped',
    helpTrigger: 'manual',
    payload,
  } as unknown as SlotResult
}

const gaveUp = skipOf({ kind: 'arithmetic', presentation: 'flash_anzan', gaveUp: true })
const skipped = skipOf({ kind: 'arithmetic', presentation: 'abacus' })

function needing(result: SlotResult) {
  const problem: ProblemWithContext = { result, slot, index: 0, part, problemNumber: 1 }
  return filterProblemsNeedingAttention([problem], Number.POSITIVE_INFINITY)[0]
}

describe('tryGaveUpOf (A50 §2)', () => {
  it("is the kind's reading: a Flash give-up yes; another skip, a right try, no", () => {
    expect(tryGaveUpOf(gaveUp)).toBe(true)
    expect(tryGaveUpOf(skipped)).toBe(false)
    expect(tryGaveUpOf({ ...gaveUp, outcome: 'answered' } as SlotResult)).toBe(false)
  })
})

describe('ProblemToReview names a give-up (A50 §2)', () => {
  it('a give-up: the reason "Gave up", and "Gave up" in its detail', () => {
    const problem = needing(gaveUp)
    expect(problem.reasons).toEqual(['incorrect', 'gave-up'])
    render(<ProblemToReview problem={problem} allResultsBeforeThis={[]} isDark={false} />)
    expect(screen.getAllByText(/Gave up/).length).toBe(2)
    expect(screen.queryByText(/Used help|Help used/)).toBeNull()
    // Its stored studentAnswer is the right answer, not the kid's: no "said" (A50 §2)
    expect(screen.queryByText(/said/)).toBeNull()
  })

  it('a wrong answer still says what the kid typed', () => {
    const wrong = {
      ...skipped,
      outcome: 'answered',
      hadHelp: false,
      studentAnswer: 9,
    } as SlotResult
    render(<ProblemToReview problem={needing(wrong)} allResultsBeforeThis={[]} isDark={false} />)
    expect(screen.getAllByText(/said 9/).length).toBeGreaterThan(0)
  })

  it('any other skip: help used, as before', () => {
    const problem = needing(skipped)
    expect(problem.reasons).toEqual(['incorrect', 'help-used'])
    render(<ProblemToReview problem={problem} allResultsBeforeThis={[]} isDark={false} />)
    expect(screen.getByText(/Help used/)).toBeInTheDocument()
    expect(screen.getByText(/Used help/)).toBeInTheDocument()
    expect(screen.queryByText(/Gave up/)).toBeNull()
    expect(screen.queryByText(/said/)).toBeNull()
  })
})
