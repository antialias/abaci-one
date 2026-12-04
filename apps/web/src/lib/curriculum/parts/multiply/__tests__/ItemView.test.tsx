/**
 * Multiply's item view (multiply-divide T17, §10): its own idle pause, at
 * `max(90 s, 3 × secondsPerItem)` with no key, box tap or help step, and
 * restarted by a key press; and last time's slip line read from the plan's
 * results. Rendered in the real shell (its answer channel and lifecycle),
 * every write held. Fake timers: nothing here waits on a real clock.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SessionShell } from '@/components/practice/session/SessionShell'
import type { RecordReply } from '@/components/practice/session/sessionKind'
import type { SessionPlan, SlotResult } from '@/db/schema/session-plans'
import { tenProblemSession } from '@/test/fixtures/session-report'
import {
  padState,
  pressPadKey,
  renderWithAnswerPad,
} from '@/components/practice/input/__tests__/testPad'
import { lastSlipLineOf } from '../browser/ItemView'
import type { MultiplyPart } from '../content'
import { idlePauseMsOf } from '../levels'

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
    setBottomOffset: vi.fn(),
    setRightOffset: vi.fn(),
  }),
}))
vi.mock('@/hooks/useSessionPlan', () => ({
  useSetRemoteCameraSession: () => ({ mutate: vi.fn() }),
}))

const student = { id: 'kid-1', name: 'Kid', emoji: '🦊', color: 'blue' }

/** The retry round: m0 answered wrong, m1 right; m0 comes back */
const IN_RETRY = {
  results: [
    { partNumber: 1, slotId: 'm0', slotIndex: 0, isCorrect: false, studentAnswer: 920 },
    { partNumber: 1, slotId: 'm1', slotIndex: 1, isCorrect: true, studentAnswer: 56 },
  ],
  partStates: {
    0: {
      slotIndex: 2,
      retry: {
        currentEpoch: 1,
        pendingRetries: [],
        currentEpochItems: [{ slotId: 'm0', originalSlotIndex: 0, epochNumber: 1 }],
        currentRetryIndex: 0,
      },
    },
  },
}

function multiplyPlan(level: number, over: object = {}): SessionPlan {
  const part: MultiplyPart = {
    kind: 'multiply',
    presentation: 'multiply',
    partNumber: 1,
    content: {
      level,
      rods: 5,
      items: [
        { itemId: 'm0', a: 23, b: 4 },
        { itemId: 'm1', a: 7, b: 8 },
      ],
    },
  }
  return {
    ...tenProblemSession().plan,
    id: 'multiply-view-plan',
    parts: [part],
    currentPartIndex: 0,
    results: [],
    partStates: {},
    ...over,
  } as unknown as SessionPlan
}

function renderView(
  level: number,
  opts: { plan?: object; redo?: { itemId: string; linearIndex: number }; pad?: boolean } = {}
) {
  const onAnswer = vi.fn((_r: unknown) => new Promise<RecordReply | null>(() => {}))
  const onPause = vi.fn()
  const client = new QueryClient()
  ;(opts.pad ? renderWithAnswerPad : render)(
    <QueryClientProvider client={client}>
      <SessionShell
        plan={multiplyPlan(level, opts.plan)}
        student={student}
        redoState={
          opts.redo
            ? {
                isActive: true,
                partIndex: 0,
                itemId: opts.redo.itemId,
                linearIndex: opts.redo.linearIndex,
                originalResult: IN_RETRY.results[1] as unknown as SlotResult,
              }
            : null
        }
        onRecordRedo={vi.fn(() => new Promise<RecordReply | null>(() => {}))}
        onRedoComplete={vi.fn()}
        onCancelRedo={vi.fn()}
        onAnswer={onAnswer}
        onEndEarly={vi.fn()}
        onPause={onPause}
      />
    </QueryClientProvider>
  )
  return { onAnswer, onPause }
}

const press = (key: string) =>
  act(() => {
    fireEvent.keyDown(document, { key })
  })
const tick = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms)
  })

beforeEach(() => {
  vi.useFakeTimers()
  spring.onRest = null
})
afterEach(() => {
  vi.useRealTimers()
})

