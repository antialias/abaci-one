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

function multiplyPlan(level: number): SessionPlan {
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
  } as unknown as SessionPlan
}

function renderView(level: number) {
  const onAnswer = vi.fn((_r: unknown) => new Promise<RecordReply | null>(() => {}))
  const onPause = vi.fn()
  const client = new QueryClient()
  render(
    <QueryClientProvider client={client}>
      <SessionShell
        plan={multiplyPlan(level)}
        student={student}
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
