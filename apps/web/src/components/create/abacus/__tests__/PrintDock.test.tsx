/**
 * PrintDock — the bottom of the print rail: one readiness line and the Print
 * button, pinned. What the line cannot say in one line is on a layer that opens
 * ABOVE the dock. The rule it exists to keep (owner, 2026-12-20): a notice may
 * change what it says, never where a control is — so the button is in the same
 * place whether there are no reasons, five reasons, or a failed submit.
 */
import { fireEvent, render } from '@testing-library/react'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { NoticeItem } from '@/components/studio/NoticeLayer'
import { PrintDock, type PrintDockProps } from '../PrintDock'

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

const ready: PrintDockProps['readiness'] = { tone: 'ok', text: 'Ready to print' }
const held: PrintDockProps['readiness'] = {
  tone: 'warn',
  text: '2 things before you can print',
}
const submit = (over: Partial<PrintDockProps['submit']> = {}): PrintDockProps['submit'] => ({
  label: 'Print this abacus',
  disabled: false,
  pending: false,
  onClick: vi.fn(),
  ...over,
})
const reasons = {
  heading: 'Before you can print',
  body: (
    <>
      <NoticeItem tone="warn" dataElement="reason-a">
        Your printer hasn’t checked this version of the design yet.
      </NoticeItem>
      <NoticeItem tone="danger" dataElement="reason-b">
        No loaded filament can print 5+5.
      </NoticeItem>
    </>
  ),
}

const line = (c: HTMLElement) => c.querySelector('[data-element="print-readiness"]') as HTMLElement
const button = (c: HTMLElement) =>
  c.querySelector('[data-action="submit-print-job"]') as HTMLButtonElement
const toggle = (c: HTMLElement) =>
  c.querySelector('[data-action="toggle-print-notes"]') as HTMLButtonElement | null
const layer = () => document.querySelector('[data-element="print-notes"]')

