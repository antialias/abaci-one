/**
 * The bead bubble keeps off the help panel (A41): it hides only while, placed
 * beside its bead, it would meet the panel's text or its ✕ (its bead out of
 * the card is Radix's hideWhenDetached), and shows again once clear.
 */
import { fireEvent, render, screen } from '@testing-library/react'
import type React from 'react'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { type Box, boxesMeet, bubbleMeetsPanel } from '../bubbleClearOfPanel'

const box = (left: number, top: number, width: number, height: number): Box => ({
  left,
  top,
  right: left + width,
  bottom: top + height,
})

describe('bubbleMeetsPanel', () => {
  // Measured at 390x844 under the slim bar: the panel 24-366 x 245-485
  const panel = box(24, 245, 342, 240)

  it('scrolled to the end, slid down to the card top, it meets the panel', () => {
    expect(bubbleMeetsPanel(box(176, 61, 200, 238), panel)).toBe(true)
  })
  it('at the help’s opening, above the panel, it does not', () => {
    expect(bubbleMeetsPanel(box(176, 125, 200, 238), box(24, 494, 342, 240))).toBe(false)
  })
  it('edge to edge with the panel’s top is clear only past the ✕', () => {
    // the ✕ stands 8px above the panel's top right
    expect(bubbleMeetsPanel(box(176, 0, 200, 240), panel)).toBe(true)
    expect(bubbleMeetsPanel(box(176, 0, 200, 237), panel)).toBe(false)
  })
  it('beside the panel (to its right, past the ✕) it does not', () => {
    expect(bubbleMeetsPanel(box(374, 300, 150, 100), panel)).toBe(false)
    expect(bubbleMeetsPanel(box(372, 300, 150, 100), panel)).toBe(true)
  })
})

vi.mock('@/contexts/ThemeContext', () => ({ useTheme: () => ({ resolvedTheme: 'light' }) }))
vi.mock('@/components/practice/HelpAbacus', () => ({
  HelpAbacus: ({ overlays }: { overlays?: { content: React.ReactNode }[] }) => (
    <div>
      {overlays?.map((o, i) => (
        <div key={i}>{o.content}</div>
      ))}
    </div>
  ),
}))
vi.mock('@/components/shared/BeadTooltipContent', () => ({
  BeadTooltipContent: ({
    contentRef,
    hidden,
  }: {
    contentRef?: React.Ref<HTMLDivElement>
    hidden?: boolean
  }) => (
    <div data-testid="wrapper">
      <div ref={contentRef} data-testid="bead-bubble" data-hidden={hidden || undefined} />
    </div>
  ),
}))

const { PracticeHelpOverlay } = await import('../PracticeHelpOverlay')

describe('boxesMeet (A46: the bubble keeps off the help abacus and the pad’s ✕ and ✓)', () => {
  const abacus = box(100, 400, 180, 300)
  it('over the rods it meets them', () => {
    expect(boxesMeet(box(150, 450, 200, 120), abacus)).toBe(true)
  })
  it('beside them, edge to edge, it does not', () => {
    expect(boxesMeet(box(0, 450, 100, 120), abacus)).toBe(false)
    expect(boxesMeet(box(280, 450, 100, 120), abacus)).toBe(false)
  })
})

describe('PracticeHelpOverlay: the bubble and the panel', () => {
  it('hides when a scroll brings the panel onto it, shows when scrolled back', () => {
    const card = document.createElement('div')
    const panel = document.createElement('div')
    let panelTop = 494
    const bubbleBox = box(176, 125, 200, 238)
    const spy = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        if (this === panel) return box(24, panelTop, 342, 240) as DOMRect
        return (this.dataset.testid === 'bead-bubble' ? bubbleBox : box(0, 0, 0, 0)) as DOMRect
      })
    onTestFinished(() => spy.mockRestore())
    // At the target: the bubble (the celebration) shows at once
    render(
      <PracticeHelpOverlay
        currentValue={7}
        targetValue={7}
        tooltipBoundary={card}
        tooltipAvoid={panel}
      />
    )
    const bubble = () => screen.getByTestId('bead-bubble')
    expect(bubble()).not.toHaveAttribute('data-hidden')
    panelTop = 245
    fireEvent.scroll(card)
    expect(bubble()).toHaveAttribute('data-hidden')
    panelTop = 494
    fireEvent.scroll(card)
    expect(bubble()).not.toHaveAttribute('data-hidden')
  })
})
