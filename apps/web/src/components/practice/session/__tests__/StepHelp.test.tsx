/**
 * Show me (multiply-divide §8.6, D14): StepHelp walks a worked problem step
 * by step, Back / Next with `n of m`, the abacus at each step's before and
 * after, and the last step reads the answer. Walked for 23 × 4 and for
 * 81 ÷ 27 (first-digit estimate, with its revise) to `read`. The picture is
 * the board's rightmost `max(rodsOf, 4)` rods, at most 9, with the step's
 * rods tinted; it is a dialog that takes focus, Escape closes, ← → step, and
 * a new worked problem starts at its first step.
 */
import { act, fireEvent, render } from '@testing-library/react'
import { useEffect } from 'react'
import { describe, expect, it, vi } from 'vitest'
import {
  divideSteps,
  multiplySteps,
  rodsOf,
  type Worked,
} from '@/lib/curriculum/parts/soroban/steps'
import { fittedScaleOf, pictureColumnsOf, pictureScaleOf, StepHelp } from '../StepHelp'

vi.mock('@/contexts/ThemeContext', () => ({ useTheme: () => ({ resolvedTheme: 'light' }) }))

interface Seen {
  currentValue: number
  targetValue: number
  columns: number
  scaleFactor: number
  fadeIn?: boolean
  overlays?: Array<{ target: { x?: number } }>
}
const abacus = vi.hoisted(() => ({ props: [] as Seen[], mounts: 0 }))
vi.mock('@/components/practice/HelpAbacus', () => ({
  HelpAbacus: (props: Seen) => {
    abacus.props.push(props)
    useEffect(() => {
      abacus.mounts++
    }, [])
    return (
      <div
        data-testid="help-abacus"
        data-current={props.currentValue}
        data-target={props.targetValue}
        data-columns={props.columns}
      />
    )
  },
}))

const q = <T extends Element>(root: HTMLElement, sel: string) => root.querySelector<T>(sel)!

function walk(worked: Worked, heading: string) {
  const onClose = vi.fn()
  const onStep = vi.fn()
  const mountsBefore = abacus.mounts
  const view = render(
    <StepHelp worked={worked} heading={heading} onClose={onClose} onStep={onStep} />
  )
  const root = view.container
  const next = q<HTMLButtonElement>(root, '[data-action="step-help-next"]')
  const back = q<HTMLButtonElement>(root, '[data-action="step-help-back"]')
  expect(q(root, '[data-element="step-help-problem"]').textContent).toBe(heading)
  expect(back.disabled).toBe(true)
  const m = worked.steps.length
  worked.steps.forEach((step, i) => {
    if (i > 0) fireEvent.click(next)
    expect(q(root, '[data-element="step-help-count"]').textContent).toBe(`${i + 1} of ${m}`)
    expect(q(root, '[data-element="step-help-say"]').textContent?.replace(/\s+/g, '')).toBe(
      step.say.replace(/\s+/g, '')
    )
    expect(q(root, '[data-component="step-help"]').getAttribute('data-step-kind')).toBe(step.kind)
    if (step.kind === 'read') {
      expect(view.queryByTestId('help-abacus')).toBeNull()
      expect(view.getByTestId('abacus-static').getAttribute('data-value')).toBe(String(step.after))
    } else {
      const seen = abacus.props.at(-1)!
      expect(seen.currentValue).toBe(step.before)
      expect(seen.targetValue).toBe(step.after)
      expect(seen.columns).toBe(pictureColumnsOf(worked))
    }
  })
  // Each step mounted its own abacus (the read step draws a still one)
  expect(abacus.mounts - mountsBefore).toBe(worked.steps.filter((s) => s.delta !== 0).length)
  expect(worked.steps[m - 1].kind).toBe('read')
  expect(next.disabled).toBe(true)
  expect(onStep).toHaveBeenLastCalledWith(m - 1)
  fireEvent.click(back)
  expect(q(root, '[data-element="step-help-count"]').textContent).toBe(`${m - 1} of ${m}`)
  fireEvent.click(q(root, '[data-action="step-help-close"]'))
  expect(onClose).toHaveBeenCalledTimes(1)
  view.unmount()
}

