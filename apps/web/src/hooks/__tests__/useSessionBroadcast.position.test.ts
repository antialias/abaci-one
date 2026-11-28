/**
 * Phase 5b: the kid's page broadcasts the plan's parts and tries and the item
 * on screen (`observerPositionOf`), and the part kinds' `{ kind,
 * label, emoji }` for a transition. The observer places its current dot by
 * `currentItem` (§10 P6b1-13: the legacy position fields are gone): these
 * send what the page sends and feed it to the observer hook.
 */
import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { partTransitionViewOf } from '@/components/practice/PartTransitionScreen'
import type { ProblemSlot, SessionPart } from '@/db/schema/session-plans'
import type { PartTransitionEvent, PracticeStateEvent } from '@/lib/classroom/socket-events'
import type { ArithmeticViewPlan } from '@/lib/curriculum/parts/arithmetic/session-view'
import { observerPositionOf } from '@/lib/curriculum/parts/browser-registry'
import { type BroadcastPracticeState, useSessionBroadcast } from '../useSessionBroadcast'
import { useSessionObserver } from '../useSessionObserver'

type Handler = (data?: unknown) => void
interface MockSocket {
  handlers: Map<string, Handler>
  on: ReturnType<typeof vi.fn>
  off: ReturnType<typeof vi.fn>
  emit: ReturnType<typeof vi.fn>
  disconnect: ReturnType<typeof vi.fn>
  connected: boolean
}
const sockets: MockSocket[] = []

function makeSocket(): MockSocket {
  const socket: MockSocket = {
    handlers: new Map(),
    on: vi.fn(),
    off: vi.fn(),
    emit: vi.fn(),
    disconnect: vi.fn(),
    connected: true,
  }
  socket.on.mockImplementation((event: string, handler: Handler) => {
    socket.handlers.set(event, handler)
    return socket
  })
  return socket
}

vi.mock('@/hooks/useUserId', () => ({ useUserId: () => ({ data: 'viewer-1' }) }))
vi.mock('socket.io-client', () => ({
  io: vi.fn(() => {
    const socket = makeSocket()
    sockets.push(socket)
    return socket
  }),
}))

function slot(p: number, i: number): ProblemSlot {
  return {
    slotId: `p${p}s${i}`,
    index: i,
    purpose: 'review',
    constraints: {},
    problem: { terms: [p * 10 + i, 1], answer: p * 10 + i + 1, skillsRequired: [] },
  }
}
function part(p: number, type: SessionPart['type'], n: number): SessionPart {
  return {
    partNumber: (p + 1) as 1 | 2 | 3,
    type,
    format: type === 'linear' ? 'linear' : 'vertical',
    useAbacus: type === 'abacus',
    slots: Array.from({ length: n }, (_, i) => slot(p, i)),
    estimatedMinutes: 2,
  }
}
const parts = [part(0, 'abacus', 3), part(1, 'linear', 2)]
const plan = {
  parts,
  currentPartIndex: 0,
  partStates: { 0: { slotIndex: 2 } },
  results: [],
} as unknown as ArithmeticViewPlan

const SESSION_ID = 'session-1'

function kidState(item: BroadcastPracticeState['item']): BroadcastPracticeState {
  const s = parts[item.partIndex].slots.find((x) => x.slotId === item.itemId)!
  return {
    currentProblem: { terms: s.problem!.terms, answer: s.problem!.answer },
    slotId: s.slotId,
    phase: 'problem',
    studentAnswer: '',
    isCorrect: null,
    startedAt: 1000,
    purpose: 'review',
    item,
    position: observerPositionOf(plan, item),
  }
}

function renderKid(state: BroadcastPracticeState | null) {
  const hook = renderHook(
    ({ s }: { s: BroadcastPracticeState | null }) =>
      useSessionBroadcast(SESSION_ID, 'player-1', s, 'practicing', null),
    { initialProps: { s: state } }
  )
  const kid = sockets[sockets.length - 1]
  act(() => kid.handlers.get('connect')?.())
  return { hook, kid }
}

