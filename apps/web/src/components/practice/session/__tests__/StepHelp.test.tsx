/**
 * Show me (multiply-divide §8.6, D14): StepHelp walks a worked problem step
 * by step, Back / Next with `n of m`, the abacus at each step's before and
 * after, and the last step reads the answer. Walked for 23 × 4 and for
 * 81 ÷ 27 (first-digit estimate, with its revise) to `read`.
 */
import { fireEvent, render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { divideSteps, multiplySteps, type Worked } from '@/lib/curriculum/parts/soroban/steps'
import { StepHelp } from '../StepHelp'

vi.mock('@/contexts/ThemeContext', () => ({ useTheme: () => ({ resolvedTheme: 'light' }) }))
vi.mock('@/components/practice/HelpAbacus', () => ({
  HelpAbacus: ({ currentValue, targetValue }: { currentValue: number; targetValue: number }) => (
    <div data-testid="help-abacus" data-current={currentValue} data-target={targetValue} />
  ),
}))

function walk(worked: Worked, problem: string) {
  const onClose = vi.fn()
  const onStep = vi.fn()
  const view = render(
    <StepHelp worked={worked} problem={problem} abacusRods={5} onClose={onClose} onStep={onStep} />
  )
  const q = <T extends Element>(sel: string) => view.container.querySelector<T>(sel)!
  const next = q<HTMLButtonElement>('[data-action="step-help-next"]')
  const back = q<HTMLButtonElement>('[data-action="step-help-back"]')
  expect(q('[data-element="step-help-problem"]').textContent).toBe(problem)
  expect(back.disabled).toBe(true)
  const m = worked.steps.length
  worked.steps.forEach((step, i) => {
    if (i > 0) fireEvent.click(next)
    expect(q('[data-element="step-help-count"]').textContent).toBe(`${i + 1} of ${m}`)
    expect(q('[data-element="step-help-say"]').textContent?.replace(/\s+/g, '')).toBe(
      step.say.replace(/\s+/g, '')
    )
    expect(q('[data-component="step-help"]').getAttribute('data-step-kind')).toBe(step.kind)
    if (step.kind === 'read') {
      expect(view.queryByTestId('help-abacus')).toBeNull()
    } else {
      const abacus = view.getByTestId('help-abacus')
      expect(abacus.getAttribute('data-current')).toBe(String(step.before))
      expect(abacus.getAttribute('data-target')).toBe(String(step.after))
    }
  })
  expect(worked.steps[m - 1].kind).toBe('read')
  expect(next.disabled).toBe(true)
  expect(onStep).toHaveBeenLastCalledWith(m - 1)
  fireEvent.click(back)
  expect(q('[data-element="step-help-count"]').textContent).toBe(`${m - 1} of ${m}`)
  fireEvent.click(q('[data-action="step-help-close"]'))
  expect(onClose).toHaveBeenCalledTimes(1)
  return view
}

describe('StepHelp', () => {
  it('walks 23 × 4 to the answer, one step at a time', () => {
    const worked = multiplySteps(23, 4, 5)
    expect(worked.steps).toHaveLength(6)
    walk(worked, '23 × 4')
    expect(worked.answer).toBe(92)
  })

  it('walks 81 ÷ 27 through its revise to the answer', () => {
    const worked = divideSteps(81, 27, 5, 'first-digit')
    expect(worked.steps.map((s) => s.kind)).toContain('revise')
    walk(worked, '81 ÷ 27')
    expect(worked.answer).toBe(3)
  })

  it('draws the first sentence of what is said on its own line', () => {
    const worked = multiplySteps(23, 4, 5)
    const view = render(<StepHelp worked={worked} problem="23 × 4" onClose={() => {}} />)
    const say = view.container.querySelector('[data-element="step-help-say"]')!
    const [first] = worked.steps[0].say.split(/(?<=[.!?])\s+/)
    expect(say.firstElementChild?.textContent).toBe(first)
  })
})
