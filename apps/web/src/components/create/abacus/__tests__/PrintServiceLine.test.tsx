/**
 * The print section's "can't set up yet" states are ONE line in one place
 * (owner's rule, 2026-12-20: a notice may change what it says, never where a
 * control is). The printer swaps loading → unavailable → nothing loaded on its
 * own; each used to be a block of its own height with its buttons under text of
 * varying length. Pinned here: one fixed-height line in every state, nothing
 * new between the controls around it, the long words and the Settings link on a
 * layer behind Details at the line's end, and Try again on its inner side so
 * its coming and going never slides Details.
 */
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { STATUS_LINE_HEIGHT } from '@/components/studio/StatusLine'
import { PrintServiceLine, type PrintServiceLineState } from '../PrintServiceLine'
import { UNAVAILABLE_COPY } from '../printer-status'

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === 'undefined') {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as any
  }
})

const STATES: [PrintServiceLineState, string][] = [
  [{ kind: 'loading' }, 'print-service-loading'],
  [{ kind: 'unavailable', reason: 'unreachable' }, 'print-service-unavailable'],
  [{ kind: 'unavailable', reason: 'unauthorized' }, 'print-service-unavailable'],
  [{ kind: 'unavailable', reason: 'no-printer' }, 'print-service-unavailable'],
  [{ kind: 'unavailable', reason: 'refused', detail: 'too tall' }, 'print-service-unavailable'],
  [{ kind: 'unavailable', reason: 'error' }, 'print-service-unavailable'],
  [{ kind: 'roster-empty', degrade: 'external-unprintable' }, 'print-roster-empty'],
  [{ kind: 'roster-empty', degrade: 'roster-unavailable' }, 'print-roster-empty'],
  [{ kind: 'roster-empty', degrade: 'ams-empty' }, 'print-roster-empty'],
  [{ kind: 'roster-empty', degrade: 'no-ams-empty' }, 'print-roster-empty'],
]

function Section({
  state,
  fetching = false,
}: {
  state: PrintServiceLineState
  fetching?: boolean
}) {
  return (
    <div data-element="section">
      <div data-element="above">heading</div>
      <PrintServiceLine state={state} fetching={fetching} onRetry={() => {}} />
      <button type="button" data-action="below">
        a control below
      </button>
    </div>
  )
}

const line = () => document.querySelector('[data-component="studio-status-line"]') as HTMLElement
const section = () => document.querySelector('[data-element="section"]') as HTMLElement