describe('MultiplyItemView — its own idle pause (T17)', () => {
  it('is max(90 s, 3 × secondsPerItem): 90 s at level 1 (20 s), 180 s at level 8 (60 s)', () => {
    expect(idlePauseMsOf(1)).toBe(90_000)
    expect(idlePauseMsOf(7)).toBe(150_000)
    expect(idlePauseMsOf(8)).toBe(180_000)
  })

  it('pauses after the idle time with no key', () => {
    const { onPause } = renderView(1)
    tick(89_999)
    expect(onPause).not.toHaveBeenCalled()
    tick(1)
    expect(onPause).toHaveBeenCalledTimes(1)
    expect(onPause.mock.calls[0][0]).toMatchObject({ reason: 'auto-timeout' })
  })

  it('a key press restarts it', () => {
    const { onPause, onAnswer } = renderView(8)
    tick(179_000)
    press('9')
    tick(179_000)
    expect(onPause).not.toHaveBeenCalled()
    tick(1_000)
    expect(onPause).toHaveBeenCalledTimes(1)
    expect(onAnswer).not.toHaveBeenCalled()
  })

  it('sends the typed product, and the item and kind on the payload', () => {
    const { onAnswer } = renderView(5)
    press('9')
    press('2')
    press('Enter')
    expect(onAnswer).toHaveBeenCalledTimes(1)
    expect(onAnswer.mock.calls[0][0]).toMatchObject({
      slotId: 'm0',
      studentAnswer: 92,
      hadHelp: false,
      payload: { kind: 'multiply', presentation: 'multiply' },
    })
  })
})

describe('Show me (MU4): only on an item that came back', () => {
  const showMe = () => document.querySelector('[data-action="show-me"]')
  const problem = () =>
    document.querySelector('[data-element="problem-container"]')?.getAttribute('data-item-id')

  it('absent on a first try', () => {
    renderView(5)
    tick(5_000)
    expect(problem()).toBe('m0')
    expect(showMe()).toBeNull()
  })

  it('present on a retry', () => {
    renderView(5, { plan: IN_RETRY })
    tick(5_000)
    expect(problem()).toBe('m0')
    expect(showMe()).not.toBeNull()
  })

  it("the answer pad: bound while the item listens; while Show me is open the pad's region yields to it", () => {
    const { onAnswer } = renderView(5, { plan: IN_RETRY, pad: true })
    tick(5_000)
    expect(padState()).toEqual({ keys: 'full', enabled: true, collapsed: false })
    act(() => {
      fireEvent.click(showMe() as Element)
    })
    expect(padState()).toEqual({ keys: 'none', enabled: false, collapsed: true })
    act(() => {
      fireEvent.click(document.querySelector('[data-action="step-help-close"]') as Element)
    })
    expect(padState()).toEqual({ keys: 'full', enabled: true, collapsed: false })
    pressPadKey('9')
    pressPadKey('2')
    pressPadKey('submit')
    expect(onAnswer).toHaveBeenCalledTimes(1)
  })

  it('absent on a redo, even of the item that came back', () => {
    renderView(5, { plan: IN_RETRY, redo: { itemId: 'm0', linearIndex: 0 } })
    tick(5_000)
    expect(problem()).toBe('m0')
    // The do-over, not the retry: no retry badge, no Show me
    expect(document.querySelector('[data-element="retry-indicator"]')).toBeNull()
    expect(showMe()).toBeNull()
  })
})

describe('the idle clock and the tab', () => {
  const setHidden = (hidden: boolean) =>
    act(() => {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => (hidden ? 'hidden' : 'visible'),
      })
      document.dispatchEvent(new Event('visibilitychange'))
    })
  afterEach(() => setHidden(false))

  it('pauses while the tab is hidden, and starts over when it shows', () => {
    const { onPause } = renderView(1)
    tick(60_000)
    setHidden(true)
    tick(200_000)
    expect(onPause).not.toHaveBeenCalled()
    setHidden(false)
    tick(89_999)
    expect(onPause).not.toHaveBeenCalled()
    tick(1)
    expect(onPause).toHaveBeenCalledTimes(1)
  })
})

describe('last time (MU5)', () => {
  const plan = multiplyPlan(5)
  const tryOf = (slotId: string, studentAnswer: number, slip?: string) =>
    ({
      partNumber: 1,
      slotId,
      studentAnswer,
      payload: { kind: 'multiply', ...(slip ? { slip } : {}) },
    }) as unknown as SlotResult

  it("reads the item's newest earlier try's stored slip", () => {
    const withSlip = { ...plan, results: [tryOf('m0', 920, 'rod-off'), tryOf('m1', 50)] }
    expect(lastSlipLineOf(withSlip, 0, 'm0', { a: 23, b: 4 })).toBe(
      'Last time: right digits, wrong rod: the answer ends on the very last rod.'
    )
    // The newest try named none: no line
    expect(lastSlipLineOf(withSlip, 0, 'm1', { a: 7, b: 8 })).toBeNull()
    expect(
      lastSlipLineOf(
        { ...plan, results: [tryOf('m0', 920, 'rod-off'), tryOf('m0', 91)] },
        0,
        'm0',
        { a: 23, b: 4 }
      )
    ).toBeNull()
  })
})
