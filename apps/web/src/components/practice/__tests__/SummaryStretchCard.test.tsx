/**
 * C92 `Wider` (number size N6): a stretch problem's card carries the tag
 * beside its Challenge label, in browse (`DetailedProblemCard`) and in the
 * summary's problem card (`AllProblemsSection`'s popover); an ordinary
 * challenge card does not.
 */
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { ProblemSlot, SessionPart, SessionPlan } from '@/db/schema/session-plans'
import { AllProblemsSection } from '../AllProblemsSection'
import { DetailedProblemCard } from '../DetailedProblemCard'

function slot(index: number, stretch: boolean): ProblemSlot {
  return {
    slotId: `slot-${index}`,
    index,
    purpose: 'challenge',
    constraints: { digitRange: { min: stretch ? 3 : 1, max: stretch ? 3 : 2 } },
    problem: stretch
      ? { terms: [345, 27, 612], answer: 984, skillsRequired: ['basic.directAddition'] }
      : { terms: [34, 27], answer: 61, skillsRequired: ['basic.directAddition'] },
    ...(stretch ? { stretch: { digits: 3 } } : {}),
  }
}

function part(slots: ProblemSlot[]): SessionPart {
  return {
    kind: 'arithmetic',
    partNumber: 1,
    type: 'abacus',
    presentation: 'abacus',
    format: 'vertical',
    useAbacus: true,
    slots,
    estimatedMinutes: 2,
  } as SessionPart
}

describe('the Wider tag (C92)', () => {
  it('browse: on a stretch problem beside Challenge, not on an ordinary challenge', () => {
    const wide = render(
      <DetailedProblemCard slot={slot(0, true)} part={part([])} isDark={false} problemNumber={1} />
    )
    const tag = wide.container.querySelector('[data-element="wider-tag"]')
    expect(tag?.textContent).toBe('Wider')
    expect(tag?.previousElementSibling?.textContent).toContain('Challenge')
    wide.unmount()

    const plain = render(
      <DetailedProblemCard slot={slot(0, false)} part={part([])} isDark={false} problemNumber={1} />
    )
    expect(plain.container.textContent).toContain('Challenge')
    expect(plain.container.querySelector('[data-element="wider-tag"]')).toBeNull()
  })

  it("summary: the problem's card shows Wider for the stretch problem only", () => {
    const plan = {
      id: 'plan-1',
      parts: [part([slot(0, false), slot(1, true)])],
      results: [],
    } as unknown as SessionPlan
    const { container } = render(<AllProblemsSection plan={plan} isDark={false} />)
    fireEvent.click(screen.getByText(/All Session Problems/))
    const cell = (n: number) =>
      container.querySelector<HTMLButtonElement>(
        `[data-element="compact-problem-item"][data-problem-number="${n}"]`
      )!
    const popover = () => document.querySelector('[data-element="problem-detail-popover"]')

    fireEvent.click(cell(1))
    expect(popover()?.textContent).toContain('Challenge')
    expect(popover()?.querySelector('[data-element="wider-tag"]')).toBeNull()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(popover()).toBeNull()

    fireEvent.click(cell(2))
    const tag = popover()?.querySelector('[data-element="wider-tag"]')
    expect(tag?.textContent).toBe('Wider')
    expect(tag?.previousElementSibling?.textContent).toContain('Challenge')
  })
})