describe('StepHelp', () => {
  it('walks 23 × 4 to the answer, one step at a time', () => {
    const worked = multiplySteps(23, 4, 4)
    expect(worked.steps).toHaveLength(6)
    walk(worked, '23 × 4')
  })

  it('walks 81 ÷ 27 through its revise to the answer', () => {
    const worked = divideSteps(81, 27, 4, 'first-digit')
    expect(worked.steps.map((s) => s.kind)).toContain('revise')
    walk(worked, '81 ÷ 27')
  })

  it('draws the rightmost max(rodsOf, 4) rods, at most 9, fading a wider board’s edge', () => {
    const cases: Array<[Worked, number, number]> = [
      [multiplySteps(23, 4, 4), rodsOf({ op: 'multiply', multiplicand: 23, multiplier: 4 }), 4],
      // A 17-rod kid: the same 4 rods, never 17
      [multiplySteps(23, 4, 17), 4, 4],
      // A 3-rod problem sits on 4
      [multiplySteps(2, 3, 3), 3, 4],
      [multiplySteps(78, 503, 6), 6, 6],
      [divideSteps(552, 24, 21, 'first-digit'), 5, 5],
    ]
    for (const [worked, used, columns] of cases) {
      expect(used).toBeLessThanOrEqual(columns)
      expect(pictureColumnsOf(worked)).toBe(columns)
      const view = render(<StepHelp worked={worked} heading="" onClose={() => {}} />)
      fireEvent.click(q(view.container, '[data-action="step-help-next"]'))
      const seen = abacus.props.at(-1)!
      expect(seen.columns).toBe(columns)
      // The values are the board's: rods left of the picture are empty
      expect(seen.currentValue).toBe(worked.steps[1].before)
      expect(seen.targetValue).toBe(worked.steps[1].after)
      expect(seen.scaleFactor).toBe(pictureScaleOf(columns))
      const picture = q(view.container, '[data-element="step-help-picture"]')
      expect(picture.hasAttribute('data-faded')).toBe(worked.rods > columns)
      view.unmount()
    }
    // The help fades in when it opens; a step after that shows at once
    expect(abacus.props.at(-1)!.fadeIn).toBe(false)
    // About 260 px of rods for 4 to 9 columns
    for (let c = 4; c <= 9; c++) {
      expect(25 * c * pictureScaleOf(c)).toBeGreaterThan(220)
      expect(25 * c * pictureScaleOf(c)).toBeLessThanOrEqual(260)
    }
  })

  it('tints the step’s rods (3 fours are 12 on 23 × 4: the two rods right of the 3)', () => {
    const worked = multiplySteps(23, 4, 4)
    const view = render(<StepHelp worked={worked} heading="23 × 4" onClose={() => {}} />)
    fireEvent.click(q(view.container, '[data-action="step-help-next"]'))
    expect(worked.steps[1].rods).toEqual([2, 3])
    const seen = abacus.props.at(-1)!
    expect(seen.overlays).toHaveLength(1)
    expect(seen.overlays![0].target.x).toBeCloseTo(2 * 25 * pictureScaleOf(4))
  })

  it('is a dialog: focus comes in, Escape closes, ← and → step, focus moves off a disabled end', () => {
    const worked = multiplySteps(23, 4, 4)
    const onClose = vi.fn()
    const view = render(<StepHelp worked={worked} heading="23 × 4" onClose={onClose} />)
    const root = view.container
    const dialog = q<HTMLElement>(root, '[role="dialog"]')
    expect(dialog.getAttribute('aria-label')).toContain('23 × 4')
    const next = q<HTMLButtonElement>(root, '[data-action="step-help-next"]')
    const back = q<HTMLButtonElement>(root, '[data-action="step-help-back"]')
    const count = () => q(root, '[data-element="step-help-count"]').textContent
    expect(document.activeElement).toBe(next)
    fireEvent.keyDown(dialog, { key: 'ArrowRight' })
    fireEvent.keyDown(dialog, { key: 'ArrowRight' })
    expect(count()).toBe('3 of 6')
    fireEvent.keyDown(dialog, { key: 'ArrowLeft' })
    expect(count()).toBe('2 of 6')
    // Next to the end: Next disables itself and Back takes the focus
    next.focus()
    for (let i = 0; i < 4; i++) fireEvent.click(next)
    expect(count()).toBe('6 of 6')
    expect(document.activeElement).toBe(back)
    // Back to the start: Next takes it
    for (let i = 0; i < 5; i++) fireEvent.click(back)
    expect(count()).toBe('1 of 6')
    expect(document.activeElement).toBe(next)
    fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('starts a new worked problem at its first step, even a shorter one', () => {
    const long = multiplySteps(23, 47, 5)
    const short = divideSteps(6, 2, 3, 'exact')
    const view = render(<StepHelp worked={long} heading="23 × 47" onClose={() => {}} />)
    const next = q<HTMLButtonElement>(view.container, '[data-action="step-help-next"]')
    for (let i = 0; i < long.steps.length - 1; i++) fireEvent.click(next)
    act(() => {
      view.rerender(<StepHelp worked={short} heading="6 ÷ 2" onClose={() => {}} />)
    })
    expect(q(view.container, '[data-element="step-help-count"]').textContent).toBe(
      `1 of ${short.steps.length}`
    )
    expect(abacus.props.at(-1)!.currentValue).toBe(short.steps[0].before)
  })

  it('draws the first sentence of what is said on its own line', () => {
    const worked = multiplySteps(23, 4, 5)
    const view = render(<StepHelp worked={worked} heading="23 × 4" onClose={() => {}} />)
    const say = view.container.querySelector('[data-element="step-help-say"]')!
    const [first] = worked.steps[0].say.split(/(?<=[.!?])\s+/)
    expect(say.firstElementChild?.textContent).toBe(first)
  })

  it('shrinks the picture to the height left on a short screen, never under scale 0.75', () => {
    // No laid-out container (a test's DOM): the width's scale
    expect(fittedScaleOf(4, null)).toBe(pictureScaleOf(4))
    // Room enough: the width's scale
    expect(fittedScaleOf(4, 1000)).toBe(pictureScaleOf(4))
    // 216 px left: (216 − 36) / 120 = 1.5
    expect(fittedScaleOf(4, 216)).toBeCloseTo(1.5)
    // Nearly nothing left: scale 0.75, and the words scroll
    expect(fittedScaleOf(4, 40)).toBe(0.75)
  })
})