describe('PrintDock', () => {
  it('always has the line and the button, whatever there is to say', () => {
    for (const props of [
      { readiness: ready, layer: null, submit: submit() },
      { readiness: held, layer: reasons, submit: submit({ disabled: true }) },
    ]) {
      const { container, unmount } = render(<PrintDock {...props} />)
      expect(container.querySelectorAll('[data-element="print-readiness"]')).toHaveLength(1)
      expect(container.querySelectorAll('[data-action="submit-print-job"]')).toHaveLength(1)
      // the line comes first: it is the button's own caption
      expect(
        Boolean(
          line(container).compareDocumentPosition(button(container)) &
            Node.DOCUMENT_POSITION_FOLLOWING
        )
      ).toBe(true)
      unmount()
    }
  })

  it('keeps the reasons out of the dock: nothing between the line and the button', () => {
    const { container } = render(
      <PrintDock readiness={held} layer={reasons} submit={submit({ disabled: true })} />
    )
    expect(container.textContent).not.toContain('No loaded filament can print')
    expect(container.querySelector('[data-element="reason-a"]')).toBeNull()
  })

  it('"Show" opens the reasons on a layer outside the dock; "Hide" closes it', () => {
    const { container } = render(
      <PrintDock readiness={held} layer={reasons} submit={submit({ disabled: true })} />
    )
    const show = toggle(container)!
    expect(show.textContent).toBe('Show')
    expect(layer()).toBeNull()

    fireEvent.click(show)
    expect(toggle(container)!.textContent).toBe('Hide')
    expect(toggle(container)!.getAttribute('aria-expanded')).toBe('true')
    expect(layer()?.textContent).toContain('Before you can print')
    expect(layer()?.querySelector('[data-element="reason-b"]')?.textContent).toContain(
      'No loaded filament can print 5+5.'
    )
    // outside the dock's own box: it cannot push the button
    expect(container.contains(layer())).toBe(false)

    fireEvent.click(toggle(container)!)
    expect(layer()).toBeNull()
  })

  it('keeps "Show" in one place: at the line’s end, one width for both labels', () => {
    // the words beside it change on their own (a count, a wait). A control that
    // followed the words would slide sideways under the pointer.
    const view = render(
      <PrintDock readiness={held} layer={reasons} submit={submit({ disabled: true })} />
    )
    const placed = () => {
      const show = toggle(view.container)!
      const slot = show.parentElement as HTMLElement
      const words = line(view.container).querySelector(
        '[data-element="status-line-text"]'
      ) as HTMLElement
      return {
        last: line(view.container).lastElementChild === slot,
        // the words take every spare pixel, which is what pins the slot to the end
        wordsGrow: words.style.flex,
        width: show.style.minWidth,
      }
    }
    const short = placed()
    expect(short).toEqual({ last: true, wordsGrow: '1 1 auto', width: '50px' })
    fireEvent.click(toggle(view.container)!)
    expect(placed()).toEqual(short)
    view.rerender(
      <PrintDock
        readiness={{ tone: 'wait', text: 'Waiting for your printer' }}
        layer={reasons}
        submit={submit({ disabled: true })}
      />
    )
    expect(placed()).toEqual(short)
  })

  it('keeps the keyboard in the dock when the last reason is settled from inside the layer', () => {
    const fixable = {
      heading: 'Before you can print',
      body: (
        <NoticeItem
          tone="warn"
          actions={
            <button type="button" data-action="fix-it">
              Enable supports
            </button>
          }
        >
          Printed feet need supports.
        </NoticeItem>
      ),
    }
    const view = render(
      <PrintDock readiness={held} layer={fixable} submit={submit({ disabled: true })} />
    )
    fireEvent.click(toggle(view.container)!)
    const fix = document.querySelector('[data-action="fix-it"]') as HTMLButtonElement
    fix.focus()
    expect(document.activeElement).toBe(fix)
    // pressing it settles the reason: the layer and its "Show" both go
    view.rerender(<PrintDock readiness={ready} layer={null} submit={submit()} />)
    expect(layer()).toBeNull()
    expect(document.activeElement).toBe(
      view.container.querySelector('[data-component="print-dock"]')
    )
  })

  it('offers no "Show" when the line says it all', () => {
    const { container } = render(<PrintDock readiness={ready} layer={null} submit={submit()} />)
    expect(toggle(container)).toBeNull()
  })

  it('never opens the layer on its own, and does not spring back when reasons return', () => {
    const view = render(
      <PrintDock readiness={held} layer={reasons} submit={submit({ disabled: true })} />
    )
    // reasons arriving do not open it
    expect(layer()).toBeNull()
    fireEvent.click(toggle(view.container)!)
    expect(layer()).not.toBeNull()

    // the reasons clear while it is open: it closes with them…
    view.rerender(<PrintDock readiness={ready} layer={null} submit={submit()} />)
    expect(layer()).toBeNull()
    // …and stays closed when they come back, instead of landing under the pointer
    view.rerender(
      <PrintDock readiness={held} layer={reasons} submit={submit({ disabled: true })} />
    )
    expect(layer()).toBeNull()
    expect(toggle(view.container)!.textContent).toBe('Show')
  })

  it('the button prints, and a held button cannot', () => {
    const onClick = vi.fn()
    const live = render(<PrintDock readiness={ready} layer={null} submit={submit({ onClick })} />)
    expect(button(live.container).textContent).toBe('Print this abacus')
    fireEvent.click(button(live.container))
    expect(onClick).toHaveBeenCalledTimes(1)
    live.unmount()

    const heldClick = vi.fn()
    const dead = render(
      <PrintDock
        readiness={held}
        layer={reasons}
        submit={submit({ onClick: heldClick, disabled: true })}
      />
    )
    expect(button(dead.container).disabled).toBe(true)
    fireEvent.click(button(dead.container))
    expect(heldClick).not.toHaveBeenCalled()
  })

  it('carries the readiness tone on the line, loud only when something is wrong', () => {
    const calm = render(<PrintDock readiness={ready} layer={null} submit={submit()} />)
    expect(line(calm.container).getAttribute('data-tone')).toBe('ok')
    expect(
      (line(calm.container).querySelector('[data-element="status-line-text"]') as HTMLElement).style
        .fontWeight
    ).toBe('400')
    calm.unmount()
    const loud = render(
      <PrintDock readiness={held} layer={reasons} submit={submit({ disabled: true })} />
    )
    expect(line(loud.container).getAttribute('data-tone')).toBe('warn')
    expect(
      (line(loud.container).querySelector('[data-element="status-line-text"]') as HTMLElement).style
        .fontWeight
    ).toBe('600')
  })
})
