import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SessionPart, SlotResult } from '@/db/schema/session-plans'
import { type FocusLightState, type UseFocusLightOptions, useFocusLight } from '../useFocusLight'

vi.mock('../practiceSounds', () => ({
  practiceSounds: { right: vi.fn(), call: vi.fn(), unlock: vi.fn() },
}))

const parts = [
  { partNumber: 1, type: 'abacus', format: 'vertical', useAbacus: true, slots: [] },
] as unknown as SessionPart[]
const saved = (over: Partial<SlotResult>): SlotResult =>
  ({ partNumber: 1, isCorrect: true, responseTimeMs: 4_000, hadHelp: false, ...over }) as SlotResult

/** Two right tries saved: light 2, no pace yet (the stall time is 30 s) */
const before = [saved({ tryId: 'a' }), saved({ tryId: 'b' })]
const T0 = new Date(2026, 11, 5, 16, 0, 0).getTime()

function setup() {
  const shown: number[] = []
  const onChange = (s: FocusLightState) => shown.push(s.level)
  const base: UseFocusLightOptions = {
    parts,
    results: before,
    outboxTries: [],
    current: { tryId: 'c', startTime: T0, accumulatedPauseMs: 0, presentation: 'abacus' },
    cueAllowed: true,
    paused: false,
    helpOpen: false,
    answer: '',
    onChange,
  }
  const hook = renderHook((props: UseFocusLightOptions) => useFocusLight(props), {
    initialProps: base,
  })
  /** The level never rises (nor do these cases give a right answer that may raise it) */
  const neverRose = () => shown.every((level, i) => i === 0 || level <= shown[i - 1])
  return { hook, base, shown, neverRose }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(T0)
})
afterEach(() => {
  vi.useRealTimers()
})

describe('useFocusLight: the live stall on the problem’s own clock', () => {
  it('a pause stops the clock: no drop while paused, the drop on time after the resume, no pop back up', () => {
    const { hook, base, neverRose } = setup()
    expect(hook.result.current.level).toBe(2)
    act(() => vi.advanceTimersByTime(20_000))
    // paused at 20 s for a minute: the clock stands at 20 s
    hook.rerender({ ...base, paused: true })
    act(() => vi.advanceTimersByTime(60_000))
    expect(hook.result.current.level).toBe(2)
    // the resume folds the minute in
    hook.rerender({
      ...base,
      current: { ...base.current!, accumulatedPauseMs: 60_000 },
    })
    act(() => vi.advanceTimersByTime(9_000))
    expect(hook.result.current.level).toBe(2)
    act(() => vi.advanceTimersByTime(2_000))
    expect(hook.result.current.level).toBe(1)
    // the try lands at 35 s of its own clock: over the stall time, the same level
    hook.rerender({
      ...base,
      current: null,
      results: [...before, saved({ tryId: 'c', responseTimeMs: 35_000 })],
    })
    expect(hook.result.current.level).toBe(1)
    expect(neverRose()).toBe(true)
  })

  it('a hidden tab stops the clock too', () => {
    const { hook, base } = setup()
    act(() => vi.advanceTimersByTime(20_000))
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    act(() => vi.advanceTimersByTime(60_000))
    expect(hook.result.current.level).toBe(2)
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
      hook.rerender({ ...base, current: { ...base.current!, accumulatedPauseMs: 60_000 } })
    })
    act(() => vi.advanceTimersByTime(9_000))
    expect(hook.result.current.level).toBe(2)
    act(() => vi.advanceTimersByTime(2_000))
    expect(hook.result.current.level).toBe(1)
  })

  it('help opened on the try cancels its drop: the light holds through help and when it lands', () => {
    const { hook, base, neverRose } = setup()
    act(() => vi.advanceTimersByTime(5_000))
    hook.rerender({ ...base, helpOpen: true })
    act(() => vi.advanceTimersByTime(60_000))
    expect(hook.result.current.level).toBe(2)
    // help closes, the kid answers wrong at 70 s: help used holds
    hook.rerender({ ...base, helpOpen: false })
    act(() => vi.advanceTimersByTime(5_000))
    expect(hook.result.current.level).toBe(2)
    hook.rerender({
      ...base,
      current: null,
      results: [
        ...before,
        saved({ tryId: 'c', isCorrect: false, hadHelp: true, responseTimeMs: 70_000 }),
      ],
    })
    expect(hook.result.current.level).toBe(2)
    expect(neverRose()).toBe(true)
  })

  it('an idle-capped try is tested by its raw time: the level does not move when the screen’s verdict or the save lands', () => {
    const { hook, base, shown, neverRose } = setup()
    act(() => vi.advanceTimersByTime(31_000))
    expect(hook.result.current.level).toBe(1)
    // answered right at 50 s, recorded capped at 20 s (raw 50 s)
    const timing = {
      responseTimeMs: 20_000,
      responseTimeMsRaw: 50_000,
      wasIdleCapped: true,
      capReason: 'idle-exceeded' as const,
    }
    act(() => {
      hook.result.current.onVerdict(true, {
        tryId: 'c',
        isCorrect: true,
        responseTimeMs: timing.responseTimeMs,
        stallTestMs: timing.responseTimeMsRaw,
        hadHelp: false,
        presentation: 'abacus',
      })
    })
    hook.rerender({ ...base, current: null, outboxTries: [{ tryId: 'c' }] })
    expect(hook.result.current.level).toBe(1)
    hook.rerender({
      ...base,
      current: null,
      outboxTries: [{ tryId: 'c' }],
      results: [...before, saved({ tryId: 'c', ...timing })],
    })
    expect(hook.result.current.level).toBe(1)
    expect(shown.at(-1)).toBe(1)
    expect(neverRose()).toBe(true)
  })
})

describe('useFocusLight: the stall cue hears every route of input', () => {
  it('an answer set without a tap or key (the camera, the remote) ends the cue and restarts the quiet', () => {
    const { hook, base } = setup()
    act(() => vi.advanceTimersByTime(30_000))
    expect(hook.result.current.stalled).toBe(true)
    hook.rerender({ ...base, answer: '7' })
    expect(hook.result.current.stalled).toBe(false)
  })
})
