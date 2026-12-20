/**
 * The three homes a notice may have (owner's rule, 2026-12-20: a notice may
 * change what it says, never where a control is):
 *
 *   1. StatusLine  — one line that is always there
 *   2. a fixed slot on the control it is about (StudioSelect's `aside`)
 *   3. NoticeLayer — a layer above the rail
 *
 * and the two pinned regions a rail fills through RailSlots. What is pinned
 * here is the property each home exists for: it takes the same room whatever it
 * says, or it takes no room at all.
 */
import { fireEvent, render } from '@testing-library/react'
import { useState } from 'react'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { NoticeItem, NoticeLayer } from '../NoticeLayer'
import { RailDock, RailHead, RailSlotsProvider, useRailSlotTargets } from '../RailSlots'
import { STATUS_LINE_HEIGHT, StatusLine, type StatusTone } from '../StatusLine'
import { StudioSelect } from '../StudioSelect'

// jsdom lacks ResizeObserver, which the layer needs.
beforeAll(() => {
  if (typeof globalThis.ResizeObserver === 'undefined') {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
      // biome-ignore lint/suspicious/noExplicitAny: jsdom polyfill
    } as any
  }
})

describe('StatusLine — one line that is always there', () => {
  const TONES: StatusTone[] = ['quiet', 'busy', 'wait', 'ok', 'warn', 'danger']
  const root = (c: HTMLElement) =>
    c.querySelector('[data-component="studio-status-line"]') as HTMLElement
  const words = (c: HTMLElement) =>
    c.querySelector('[data-element="status-line-text"]') as HTMLElement

  it('is the same height in every tone, with or without an action', () => {
    for (const tone of TONES) {
      for (const action of [
        undefined,
        <button key="a" type="button">
          Try again
        </button>,
      ]) {
        const { container, unmount } = render(
          <StatusLine tone={tone} action={action}>
            Printer answering
          </StatusLine>
        )
        expect(root(container).style.height).toBe(`${STATUS_LINE_HEIGHT}px`)
        expect(root(container).getAttribute('data-tone')).toBe(tone)
        unmount()
      }
    }
  })

  it('cuts long words with an ellipsis instead of wrapping to a second line', () => {
    const long = 'Printer isn’t answering · showing filaments from 8:54 AM '.repeat(4)
    const { container } = render(
      <StatusLine tone="warn" title="the whole sentence">
        {long}
      </StatusLine>
    )
    const text = words(container)
    expect(text.style.whiteSpace).toBe('nowrap')
    expect(text.style.overflow).toBe('hidden')
    expect(text.style.textOverflow).toBe('ellipsis')
    // what the ellipsis took is one hover away
    expect(text.getAttribute('title')).toBe('the whole sentence')
    // with no fuller sentence given, the words themselves: cut short by a narrow
    // rail they are still one hover away
    const plain = render(<StatusLine tone="wait">Waiting for your printer</StatusLine>)
    expect(
      plain.container.querySelector('[data-element="status-line-text"]')?.getAttribute('title')
    ).toBe('Waiting for your printer')
  })

  it('has a mark in every tone, so the words start in the same place', () => {
    for (const tone of TONES) {
      const { container, unmount } = render(<StatusLine tone={tone}>x</StatusLine>)
      const mark = root(container).firstElementChild as HTMLElement
      expect(mark.tagName.toLowerCase()).toBe('svg')
      expect(mark.style.width).toBe('14px')
      unmount()
    }
  })

  it('announces politely: it changes on its own and must not interrupt', () => {
    const { container } = render(<StatusLine tone="warn">x</StatusLine>)
    expect(root(container).getAttribute('role')).toBe('status')
  })

  it('names itself for whoever needs to find it', () => {
    const { container } = render(
      <StatusLine tone="ok" dataElement="printer-status" dataAttrs={{ 'data-held': 'no' }}>
        x
      </StatusLine>
    )
    expect(root(container).getAttribute('data-element')).toBe('printer-status')
    expect(root(container).getAttribute('data-held')).toBe('no')
  })
})

describe('StudioSelect — a fixed slot on the control', () => {
  it('reserves the label’s line and keeps it one line, whatever rides on it', () => {
    // jsdom lays nothing out, so this checks the reservation, not a measured
    // height; the measured one is the studio's browser look
    const bare = render(
      <StudioSelect label="printer profile" value="a" options={['a', 'b']} onChange={() => {}} />
    )
    const bareRow = bare.getByText('printer profile').parentElement as HTMLElement
    const height = bareRow.style.minHeight
    expect(height).not.toBe('')
    bare.unmount()

    const withAside = render(
      <StudioSelect
        label="printer profile"
        value="a"
        options={['a', 'b']}
        onChange={() => {}}
        aside={
          <button type="button" data-action="why">
            Won’t print — why?
          </button>
        }
      />
    )
    const row = withAside.getByText('printer profile').parentElement as HTMLElement
    expect(row.style.minHeight).toBe(height)
    expect(row.style.flexWrap).toBe('nowrap')
    expect(withAside.getByText('printer profile').style.whiteSpace).toBe('nowrap')
    // on the label's own line, not a line of its own under the menu
    expect(row.querySelector('[data-action="why"]')).not.toBeNull()
    // and the label still names the menu
    expect(withAside.getByLabelText('printer profile').tagName.toLowerCase()).toBe('select')
  })
})