function emitted<T>(socket: MockSocket, event: string): T[] {
  return socket.emit.mock.calls.filter((c: unknown[]) => c[0] === event).map((c) => c[1] as T)
}

function renderObserver() {
  const hook = renderHook(() => useSessionObserver(SESSION_ID, 'observer-1', 'player-1', true))
  const observer = sockets[sockets.length - 1]
  return { hook, observer }
}

describe('useSessionBroadcast — position from the plan (Phase 5b)', () => {
  beforeEach(() => {
    sockets.length = 0
    vi.clearAllMocks()
  })

  it('sends the parts, the tries and currentItem, and an observer places its dot by it', () => {
    const { kid } = renderKid(kidState({ partIndex: 0, itemId: 'p0s2', doOver: false, round: 0 }))
    const events = emitted<PracticeStateEvent>(kid, 'practice-state')
    const last = events[events.length - 1]
    expect(last).toMatchObject({
      sessionId: SESSION_ID,
      sessionParts: parts,
      slotResults: [],
      currentItem: { partIndex: 0, itemId: 'p0s2' },
      purpose: 'review',
    })
    // The screen's own fields, and the legacy position fields, are not on the wire
    for (const field of [
      'item',
      'position',
      'currentProblemNumber',
      'totalProblems',
      'currentPartIndex',
      'currentSlotIndex',
    ]) {
      expect(last).not.toHaveProperty(field)
    }
    // The item as its kind broadcasts it (K5b): the screen's body, not the plan again
    expect(last.broadcast).toMatchObject({ kind: 'arithmetic', itemId: 'p0s2', answerText: '' })
    expect(last.broadcast?.display).not.toHaveProperty('position')
    expect(last).toMatchObject({ note: null, holding: false })

    const { hook, observer } = renderObserver()
    act(() => observer.handlers.get('practice-state')?.(last))
    expect(hook.result.current.state).toMatchObject({
      currentItem: { partIndex: 0, itemId: 'p0s2' },
      currentPartIndex: 0,
      currentSlotIndex: 2,
      broadcast: { kind: 'arithmetic', display: { currentProblem: { terms: [2, 1], answer: 3 } } },
    })
  })

  it('still sends the top-level fields a watcher on the previous bundle reads (A26)', () => {
    const shown = {
      ...kidState({ partIndex: 0, itemId: 'p0s1', doOver: false, round: 0 }),
      phase: 'feedback' as const,
      studentAnswer: '2',
      isCorrect: false,
      complexity: { totalCost: 3, stepCount: 2, targetSkillName: '+1' },
    }
    const { kid } = renderKid(shown)
    const last = emitted<PracticeStateEvent>(kid, 'practice-state').at(-1)
    expect(last).toMatchObject({
      currentProblem: shown.currentProblem,
      phase: 'feedback',
      studentAnswer: '2',
      isCorrect: false,
      purpose: 'review',
      complexity: shown.complexity,
      timing: { startedAt: 1000 },
    })
  })

  it("mirrors the kid's glitch note and hold line to the watcher, and re-sends when they change", () => {
    const shown = kidState({ partIndex: 0, itemId: 'p0s2', doOver: false, round: 0 })
    const { hook, kid } = renderKid(shown)
    const note = { copy: 'N1', ref: 'G-1', placement: 'under', saveState: 'saving' } as const
    hook.rerender({ s: { ...shown, phase: 'feedback', note } })
    hook.rerender({ s: { ...shown, phase: 'feedback', note: { ...note, saveState: 'saved' } } })
    hook.rerender({ s: { ...shown, phase: 'feedback', note: null, holding: true } })
    const sent = emitted<PracticeStateEvent>(kid, 'practice-state')
    // What the watcher was told, in order (a connect may send the same state twice)
    const told = sent
      .map((e) => [e.note?.saveState ?? null, e.holding])
      .filter((t, i, all) => i === 0 || JSON.stringify(t) !== JSON.stringify(all[i - 1]))
    expect(told).toEqual([
      [null, false],
      ['saving', false],
      ['saved', false],
      [null, true],
    ])

    const { hook: watcher, observer } = renderObserver()
    act(() => observer.handlers.get('practice-state')?.(sent.at(-2)))
    expect(watcher.result.current.state).toMatchObject({ note: { ...note, saveState: 'saved' } })
    act(() => observer.handlers.get('practice-state')?.(sent.at(-1)))
    expect(watcher.result.current.state).toMatchObject({ note: null, holding: true })
  })

  it('re-sends when a do-over of an item with the same problem replaces the screen', () => {
    const live = kidState({ partIndex: 0, itemId: 'p0s2', doOver: false, round: 0 })
    const { hook, kid } = renderKid(live)
    kid.emit.mockClear()
    // Same answer and phase, another item: a do-over of p0s2 itself
    const redo = { ...live, item: { ...live.item, doOver: true } }
    redo.position = observerPositionOf(plan, redo.item)
    hook.rerender({ s: redo })
    expect(emitted<PracticeStateEvent>(kid, 'practice-state')).toHaveLength(1)
  })

  it('sends a do-over as its own item; the observer shows its dot', () => {
    const { kid } = renderKid(kidState({ partIndex: 0, itemId: 'p0s0', doOver: true, round: 0 }))
    const events = emitted<PracticeStateEvent>(kid, 'practice-state')
    const last = events[events.length - 1]
    expect(last).toMatchObject({ currentItem: { partIndex: 0, itemId: 'p0s0' } })

    const { hook, observer } = renderObserver()
    act(() => observer.handlers.get('practice-state')?.(last))
    expect(hook.result.current.state).toMatchObject({ currentPartIndex: 0, currentSlotIndex: 0 })
  })

  it('a broadcast without currentItem (a kid screen older than Phase 5b) shows no current dot', () => {
    const { hook, observer } = renderObserver()
    const { currentItem: _none, ...old } = observerPositionOf(plan, {
      partIndex: 0,
      itemId: 'p0s2',
    })
    act(() =>
      observer.handlers.get('practice-state')?.({
        sessionId: SESSION_ID,
        currentProblem: { terms: [2, 1], answer: 3 },
        phase: 'problem',
        studentAnswer: '',
        isCorrect: null,
        timing: { startedAt: 1, elapsed: 0 },
        purpose: 'review',
        ...old,
      })
    )
    expect(hook.result.current.state?.sessionParts).toEqual(parts)
    expect(hook.result.current.state).not.toHaveProperty('currentSlotIndex')
  })

  it("sends the kinds' { kind, label, emoji } for a transition, and an observer follows", () => {
    const { hook, kid } = renderKid(null)
    const previous = partTransitionViewOf(parts[0])
    const next = partTransitionViewOf(parts[1])
    act(() => hook.result.current.sendPartTransition(previous, next, 5000, 7000))

    const [event] = emitted<PartTransitionEvent>(kid, 'part-transition')
    expect(event).toEqual({
      sessionId: SESSION_ID,
      previous: { kind: 'arithmetic', label: 'Abacus', emoji: '🧮' },
      next: { kind: 'arithmetic', label: 'Equations', emoji: '✏️' },
      countdownStartTime: 5000,
      countdownDurationMs: 7000,
    })

    const { hook: obs, observer } = renderObserver()
    act(() => observer.handlers.get('part-transition')?.(event))
    expect(obs.result.current.transitionState).toMatchObject({
      previous: { kind: 'arithmetic', label: 'Abacus', emoji: '🧮' },
      next: { kind: 'arithmetic', label: 'Equations', emoji: '✏️' },
      countdownStartTime: 5000,
      countdownDurationMs: 7000,
    })
  })

  it('names the session start as no previous part', () => {
    const { hook, kid } = renderKid(null)
    act(() => hook.result.current.sendPartTransition(null, partTransitionViewOf(parts[0]), 1, 7000))
    const [event] = emitted<PartTransitionEvent>(kid, 'part-transition')
    expect(event.previous).toBeNull()
    expect(event.next).toEqual({ kind: 'arithmetic', label: 'Abacus', emoji: '🧮' })
  })
})
