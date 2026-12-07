/**
 * The observer's screens honour `ItemFacts.operator` and `remainder`
 * (multiply-divide §11): the live list's compact row and its opened row, and
 * the report's list, write `86 ÷ 4 = 21 r 2` and `23 × 4 = 92`; a result
 * without them reads exactly as before.
 */
import { fireEvent, render, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { observedResultsFromReport, saidOf } from '@/lib/curriculum/observer-report'
import type { SlotResult } from '@/db/schema/session-plans'
import {
  fixtureParts,
  reportOf,
  tenProblemSession,
  tenProblemSessionReport,
} from '@/test/fixtures/session-report'
import { answerText, CompactLinearProblem, equationText } from '../CompactProblemDisplay'
import { LiveResultsPanel } from '../LiveResultsPanel'
import { LiveSessionReportInline } from '../LiveSessionReportModal'

vi.mock('@/contexts/ThemeContext', () => ({
  useTheme: () => ({ theme: 'light', resolvedTheme: 'light', setTheme: vi.fn() }),
}))

const textOf = (element: Element) => (element.textContent ?? '').replace(/\s+/g, ' ').trim()

/** The live list shows the wrong first tries until Show all is pressed */
const showAll = (container: HTMLElement) =>
  fireEvent.click(within(container).getByRole('button', { name: 'Show all' }))

describe('equationText and answerText', () => {
  it('write a sum as before, and a product or a quotient with its remainder', () => {
    expect(equationText([5, 3, -2])).toBe('5 + 3 − 2')
    expect(equationText([23, 4], '×')).toBe('23 × 4')
    expect(equationText([86, 4], '÷')).toBe('86 ÷ 4')
    expect(answerText(21)).toBe('21')
    expect(answerText(21, 0)).toBe('21')
    expect(answerText(21, 2)).toBe('21 r 2')
  })
})

describe('CompactLinearProblem', () => {
  it('as before without an operator; with one, the operator and the remainder', () => {
    const sum = render(<CompactLinearProblem terms={[5, -2]} answer={3} isDark={false} />)
    expect(textOf(sum.container)).toBe('5 − 2 = 3')
    const quotient = render(
      <CompactLinearProblem terms={[86, 4]} answer={21} operator="÷" remainder={2} isDark={false} />
    )
    expect(textOf(quotient.container)).toBe('86 ÷ 4 = 21 r 2')
  })
})

describe('the observer screens', () => {
  const report = tenProblemSessionReport()
  const plain = observedResultsFromReport(report, fixtureParts())
  const withOperators = plain.map((r, i) =>
    i === 0
      ? { ...r, terms: [86, 4], answer: 21, operator: '÷' as const, remainder: 2 }
      : i === 1
        ? { ...r, terms: [23, 4], answer: 92, operator: '×' as const }
        : r
  )
  const asSums = plain.map((r, i) =>
    i === 0
      ? { ...r, terms: [86, 4], answer: 21 }
      : i === 1
        ? { ...r, terms: [23, 4], answer: 92 }
        : r
  )

  it('LiveResultsPanel writes the operator in the row and in the opened row', () => {
    const { container } = render(
      <LiveResultsPanel report={report} results={withOperators} isDark={false} />
    )
    showAll(container)
    const text = textOf(container)
    expect(text).toContain('86 ÷ 4 = 21 r 2')
    expect(text).toContain('23 × 4 = 92')
    expect(text).not.toContain('86 + 4')
    for (const header of container.querySelectorAll('[data-element="result-header"]')) {
      fireEvent.click(header)
    }
    const opened = [...container.querySelectorAll('[data-element="expanded-details"]')].map(textOf)
    expect(opened.some((t) => t.includes('86 ÷ 4 = 21 r 2'))).toBe(true)
    expect(opened.some((t) => t.includes('23 × 4 = 92'))).toBe(true)
  })

  it('LiveSessionReportInline writes the operator in its list', () => {
    const { container } = render(
      <LiveSessionReportInline
        report={report}
        results={withOperators}
        isDark={false}
        onBack={vi.fn()}
      />
    )
    expect(textOf(container)).toContain('86 ÷ 4 = 21 r 2')
    expect(textOf(container)).toContain('23 × 4 = 92')
  })

  it('without an operator both read as sums, as before', () => {
    const panel = render(<LiveResultsPanel report={report} results={asSums} isDark={false} />)
    showAll(panel.container)
    expect(textOf(panel.container)).toContain('86 + 4 = 21')
    expect(textOf(panel.container)).not.toContain('÷')
    const inline = render(
      <LiveSessionReportInline report={report} results={asSums} isDark={false} onBack={vi.fn()} />
    )
    expect(textOf(inline.container)).toContain('86 + 4 = 21')
    expect(textOf(inline.container)).not.toContain(' r ')
  })
})

describe("the kid's answer as typed (TryRow.answerText)", () => {
  it('saidOf: a number stays a number; text the number cannot say is kept; empty is none', () => {
    expect(saidOf('21')).toBe(21)
    expect(saidOf('21 r 6')).toBe('21 r 6')
    expect(saidOf('')).toBeUndefined()
  })

  it('a row with answer text prints it after "said"; a row without prints the number as before', () => {
    const report = tenProblemSessionReport()
    const plain = observedResultsFromReport(report, fixtureParts())
    // Rows without the hook: the number, as before
    for (const r of plain) expect(r.studentAnswer).toBe(String(Number(r.studentAnswer)))
    const wrong = plain.findIndex((r) => !r.isCorrect)
    expect(wrong).toBeGreaterThanOrEqual(0)
    const typed = plain.map((r, i) =>
      i === wrong
        ? {
            ...r,
            terms: [86, 4],
            answer: 21,
            operator: '÷' as const,
            remainder: 2,
            studentAnswer: '21 r 6',
          }
        : r
    )
    const live = render(<LiveResultsPanel report={report} results={typed} isDark={false} />)
    expect(textOf(live.container)).toContain('86 ÷ 4 = 21 r 2said 21 r 6')
    const inline = render(
      <LiveSessionReportInline report={report} results={typed} isDark={false} onBack={vi.fn()} />
    )
    expect(textOf(inline.container)).toContain('said 21 r 6')
  })

  it('the right answer prints as the kind writes it (19 r 0); a row without prints the number', () => {
    const report = tenProblemSessionReport()
    const plain = observedResultsFromReport(report, fixtureParts())
    for (const r of plain) expect(r).not.toHaveProperty('rightAnswerText')
    const wrong = plain.findIndex((r) => !r.isCorrect)
    const typed = plain.map((r, i) =>
      i === wrong
        ? {
            ...r,
            terms: [38, 2],
            answer: 19,
            operator: '÷' as const,
            remainder: 0,
            rightAnswerText: '19 r 0',
            studentAnswer: '18 r 2',
          }
        : r
    )
    const live = render(<LiveResultsPanel report={report} results={typed} isDark={false} />)
    expect(textOf(live.container)).toContain('38 ÷ 2 = 19 r 0said 18 r 2')
    const inline = render(
      <LiveSessionReportInline report={report} results={typed} isDark={false} onBack={vi.fn()} />
    )
    expect(textOf(inline.container)).toContain('38 ÷ 2 = 19 r 0')
    // Without the text: the number, as before
    const bare = typed.map((r, i) => (i === wrong ? { ...r, rightAnswerText: undefined } : r))
    const before = render(<LiveResultsPanel report={report} results={bare} isDark={false} />)
    expect(textOf(before.container)).toContain('38 ÷ 2 = 19said 18 r 2')
  })

  it('the report row carries the text only where a kind supplies it', () => {
    const report = tenProblemSessionReport()
    for (const row of report.tries) expect(row).not.toHaveProperty('answerText')
    for (const row of report.tries) expect(row).not.toHaveProperty('rightAnswerText')
    const rows = observedResultsFromReport(
      {
        ...report,
        tries: report.tries.map((t, i) => (i === 0 ? { ...t, answerText: '21 r 6' } : t)),
      },
      fixtureParts()
    )
    expect(rows.find((r) => r.tryId === report.tries[0].tryId)?.studentAnswer).toBe('21 r 6')
  })
})

describe('a try with no answer prints no "said" (A50 §2)', () => {
  /** The ten-problem session with its first wrong try stored as a skip */
  function skippedReport() {
    const fixture = tenProblemSession()
    const at = fixture.plan.results.findIndex((r) => !r.isCorrect)
    const results = fixture.plan.results.map((r, i) =>
      i === at
        ? ({ ...r, outcome: 'skipped', hadHelp: true, helpTrigger: 'manual' } as SlotResult)
        : r
    )
    return { report: reportOf({ ...fixture, plan: { ...fixture.plan, results } }), at }
  }

  it('the report marks the skip from its outcome; an answered try carries no mark', () => {
    const { report } = skippedReport()
    expect(report.tries.filter((t) => t.noAnswer)).toHaveLength(1)
    for (const row of tenProblemSessionReport().tries) expect(row).not.toHaveProperty('noAnswer')
  })

  it('the live list and the report list: no "said" for the skip, "said" for a wrong answer', () => {
    const { report } = skippedReport()
    const rows = observedResultsFromReport(report, fixtureParts())
    const skipped = rows.find((r) => report.tries.find((t) => t.tryId === r.tryId)?.noAnswer)
    expect(skipped?.studentAnswer).toBe('')
    const wrongAnswered = rows.filter((r) => !r.isCorrect && r !== skipped)
    expect(wrongAnswered.length).toBeGreaterThan(0)
    const only = (keep: typeof rows) => rows.filter((r) => keep.includes(r))

    const live = render(
      <LiveResultsPanel report={report} results={only([skipped!])} isDark={false} />
    )
    // The row and its detail (drawn closed) are there; neither says what the kid typed
    expect(live.container.querySelectorAll('[data-element="expanded-details"]')).toHaveLength(1)
    expect(textOf(live.container)).not.toContain('said')
    expect(textOf(live.container)).not.toContain('Student answered')
    const inline = render(
      <LiveSessionReportInline
        report={report}
        results={only([skipped!])}
        isDark={false}
        onBack={vi.fn()}
      />
    )
    expect(textOf(inline.container)).not.toContain('said')

    const answered = render(
      <LiveResultsPanel report={report} results={only(wrongAnswered)} isDark={false} />
    )
    expect(textOf(answered.container)).toContain('said')
    expect(textOf(answered.container)).toContain('Student answered')
  })
})
