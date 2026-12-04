import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import {
  VERTICAL_FIT_CELL_EM,
  VERTICAL_FIT_FIXED_PX,
  VERTICAL_FIT_FONT_SIZE,
  VERTICAL_FIT_GAP_PX,
  VERTICAL_FIT_MAX_PX,
  VERTICAL_FIT_MIN_PX,
  VERTICAL_FIT_ROW_EM,
  VerticalProblem,
  verticalFitFontPx,
  verticalFitMinBoxPx,
  verticalProblemRows,
} from '../VerticalProblem'

vi.mock('@/contexts/ThemeContext', () => ({
  useTheme: () => ({ theme: 'light', resolvedTheme: 'light', setTheme: vi.fn() }),
}))

// Input step 3: a packed column's digits sized from its box
describe('the fitted column', () => {
  it('has a row per number and one for the answer', () => {
    expect(verticalProblemRows(8)).toBe(9)
    expect(verticalProblemRows(2)).toBe(3)
  })

  it('counts the struck-through "Your answer" line as a row', () => {
    expect(verticalProblemRows(8, true)).toBe(10)
    const terms = [234, 567, 890, 345, 678, 901, 234, 567]
    const { container } = render(
      <VerticalProblem terms={terms} userAnswer="1" isCompleted correctAnswer={4416} fit />
    )
    const el = container.querySelector<HTMLElement>('[data-component="vertical-problem"]')!
    expect(container.querySelector('[data-element="user-answer"]')).not.toBeNull()
    expect(el.style.getPropertyValue('--vp-rows')).toBe('10')
  })

  it('takes the cap in a roomy box and the floor in a cramped one', () => {
    expect(verticalFitFontPx(800, 1200, 9, 5)).toBe(VERTICAL_FIT_MAX_PX)
    expect(verticalFitFontPx(100, 120, 9, 5)).toBe(VERTICAL_FIT_MIN_PX)
  })

  it('is bound by the box height for a tall column', () => {
    // 9 rows at 24px: 22 fixed, 9 gaps of 2px, 9 rows of 1.1em
    const h = VERTICAL_FIT_FIXED_PX + 9 * VERTICAL_FIT_GAP_PX + 9 * VERTICAL_FIT_ROW_EM * 24
    expect(verticalFitFontPx(800, h, 9, 5)).toBeCloseTo(24, 6)
  })

  it('is bound by the box width for a wide one', () => {
    // 5 cells at 20px: 22 fixed, 5 gaps of 2px, 5 cells of 0.85em
    const w = VERTICAL_FIT_FIXED_PX + 5 * VERTICAL_FIT_GAP_PX + 5 * VERTICAL_FIT_CELL_EM * 20
    expect(verticalFitFontPx(w, 1200, 9, 5)).toBeCloseTo(20, 6)
  })

  it('grows with the box and never shrinks as it grows', () => {
    let last = 0
    for (let h = 100; h <= 600; h += 10) {
      const px = verticalFitFontPx(400, h, 9, 5)
      expect(px).toBeGreaterThanOrEqual(last)
      last = px
    }
  })

  it('names the least box that holds the column at its floor', () => {
    const min = verticalFitMinBoxPx(9)
    expect(verticalFitFontPx(800, min, 9, 5)).toBeGreaterThanOrEqual(VERTICAL_FIT_MIN_PX)
    expect(verticalFitFontPx(800, min - 20, 9, 5)).toBe(VERTICAL_FIT_MIN_PX)
  })

  it('writes the same rule in css', () => {
    for (const part of [
      `${VERTICAL_FIT_MIN_PX}px`,
      `${VERTICAL_FIT_MAX_PX}px`,
      `100cqh - ${VERTICAL_FIT_FIXED_PX}px - var(--vp-rows) * ${VERTICAL_FIT_GAP_PX}px`,
      `var(--vp-rows) * ${VERTICAL_FIT_ROW_EM}`,
      `100cqw - ${VERTICAL_FIT_FIXED_PX}px - var(--vp-cols) * ${VERTICAL_FIT_GAP_PX}px`,
      `var(--vp-cols) * ${VERTICAL_FIT_CELL_EM}`,
    ])
      expect(VERTICAL_FIT_FONT_SIZE).toContain(part)
  })

  it('gives the problem its rows and cells when fitted, and nothing otherwise', () => {
    const terms = [234, 567, 890, 345, 678, 901, 234, 567]
    const { container, rerender } = render(<VerticalProblem terms={terms} userAnswer="" fit />)
    const el = container.querySelector<HTMLElement>('[data-component="vertical-problem"]')!
    expect(el.dataset.fit).toBe('box')
    expect(el.style.getPropertyValue('--vp-rows')).toBe('9')
    // The sum, 4416, is four digits: the sign's cell and four
    expect(el.style.getPropertyValue('--vp-cols')).toBe('5')
    rerender(<VerticalProblem terms={terms} userAnswer="" />)
    expect(el.dataset.fit).toBeUndefined()
    expect(el.style.getPropertyValue('--vp-rows')).toBe('')
  })
})
