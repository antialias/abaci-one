/**
 * The print section's recommendation cards hold their place (owner's rule,
 * 2026-12-20: a notice may change what it says, never where a control is).
 *
 * Each card is drawn before the printer answers and stays through every answer;
 * only which sentence its note shows changes, and the note is a HeldSlot that
 * holds every sentence it can say. Pinned here: the card is present in every
 * state, a state change mounts nothing new between the controls, and the button
 * waits for the printer's yes.
 */
import { fireEvent, render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { FilamentSpool } from '../abacus-catalog'
import {
  FeetOnlyRow,
  SlowFirstLayerCard,
  type SlowFirstLayerState,
  slowFirstLayerState,
  TwoStageCard,
  type TwoStageCardState,
  twoStageCardState,
} from '../PrintSetupChoices'

/** every element under `root`, in document order — what "nothing mounted" compares */
const elements = (root: Element) => [...root.querySelectorAll('*')]
const visibleNote = (root: Element) =>
  root.querySelector('[data-component="studio-held-slot"] > [data-active]')?.textContent

describe('SlowFirstLayerCard', () => {
  const STATES: SlowFirstLayerState[] = ['asking', 'ready', 'unsupported']

  it('reads its state from the capabilities read', () => {
    expect(slowFirstLayerState({ read: false, failed: false, supported: false })).toBe('asking')
    expect(slowFirstLayerState({ read: true, failed: false, supported: true })).toBe('ready')
    expect(slowFirstLayerState({ read: true, failed: false, supported: false })).toBe('unsupported')
    expect(slowFirstLayerState({ read: false, failed: true, supported: false })).toBe('unsupported')
  })

  it('is drawn in every state, and a change of state mounts nothing new', () => {
    const { container, rerender } = render(
      <SlowFirstLayerCard state="asking" active={false} styleReady onToggle={() => {}} />
    )
    const card = container.querySelector('[data-element="slow-first-layer-choice"]') as Element
    const before = elements(card)
    for (const state of STATES) {
      rerender(<SlowFirstLayerCard state={state} active={false} styleReady onToggle={() => {}} />)
      expect(container.querySelector('[data-element="slow-first-layer-choice"]')).toBe(card)
      expect(card.getAttribute('data-state')).toBe(state)
      const after = elements(card)
      expect(after).toHaveLength(before.length)
      after.forEach((el, i) => expect(el).toBe(before[i]))
    }
  })

  it('says what it is waiting for, and offers the button only when the printer said yes', () => {
    const onToggle = vi.fn()
    const words: Record<SlowFirstLayerState, RegExp> = {
      asking: /^Asking your printer…$/,
      ready: /mm\/s².*Try this before adding a brim\./,
      unsupported: /^Not offered by this printer$/,
    }
    for (const state of STATES) {
      const { container, unmount } = render(
        <SlowFirstLayerCard state={state} active={false} styleReady onToggle={onToggle} />
      )
      expect(visibleNote(container)).toMatch(words[state])
      const btn = container.querySelector(
        '[data-action="toggle-slow-first-layer"]'
      ) as HTMLButtonElement
      expect(btn.disabled).toBe(state !== 'ready')
      unmount()
    }
    // supported but no ticket style to write into yet: still waits
    const { container } = render(
      <SlowFirstLayerCard state="ready" active={false} styleReady={false} onToggle={onToggle} />
    )
    expect(
      (container.querySelector('[data-action="toggle-slow-first-layer"]') as HTMLButtonElement)
        .disabled
    ).toBe(true)
  })

  it('keeps data-active for the on state', () => {
    const { container } = render(
      <SlowFirstLayerCard state="ready" active styleReady onToggle={() => {}} />
    )
    const card = container.querySelector('[data-element="slow-first-layer-choice"]')
    expect(card?.hasAttribute('data-active')).toBe(true)
    expect(card?.textContent).toContain('Use preset speed')
  })
})

describe('TwoStageCard', () => {
  const STATES: TwoStageCardState[] = ['waiting', 'ready', 'feet-slot-external', 'feet-not-tpu']
  const spool = { id: '1', name: 'TPU', material: 'TPU' } as unknown as FilamentSpool

  it('reads its state from the availability check', () => {
    // an answer is on its way: the card waits
    expect(twoStageCardState({ ok: false, reason: 'feet-not-printed' }, true)).toBe('waiting')
    expect(twoStageCardState({ ok: false, reason: 'no-roster' }, true)).toBe('waiting')
    // the printer HAS answered and the feet have no spool (or there is no AMS):
    // "waiting" would be untrue for as long as that lasts
    expect(twoStageCardState({ ok: false, reason: 'feet-not-printed' }, false)).toBe('feet-not-tpu')
    expect(twoStageCardState({ ok: false, reason: 'no-roster' }, false)).toBe('feet-not-tpu')
    expect(twoStageCardState({ ok: false, reason: 'feet-slot-external' })).toBe(
      'feet-slot-external'
    )
    expect(twoStageCardState({ ok: false, reason: 'feet-not-tpu' })).toBe('feet-not-tpu')
    expect(twoStageCardState({ ok: true, feetSlot: spool, feedFamily: 'TPU', atZMm: 2.4 })).toBe(
      'ready'
    )
  })

  it('points its waiting button at the note that says why', () => {
    const { container } = render(
      <TwoStageCard state="feet-not-tpu" atZMm={2.4} on={false} onToggle={() => {}} />
    )
    const button = container.querySelector('[data-action="toggle-two-stage"]') as HTMLButtonElement
    expect(button.disabled).toBe(true)
    const note = document.getElementById(button.getAttribute('aria-describedby') ?? '')
    expect(note?.getAttribute('data-element')).toBe('two-stage-note')
    // only the shown sentence is in the accessibility tree
    const heard = [...(note?.children ?? [])].filter((el) => !el.hasAttribute('aria-hidden'))
    expect(heard.map((el) => el.textContent)).toEqual([
      'Offered when the feet print in TPU from the AMS',
    ])
  })

  it('is drawn in every state, and a change of state mounts nothing new', () => {
    const { container, rerender } = render(
      <TwoStageCard state="waiting" atZMm={2.4} on={false} onToggle={() => {}} />
    )
    const card = container.querySelector('[data-element="two-stage-choice"]') as Element
    const before = elements(card)
    for (const state of STATES) {
      rerender(<TwoStageCard state={state} atZMm={2.4} on={false} onToggle={() => {}} />)
      expect(container.querySelector('[data-element="two-stage-choice"]')).toBe(card)
      expect(card.getAttribute('data-state')).toBe(state)
      const after = elements(card)
      expect(after).toHaveLength(before.length)
      after.forEach((el, i) => expect(el).toBe(before[i]))
    }
  })

  it('says why it waits, and offers the split only when the feet tray allows it', () => {
    const onToggle = vi.fn()
    const words: Record<TwoStageCardState, RegExp> = {
      ready: /^Below 2\.4 mm from the external spool/,
      waiting: /^Waiting for your printer$/,
      'feet-slot-external': /^The feet already print from the external spool$/,
      'feet-not-tpu': /^Offered when the feet print in TPU from the AMS$/,
    }
    for (const state of STATES) {
      const { container, unmount } = render(
        <TwoStageCard state={state} atZMm={2.4} on={false} onToggle={onToggle} />
      )
      expect(visibleNote(container)).toMatch(words[state])
      const btn = container.querySelector('[data-action="toggle-two-stage"]') as HTMLButtonElement
      expect(btn.disabled).toBe(state !== 'ready')
      fireEvent.click(btn)
      unmount()
    }
    // only the ready card's click got through
    expect(onToggle).toHaveBeenCalledTimes(1)
  })
})

describe('FeetOnlyRow', () => {
  it('stays, with its checkbox waiting, when two-stage stops being offered', () => {
    const { container, rerender } = render(
      <FeetOnlyRow on={false} availability={{ ok: true }} kit={false} onChange={() => {}} />
    )
    const row = container.querySelector('[data-element="two-stage-feet-only"]') as Element
    const before = elements(row)
    const box = row.querySelector('[data-action="toggle-feet-only"]') as HTMLInputElement
    expect(box.disabled).toBe(false)
    // the printer's feet tray changed: two-stage is no longer offered
    rerender(
      <FeetOnlyRow
        on={false}
        twoStageReady={false}
        availability={{ ok: true }}
        kit={false}
        onChange={() => {}}
      />
    )
    expect(container.querySelector('[data-element="two-stage-feet-only"]')).toBe(row)
    expect(elements(row)).toEqual(before)
    expect(box.disabled).toBe(true)
    expect(row.getAttribute('data-unavailable')).toBe('two-stage')
  })

  it('swaps its note in place when the plan changes the answer', () => {
    const { container, rerender } = render(
      <FeetOnlyRow on={false} availability={{ ok: true }} kit={false} onChange={() => {}} />
    )
    const row = container.querySelector('[data-element="two-stage-feet-only"]') as Element
    const before = elements(row)
    expect(visibleNote(container)).toMatch(/^Stage A prints only the feet/)
    rerender(
      <FeetOnlyRow
        on={false}
        availability={{ ok: false, reason: 'frame-shares-feet-slot' }}
        kit={false}
        onChange={() => {}}
      />
    )
    expect(visibleNote(container)).toMatch(/^The frame prints from the feet spool/)
    expect(row.getAttribute('data-unavailable')).toBe('frame-shares-feet-slot')
    expect((container.querySelector('input') as HTMLInputElement).disabled).toBe(true)
    const after = elements(row)
    expect(after).toHaveLength(before.length)
    after.forEach((el, i) => expect(el).toBe(before[i]))
  })

  it('holds room for the kit sentence only on a kit', () => {
    const states = (kit: boolean) => {
      const { container, unmount } = render(
        <FeetOnlyRow on={false} availability={{ ok: true }} kit={kit} onChange={() => {}} />
      )
      const keys = [
        ...container.querySelectorAll('[data-component="studio-held-slot"] > [data-state]'),
      ].map((el) => el.getAttribute('data-state'))
      unmount()
      return keys
    }
    expect(states(false)).toEqual(['ok', 'frame-shares-feet-slot'])
    expect(states(true)).toEqual(['ok', 'frame-shares-feet-slot', 'kit'])
  })
})
