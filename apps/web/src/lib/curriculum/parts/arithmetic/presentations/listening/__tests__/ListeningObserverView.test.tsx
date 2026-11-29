/**
 * The grown-up's Listening view (A36): the watcher cannot hear the item, so
 * it sees the problem's numbers with the one being said marked, from the
 * broadcast's card state, which every Listening item's broadcast carries
 * from its first (so a watcher never sees nothing marked as "the whole
 * problem, done"); once done, the answer box.
 */
import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { BroadcastState } from '@/components/practice/session/types'
import type { SessionPart } from '@/db/schema/session-plans'
import { arithmeticSessionKind } from '../../../browser'
import { ListeningObserverView } from '../browser/ListeningObserverView'

vi.mock('@/contexts/ThemeContext', () => ({
  useTheme: () => ({ resolvedTheme: 'light', theme: 'light', setTheme: () => {} }),
}))

const TERMS = [12, -7, 30]

const state = (over: Partial<BroadcastState>): BroadcastState => ({
  currentProblem: { terms: TERMS, answer: 35 },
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
  render(<ListeningObserverView state={s} presentation="listening" isDark={false} />).container

describe("the watcher's Listening view", () => {
  it('the lead-in: every number, none marked', () => {
    const v = draw(state({ presentationState: { term: null, done: false, replays: 0 } }))
    const terms = v.querySelectorAll('[data-element="listening-term"]')
    expect(terms).toHaveLength(3)
    expect(v.querySelector('[data-speaking="true"]')).toBeNull()
    expect(v.querySelector('[data-element="listening-answer"]')).toBeNull()
  })

  it('number k said: that one marked', () => {
    const v = draw(state({ presentationState: { term: 1, done: false, replays: 0 } }))
    const marked = v.querySelector('[data-element="listening-term"][data-speaking="true"]')
    expect(marked?.getAttribute('data-index')).toBe('1')
    expect(marked?.textContent).toContain('7')
  })

  it('done: the answer as typed', () => {
    const v = draw(
      state({ studentAnswer: '3', presentationState: { term: null, done: true, replays: 1 } })
    )
    expect(v.querySelector('[data-element="listening-answer"]')?.textContent).toContain('3')
    expect(v.querySelector('[data-element="listening-heard"]')).toBeNull()
  })
})

describe("a Listening item's broadcasts carry its card state", () => {
  const parts = [
    {
      partNumber: 1,
      type: 'listening',
      presentation: 'listening',
      slots: [{ slotId: 's1', index: 0, purpose: 'focus', constraints: {} }],
    },
  ] as unknown as SessionPart[]
  const attempt = {
    partIndex: 0,
    slotIndex: 0,
    problem: { terms: TERMS, answer: 35 },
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

  it('once the card writes: the number being said', () => {
    const shown = { term: 2, done: false, replays: 1 }
    const sent = arithmeticSessionKind.broadcastOf(
      parts,
      { ...attempt, flash: shown } as never,
      context as never
    )
    expect(sent?.presentationState).toEqual(shown)
  })

  it('the answered item, while the next comes in: done', () => {
    const outgoing = { ...attempt, userAnswer: '35', result: 'correct' }
    const sent = arithmeticSessionKind.outgoingBroadcastOf(parts, outgoing as never, null, {
      doOver: false,
      startedAt: 0,
    } as never)
    expect(sent?.presentationState).toEqual({ term: null, done: true, replays: 0 })
  })
})
