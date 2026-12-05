/**
 * Times tables' item view (multiply-divide §7.1): digits fill the box (two at
 * most), Backspace takes one off, Enter sends the box once a try, and only
 * while the item is showing and listening; at level 6 the clock runs out at
 * 5 s. Rendered in the real shell (its answer channel and lifecycle), every
 * write held so a try's count is the shell's `onAnswer` calls. Fake timers;
 * no timing is asserted beyond the level's own limit.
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
  padState,
  pressPadKey,
  renderWithAnswerPad,
} from '@/components/practice/input/__tests__/testPad'
import { isTypingTarget } from '@/components/practice/input/isTypingTarget'
import type { TimesTablesPart } from '../content'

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
  }),
}))
vi.mock('@/hooks/useSessionPlan', () => ({
  useSetRemoteCameraSession: () => ({ mutate: vi.fn() }),
}))

const student = { id: 'kid-1', name: 'Kid', emoji: '🦊', color: 'blue' }

// t0 = 2 × 3 (6), t1 = 3 × 4 (12), t2 = 4 × 5 (20), …
function timesTablesPlan(level: number): SessionPlan {
  const part: TimesTablesPart = {
    kind: 'times_tables',
    presentation: 'tables',
    partNumber: 1,
    content: {
      level,
      items: Array.from({ length: 6 }, (_, i) => ({ itemId: `t${i}`, a: 2 + i, b: 3 + i })),
    },
  }
  return {
    ...tenProblemSession().plan,
    id: 'times-tables-view-plan',
    parts: [part],
    currentPartIndex: 0,
    results: [],
    partStates: {},
  } as unknown as SessionPlan
}

type Sent = { outcome?: string; studentAnswer: number; slotId: string }

function renderView({
  covered = false,
  level = 6,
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
  const plan = timesTablesPlan(level)
  const page = pad
    ? renderWithAnswerPad(ui(covered), memoryVisibility(), memoryFace(face))
    : render(ui(covered))
  return { onAnswer, cover: (c: boolean) => page.rerender(ui(c)) }
}

const root = () => document.querySelector('[data-component="active-session"]')
const box = () =>
  document.querySelector('[data-element="times-tables-answer"]')?.textContent?.trim() ?? ''
const itemOnScreen = () =>
  document.querySelector('[data-element="problem-container"]')?.getAttribute('data-item-id')
const press = (key: string, init: KeyboardEventInit = {}, target: Document | Element = document) =>
  act(() => {
    fireEvent.keyDown(target, { key, ...init })
  })
const type = (keys: string) => {
  for (const k of keys) press(k)
}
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

describe('TimesTablesItemView — the box, then Enter, once', () => {
  it('draws the line; two digits fill the box, a third is not taken', () => {
    const { onAnswer } = renderView()
    const line = document.querySelector('[data-element="times-tables-line"]')
    expect([line?.getAttribute('data-a'), line?.getAttribute('data-b')]).toEqual(['2', '3'])
    expect(root()?.getAttribute('data-listening')).toBe('true')
    type('123')
    expect(box()).toBe('12')
    expect(onAnswer).not.toHaveBeenCalled()
  })

  it('Backspace takes the last digit off; Enter sends the box as one try', () => {
    const { onAnswer } = renderView()
    type('7')
    press('Backspace')
    expect(box()).toBe('')
    type('6')
    press('Enter')
    press('Enter')
    expect(onAnswer).toHaveBeenCalledTimes(1)
    expect(onAnswer.mock.calls[0][0]).toMatchObject({ slotId: 't0', studentAnswer: 6 })
    expect(onAnswer.mock.calls[0][0].outcome).not.toBe('timeout')
  })

  it('the answer pad: digits, ⌫ and ✓ while the item listens; an empty ✓ sends nothing', () => {
    const { onAnswer } = renderView({ pad: true })
    expect(padState()).toEqual({ keys: 'full', enabled: true, collapsed: false })
    pressPadKey('submit')
    expect(onAnswer).not.toHaveBeenCalled()
    pressPadKey('1')
    pressPadKey('3')
    pressPadKey('backspace')
    pressPadKey('2')
    expect(box()).toBe('12')
    pressPadKey('submit')
    expect(onAnswer).toHaveBeenCalledTimes(1)
    expect(padState().enabled).toBe(false)
  })

  it('the pad’s abacus face (A44): the beads fill the box, ⌫ clears it, ✓ sends the beads', () => {
    const { onAnswer } = renderView({ pad: true, face: 'abacus' })
    expect(padFace()).toBe('abacus')
    expect(padAbacus()?.getAttribute('data-columns')).toBe('1')
    moveBeads(9)
    expect(box()).toBe('9')
    pressPadKey('backspace')
    expect(box()).toBe('')
    moveBeads(7)
    pressPadKey('submit')
    expect(onAnswer).toHaveBeenCalledTimes(1)
    expect(onAnswer.mock.calls[0][0]).toMatchObject({ slotId: 't0', studentAnswer: 7 })
  })

  it('an empty box sends nothing; letters are not taken', () => {
    const { onAnswer } = renderView()
    press('Enter')
    type('ab')
    press('Enter')
    expect(onAnswer).not.toHaveBeenCalled()
    expect(box()).toBe('')
  })

  it('a wrong answer is sent as typed; keys during the feedback or the slide send nothing', () => {
    const { onAnswer } = renderView()
    type('7')
    press('Enter')
    expect(onAnswer.mock.calls[0][0]).toMatchObject({ slotId: 't0', studentAnswer: 7 })
    expect(root()?.getAttribute('data-phase')).toBe('showingFeedback')
    type('6')
    press('Enter')
    expect(onAnswer).toHaveBeenCalledTimes(1)
  })

  it('a right answer moves on to the next line', () => {
    const { onAnswer } = renderView()
    type('6')
    press('Enter')
    tick(500)
    tick(150)
    expect(root()?.getAttribute('data-phase')).toBe('transitioning')
    type('12')
    press('Enter')
    expect(onAnswer).toHaveBeenCalledTimes(1)
    finishSlide()
    expect(itemOnScreen()).toBe('t1')
    expect(box()).toBe('')
    type('12')
    press('Enter')
    expect(onAnswer).toHaveBeenCalledTimes(2)
    expect(onAnswer.mock.calls[1][0]).toMatchObject({ slotId: 't1', studentAnswer: 12 })
  })

  it('level 6: the time-up at 5 s is one try, a timeout, whatever was half typed', () => {
    const { onAnswer } = renderView({ level: 6 })
    expect(document.querySelector('[data-element="times-tables-clock"]')).not.toBeNull()
    type('1')
    tick(4999)
    expect(onAnswer).not.toHaveBeenCalled()
    tick(1)
    expect(onAnswer).toHaveBeenCalledTimes(1)
    expect(onAnswer.mock.calls[0][0].outcome).toBe('timeout')
    press('Enter')
    expect(onAnswer).toHaveBeenCalledTimes(1)
  })

  it('level 5: no clock; the line waits', () => {
    const { onAnswer } = renderView({ level: 5 })
    expect(document.querySelector('[data-element="times-tables-clock"]')).toBeNull()
    tick(60_000)
    expect(onAnswer).not.toHaveBeenCalled()
  })

  it('sends nothing while the item is not showing, and its clock waits', () => {
    const { onAnswer, cover } = renderView({ covered: true })
    expect(root()?.getAttribute('data-listening')).toBe('false')
    type('6')
    press('Enter')
    tick(60_000)
    expect(onAnswer).not.toHaveBeenCalled()
    cover(false)
    type('6')
    press('Enter')
    expect(onAnswer).toHaveBeenCalledTimes(1)
  })

  it('gives one try for Enter and the time-up in the same tick', () => {
    const { onAnswer } = renderView()
    type('6')
    tick(4999)
    act(() => {
      fireEvent.keyDown(document, { key: 'Enter' })
      vi.advanceTimersByTime(1)
    })
    expect(onAnswer).toHaveBeenCalledTimes(1)
    expect(onAnswer.mock.calls[0][0].outcome).not.toBe('timeout')
  })
})

describe('TimesTablesItemView — a digit typed elsewhere is not an answer', () => {
  it('ignores a digit typed into a field, or with ctrl, meta or alt held', () => {
    renderView()
    const input = document.createElement('input')
    document.body.appendChild(input)
    press('4', {}, input)
    press('4', { ctrlKey: true })
    press('4', { metaKey: true })
    press('4', { altKey: true })
    expect(box()).toBe('')
    press('4', {}, document.body)
    expect(box()).toBe('4')
  })

  it('names what takes typing', () => {
    expect(isTypingTarget(document.createElement('input'))).toBe(true)
    expect(isTypingTarget(document.createElement('div'))).toBe(false)
    expect(isTypingTarget(null)).toBe(false)
  })
})

describe('TimesTablesItemView — what a screen reader hears', () => {
  const announced = () =>
    document.querySelector('[data-element="times-tables-announce"]')?.textContent ?? null

  it('names the line in words and the box as the answer field; the clock bar is hidden', () => {
    renderView()
    expect(document.querySelector('[data-element="times-tables-spoken"]')?.textContent).toBe(
      '2 times 3'
    )
    const field = document.querySelector('[data-element="times-tables-answer"]')
    expect(field?.getAttribute('role')).toBe('textbox')
    expect(field?.getAttribute('aria-label')).toBe('Answer')
    expect(field?.getAttribute('aria-readonly')).toBe('true')
    expect(
      document.querySelector('[data-element="times-tables-clock"]')?.getAttribute('aria-hidden')
    ).toBe('true')
  })

  it('a polite live region says nothing until a try settles, then the verdict (the answer only where the screen shows it)', () => {
    renderView()
    const region = document.querySelector('[data-element="times-tables-announce"]')
    // An <output>: the status role
    expect(region?.tagName).toBe('OUTPUT')
    expect(region?.getAttribute('aria-live')).toBe('polite')
    expect(announced()).toBe('')
    type('7')
    press('Enter')
    expect(announced()).toBe('Not quite.')
  })

  it('says the time-up when the clock runs out', () => {
    const first = renderView()
    tick(5000)
    expect(first.onAnswer).toHaveBeenCalledTimes(1)
    expect(announced()).toBe("Time's up.")
  })

  it('says Right. for a right answer', () => {
    renderView()
    type('6')
    press('Enter')
    expect(announced()).toBe('Right.')
  })
})
