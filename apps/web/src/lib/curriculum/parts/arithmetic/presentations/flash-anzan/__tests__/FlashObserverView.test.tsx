/**
 * The watcher's Flash card (K8 review F5): every broadcast of a Flash item
 * from this bundle carries the card's state, so the whole problem is drawn
 * only for a kid's screen from before Flash.
 */

import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { BroadcastState } from '@/components/practice/session/types'
import type { SessionPart } from '@/db/schema/session-plans'
import { arithmeticSessionKind } from '../../../browser'
import { FlashObserverView } from '../browser/FlashObserverView'

vi.mock('@/contexts/ThemeContext', () => ({
  useTheme: () => ({ resolvedTheme: 'light', theme: 'light', setTheme: () => {} }),
}))

const TERMS = [12, 7, 30]

const state = (over: Partial<BroadcastState>): BroadcastState => ({
  currentProblem: { terms: TERMS, answer: 49 },
  slotId: 's1',
  phase: 'problem',
  studentAnswer: '',
  isCorrect: null,
  startedAt: 0,
  purpose: 'focus',
  item: { partIndex: 0, itemId: 's1', doOver: false, round: 0 },
  ...over,
})

const draw = (s: BroadcastState) =>
  render(<FlashObserverView state={s} presentation="flash_anzan" isDark={false} />).container

describe("the watcher's Flash card", () => {
  it('no card state (a kid screen from before Flash): the whole problem', () => {
    const view = draw(state({}))
    expect(view.querySelector('[data-element^="flash-"]')).toBeNull()
    for (const term of TERMS) expect(view.textContent).toContain(String(term))
  })

  it('the lead-in: a blank card, no term shown', () => {
    const view = draw(state({ presentationState: { term: null, done: false, replays: 0 } }))
    expect(view.querySelector('[data-element="flash-blank"]')).not.toBeNull()
    for (const term of TERMS) expect(view.textContent).not.toContain(String(term))
  })

  it('term k: that term alone', () => {
    const view = draw(state({ presentationState: { term: 1, done: false, replays: 0 } }))
    const card = view.querySelector('[data-element="flash-term"]')
    expect(card?.getAttribute('data-index')).toBe('1')
    expect(card?.textContent).toContain('7')
    expect(view.textContent).not.toContain('12')
    expect(view.textContent).not.toContain('30')
  })

  it('Watch again (A43): after the answer box, the card runs the terms again, the typed digits unseen as on the kid screen', () => {
    const { container, rerender } = render(
      <FlashObserverView
        state={state({
          studentAnswer: '4',
          presentationState: { term: null, done: true, replays: 0 },
        })}
        presentation="flash_anzan"
        isDark={false}
      />
    )
    expect(container.querySelector('[data-element="flash-answer"]')?.textContent).toContain('4')
    rerender(
      <FlashObserverView
        state={state({
          studentAnswer: '4',
          presentationState: { term: 0, done: false, replays: 0 },
        })}
        presentation="flash_anzan"
        isDark={false}
      />
    )
    expect(container.querySelector('[data-element="flash-answer"]')).toBeNull()
    expect(container.querySelector('[data-element="flash-term"]')?.textContent).toContain('12')
    expect(container.querySelector('[data-component]')?.getAttribute('data-flash')).toBe('running')
  })
})

describe("a Flash item's broadcasts carry its card state", () => {
  const parts = [
    {
      partNumber: 1,
      type: 'visualization',
      presentation: 'flash_anzan',
      slots: [{ slotId: 's1', index: 0, purpose: 'focus', constraints: {} }],
    },
  ] as unknown as SessionPart[]
  const attempt = {
    partIndex: 0,
    slotIndex: 0,
    problem: { terms: TERMS, answer: 49 },
    userAnswer: '',
  }
  const context = {
    phase: 'problem',
    isCorrect: null,
    startedAt: 0,
    item: { partIndex: 0, itemId: 's1', doOver: false, round: 0 },
  }

  it("the first, before the kid's card writes: the lead-in", () => {
    const sent = arithmeticSessionKind.broadcastOf(parts, attempt as never, context as never)
    expect(sent?.presentationState).toEqual({ term: null, done: false, replays: 0 })
  })

  it('once the card writes: its state', () => {
    const flash = { term: 2, done: false, replays: 1 }
    const sent = arithmeticSessionKind.broadcastOf(
      parts,
      { ...attempt, flash } as never,
      context as never
    )
    expect(sent?.presentationState).toEqual(flash)
  })

  it('the answered item, while the next comes in: done', () => {
    const outgoing = { ...attempt, userAnswer: '49', result: 'correct' }
    const sent = arithmeticSessionKind.outgoingBroadcastOf(parts, outgoing as never, null, {
      doOver: false,
      startedAt: 0,
    } as never)
    expect(sent?.presentationState).toEqual({ term: null, done: true, replays: 0 })
  })

  it('an arithmetic part of another presentation: none', () => {
    const abacus = [{ ...parts[0], presentation: undefined, type: 'abacus' }] as never
    expect(
      arithmeticSessionKind.broadcastOf(abacus, attempt as never, context as never)
    ).not.toHaveProperty('presentationState')
  })
})
