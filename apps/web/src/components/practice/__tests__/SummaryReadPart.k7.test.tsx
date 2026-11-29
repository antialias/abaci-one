/**
 * The summary tells the truth about a read part (K7 review B): a read try
 * wrong at first and fixed in a retry is no "Perfect!", All Problems names
 * the part by its presentation and draws its cells, and a read try that
 * needs attention is listed with its kind's try card.
 */

import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { calculateAutoPauseInfo } from '@/components/practice/autoPauseCalculator'
import type { SlotResult } from '@/db/schema/session-plans'
import { reportOf, SESSION_REPORT_NOW } from '@/test/fixtures/session-report'
import {
  arithmeticRowOf,
  READ_VALUES,
  readRowOf,
  threeKindParts,
  threeKindPlan,
} from '@/test/fixtures/three-kind-plan'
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

/** Every item answered right at first, but read item `wrong` (misread, then `fixed` in a retry or not) */
function sessionWith(wrong: number, fixed: boolean) {
  const parts = threeKindParts()
  const results: SlotResult[] = []
  let at = 0
  for (let i = 0; i < 10; i++) results.push(arithmeticRowOf(parts, 0, i, true, (at += 10)))
  READ_VALUES.forEach((v, i) => results.push(readRowOf(i, i === wrong ? v + 1 : v, (at += 10))))
  if (fixed) results.push(readRowOf(wrong, READ_VALUES[wrong], (at += 10), 1))
  for (let i = 0; i < 5; i++) results.push(arithmeticRowOf(parts, 2, i, true, (at += 10)))
  const plan = threeKindPlan({ results, currentPartIndex: 3, status: 'completed' })
  const report = reportOf({ plan, gameResults: [], song: null, now: SESSION_REPORT_NOW })
  return { plan, report }
}

/** The review panel as the summary page builds it */
function renderReview({ plan, report }: ReturnType<typeof sessionWith>) {
  const threshold = calculateAutoPauseInfo(plan.results).threshold
  const problems = filterProblemsNeedingAttention(
    reportedProblems(getProblemsWithContext(plan), plan.results),
    threshold
  )
  return render(
    <ProblemsToReviewPanel
      problems={problems}
      results={plan.results}
      skillMasteries={{}}
      totalProblems={report.totals.problems}
      allFirstTriesRight={report.totals.firstTryCorrect === report.totals.problems}
      isDark={false}
    />
  )
}

describe('the summary of a session with a read part (B)', () => {
  it('a misread fixed in a retry: no "Perfect!", the report counts it fixed', () => {
    const session = sessionWith(2, true)
    expect(session.report.totals).toMatchObject({ problems: 23, fixedInRetries: 1 })
    renderReview(session)
    expect(screen.queryByText(/Perfect!/)).toBeNull()
  })

  it('every first try right: "Perfect!"', () => {
    const parts = threeKindParts()
    const results = [
      ...Array.from({ length: 10 }, (_, i) => arithmeticRowOf(parts, 0, i, true, 10 * i)),
      ...READ_VALUES.map((v, i) => readRowOf(i, v, 200 + 10 * i)),
    ]
    const plan = threeKindPlan({ results, parts: parts.slice(0, 2), currentPartIndex: 2 })
    const report = reportOf({ plan, gameResults: [], song: null, now: SESSION_REPORT_NOW })
    renderReview({ plan, report })
    expect(screen.getByText(/Perfect!/)).toBeInTheDocument()
  })

  it("a misread never fixed is listed with the read kind's card: the number and what was said", () => {
    const session = sessionWith(3, false)
    renderReview(session)
    expect(screen.queryByText(/Perfect!/)).toBeNull()
    expect(screen.getByText('1 of 23 problems need attention')).toBeInTheDocument()
    const card = document.querySelector('[data-component="problem-to-review"]') as HTMLElement
    expect(card).toHaveAttribute('data-problem-number', '14')
    expect(within(card).getByText(/Read the abacus/)).toBeInTheDocument()
    const tryCard = within(card).getByText(`said ${READ_VALUES[3] + 1}`)
    expect(tryCard.closest('[data-component="read-abacus-try-card"]')).not.toBeNull()
  })

  it('All Problems: the read part is named "Read the abacus" and has its 8 cells', () => {
    const { plan, report } = sessionWith(2, true)
    render(<AllProblemsSection plan={plan} report={report} isDark={false} />)
    fireEvent.click(screen.getByText(/All Session Problems/))
    const section = document.querySelector('[data-section="part-2"]') as HTMLElement
    expect(section.querySelector('h3')?.textContent).toMatch(/Part 2: Read the abacus/)
    expect(section.querySelector('h3')?.textContent).toMatch(/\(8 problems\)/)
    const cells = section.querySelectorAll('[data-element="compact-problem-item"]')
    expect(cells).toHaveLength(8)
    expect(section.querySelectorAll('[data-component="read-abacus-item-card"]')).toHaveLength(8)
    // The misread item counts fixed: its cell shows the right read
    expect(cells[2]).toHaveAttribute('data-problem-number', '13')
    expect(cells[2]).toHaveAttribute('data-status', 'correct')
    // Arithmetic's headers keep their names
    expect(document.querySelector('[data-section="part-1"] h3')?.textContent).toMatch(/Abacus/)
    expect(document.querySelector('[data-section="part-3"] h3')?.textContent).toMatch(/Visualize/)
  })
})
