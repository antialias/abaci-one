/**
 * Friends of 5 and 10's item view (K9 review): a digit key is the answer,
 * once a try, and only while the item is showing and listening. Rendered in
 * the real shell (its answer channel and lifecycle), level 2 (5 s an item),
 * every write held so a try's count is the shell's `onAnswer` calls.
 *
 * The slide is held open by a stand-in for react-spring that keeps the
 * slide's `onRest` until the test lets it finish.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SessionShell } from '@/components/practice/session/SessionShell'
import type { RecordReply } from '@/components/practice/session/sessionKind'
import type { SessionPlan } from '@/db/schema/session-plans'
import { tenProblemSession } from '@/test/fixtures/session-report'
import { moveBeads, padAbacus } from '@/components/practice/input/__tests__/abacusDockStub'
import {
  memoryFace,
  memoryVisibility,
  padFace,
  padKey,
  padState,
  pressPadKey,
  renderWithAnswerPad,
} from '@/components/practice/input/__tests__/testPad'
import { isTypingTarget } from '@/components/practice/input/isTypingTarget'
import type { FriendsPart } from '../content'

vi.mock('@/components/practice/input/AbacusDock', async () => ({
  AbacusDock: (await import('@/components/practice/input/__tests__/abacusDockStub'))
    .AbacusDockStub,
}))
const spring = vi.hoisted(() => ({ onRest: null as null | (() => void) }))
vi.mock('@react-spring/web', async () => {
  const { createElement, forwardRef } = await import('react')
  const value = (v: unknown) => ({ to: () => v, get: () => v })
  return {
    animated: {
      div: forwardRef<HTMLDivElement, Record<string, unknown>>(({ style: _s, ...rest }, ref) =>
        createElement('div', { ...rest, ref })
      ),
    },
    useSpring: () => [
      { x: value(0), outgoingOpacity: value(1), activeOpacity: value(1) },
      {
        set: () => {},
        start: (o?: { onRest?: () => void }) => {
          if (o?.onRest) spring.onRest = o.onRest
        },
      },
    ],
  }
})
vi.mock('@/contexts/ThemeContext', () => ({ useTheme: () => ({ resolvedTheme: 'light' }) }))
vi.mock('@/contexts/MyAbacusContext', () => ({
  useMyAbacus: () => ({
    isDockedByUser: false,
    requestDock: vi.fn(),
    undock: vi.fn(),
    dock: vi.fn(),
    setDockedValue: vi.fn(),
    visionConfig: { enabled: false, remoteCameraSessionId: null },
    setVisionRemoteSession: vi.fn(),
    setBottomOffset: vi.fn(),
    setRightOffset: vi.fn(),
  }),
}))
vi.mock('@/hooks/useSessionPlan', () => ({
  useSetRemoteCameraSession: () => ({ mutate: vi.fn() }),
}))

const student = { id: 'kid-1', name: 'Kid', emoji: '🦊', color: 'blue' }

// f0 = 1 + ? = 5 (4), f1 = 2 + ? = 5 (3), …
function friendsPlan(): SessionPlan {
  const part: FriendsPart = {
    kind: 'friends',
    presentation: 'quickfire',
    partNumber: 1,
    content: {
      level: 2,
      targets: [5],
      items: Array.from({ length: 6 }, (_, i) => ({
        itemId: `f${i}`,
        target: 5,
        shown: 1 + (i % 4),
      })),
    },
  }
  return {
    ...tenProblemSession().plan,
    id: 'friends-view-plan',
    parts: [part],
    currentPartIndex: 0,
    results: [],
    partStates: {},
  } as unknown as SessionPlan
}

type Sent = { outcome?: string; studentAnswer: number; slotId: string }

function renderView({
  covered = false,
  pad = false,
  face = 'keys' as 'keys' | 'abacus',
} = {}) {
  const onAnswer = vi.fn((_r: Sent) => new Promise<RecordReply | null>(() => {}))
  const ui = (c: boolean) => (
    <QueryClientProvider client={client}>
      <SessionShell
        plan={plan}
        student={student}
        onAnswer={onAnswer}
        onEndEarly={vi.fn()}
        covered={c}
      />
    </QueryClientProvider>
  )
  const client = new QueryClient()
  const plan = friendsPlan()
  const page = pad
    ? renderWithAnswerPad(ui(covered), memoryVisibility(), memoryFace(face))
    : render(ui(covered))
  return { onAnswer, cover: (c: boolean) => page.rerender(ui(c)) }
}

const root = () => document.querySelector('[data-component="active-session"]')
const itemOnScreen = () =>
  document.querySelector('[data-element="problem-container"]')?.getAttribute('data-item-id')
const press = (key: string, init: KeyboardEventInit = {}, target: Document | Element = document) =>
  act(() => {
    fireEvent.keyDown(target, { key, ...init })
  })
const tick = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms)
  })
const finishSlide = () =>
  act(() => {
    spring.onRest?.()
    spring.onRest = null
  })

beforeEach(() => {
  vi.useFakeTimers()
  spring.onRest = null
  // A laid-out item, so the slide runs (and waits for its onRest)
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
    configurable: true,
    get: () => 300,
  })
})
afterEach(() => {
  vi.useRealTimers()
  Reflect.deleteProperty(HTMLElement.prototype, 'offsetWidth')
})

describe('FriendsItemView — a key is the answer, once', () => {
  it('sends exactly one try for one keypress', () => {
    const { onAnswer } = renderView()
    expect(root()?.getAttribute('data-listening')).toBe('true')
    press('4')
    expect(onAnswer).toHaveBeenCalledTimes(1)
    expect(onAnswer.mock.calls[0][0]).toMatchObject({ slotId: 'f0', studentAnswer: 4 })
    expect(onAnswer.mock.calls[0][0].outcome).not.toBe('timeout')
  })

  it('the answer pad: the digits only, the ⌫ and ✓ cells empty in place; a digit is the answer, once', () => {
    const { onAnswer } = renderView({ pad: true })
    expect(padState()).toEqual({ keys: 'digits', enabled: true, collapsed: false })
    expect(padKey('submit')).toBeNull()
    expect(document.querySelector('[data-cell="submit"]')).not.toBeNull()
    pressPadKey('4')
    pressPadKey('3')
    expect(onAnswer).toHaveBeenCalledTimes(1)
    expect(onAnswer.mock.calls[0][0]).toMatchObject({ slotId: 'f0', studentAnswer: 4 })
    expect(padState().enabled).toBe(false)
  })

  it('the pad’s abacus face (A44): the beads wait in the gap; ✓ answers with them, once', () => {
    const { onAnswer } = renderView({ pad: true, face: 'abacus' })
    expect(padFace()).toBe('abacus')
    expect(padAbacus()?.getAttribute('data-columns')).toBe('1')
    moveBeads(3)
    expect(onAnswer).not.toHaveBeenCalled()
    pressPadKey('backspace')
    pressPadKey('submit')
    expect(onAnswer).not.toHaveBeenCalled()
    moveBeads(4)
    pressPadKey('submit')
    pressPadKey('submit')
    expect(onAnswer).toHaveBeenCalledTimes(1)
    expect(onAnswer.mock.calls[0][0]).toMatchObject({ slotId: 'f0', studentAnswer: 4 })
  })

  it('ignores 0 and letters', () => {
    const { onAnswer } = renderView()
    press('0')
    press('a')
    press('Enter')
    expect(onAnswer).not.toHaveBeenCalled()
    expect(root()?.getAttribute('data-listening')).toBe('true')
  })

  it('sends nothing for a key during the feedback or the slide', () => {
    const { onAnswer } = renderView()
    press('4')
    expect(root()?.getAttribute('data-phase')).toBe('showingFeedback')
    press('3')
    expect(onAnswer).toHaveBeenCalledTimes(1)
    // The feedback ends; the slide starts and is held open
    tick(500)
    tick(150)
    expect(root()?.getAttribute('data-phase')).toBe('transitioning')
    press('3')
    expect(onAnswer).toHaveBeenCalledTimes(1)
    finishSlide()
    expect(itemOnScreen()).toBe('f1')
    press('3')
    expect(onAnswer).toHaveBeenCalledTimes(2)
    expect(onAnswer.mock.calls[1][0]).toMatchObject({ slotId: 'f1', studentAnswer: 3 })
  })

  it('sends nothing while the item is not showing', () => {
    const { onAnswer, cover } = renderView({ covered: true })
    expect(root()?.getAttribute('data-listening')).toBe('false')
    press('4')
    // Its clock does not run either
    tick(60_000)
    expect(onAnswer).not.toHaveBeenCalled()
    cover(false)
    press('4')
    expect(onAnswer).toHaveBeenCalledTimes(1)
  })

  it('gives one try for a keypress and the time-up in the same tick', () => {
    const { onAnswer } = renderView()
    tick(4999)
    act(() => {
      fireEvent.keyDown(document, { key: '4' })
      vi.advanceTimersByTime(1)
    })
    expect(onAnswer).toHaveBeenCalledTimes(1)
    expect(onAnswer.mock.calls[0][0].outcome).not.toBe('timeout')
  })

  it('gives one try for the time-up and a keypress in the same tick', () => {
    const { onAnswer } = renderView()
    tick(4999)
    act(() => {
      vi.advanceTimersByTime(1)
      fireEvent.keyDown(document, { key: '4' })
    })
    expect(onAnswer).toHaveBeenCalledTimes(1)
    expect(onAnswer.mock.calls[0][0].outcome).toBe('timeout')
  })
})

describe('FriendsItemView — a digit typed elsewhere is not an answer (F3)', () => {
  it('ignores a digit typed into a field, a list or editable text', () => {
    const { onAnswer } = renderView()
    const input = document.createElement('input')
    const textarea = document.createElement('textarea')
    const select = document.createElement('select')
    const editable = document.createElement('div')
    editable.setAttribute('contenteditable', 'true')
    const inside = document.createElement('span')
    editable.appendChild(inside)
    for (const el of [input, textarea, select, editable]) document.body.appendChild(el)
    for (const el of [input, textarea, select, editable, inside]) press('4', {}, el)
    expect(onAnswer).not.toHaveBeenCalled()
    // The same digit on the page answers
    press('4', {}, document.body)
    expect(onAnswer).toHaveBeenCalledTimes(1)
  })

  it('ignores a digit with ctrl, meta or alt held', () => {
    const { onAnswer } = renderView()
    press('4', { ctrlKey: true })
    press('4', { metaKey: true })
    press('4', { altKey: true })
    expect(onAnswer).not.toHaveBeenCalled()
  })

  it('names what takes typing', () => {
    const div = document.createElement('div')
    const off = document.createElement('div')
    off.setAttribute('contenteditable', 'false')
    expect(isTypingTarget(document.createElement('input'))).toBe(true)
    expect(isTypingTarget(document.createElement('textarea'))).toBe(true)
    expect(isTypingTarget(document.createElement('select'))).toBe(true)
    expect(isTypingTarget(div)).toBe(false)
    expect(isTypingTarget(off)).toBe(false)
    expect(isTypingTarget(document.createElement('button'))).toBe(false)
    expect(isTypingTarget(null)).toBe(false)
  })
})
