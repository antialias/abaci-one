/**
 * Counting by's item view (counting by T10), in the real shell (its answer
 * channel and lifecycle), every write held so a try's count is the shell's
 * `onAnswer` calls, on fake timers. The first item shows the set gate
 * (C80); its button opens the prompt and the prompt's button the answer
 * box; Enter sends an integer; the item after a wrong check-in opens on the
 * gate and its clock starts at the tap; a timed check-in's value goes on
 * the attempt and is sent on the check-in; a key sent to a field is ignored.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SessionShell } from '@/components/practice/session/SessionShell'
import type { RecordReply } from '@/components/practice/session/sessionKind'
import type { SessionPlan } from '@/db/schema/session-plans'
import { tenProblemSession } from '@/test/fixtures/session-report'
import { answeredWordsOf } from '../browser/ItemView'
import { budgetMs, IDLE_PAUSE_MS } from '../browser/useStretchClock'
import type { CountingPart } from '../content'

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
    captureTrainingColumns: vi.fn(),
    setVisionRemoteSession: vi.fn(),
  }),
}))
vi.mock('@/hooks/useSessionPlan', () => ({
  useSetRemoteCameraSession: () => ({ mutate: vi.fn() }),
}))
vi.mock('@/components/practice/input/NumericKeypad', () => ({ NumericKeypad: () => null }))
vi.mock('@/components/practice/input/useDeviceDetection', async (importActual) => ({
  ...(await importActual<typeof import('@/components/practice/input/useDeviceDetection')>()),
  useHasPhysicalKeyboard: () => true,
}))

const student = { id: 'kid-1', name: 'Kid', emoji: '🦊', color: 'blue' }

// One run, adding 3 from 12: c0 passes 20 at 21 (3 additions), c1 passes 29
// at 30 (3 more), c2 passes 38 at 39
function countingPlan(): SessionPlan {
  const part: CountingPart = {
    kind: 'counting_by',
    presentation: 'chain',
    partNumber: 1,
    content: {
      level: 1,
      secondsPerAddition: 6,
      runs: [{ chain: { shape: 'same', step: 3 }, direction: 'up', start: 12, skills: [] }],
      items: [
        { itemId: 'c0', run: 0, from: 0, count: 3, cue: { cue: 'pass', target: 20 } },
        { itemId: 'c1', run: 0, from: 3, count: 6, cue: { cue: 'pass', target: 29 } },
        { itemId: 'c2', run: 0, from: 6, count: 9, cue: { cue: 'pass', target: 38 } },
      ],
    },
  } as unknown as CountingPart
  return {
    ...tenProblemSession().plan,
    id: 'counting-view-plan',
    parts: [part],
    currentPartIndex: 0,
    results: [],
    partStates: {},
  } as unknown as SessionPlan
}

type Sent = {
  slotId: string
  studentAnswer: number
  responseTimeMs: number
  payload?: { kind?: string; timed?: { atMs: number; value: number }[] }
}

function renderView() {
  const onAnswer = vi.fn((_r: Sent) => new Promise<RecordReply | null>(() => {}))
  const onPause = vi.fn()
  const client = new QueryClient()
  const plan = countingPlan()
  render(
    <QueryClientProvider client={client}>
      <SessionShell
        plan={plan}
        student={student}
        onAnswer={onAnswer}
        onEndEarly={vi.fn()}
        onPause={onPause}
      />
    </QueryClientProvider>
  )
  return { onAnswer, onPause }
}

const setHidden = (hidden: boolean) =>
  act(() => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => (hidden ? 'hidden' : 'visible'),
    })
    document.dispatchEvent(new Event('visibilitychange'))
  })

const root = () => document.querySelector('[data-component="active-session"]')
const stage = () => root()?.getAttribute('data-stage')
const text = (element: string) =>
  document.querySelector(`[data-element="${element}"]`)?.textContent ?? null
const itemOnScreen = () =>
  document.querySelector('[data-element="problem-container"]')?.getAttribute('data-item-id')
const tap = (action: string) =>
  act(() => {
    const button = document.querySelector(`[data-action="${action}"]`)
    if (!button) throw new Error(`no ${action} button`)
    fireEvent.click(button)
  })
const press = (key: string, target: Document | Element = document) =>
  act(() => {
    fireEvent.keyDown(target, { key })
  })
const type = (value: string) => {
  for (const key of value) press(key)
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
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
    configurable: true,
    get: () => 300,
  })
})
afterEach(() => {
  vi.useRealTimers()
  Reflect.deleteProperty(HTMLElement.prototype, 'offsetWidth')
  Reflect.deleteProperty(document, 'visibilityState')
})

describe('CountingItemView', () => {
  it("opens on the set gate; its button shows the prompt, the prompt's the answer box; Enter sends an integer", () => {
    const { onAnswer } = renderView()
    expect(stage()).toBe('gate')
    expect(text('counting-gate')).toBe('Set your abacus to 12.')
    // No typing before the answer box
    type('21')
    press('Enter')
    expect(onAnswer).not.toHaveBeenCalled()

    tap('counting-set')
    expect(stage()).toBe('prompt')
    expect(text('counting-on')).toBe("You're on 12.")
    expect(text('counting-cue')).toBe('Keep adding 3 until you pass 20.')

    tap('counting-cue')
    expect(stage()).toBe('entry')
    expect(text('counting-ask')).toBe('What does your abacus show?')
    type('21')
    expect(text('counting-answer')).toContain('21')
    press('Enter')
    expect(onAnswer).toHaveBeenCalledTimes(1)
    const sent = onAnswer.mock.calls[0][0]
    expect(sent).toMatchObject({ slotId: 'c0', studentAnswer: 21 })
    expect(Number.isInteger(sent.studentAnswer)).toBe(true)
    expect(sent.payload).toEqual({ kind: 'counting_by', presentation: 'chain' })
  })

  it('a right check-in: the next stretch opens on its prompt, no gate', () => {
    renderView()
    tap('counting-set')
    tap('counting-cue')
    type('21')
    press('Enter')
    tick(500)
    tick(150)
    finishSlide()
    expect(itemOnScreen()).toBe('c1')
    expect(stage()).toBe('prompt')
    expect(text('counting-on')).toBe("You're on 21.")
  })

  it('after a wrong check-in the next stretch opens on the gate, and its clock starts at the tap', () => {
    const { onAnswer } = renderView()
    tap('counting-set')
    tap('counting-cue')
    type('24')
    press('Enter')
    expect(text('counting-slip')).toContain('One too many.')
    expect(text('counting-slip')).toContain('Set 21 and carry on.')
    tick(1500)
    tick(150)
    finishSlide()
    expect(itemOnScreen()).toBe('c1')
    expect(stage()).toBe('gate')
    expect(text('counting-gate')).toBe('Set your abacus to 21.')

    // A minute on the gate is not the stretch's time
    tick(60_000)
    tap('counting-set')
    expect(text('counting-on')).toBe("You're on 21.")
    tick(4_000)
    tap('counting-cue')
    type('30')
    press('Enter')
    expect(onAnswer).toHaveBeenCalledTimes(2)
    expect(onAnswer.mock.calls[1][0].slotId).toBe('c1')
    expect(onAnswer.mock.calls[1][0].responseTimeMs).toBe(4_000)
  })

  it('a timed check-in: its value goes on the attempt and is sent with the check-in', () => {
    const { onAnswer } = renderView()
    tap('counting-set')
    // 3 additions at 6 s: the timer is due at 46 s
    tick(budgetMs(6, 3) - 1)
    expect(stage()).toBe('prompt')
    tick(1)
    expect(stage()).toBe('timed')
    expect(text('counting-timed')).toBe('Where are you now?')
    type('15')
    press('Enter')
    expect(stage()).toBe('timed-on')
    expect(text('counting-timed-on')).toContain('On track. Keep going until you pass 20.')
    tick(1500)
    expect(stage()).toBe('prompt')
    expect(onAnswer).not.toHaveBeenCalled()

    tap('counting-cue')
    type('21')
    press('Enter')
    expect(onAnswer).toHaveBeenCalledTimes(1)
    expect(onAnswer.mock.calls[0][0].payload?.timed).toEqual([{ atMs: budgetMs(6, 3), value: 15 }])
  })

  it('a timed check-in off the way names the value to set', () => {
    renderView()
    tap('counting-set')
    tick(budgetMs(6, 3))
    type('17')
    press('Enter')
    expect(stage()).toBe('timed-off')
    expect(text('counting-timed-off')).toContain("17 isn't on the way.")
    expect(text('counting-timed-off')).toContain('Set 18 and carry on.')
    tap('counting-set')
    expect(stage()).toBe('prompt')
  })

  it('a key sent to a field is not an answer', () => {
    const { onAnswer } = renderView()
    tap('counting-set')
    tap('counting-cue')
    const input = document.createElement('input')
    document.body.appendChild(input)
    press('2', input)
    press('1', input)
    press('Enter', input)
    expect(onAnswer).not.toHaveBeenCalled()
    expect(text('counting-answer')?.trim()).not.toContain('21')
    type('21')
    press('Enter')
    expect(onAnswer).toHaveBeenCalledTimes(1)
  })

  it('after a timed check-in the prompt names where the kid is now: on the way, and after C79', () => {
    renderView()
    tap('counting-set')
    tick(budgetMs(6, 3))
    type('15')
    press('Enter')
    tick(1500)
    expect(stage()).toBe('prompt')
    expect(text('counting-on')).toBe("You're on 15.")
    // The second timer: 2 additions left from 15
    tick(budgetMs(6, 2))
    expect(stage()).toBe('timed')
    type('17')
    press('Enter')
    expect(stage()).toBe('timed-off')
    tap('counting-set')
    expect(text('counting-on')).toBe("You're on 18.")
  })

  it('a timed check-in at the target is the stretch check-in, sent as its answer', () => {
    const { onAnswer } = renderView()
    tap('counting-set')
    tick(budgetMs(6, 3))
    type('21')
    press('Enter')
    expect(onAnswer).toHaveBeenCalledTimes(1)
    expect(onAnswer.mock.calls[0][0]).toMatchObject({ slotId: 'c0', studentAnswer: 21 })
    expect(onAnswer.mock.calls[0][0].payload).toEqual({
      kind: 'counting_by',
      presentation: 'chain',
    })
    expect(text('counting-on-track')).toBe('On track, keep going.')
  })

  it('a timed check-in past the target is sent too, and judged one too many', () => {
    const { onAnswer } = renderView()
    tap('counting-set')
    tick(budgetMs(6, 3))
    type('24')
    press('Enter')
    expect(onAnswer).toHaveBeenCalledTimes(1)
    expect(onAnswer.mock.calls[0][0].studentAnswer).toBe(24)
    expect(text('counting-slip')).toContain('One too many.')
  })

  it('the idle pause: a timed card left 90 s pauses the session once, as an auto-timeout', () => {
    const { onPause } = renderView()
    tap('counting-set')
    tick(budgetMs(6, 3))
    expect(stage()).toBe('timed')
    tick(IDLE_PAUSE_MS - 1)
    expect(onPause).not.toHaveBeenCalled()
    tick(1)
    expect(onPause).toHaveBeenCalledTimes(1)
    expect(onPause.mock.calls[0][0]).toMatchObject({ reason: 'auto-timeout' })
    tick(10 * IDLE_PAUSE_MS)
    expect(onPause).toHaveBeenCalledTimes(1)
  })

  it('the clock stops while the tab is hidden and re-arms in full when it shows again', () => {
    renderView()
    tap('counting-set')
    tick(40_000)
    setHidden(true)
    tick(100_000)
    expect(stage()).toBe('prompt')
    setHidden(false)
    tick(budgetMs(6, 3) - 1)
    expect(stage()).toBe('prompt')
    tick(1)
    expect(stage()).toBe('timed')
  })

  it('a live region reads the timer card and the answer card', () => {
    renderView()
    tap('counting-set')
    expect(text('counting-live')).toBe('')
    tick(budgetMs(6, 3))
    expect(text('counting-live')).toBe('Where are you now? Type what your abacus shows.')
    type('15')
    press('Enter')
    expect(text('counting-live')).toBe('On track. Keep going until you pass 20.')
    tick(1500)
    tap('counting-cue')
    type('24')
    press('Enter')
    expect(text('counting-live')).toBe('One too many. You passed 20 at 21. Set 21 and carry on.')
    const live = document.querySelector('[data-element="counting-live"]')
    expect(live?.getAttribute('aria-live')).toBe('polite')
  })

  it('focus moves to each stage main control; the answer box is named by its question', () => {
    renderView()
    const focused = () => document.activeElement
    expect(focused()?.getAttribute('data-action')).toBe('counting-set')
    tap('counting-set')
    expect(focused()?.getAttribute('data-action')).toBe('counting-cue')
    tap('counting-cue')
    expect(focused()?.getAttribute('data-element')).toBe('counting-answer')
    expect(focused()?.getAttribute('aria-label')).toBe('What does your abacus show?')
  })

  it('with no on-screen keypad a Submit button sends the check-in', () => {
    const { onAnswer } = renderView()
    tap('counting-set')
    expect(document.querySelector('[data-action="submit"]')).toBeNull()
    tap('counting-cue')
    const submit = document.querySelector('[data-action="submit"]') as HTMLButtonElement
    expect(submit.textContent).toBe('Submit')
    expect(submit.disabled).toBe(true)
    type('21')
    tap('submit')
    expect(onAnswer).toHaveBeenCalledTimes(1)
  })
})

describe('answeredWordsOf: the stored verdict against the screen own reading', () => {
  const run = { chain: { shape: 'same' as const, step: 3 }, direction: 'up' as const, start: 12 }
  const item = {
    itemId: 'c0',
    run: 0,
    from: 0,
    count: 3,
    cue: { cue: 'pass' as const, target: 20 },
  }
  it('stored wrong where the screen read right: only the way on, nothing from the reading', () => {
    expect(answeredWordsOf(run, item, '21', 'incorrect')).toEqual({ title: 'Set 21 and carry on.' })
  })
  it('a slip the screen read: its three lines; a right one: none', () => {
    expect(answeredWordsOf(run, item, '24', 'incorrect')?.line).toBe('You passed 20 at 21.')
    expect(answeredWordsOf(run, item, '21', 'correct')).toBeNull()
  })
})
