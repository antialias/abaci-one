/**
 * The note's overlays (A23.5, images 3 and 5): the Why panel and the top line
 * are drawn in a portal, fixed to the note, so the session area's clipping
 * (`overflow: hidden`) cannot cut them.
 */
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { GlitchNote, panelPlacement } from '../GlitchNote'
import { pillFitsInRow } from '../usePillInRow'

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

  it('the top line sits below the student row and its focus strip, not over them', () => {
    const nav = document.createElement('nav')
    nav.setAttribute('data-component', 'practice-sub-nav')
    nav.getBoundingClientRect = () => ({ top: 72, bottom: 210, left: 0, right: 1180 }) as DOMRect
    document.body.appendChild(nav)
    render(<GlitchNote copy="N3" glitchRef="GL-AAAA" saveState="saving" placement="top" />)
    const layer = document.querySelector<HTMLElement>('[data-element="glitch-top-layer"]')
    expect(Number.parseFloat(layer?.style.top ?? '0')).toBeGreaterThanOrEqual(210)
    nav.remove()
  })
})

describe('panelPlacement (image 3)', () => {
  const panel = { width: 318, height: 200 }
  const tablet = { top: 210, bottom: 820, left: 0, right: 1180 }
  const line = (top: number, left = 400, width = 300) => ({ top, bottom: top + 34, left, width })

  it('goes below the note when it fits, caret on the note', () => {
    const p = panelPlacement(line(400), panel, tablet)
    expect(p).toMatchObject({ side: 'below', top: 444 })
    expect(p.left + p.caretX).toBe(550)
  })

  it('goes above only when below has no room', () => {
    const p = panelPlacement(line(700), panel, tablet)
    expect(p.side).toBe('above')
    expect(p.top).toBe(490)
  })

  it('never covers the student row above it', () => {
    const p = panelPlacement(line(330), { width: 318, height: 600 }, tablet)
    expect(p.side).toBe('below')
    expect(p.top).toBeGreaterThanOrEqual(210)
  })

  it('keeps clear of floating chrome (the abacus)', () => {
    const phone = { top: 202, bottom: 844, left: 0, right: 390 }
    const abacus = { top: 768, bottom: 828, left: 314, right: 374 }
    const free = panelPlacement(line(586, 24, 178), { width: 318, height: 174 }, phone)
    expect(free.side).toBe('below')
    const p = panelPlacement(line(586, 24, 178), { width: 318, height: 174 }, phone, [abacus])
    expect(p.side).toBe('above')
    expect(p.top + 174).toBeLessThanOrEqual(586)
  })

  it('never leaves the screen: clamped on a phone', () => {
    const phone = { top: 202, bottom: 844, left: 0, right: 390 }
    const p = panelPlacement(line(300, 0, 120), { width: 374, height: 260 }, phone)
    expect(p.left).toBeGreaterThanOrEqual(8)
    expect(p.left + 374).toBeLessThanOrEqual(382)
    expect(p.left + p.caretX).toBe(60)
    const tall = panelPlacement(line(400), { width: 318, height: 900 }, phone)
    expect(tall.top).toBeGreaterThanOrEqual(210)
  })
})

describe('pillFitsInRow (image 4)', () => {
  it('stays in the row while the dots keep their room, and comes back only with room to spare', () => {
    expect(pillFitsInRow(0, 257, 12, true)).toBe(true)
    expect(pillFitsInRow(-1, 257, 12, true)).toBe(false)
    expect(pillFitsInRow(260, 257, 12, false)).toBe(false)
    expect(pillFitsInRow(269, 257, 12, false)).toBe(true)
  })
})