describe('NoticeLayer — above the rail, taking no room in it', () => {
  function Harness({ items = 2 }: { items?: number }) {
    const [open, setOpen] = useState(false)
    return (
      <div data-element="rail">
        <NoticeLayer
          open={open}
          onOpenChange={setOpen}
          heading="Before you can print"
          dataElement="reasons"
          trigger={
            <button type="button" data-action="show">
              Show
            </button>
          }
        >
          {Array.from({ length: items }, (_, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a fixed test list
            <NoticeItem key={i} tone={i === 0 ? 'warn' : 'danger'} title={`Reason ${i + 1}`}>
              words
            </NoticeItem>
          ))}
        </NoticeLayer>
        <button type="button" data-action="below">
          a control below
        </button>
      </div>
    )
  }
  const layer = () => document.querySelector('[data-element="reasons"]')

  it('is closed until asked for', () => {
    render(<Harness />)
    expect(layer()).toBeNull()
  })

  it('opens outside the rail’s own box, however much it has to say', () => {
    for (const items of [1, 6]) {
      const { container, unmount } = render(<Harness items={items} />)
      const rail = container.querySelector('[data-element="rail"]') as HTMLElement
      const before = rail.innerHTML.length
      fireEvent.click(container.querySelector('[data-action="show"]') as HTMLElement)
      expect(layer()?.querySelectorAll('[data-element="studio-notice-item"]')).toHaveLength(items)
      expect(rail.contains(layer())).toBe(false)
      // the rail's children are the same two buttons — nothing was put between them
      expect(rail.children).toHaveLength(2)
      expect(Math.abs(rail.innerHTML.length - before)).toBeLessThan(200)
      unmount()
    }
  })

  it('carries a heading and each item’s tone', () => {
    const { container } = render(<Harness />)
    fireEvent.click(container.querySelector('[data-action="show"]') as HTMLElement)
    expect(layer()?.querySelector('[data-element="notice-layer-heading"]')?.textContent).toBe(
      'Before you can print'
    )
    const tones = [...(layer()?.querySelectorAll('[data-element="studio-notice-item"]') ?? [])].map(
      (el) => el.getAttribute('data-tone')
    )
    expect(tones).toEqual(['warn', 'danger'])
  })

  it('closes on Escape — and only itself, not a drawer listening behind it', () => {
    // on a phone the rail is in a drawer that closes on Escape from the window
    const behind = vi.fn()
    window.addEventListener('keydown', behind)
    try {
      const { container } = render(<Harness />)
      fireEvent.click(container.querySelector('[data-action="show"]') as HTMLElement)
      expect(layer()).not.toBeNull()
      fireEvent.keyDown(layer() as Element, { key: 'Escape' })
      expect(layer()).toBeNull()
      expect(behind).not.toHaveBeenCalled()
      // with no layer open, Escape reaches whatever is behind as it always did
      fireEvent.keyDown(document.body, { key: 'Escape' })
      expect(behind).toHaveBeenCalledTimes(1)
    } finally {
      window.removeEventListener('keydown', behind)
    }
  })
})

describe('RailSlots — the rail’s pinned head and dock', () => {
  function Shell({ children }: { children: React.ReactNode }) {
    const { targets, setHead, setDock } = useRailSlotTargets()
    return (
      <RailSlotsProvider targets={targets}>
        <div data-element="head" ref={setHead} />
        <div data-element="body">{children}</div>
        <div data-element="dock" ref={setDock} />
      </RailSlotsProvider>
    )
  }
  const content = (
    <>
      <RailHead>
        <span data-element="title">3D print</span>
      </RailHead>
      <span data-element="control">a control</span>
      <RailDock>
        <button type="button" data-action="print">
          Print
        </button>
      </RailDock>
    </>
  )

  it('puts the head and dock content in the shell’s regions, out of the scrolling body', () => {
    const { container } = render(<Shell>{content}</Shell>)
    const head = container.querySelector('[data-element="head"]') as HTMLElement
    const body = container.querySelector('[data-element="body"]') as HTMLElement
    const dock = container.querySelector('[data-element="dock"]') as HTMLElement
    expect(head.querySelector('[data-element="title"]')).not.toBeNull()
    expect(dock.querySelector('[data-action="print"]')).not.toBeNull()
    expect(body.querySelector('[data-element="control"]')).not.toBeNull()
    expect(body.querySelector('[data-element="title"]')).toBeNull()
    expect(body.querySelector('[data-action="print"]')).toBeNull()
  })

  it('with no shell above, renders in place — a test or a story finds it', () => {
    const { container } = render(<div data-element="bare">{content}</div>)
    const bare = container.querySelector('[data-element="bare"]') as HTMLElement
    expect(bare.querySelector('[data-element="title"]')).not.toBeNull()
    expect(bare.querySelector('[data-action="print"]')).not.toBeNull()
  })

  it('leaves a region empty when the rail has nothing for it', () => {
    // the shell collapses an empty region (`:empty`), so a rail with no primary
    // action gets its whole height for controls
    const { container } = render(
      <Shell>
        <span data-element="control">a control</span>
      </Shell>
    )
    expect(
      (container.querySelector('[data-element="dock"]') as HTMLElement).childNodes
    ).toHaveLength(0)
  })
})
