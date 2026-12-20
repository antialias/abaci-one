/**
 * HeldSlot — a slot that is always as tall as its tallest state, because every
 * state is mounted in the same grid cell. jsdom lays nothing out, so what is
 * pinned is the mechanism: all states present in one cell, only the active one
 * visible and heard, and a switch that mounts and unmounts nothing.
 */
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { HeldLabel, HeldSlot } from '../HeldSlot'

const STATES = {
  asking: 'Asking your printer…',
  ready: 'A much longer sentence that wraps onto two lines in a narrow rail.',
  unsupported: 'Not offered by this printer',
}

function wrappers(c: HTMLElement): HTMLElement[] {
  const slot = c.querySelector('[data-component="studio-held-slot"]') as HTMLElement
  return [...slot.children] as HTMLElement[]
}

describe('HeldSlot', () => {
  it('mounts every state in the same grid cell', () => {
    const { container } = render(<HeldSlot active="asking" states={STATES} dataElement="note" />)
    const slot = container.querySelector('[data-element="note"]') as HTMLElement
    expect(slot.style.display).toBe('grid')
    const all = wrappers(container)
    expect(all.map((w) => w.getAttribute('data-state'))).toEqual(['asking', 'ready', 'unsupported'])
    for (const w of all) expect(w.style.gridArea).toMatch(/^1 \/ 1/)
  })

  it('shows only the active state, and only it is in the accessibility tree', () => {
    const { container } = render(<HeldSlot active="ready" states={STATES} />)
    for (const w of wrappers(container)) {
      const active = w.getAttribute('data-state') === 'ready'
      expect(w.style.visibility).toBe(active ? 'visible' : 'hidden')
      expect(w.getAttribute('aria-hidden')).toBe(active ? null : 'true')
      expect(w.hasAttribute('data-active')).toBe(active)
    }
  })

  it('switching the active state mounts and unmounts nothing', () => {
    const { container, rerender } = render(<HeldSlot active="asking" states={STATES} />)
    const before = wrappers(container)
    rerender(<HeldSlot active="unsupported" states={STATES} />)
    const after = wrappers(container)
    expect(after).toHaveLength(before.length)
    after.forEach((w, i) => expect(w).toBe(before[i]))
    expect(container.querySelector('[data-active]')?.getAttribute('data-state')).toBe('unsupported')
    expect(
      container.querySelector('[data-component="studio-held-slot"]')?.getAttribute('data-state')
    ).toBe('unsupported')
  })
})

describe('HeldLabel', () => {
  it('keeps every wording in one cell inside the button, showing one', () => {
    const labels = { off: 'Split at the feet', on: 'Print in one job' }
    const { container, rerender } = render(
      <button type="button">
        <HeldLabel active="off" labels={labels} />
      </button>
    )
    const cells = () =>
      [
        ...(container.querySelector('[data-component="studio-held-label"]') as HTMLElement)
          .children,
      ].map((el) => el as HTMLElement)
    expect(cells().map((c) => c.tagName)).toEqual(['SPAN', 'SPAN'])
    expect(cells().map((c) => c.style.gridArea)).toEqual(['1 / 1', '1 / 1'])
    expect(cells().map((c) => c.style.visibility)).toEqual(['visible', 'hidden'])
    expect(cells().map((c) => c.getAttribute('aria-hidden'))).toEqual([null, 'true'])
    const before = cells()
    rerender(
      <button type="button">
        <HeldLabel active="on" labels={labels} />
      </button>
    )
    // the same two spans: nothing mounted, only which one shows
    expect(cells()).toEqual(before)
    expect(cells().map((c) => c.style.visibility)).toEqual(['hidden', 'visible'])
  })
})