describe('PrintServiceLine', () => {
  it('is one line of the same height in every state, with nothing new between the controls', () => {
    const { rerender } = render(<Section state={STATES[0][0]} />)
    const below = section().querySelector('[data-action="below"]')
    for (const [state, element] of STATES) {
      rerender(<Section state={state} />)
      expect(line().getAttribute('data-element')).toBe(element)
      expect(line().style.height).toBe(`${STATUS_LINE_HEIGHT}px`)
      // heading, the line, the control — and the control is the same one
      expect(section().children).toHaveLength(3)
      expect(section().children[1]).toBe(line())
      expect(section().querySelector('[data-action="below"]')).toBe(below)
    }
  })

  it('says the existing words on the line', () => {
    const { rerender } = render(<Section state={{ kind: 'loading' }} />)
    expect(line().textContent).toBe('Reading your printer’s loaded filaments…')
    expect(line().getAttribute('data-tone')).toBe('busy')
    rerender(<Section state={{ kind: 'unavailable', reason: 'refused', detail: 'x' }} />)
    expect(line().textContent).toContain('Print service refused to plan this design')
    expect(line().getAttribute('data-tone')).toBe('danger')
    expect(line().querySelector('[data-element="status-line-text"]')?.getAttribute('title')).toBe(
      UNAVAILABLE_COPY.refused
    )
    rerender(<Section state={{ kind: 'roster-empty', degrade: 'external-unprintable' }} />)
    expect(line().textContent).toContain('Loaded filament not recognized')
    expect(line().getAttribute('data-degrade')).toBe('external-unprintable')
    rerender(<Section state={{ kind: 'roster-empty', degrade: 'ams-empty' }} />)
    expect(line().textContent).toContain('No loaded filament to print with')
    expect(line().getAttribute('data-tone')).toBe('warn')
  })

  it('keeps the long words, the refusal and the Settings link on a layer behind Details', () => {
    render(<Section state={{ kind: 'unavailable', reason: 'refused', detail: 'too tall' }} />)
    expect(document.querySelector('[data-element="print-plan-refusal-detail"]')).toBeNull()
    fireEvent.click(screen.getByText('Details'))
    const layer = document.querySelector('[data-element="print-service-details"]') as HTMLElement
    expect(section().contains(layer)).toBe(false)
    expect(layer.textContent).toContain(UNAVAILABLE_COPY.refused)
    expect(layer.querySelector('[data-element="print-plan-refusal-detail"]')?.textContent).toBe(
      '“too tall”'
    )
    // a refusal is an answer: nothing to retry, nothing to fix in Settings
    expect(document.querySelector('[data-action="retry-print-service"]')).toBeNull()
    expect(document.querySelector('[data-action="manage-print-connections"]')).toBeNull()
  })

  it('puts the Settings link in the layer, never on the line', () => {
    for (const reason of ['unauthorized', 'error'] as const) {
      const { unmount } = render(<Section state={{ kind: 'unavailable', reason }} />)
      expect(line().querySelector('[data-action="manage-print-connections"]')).toBeNull()
      fireEvent.click(screen.getByText('Details'))
      const layer = document.querySelector('[data-element="print-service-details"]')
      expect(layer?.querySelector('[data-action="manage-print-connections"]')).not.toBeNull()
      unmount()
    }
  })

  it('offers Try again for the reasons a retry can fix', () => {
    const offered = (state: PrintServiceLineState) => {
      const { unmount } = render(<Section state={state} />)
      const has = line().querySelector('[data-action="retry-print-service"]') !== null
      unmount()
      return has
    }
    expect(offered({ kind: 'loading' })).toBe(false)
    expect(offered({ kind: 'unavailable', reason: 'unreachable' })).toBe(true)
    expect(offered({ kind: 'unavailable', reason: 'error' })).toBe(true)
    expect(offered({ kind: 'unavailable', reason: 'unauthorized' })).toBe(false)
    expect(offered({ kind: 'unavailable', reason: 'no-printer' })).toBe(false)
    expect(offered({ kind: 'unavailable', reason: 'refused' })).toBe(false)
    expect(offered({ kind: 'roster-empty', degrade: 'ams-empty' })).toBe(true)
  })

  it('keeps Details last on the line, so Try again coming or going cannot slide it', () => {
    // the printer swaps these reasons by itself: unreachable (Try again) can
    // become unauthorized (no Try again) on one recheck
    for (const [state] of STATES) {
      if (state.kind === 'loading') continue
      const { unmount } = render(<Section state={state} />)
      const buttons = [...line().querySelectorAll('button')]
      expect(buttons.at(-1)?.getAttribute('data-action')).toBe('print-service-details')
      unmount()
    }
  })

  it('reads Checking… while the roster is re-read, at one width', () => {
    const onRetry = vi.fn()
    const { rerender } = render(
      <PrintServiceLine state={{ kind: 'roster-empty', degrade: 'ams-empty' }} onRetry={onRetry} />
    )
    const retry = () =>
      document.querySelector('[data-action="retry-print-service"]') as HTMLButtonElement
    fireEvent.click(retry())
    expect(onRetry).toHaveBeenCalledTimes(1)
    const width = retry().style.minWidth
    expect(width).not.toBe('')
    rerender(
      <PrintServiceLine
        state={{ kind: 'roster-empty', degrade: 'ams-empty' }}
        fetching
        onRetry={onRetry}
      />
    )
    expect(retry().textContent).toBe('Checking…')
    expect(retry().disabled).toBe(true)
    expect(retry().style.minWidth).toBe(width)
  })

  it('points the empty roster’s hint at the file the Files section offers', () => {
    const { unmount } = render(
      <PrintServiceLine state={{ kind: 'roster-empty', degrade: 'ams-empty' }} onRetry={() => {}} />
    )
    fireEvent.click(screen.getByText('Details'))
    expect(document.querySelector('[data-element="print-service-details"]')?.textContent).toMatch(
      /Use ⬇ 3MF above to slice it yourself/
    )
    unmount()
    render(
      <PrintServiceLine
        state={{ kind: 'roster-empty', degrade: 'ams-empty' }}
        kit
        onRetry={() => {}}
      />
    )
    fireEvent.click(screen.getByText('Details'))
    expect(document.querySelector('[data-element="print-service-details"]')?.textContent).toMatch(
      /Use ⬇ Module print kit \(\.zip\) above/
    )
  })
})
