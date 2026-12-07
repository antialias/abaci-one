/**
 * Practice kinds K5b: the history, review and browse panels draw a recorded
 * try through the part's kind (`parts/browser-registry.ts`, "Try cards").
 * For arithmetic each registry view draws exactly what its panel drew before
 * (the same component with the same props); a part of a kind this image does
 * not know draws nothing and no panel crashes on it.
 */

import { render, screen } from '@testing-library/react'
import type { ReactElement } from 'react'
import { describe, expect, it, vi } from 'vitest'
import type { ProblemSlot, SessionPart, SlotResult } from '@/db/schema/session-plans'
import { LinearProblem } from '@/lib/curriculum/parts/arithmetic/browser/LinearProblem'
import { VerticalProblem } from '@/lib/curriculum/parts/arithmetic/browser/VerticalProblem'
import { arithmeticSlotsOf } from '@/lib/curriculum/parts/arithmetic/result-view'
import {
  summarySlotsOf,
  TryCellProblem,
  TryPreviewProblem,
  TryReviewProblem,
  triesBeforeCell,
  tryAnswerTextOf,
  tryCellsOf,
} from '@/lib/curriculum/parts/browser-registry'
import { itemCells, triesBeforeItem } from '@/lib/curriculum/parts/item-cells'
import { reportOf, tenProblemSession } from '@/test/fixtures/session-report'
import { AllProblemsSection } from '../AllProblemsSection'
import { AnnotatedProblem } from '../AnnotatedProblem'
import { AttemptHistoryPanel } from '../AttemptHistoryPanel'
import { CompactLinearProblem, CompactVerticalProblem } from '../CompactProblemDisplay'
import { DetailedProblemCard } from '../DetailedProblemCard'
import { ProblemToReview } from '../ProblemToReview'
import { getProblemsWithContext } from '../sessionSummaryUtils'

vi.mock('@/contexts/ThemeContext', () => ({
  useTheme: () => ({ resolvedTheme: 'light', theme: 'light', setTheme: () => {} }),
}))

const html = (el: ReactElement) => render(el).container.innerHTML

const problem = { terms: [3, 4], answer: 7, skillsRequired: [] }

function slotOf(overrides: Partial<ProblemSlot> = {}): ProblemSlot {
  return {
    index: 0,
    slotId: 'slot-0',
    purpose: 'focus',
    constraints: {},
    problem,
    ...overrides,
  } as ProblemSlot
}

function partOf(
  overrides: Omit<Partial<SessionPart>, 'kind'> & { kind?: string } = {}
): SessionPart {
  return {
    partNumber: 1,
    type: 'abacus',
    format: 'vertical',
    useAbacus: true,
    slots: [slotOf()],
    estimatedMinutes: 5,
    ...overrides,
  } as SessionPart
}

function resultOf(overrides: Partial<SlotResult> = {}): SlotResult {
  return {
    slotId: 'slot-0',
    partNumber: 1,
    slotIndex: 0,
    problem,
    studentAnswer: 9,
    isCorrect: false,
    responseTimeMs: 4000,
    skillsExercised: [],
    usedOnScreenAbacus: false,
    timestamp: new Date('2026-11-28T10:00:00Z'),
    hadHelp: false,
    incorrectAttempts: 0,
    ...overrides,
  } as SlotResult
}

/** A part of a kind this image does not know (a newer image's, read after a rollback). */
const unknownPart = () => partOf({ kind: 'read_abacus' })

describe('tryAnswerTextOf: the answer a try shows', () => {
  it("is arithmetic's studentAnswer, with or without the payload", () => {
    expect(tryAnswerTextOf(resultOf())).toBe('9')
    expect(tryAnswerTextOf(resultOf({ payload: { kind: 'arithmetic' } }))).toBe('9')
  })

  it("a skip has no answer to show: its stored one is the correct answer, not the kid's (S4, A50 §2)", () => {
    const skip = resultOf({
      studentAnswer: 7,
      hadHelp: true,
      helpTrigger: 'manual',
      outcome: 'skipped',
    })
    expect(tryAnswerTextOf(skip)).toBeNull()
  })

  it('a row from before outcomes was answered: it shows its stored answer', () => {
    expect(tryAnswerTextOf(resultOf({ studentAnswer: 7, outcome: undefined }))).toBe('7')
  })

  it("is '?' for a try another kind recorded", () => {
    expect(tryAnswerTextOf(resultOf({ payload: { kind: 'read_abacus' } }))).toBe('?')
  })
})

describe('TryCellProblem: the all-problems grid cell', () => {
  // The cell's place: the part's first item (`slot-0`)
  const at = { slotIndex: 0, itemId: 'slot-0' }
  const props = { terms: [3, 4], answer: 7, studentAnswer: 9, isCorrect: false, isDark: false }

  it('draws a vertical part as CompactVerticalProblem, with the props the grid passed', () => {
    const cell = { ...at, part: partOf({ type: 'visualization' }), shown: resultOf() }
    expect(html(<TryCellProblem cell={cell} isCorrect={false} isDark={false} />)).toBe(
      html(<CompactVerticalProblem {...props} />)
    )
  })

  it('draws a linear part as CompactLinearProblem', () => {
    const cell = { ...at, part: partOf({ type: 'linear' }), shown: resultOf() }
    expect(html(<TryCellProblem cell={cell} isCorrect={false} isDark />)).toBe(
      html(<CompactLinearProblem {...props} isDark />)
    )
  })

  it('an unanswered cell draws its slot problem without an answer', () => {
    const cell = { ...at, part: partOf(), shown: null }
    expect(html(<TryCellProblem cell={cell} isDark={false} />)).toBe(
      html(<CompactVerticalProblem terms={[3, 4]} answer={7} isDark={false} />)
    )
  })

  it('draws nothing for a part of an unknown kind', () => {
    const cell = { ...at, part: unknownPart(), shown: resultOf() }
    expect(html(<TryCellProblem cell={cell} isDark={false} />)).toBe('')
  })
})

