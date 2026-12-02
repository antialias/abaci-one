/**
 * The picture with its beads unseen (A38.1), on the real drawing: the rule
 * that hides them names the drawing's own class for a bead, so the drawing
 * must still give its beads that class and its rods theirs. The browser test
 * (`e2e/read-abacus-part.spec.ts`) holds that the rule then hides them.
 *
 * @vitest-environment jsdom
 */
import { AbacusDisplayProvider } from '@soroban/abacus-react'
import { render } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { ReadAbacusPicture } from '../browser/Picture'

// The real drawing, not the stand-in the test setup gives every other test
vi.unmock('@soroban/abacus-react')

const draw = (props: Omit<ComponentProps<typeof ReadAbacusPicture>, 'maxHeight'>) =>
  render(
    <AbacusDisplayProvider>
      <ReadAbacusPicture maxHeight="200px" {...props} />
    </AbacusDisplayProvider>
  )

const picture = (c: HTMLElement) => c.querySelector('[data-element="read-abacus-picture"]')
const rodFills = (c: HTMLElement) =>
  [...c.querySelectorAll('.column-post')].map((rod) => rod.getAttribute('fill'))

describe('ReadAbacusPicture', () => {
  it('draws the same abacus with beads shown and hidden: every rod and every bead', () => {
    const shown = draw({ value: 1247, columns: 4 })
    const hidden = draw({ value: 1247, columns: 4, beads: 'hidden' })
    expect(picture(shown.container)?.getAttribute('data-beads')).toBe('shown')
    expect(picture(hidden.container)?.getAttribute('data-beads')).toBe('hidden')
    for (const { container } of [shown, hidden]) {
      expect(container.querySelectorAll('.column-post')).toHaveLength(4)
      // One heaven bead and four earth beads a rod
      expect(container.querySelectorAll('.abacus-bead')).toHaveLength(20)
    }
    // Nothing outside a bead says the number (the drawing's own stylesheet aside)
    const outsideBeads = hidden.container.cloneNode(true) as HTMLElement
    for (const el of outsideBeads.querySelectorAll('.abacus-bead, style')) el.remove()
    expect(outsideBeads.textContent).toBe('')
    expect(outsideBeads.innerHTML).not.toContain('1247')
  })

  it('on a dark card draws light rods, beads or no beads', () => {
    const light = draw({ value: 5, columns: 1 })
    expect(rodFills(light.container)).toEqual(['rgb(0, 0, 0, 0.1)'])
    for (const beads of ['shown', 'hidden'] as const) {
      const dark = draw({ value: 5, columns: 1, beads, onDark: true })
      expect(rodFills(dark.container)).toEqual(['rgba(255, 255, 255, 0.3)'])
    }
  })
})
