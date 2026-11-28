/**
 * The observer's wire through the kind registry (practice-kinds plan K5b):
 * the kid's screen sends its item as a `KindBroadcast`; the watcher reads it
 * back through the kind, and reads a kid screen on an older bundle (no
 * `broadcast`, A26) from its top-level fields.
 */

import { describe, expect, it } from 'vitest'
import type { BroadcastState } from '@/components/practice/session/types'
import type { PracticeStateEvent } from '@/lib/classroom/socket-events'
import { fixtureParts } from '@/test/fixtures/session-report'
import { arithmeticSessionKind, observedStateOf } from '../arithmetic/browser'
import {
  kindBroadcastFromScreen,
  kindBroadcastOf,
  observedItemOf,
  observerDotsOf,
  observerPositionOf,
} from '../browser-registry'

const parts = fixtureParts()

const onScreen: BroadcastState = {
  currentProblem: { terms: [21, 4], answer: 25 },
  slotId: 'fx-p1s1',
  phase: 'problem',
  studentAnswer: '2',
  isCorrect: null,
  startedAt: 1000,
  purpose: 'review',
  item: { partIndex: 1, itemId: 'fx-p1s1', doOver: false, round: 0 },
  note: { copy: 'N1', ref: 'G-1', placement: 'top', saveState: 'saved' },
  holding: false,
}

/** The event an older kid screen sends: the broadcast body at the top, no `broadcast` */
const legacyEvent = (): PracticeStateEvent =>
  ({
    sessionId: 's1',
    currentProblem: { terms: [21, 4], answer: 25 },
    phase: 'problem',
    studentAnswer: '2',
    isCorrect: null,
    timing: { startedAt: 1000, elapsed: 0 },
    purpose: 'review',
    sessionParts: parts,
    slotResults: [],
    currentItem: { partIndex: 1, itemId: 'fx-p1s1' },
  }) as PracticeStateEvent

describe('the kid screen sends its item as a KindBroadcast', () => {
  it('names the kind of the part on screen, the item and the answer as typed', () => {
    const sent = kindBroadcastFromScreen(parts, onScreen)
    expect(sent).toMatchObject({ kind: 'arithmetic', itemId: 'fx-p1s1', answerText: '2' })
    // The note and the hold line ride beside the item, not in its display
    expect(sent.display).not.toHaveProperty('note')
    expect(sent.display).not.toHaveProperty('holding')
  })

  it('round-trips through the kind: the watcher draws what was on screen', () => {
    const observed = observedItemOf(kindBroadcastFromScreen(parts, onScreen))
    expect(observed?.kind).toBe(arithmeticSessionKind)
    const { note: _n, holding: _h, ...display } = onScreen
    expect(observed?.state).toEqual({ ...display, complexity: undefined })
  })
})

describe('the watcher reads a practice-state event', () => {
  it('takes the sent KindBroadcast when there is one', () => {
    const broadcast = kindBroadcastFromScreen(parts, onScreen)
    expect(kindBroadcastOf({ ...legacyEvent(), broadcast })).toBe(broadcast)
  })

  it('reads a kid screen on an older bundle from its top-level fields (A26)', () => {
    const read = kindBroadcastOf(legacyEvent())
    expect(read).toMatchObject({ kind: 'arithmetic', itemId: 'fx-p1s1', answerText: '2' })
    expect(observedItemOf(read)?.state.currentProblem).toEqual({ terms: [21, 4], answer: 25 })
  })

  it('reads an older event with no currentItem as arithmetic', () => {
    const { currentItem: _c, ...event } = legacyEvent()
    const read = kindBroadcastOf(event as PracticeStateEvent)
    expect(read.kind).toBe('arithmetic')
    expect(read.itemId).toBe('')
    expect(observedItemOf(read)).not.toBeNull()
  })

  it('draws nothing for a kind this bundle does not know, or a body its kind cannot draw', () => {
    expect(
      observedItemOf({ kind: 'telling-time', itemId: 'x', answerText: '3:15', display: {} })
    ).toBeNull()
    expect(
      observedItemOf({ kind: 'arithmetic', itemId: 'x', answerText: '', display: { a: 1 } })
    ).toBeNull()
  })
})

describe('arithmetic reads its broadcast body back', () => {
  it('rejects a body without a drawable problem', () => {
    expect(observedStateOf(null)).toBeNull()
    expect(observedStateOf({ currentProblem: { terms: ['1'], answer: 1 } })).toBeNull()
    expect(observedStateOf({ currentProblem: { terms: [1, 2] } })).toBeNull()
  })

  it('fills what a body leaves out with what the screen showed before', () => {
    expect(observedStateOf({ currentProblem: { terms: [1, 2], answer: 3 } })).toMatchObject({
      phase: 'problem',
      studentAnswer: '',
      isCorrect: null,
      purpose: 'focus',
    })
  })

  it("sizes the watcher's mirror by the answer's digits", () => {
    const state = observedStateOf({ currentProblem: { terms: [60, 45], answer: 105 } })!
    expect(arithmeticSessionKind.mirrorColumnsOf(state)).toBe(3)
    expect(
      arithmeticSessionKind.mirrorColumnsOf({
        ...state,
        currentProblem: { terms: [-9], answer: -9 },
      })
    ).toBe(1)
  })
})

describe("the watcher's dots", () => {
  it('place the current dot at currentItem, through the part items', () => {
    expect(observerDotsOf(legacyEvent())).toMatchObject({
      currentPartIndex: 1,
      currentSlotIndex: 1,
    })
  })

  it('show no current dot for an item the part does not have', () => {
    const dots = observerDotsOf({ ...legacyEvent(), currentItem: { partIndex: 1, itemId: 'gone' } })
    expect(dots.currentPartIndex).toBeUndefined()
    expect(dots.currentSlotIndex).toBeUndefined()
    expect(dots.sessionParts).toBe(parts)
  })

  it('the kid screen sends the plan and the item on screen as the position', () => {
    const plan = { parts, results: [] }
    expect(observerPositionOf(plan, onScreen.item)).toEqual({
      sessionParts: parts,
      slotResults: [],
      currentItem: { partIndex: 1, itemId: 'fx-p1s1' },
    })
    expect(observerPositionOf(plan, null)).toEqual({ sessionParts: parts, slotResults: [] })
  })
})
