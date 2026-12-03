/**
 * The summary of a Counting by part (counting by T11, CB4, CB8): a wrong
 * stretch is listed as a miss with the kind's try card; a right stretch
 * whose timed check-in was off the way is listed greyed, in C82's words,
 * and "Perfect!" does not show; a clean stretch is not listed.
 */

import { render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { calculateAutoPauseInfo } from '@/components/practice/autoPauseCalculator'
import type { SessionPart, SlotResult } from '@/db/schema/session-plans'
import type {
  CountingItem,
  CountingPart,
  CheckInOnTheWay,
} from '@/lib/curriculum/parts/counting-by/content'
import { observedResultsFromReport } from '@/lib/curriculum/observer-report'
import { reportOf, SESSION_REPORT_NOW } from '@/test/fixtures/session-report'
import { threeKindPlan } from '@/test/fixtures/three-kind-plan'
import { ProblemsToReviewPanel } from '../ProblemsToReviewPanel'
import {
  filterProblemsNeedingAttention,
  getProblemsWithContext,
  reportedProblems,
} from '../sessionSummaryUtils'

vi.mock('@/contexts/ThemeContext', () => ({
  useTheme: () => ({ resolvedTheme: 'light', theme: 'light', setTheme: () => {} }),
}))

const RUN = { chain: { shape: 'same' as const, step: 3 }, direction: 'up' as const, start: 12 }
// 12 → 21 (pass 20), 21 → 30 (pass 29), 30 → 39 (pass 38)
const ITEMS: CountingItem[] = [
  { itemId: 'c0', run: 0, from: 0, count: 3, cue: { cue: 'pass', target: 20 } },
  { itemId: 'c1', run: 0, from: 3, count: 6, cue: { cue: 'pass', target: 29 } },
  { itemId: 'c2', run: 0, from: 6, count: 9, cue: { cue: 'pass', target: 38 } },
]
const part: CountingPart = {
  kind: 'counting_by',
  presentation: 'chain',
  partNumber: 1,
  content: { level: 1, secondsPerAddition: 6, runs: [{ ...RUN, skills: [] }], items: ITEMS },
}
const T0 = Date.UTC(2026, 10, 29, 9)
let n = 0

function rowOf(i: number, answer: number, timed: CheckInOnTheWay[] = [], past = false) {
  const { itemId, ...item } = ITEMS[i]
  const startValue = 12 + 3 * item.from
  const expected = 12 + 3 * item.count
  // A row stored before the review took a hop past the end as wrong; `past`
  // is one stored after it (right, with the slip)
  const isCorrect = answer === expected || past
  return {
    slotId: itemId,
    partNumber: 1,
    slotIndex: i,
    studentAnswer: answer,
    isCorrect,
    responseTimeMs: 12_000,
    skillsExercised: [],
    usedOnScreenAbacus: false,
    timestamp: new Date(T0 + ++n * 10_000),
    hadHelp: false,
    incorrectAttempts: isCorrect ? 0 : 1,
    isRetry: false,
    epochNumber: 0,
    tryId: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    kind: 'first',
    round: 0,
    practiceOnly: false,
    partIndex: 0,
    itemId,
    outcome: 'answered',
    answer,
    evidence: null,
    payload: {
      kind: 'counting_by',
      presentation: 'chain',
      level: 1,
      secondsPerAddition: 6,
      item: { ...RUN, ...item, startValue, expected, terms: [3, 3, 3] },
      slip: answer === expected ? { slip: 'right' } : { slip: 'too-many', by: 1 },
      ...(timed.length > 0 ? { timed } : {}),
    },
  } as unknown as SlotResult
}

function summaryOf(results: SlotResult[]) {
  const plan = threeKindPlan({
    parts: [part as unknown as SessionPart],
    results,
    currentPartIndex: 1,
    status: 'completed',
  })
  const report = reportOf({ plan, gameResults: [], song: null, now: SESSION_REPORT_NOW })
  const threshold = calculateAutoPauseInfo(plan.results).threshold
  const problems = filterProblemsNeedingAttention(
    reportedProblems(getProblemsWithContext(plan), plan.results),
    threshold
  )
  render(
    <ProblemsToReviewPanel
      problems={problems}
      results={plan.results}
      skillMasteries={{}}
      totalProblems={report.totals.problems}
      allFirstTriesRight={report.totals.firstTryCorrect === report.totals.problems}
      isDark={false}
    />
  )
  const cards = [...document.querySelectorAll('[data-component="problem-to-review"]')]
  const byNumber = (k: number) =>
    cards.find((c) => c.getAttribute('data-problem-number') === String(k)) as HTMLElement
  return { report, problems, cards, byNumber }
}

describe('the summary of a session with a Counting by part (T11)', () => {
  it('lists the wrong stretch and the right one with a check-in off the way; not the clean one', () => {
    const { problems, cards, byNumber } = summaryOf([
      rowOf(0, 24),
      rowOf(1, 30, [
        { atMs: 20_000, value: 25, placement: { on: false } },
        { atMs: 40_000, value: 27, placement: { on: true, index: 5 } },
      ]),
      rowOf(2, 39, [{ atMs: 20_000, value: 33, placement: { on: true, index: 7 } }]),
    ])
    expect(problems.map((p) => p.result.slotId)).toEqual(['c0', 'c1'])
    expect(cards).toHaveLength(2)
    expect(screen.queryByText(/Perfect!/)).toBeNull()

    // #1: the miss, its try card says what was said
    expect(byNumber(1)).toHaveAttribute('data-greyed', 'false')
    expect(within(byNumber(1)).getByText(/Counting by/)).toBeInTheDocument()
    const said = byNumber(1).querySelector(
      '[data-component="counting-try-card"] [data-element="counting-try-said"]'
    )
    expect(said?.textContent).toBe('said 24, one hop too many')
    expect(byNumber(1).querySelector('[data-element="counting-try-line"]')?.textContent).toBe(
      '12 → +3 +3 +3 → 21'
    )

    // #2: right, greyed, named in C82's words; its ⏱ mark red
    expect(byNumber(2)).toHaveAttribute('data-greyed', 'true')
    expect(within(byNumber(2)).getAllByText(/one check-in off the way/).length).toBeGreaterThan(0)
    expect(byNumber(2).querySelector('[data-element="counting-try-said"]')).toBeNull()
    expect(byNumber(2).querySelector('[data-component="counting-try-card"]')).toHaveAttribute(
      'data-off-the-way',
      '1'
    )
  })

  it('a right try a hop past its end is listed greyed, not as a miss, with its words (A39 review)', () => {
    const { report, problems, byNumber } = summaryOf([
      rowOf(0, 24, [], true),
      rowOf(1, 30),
      rowOf(2, 39),
    ])
    expect(report.totals.firstTryCorrect).toBe(3)
    expect(problems.map((p) => p.result.slotId)).toEqual(['c0'])
    expect(byNumber(1)).toHaveAttribute('data-greyed', 'true')
    expect(within(byNumber(1)).getAllByText(/one hop too many/).length).toBeGreaterThan(0)
    expect(screen.queryByText(/Perfect!/)).toBeNull()
  })

  it('"Perfect!" is absent when the only listing is a right stretch off the way', () => {
    const { report, problems } = summaryOf([
      rowOf(0, 21, [{ atMs: 20_000, value: 16, placement: { on: false } }]),
      rowOf(1, 30),
      rowOf(2, 39),
    ])
    expect(report.totals.firstTryCorrect).toBe(3)
    expect(problems).toHaveLength(1)
    expect(problems[0].reasons).toEqual(['slip-on-the-way'])
    expect(screen.queryByText(/Perfect!/)).toBeNull()
  })

  it('a clean session: nothing listed, and "Perfect!"', () => {
    const { problems } = summaryOf([rowOf(0, 21), rowOf(1, 30), rowOf(2, 39)])
    expect(problems).toHaveLength(0)
    expect(screen.getByText(/Perfect!/)).toBeInTheDocument()
  })

  it('a watcher reads each stretch as focus: its fact purpose is not one of the four', () => {
    const plan = threeKindPlan({
      parts: [part as unknown as SessionPart],
      results: [rowOf(0, 24), rowOf(1, 30)],
      currentPartIndex: 0,
      status: 'in_progress',
    })
    const report = reportOf({ plan, gameResults: [], song: null, now: SESSION_REPORT_NOW })
    const observed = observedResultsFromReport(report, plan.parts)
    expect(observed.map((r) => [r.itemId, r.purpose, r.answer])).toEqual([
      ['c0', 'focus', 21],
      ['c1', 'focus', 30],
    ])
  })
})
