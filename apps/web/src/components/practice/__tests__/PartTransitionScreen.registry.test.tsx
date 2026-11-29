/**
 * Practice-kinds K5b: the transition screen names a part through the registry
 * (`partPresentationLabelOf('full')`, plan §8 A13), and its message pools are
 * keyed by the (from, to) presentation ids with the generic headline for a
 * presentation no pool names. Arithmetic's screens are as before.
 */
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { PartTransitionScreen, partTransitionViewOf } from '../PartTransitionScreen'
import { getTransitionType, selectTransitionMessage } from '../partTransitionMessages'

vi.mock('@/contexts/ThemeContext', () => ({ useTheme: () => ({ resolvedTheme: 'light' }) }))
vi.mock('../hooks/usePartTransitionAudio', () => ({ usePartTransitionAudio: () => {} }))

const TYPES = ['abacus', 'visualization', 'linear'] as const

/**
 * The pre-K5b `getTransitionType`, verbatim in behaviour, but for linear →
 * linear (linear's half-and-half), which K6a-1 gives its own pool (A28.7)
 */
function legacyTransitionType(previous: string | null, next: string): string {
  if (previous === null) {
    if (next === 'abacus') return 'start-to-abacus'
    if (next === 'visualization') return 'start-to-visualization'
    if (next === 'linear') return 'start-to-linear'
  }
  if (previous === 'abacus' && next === 'visualization') return 'abacus-to-visualization'
  if (previous === 'visualization' && next === 'linear') return 'visualization-to-linear'
  if (previous === 'abacus' && next === 'linear') return 'abacus-to-linear'
  if (previous === 'linear' && next === 'linear') return 'linear-to-linear'
  return 'visualization-to-linear'
}

describe('partTransitionViewOf through the registry', () => {
  it('names arithmetic as before: full label and emoji, and its presentation', () => {
    expect(partTransitionViewOf({ type: 'visualization' })).toEqual({
      kind: 'arithmetic',
      label: 'Visualize',
      emoji: '🧠',
      presentation: 'visualization',
    })
    expect(partTransitionViewOf({ type: 'linear' })).toEqual({
      kind: 'arithmetic',
      label: 'Linear',
      emoji: '📝',
      presentation: 'linear',
    })
  })

  it('an arithmetic presentation no registry knows: its id, ⭐, no presentation', () => {
    expect(partTransitionViewOf({ type: 'flash' })).toEqual({
      kind: 'arithmetic',
      label: 'flash',
      emoji: '⭐',
    })
  })

  it('a kind this image does not know, or a part with no presentation: "Next part"', () => {
    expect(partTransitionViewOf({ kind: 'read-abacus', presentation: 'read_beads' })).toEqual({
      kind: 'read-abacus',
      label: 'Next part',
      emoji: '⭐',
    })
    expect(partTransitionViewOf({})).toEqual({
      kind: 'arithmetic',
      label: 'Next part',
      emoji: '⭐',
    })
  })
})

describe('message pools keyed by (from, to) presentation', () => {
  it('every arithmetic pair picks the pool it picked before K5b', () => {
    for (const previous of [null, ...TYPES]) {
      for (const next of TYPES) {
        expect(getTransitionType(previous, next)).toBe(legacyTransitionType(previous, next))
      }
    }
  })

  it('a presentation no pool names gets the generic headline', () => {
    expect(getTransitionType('abacus', 'flash')).toBeNull()
    expect(selectTransitionMessage('abacus', 'flash', 2, 'Flash')).toEqual({
      headline: 'Next Up!',
      subtitle: 'Flash',
    })
  })

  it('an unregistered presentation shows the plain headline and its id with ⭐', () => {
    const { container } = render(
      <PartTransitionScreen
        isVisible
        previous={partTransitionViewOf({ type: 'abacus' })}
        next={partTransitionViewOf({ type: 'flash' })}
        abacusNotice={null}
        countdownStartTime={Date.now()}
        student={{ name: 'Kid', emoji: '🦊', color: 'blue' }}
        onComplete={() => {}}
        messageSeed={1}
      />
    )
    const root = container.querySelector('[data-component="part-transition-screen"]')
    expect(root).toHaveAttribute('data-previous-part', 'abacus')
    expect(root).toHaveAttribute('data-next-part', 'arithmetic')
    expect(screen.getByText('Next Up!')).toBeInTheDocument()
    expect(screen.getAllByText('flash').length).toBeGreaterThan(0)
    expect(screen.getAllByText('⭐').length).toBeGreaterThan(0)
  })
})
