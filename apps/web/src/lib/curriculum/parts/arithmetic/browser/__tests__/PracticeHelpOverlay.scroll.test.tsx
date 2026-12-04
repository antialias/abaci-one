/**
 * The bead bubble hides while the help abacus's top is scrolled out of the
 * card (A41): the bubble kept inside the card would otherwise slide down
 * over the help panel and its ✕.
 */
import { act, render, screen } from '@testing-library/react'
import type React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/contexts/ThemeContext', () => ({
  useTheme: () => ({ resolvedTheme: 'light' }),
}))
vi.mock('@/components/practice/HelpAbacus', () => ({
  HelpAbacus: ({ overlays }: { overlays?: { content: React.ReactNode }[] }) => (
    <div data-testid="help-abacus">
      {overlays?.map((o, i) => (
        <div key={i}>{o.content}</div>
      ))}
    </div>
  ),
}))
vi.mock('@/components/shared/BeadTooltipContent', () => ({
  BeadTooltipContent: () => <div data-testid="bead-bubble" />,
}))

const { PracticeHelpOverlay } = await import('../PracticeHelpOverlay')

let observed: { cb: IntersectionObserverCallback; root: Element | null }[] = []
beforeEach(() => {
  observed = []
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(cb: IntersectionObserverCallback, opts?: IntersectionObserverInit) {
        observed.push({ cb, root: (opts?.root as Element) ?? null })
      }
      observe() {}
      disconnect() {}
    }
  )
})
afterEach(() => {
  vi.unstubAllGlobals()
})

const see = (isIntersecting: boolean) =>
  act(() => {
    for (const o of observed)
      o.cb([{ isIntersecting } as IntersectionObserverEntry], {} as IntersectionObserver)
  })

describe('PracticeHelpOverlay: the bubble and the card’s scroll', () => {
  it('hides while the abacus’s top is out of the card, and shows again', () => {
    const card = document.createElement('div')
    // At the target: the bubble (the celebration) shows at once
    render(<PracticeHelpOverlay currentValue={7} targetValue={7} tooltipBoundary={card} />)
    expect(screen.getByTestId('bead-bubble')).toBeInTheDocument()
    expect(observed.at(-1)?.root).toBe(card)
    see(false)
    expect(screen.queryByTestId('bead-bubble')).toBeNull()
    see(true)
    expect(screen.getByTestId('bead-bubble')).toBeInTheDocument()
  })

  it('without a card to watch, the bubble shows as before', () => {
    render(<PracticeHelpOverlay currentValue={7} targetValue={7} />)
    expect(screen.getByTestId('bead-bubble')).toBeInTheDocument()
    expect(observed).toHaveLength(0)
  })
})
