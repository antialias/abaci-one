/**
 * The summary tells the truth about a Friends of 5 and 10 part (K9): a
 * sentence left to run out of time and never fixed is listed with its
 * kind's try card, marked as a timeout; a wrong digit never fixed shows what
 * was said; All Problems names the part and draws its cells.
 */

import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { calculateAutoPauseInfo } from '@/components/practice/autoPauseCalculator'
import type { SessionPart, SlotResult } from '@/db/schema/session-plans'
import type { FriendsItem, FriendsPart } from '@/lib/curriculum/parts/friends/content'
import { reportOf, SESSION_REPORT_NOW } from '@/test/fixtures/session-report'
import { threeKindPlan } from '@/test/fixtures/three-kind-plan'
import { AllProblemsSection } from '../AllProblemsSection'
import { ProblemsToReviewPanel } from '../ProblemsToReviewPanel'
import {
  filterProblemsNeedingAttention,
  getProblemsWithContext,
  reportedProblems,
} from '../sessionSummaryUtils'

vi.mock('@/contexts/ThemeContext', () => ({
  useTheme: () => ({ resolvedTheme: 'light', theme: 'light', setTheme: () => {} }),
}))

const ITEMS: FriendsItem[] = [
  { itemId: 'f0', target: 5, shown: 3 },
  { itemId: 'f1', target: 10, shown: 7 },
  { itemId: 'f2', target: 5, shown: 1 },
  { itemId: 'f3', target: 10, shown: 4 },
]
const part: FriendsPart = {
  kind: 'friends',
  presentation: 'quickfire',
  partNumber: 1,
  content: { level: 2, targets: [5, 10], items: ITEMS },
}
const T0 = Date.UTC(2026, 10, 29, 9)
let n = 0

function rowOf(i: number, outcome: 'answered' | 'timeout', answer: number | null, round = 0) {
  const { itemId, ...item } = ITEMS[i]
  const isCorrect = outcome === 'answered' && answer === item.target - item.shown
  return {
    slotId: itemId,
    partNumber: 1,
    slotIndex: i,
    studentAnswer: answer ?? 0,
    isCorrect,
    responseTimeMs: outcome === 'timeout' ? 5000 : 1200,
    skillsExercised: [],
    usedOnScreenAbacus: false,
    timestamp: new Date(T0 + ++n * 10_000),
    hadHelp: false,
    incorrectAttempts: isCorrect ? 0 : 1,
    isRetry: round > 0,
    epochNumber: round,
    tryId: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    kind: round > 0 ? 'retry' : 'first',
    round,
    practiceOnly: false,
    partIndex: 0,
    itemId,
    outcome,
    answer,
    evidence: null,
    payload: {
      kind: 'friends',
      presentation: 'quickfire',
      item,
      level: 2,
      limitMs: 5000,
    },
  } as unknown as SlotResult
}

/** f0 right; f1 wrong (4) twice; f2 right; f3 out of time twice */
function session() {
  const results = [
    rowOf(0, 'answered', 2),
    rowOf(1, 'answered', 4),
    rowOf(2, 'answered', 4),
    rowOf(3, 'timeout', null),
    rowOf(1, 'answered', 4, 1),
    rowOf(3, 'timeout', null, 1),
    rowOf(1, 'answered', 4, 2),
    rowOf(3, 'timeout', null, 2),
  ]
  const plan = threeKindPlan({
    parts: [part as unknown as SessionPart],
    results,
    currentPartIndex: 1,
    status: 'completed',
  })
  const report = reportOf({ plan, gameResults: [], song: null, now: SESSION_REPORT_NOW })
  return { plan, report }
}

describe('the summary of a session with a friends part (K9)', () => {
  it('lists the miss and the timeout never fixed, each with the kind’s try card', () => {
    const { plan, report } = session()
    expect(report.totals).toMatchObject({ problems: 4, firstTryCorrect: 2, unresolved: 2 })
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
        allFirstTriesRight={false}
        isDark={false}
      />
    )
    expect(screen.getByText('2 of 4 problems need attention')).toBeInTheDocument()
    const cards = [...document.querySelectorAll('[data-component="problem-to-review"]')]
    const byNumber = (k: number) =>
      cards.find((c) => c.getAttribute('data-problem-number') === String(k)) as HTMLElement
    // #2: 7 + ▢ = 10, said 4
    expect(within(byNumber(2)).getByText(/Friends of 5 and 10/)).toBeInTheDocument()
    expect(
      byNumber(2).querySelector(
        '[data-component="friends-try-card"] [data-element="friends-try-said"]'
      )
    ).not.toBeNull()
    // #4: out of time, no "said"
    const timedOut = byNumber(4).querySelector('[data-component="friends-try-card"]')
    expect(timedOut?.querySelector('[data-element="friends-try-timeout"]')).not.toBeNull()
    expect(timedOut?.querySelector('[data-element="friends-try-said"]')).toBeNull()
  })

  it('All Problems: the part is named and has its 4 cells, the timeout marked', () => {
    const { plan, report } = session()
    render(<AllProblemsSection plan={plan} report={report} isDark={false} />)
    fireEvent.click(screen.getByText(/All Session Problems/))
    const section = document.querySelector('[data-section="part-1"]') as HTMLElement
    expect(section.querySelector('h3')?.textContent).toMatch(/Friends of 5 and 10/)
    const cells = section.querySelectorAll('[data-component="friends-item-card"]')
    expect(cells).toHaveLength(4)
    expect(cells[3]).toHaveAttribute('data-timed-out', 'true')
    expect(cells[1]).toHaveAttribute('data-timed-out', 'false')
  })
})
