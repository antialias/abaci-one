/**
 * The note's overlays (A23.5, images 3 and 5): the Why panel and the top line
 * are drawn in a portal, fixed to the note, so the session area's clipping
 * (`overflow: hidden`) cannot cut them.
 */
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { GlitchNote } from '../GlitchNote'

vi.mock('@/contexts/ThemeContext', () => ({
  useTheme: () => ({ resolvedTheme: 'light', theme: 'light', setTheme: vi.fn() }),
}))

function clipped() {
  const { container } = render(
    <div data-testid="clip" style={{ overflow: 'hidden', height: 40 }}>
      <GlitchNote copy="N1" glitchRef="GL-7K2Q" saveState="saved" />
    </div>
  )
  return container.querySelector('[data-testid="clip"]') as HTMLElement
}

describe('GlitchNote overlays', () => {
  it('the Why panel opens outside the clipping box, below the line, caret up', () => {
    const clip = clipped()
    fireEvent.click(screen.getByRole('button', { name: 'Why?' }))
    const panel = screen.getByRole('dialog', { name: 'What happened' })
    expect(clip.contains(panel)).toBe(false)
    expect(panel.closest('[data-element="glitch-why-layer"]')).toHaveStyle({ position: 'fixed' })
    expect(panel).toHaveAttribute('data-caret', 'up')
    expect(screen.getByRole('button', { name: 'Why?' })).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Why?' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('opens above the line when the screen has no room below', () => {
    const spy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      top: 700,
      bottom: 740,
      left: 100,
      right: 500,
      width: 400,
      height: 40,
      x: 100,
      y: 700,
      toJSON: () => ({}),
    } as DOMRect)
    const offset = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(150)
    clipped()
    fireEvent.click(screen.getByRole('button', { name: 'Why?' }))
    expect(screen.getByRole('dialog', { name: 'What happened' })).toHaveAttribute(
      'data-caret',
      'down'
    )
    spy.mockRestore()
    offset.mockRestore()
  })

  it('the top line is drawn fixed, outside the session area', () => {
    const { container } = render(
      <div style={{ overflow: 'hidden' }}>
        <GlitchNote copy="N3" glitchRef="GL-AAAA" saveState="saving" placement="top" />
      </div>
    )
    const note = document.querySelector('[data-component="glitch-note"][data-placement="top"]')
    expect(note).not.toBeNull()
    expect(container.contains(note)).toBe(false)
    expect(note?.closest('[data-element="glitch-top-layer"]')).toHaveStyle({ position: 'fixed' })
    expect(screen.getByText('Caught up: this screen was a step behind.')).toBeInTheDocument()
  })
})