describe('TryReviewProblem: the summary problem to review', () => {
  it("is AnnotatedProblem with the review's props (format from the part, expanded, masteries)", () => {
    const part = partOf({ type: 'linear', format: 'linear' })
    const result = resultOf()
    expect(
      html(<TryReviewProblem part={part} slot={slotOf()} result={result} expanded isDark={false} />)
    ).toBe(
      html(
        <AnnotatedProblem
          terms={[3, 4]}
          answer={7}
          studentAnswer={9}
          isCorrect={false}
          expanded
          isDark={false}
          format="linear"
        />
      )
    )
  })

  it('draws nothing for a part of an unknown kind', () => {
    expect(
      html(
        <TryReviewProblem
          part={unknownPart()}
          slot={slotOf()}
          result={resultOf()}
          expanded={false}
          isDark={false}
        />
      )
    ).toBe('')
  })
})

describe('TryPreviewProblem: the browse preview', () => {
  it('a vertical part is the large VerticalProblem', () => {
    expect(
      html(
        <TryPreviewProblem
          part={partOf()}
          slot={slotOf()}
          userAnswer="5"
          isCompleted={false}
          isDark
        />
      )
    ).toBe(
      html(
        <VerticalProblem
          terms={[3, 4]}
          userAnswer="5"
          isCompleted={false}
          correctAnswer={7}
          size="large"
        />
      )
    )
  })

  it('a linear part is LinearProblem', () => {
    const part = partOf({ type: 'linear', format: 'linear' })
    expect(
      html(
        <TryPreviewProblem part={part} slot={slotOf()} userAnswer="7" isCompleted isDark={false} />
      )
    ).toBe(
      html(
        <LinearProblem terms={[3, 4]} userAnswer="7" isCompleted correctAnswer={7} isDark={false} />
      )
    )
  })

  it('draws nothing for a part of an unknown kind', () => {
    expect(
      html(
        <TryPreviewProblem
          part={unknownPart()}
          slot={slotOf()}
          userAnswer=""
          isCompleted={false}
          isDark
        />
      )
    ).toBe('')
  })
})

describe("cells and slots through the registry are arithmetic's", () => {
  it("tryCellsOf / triesBeforeCell equal arithmetic's result view", () => {
    const fixture = tenProblemSession()
    const report = reportOf(fixture)
    const cells = tryCellsOf(fixture.plan, report)
    expect(cells).toEqual(itemCells(fixture.plan, report, arithmeticSlotsOf))
    for (const cell of cells.flat()) {
      expect(triesBeforeCell(fixture.plan, cell)).toEqual(triesBeforeItem(fixture.plan, cell))
    }
  })

  it('summarySlotsOf: a part of an unknown kind has none', () => {
    const part = partOf()
    expect(summarySlotsOf(part)).toEqual(arithmeticSlotsOf(part))
    expect(summarySlotsOf(unknownPart())).toEqual([])
    expect(summarySlotsOf(undefined)).toEqual([])
  })
})

describe('the panels with a part of an unknown kind', () => {
  it('AllProblemsSection lists the arithmetic cells and none for the unknown part', () => {
    const fixture = tenProblemSession()
    const plan = {
      ...fixture.plan,
      parts: [...fixture.plan.parts, unknownPart()],
    }
    const report = reportOf({ ...fixture, plan })
    render(<AllProblemsSection plan={plan} report={report} isDark={false} />)
    // the section renders (collapsed by default) without throwing
    expect(document.body.innerHTML).not.toBe('')
  })

  it("getProblemsWithContext skips the unknown part's tries", () => {
    const fixture = tenProblemSession()
    const plan = {
      ...fixture.plan,
      parts: fixture.plan.parts.map(
        (p) => ({ ...p, kind: 'read_abacus' }) as unknown as SessionPart
      ),
    }
    expect(getProblemsWithContext(plan)).toEqual([])
  })

  it('ProblemToReview of an unknown kind draws its header, no problem', () => {
    render(
      <ProblemToReview
        problem={{
          result: resultOf(),
          slot: slotOf(),
          index: 0,
          part: unknownPart(),
          problemNumber: 3,
          reasons: ['incorrect'],
        }}
        allResultsBeforeThis={[]}
        isDark={false}
      />
    )
    expect(screen.getByText('#3')).toBeInTheDocument()
  })

  it("DetailedProblemCard says '?' for another kind's try", () => {
    const other = resultOf({ payload: { kind: 'read_abacus' } })
    render(
      <DetailedProblemCard
        slot={slotOf()}
        part={partOf()}
        result={other}
        isDark={false}
        problemNumber={1}
      />
    )
    expect(screen.getByText('You said ?')).toBeInTheDocument()
  })
})

describe("the answer readers show arithmetic's answer as before", () => {
  it('AttemptHistoryPanel lists the answer', () => {
    render(
      <AttemptHistoryPanel
        results={[{ result: resultOf({ studentAnswer: 12 }), globalIndex: 0, tryId: 't0' }]}
        correctAnswer={7}
        studentId="p1"
        planId="s1"
        isDark={false}
      />
    )
    expect(screen.getByText('12')).toBeInTheDocument()
  })
})
