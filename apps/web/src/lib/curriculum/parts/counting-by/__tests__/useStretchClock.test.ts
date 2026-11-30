/**
 * Counting by's check-in timer (counting by CB5, T9), on fake timers: the
 * budget from the pace and the additions left; it stops when not showing
 * and re-arms in full; it re-arms from the on-chain index after a timed
 * check-in; never a fourth; the 90 s idle pause fires once.
 */

import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { budgetMs, IDLE_PAUSE_MS, MIN_BUDGET_MS, useStretchClock } from '../browser/useStretchClock'

type Props = Parameters<typeof useStretchClock>[0]

function setup(over: Partial<Props> = {}) {
  const onDue = vi.fn()
  const onIdle = vi.fn()
  const initial: Props = {
    runKey: 't1',
    running: true,
    secondsPerAddition: 6,
    remainingAdditions: 3,
    timedSoFar: 0,
    onDue,
    idle: false,
    idleKey: 'a',
    onIdle,
    ...over,
  }
  const hook = renderHook((p: Props) => useStretchClock(p), { initialProps: initial })
  const set = (next: Partial<Props>) => {
    Object.assign(initial, next)
    hook.rerender({ ...initial })
  }
  return { onDue, onIdle, set }
}

const tick = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms)
  })

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('budgetMs (CB5.2)', () => {
  it('twice the pace for the additions left plus 10 s, never under 20 s', () => {
    expect(budgetMs(6, 3)).toBe(3 * 6 * 2 * 1000 + 10_000)
    expect(budgetMs(7, 5)).toBe(80_000)
    expect(budgetMs(1, 3)).toBe(MIN_BUDGET_MS)
    expect(budgetMs(6, 0)).toBe(MIN_BUDGET_MS)
    expect(budgetMs(6, -2)).toBe(MIN_BUDGET_MS)
  })
})

describe('useStretchClock', () => {
  it('fires once at the budget, with the try it is for', () => {
    const { onDue } = setup()
    tick(46_000 - 1)
    expect(onDue).not.toHaveBeenCalled()
    tick(1)
    expect(onDue).toHaveBeenCalledTimes(1)
    expect(onDue).toHaveBeenCalledWith('t1')
    tick(200_000)
    expect(onDue).toHaveBeenCalledTimes(1)
  })

  it('stops when the prompt is not showing, and re-arms in full when it is again', () => {
    const { onDue, set } = setup()
    tick(40_000)
    set({ running: false })
    tick(100_000)
    expect(onDue).not.toHaveBeenCalled()
    set({ running: true })
    tick(45_999)
    expect(onDue).not.toHaveBeenCalled()
    tick(1)
    expect(onDue).toHaveBeenCalledTimes(1)
  })

  it('re-arms from the last known index after a timed check-in', () => {
    // The card is up (not running); the kid was on the way, one addition left
    const { onDue, set } = setup()
    tick(46_000)
    expect(onDue).toHaveBeenCalledTimes(1)
    set({ running: false })
    set({ running: true, timedSoFar: 1, remainingAdditions: 1 })
    tick(21_999)
    expect(onDue).toHaveBeenCalledTimes(1)
    tick(1)
    expect(onDue).toHaveBeenCalledTimes(2)
  })

  it('never a fourth timed check-in', () => {
    const { onDue, set } = setup({ secondsPerAddition: 1, remainingAdditions: 1 })
    for (let k = 1; k <= 3; k++) {
      tick(MIN_BUDGET_MS)
      expect(onDue).toHaveBeenCalledTimes(k)
      set({ running: false })
      set({ running: true, timedSoFar: k })
    }
    tick(10 * 60_000)
    expect(onDue).toHaveBeenCalledTimes(3)
  })

  it('no clock without a try', () => {
    const { onDue } = setup({ runKey: undefined })
    tick(10 * 60_000)
    expect(onDue).not.toHaveBeenCalled()
  })

  it('a timed card left untouched 90 s pauses once; a key or a resume starts the wait again', () => {
    const { onIdle, set } = setup({ running: false, idle: true })
    tick(IDLE_PAUSE_MS - 1)
    set({ idleKey: 'b' })
    tick(IDLE_PAUSE_MS - 1)
    expect(onIdle).not.toHaveBeenCalled()
    tick(1)
    expect(onIdle).toHaveBeenCalledTimes(1)
    // Paused: not idle any more; nothing further while paused
    set({ idle: false })
    tick(10 * IDLE_PAUSE_MS)
    expect(onIdle).toHaveBeenCalledTimes(1)
    // Resumed with the card still up: the wait starts again
    set({ idle: true, idleKey: 'c' })
    tick(IDLE_PAUSE_MS)
    expect(onIdle).toHaveBeenCalledTimes(2)
  })
})
