/**
 * The per-item clock (Friends of 5 and 10's, A34.1, K9; shared since
 * multiply-divide §7.1), on fake timers: it runs only
 * while the item is showing and listening, fires once at the limit, starts
 * again in full after a pause and counts a replay, fires nothing after
 * unmount, and level 1 has none.
 */

import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useItemClock } from '../useItemClock'

interface Props {
  running: boolean
  runKey?: string
  limitMs?: number
}

describe('useItemClock', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  function clock(initial: Props) {
    const onTimeUp = vi.fn()
    const hook = renderHook(
      (p: Props) =>
        useItemClock({
          runKey: p.runKey ?? 't1',
          limitMs: 'limitMs' in p ? p.limitMs : 5000,
          running: p.running,
          onTimeUp,
        }),
      { initialProps: initial }
    )
    return { ...hook, onTimeUp }
  }
  const advance = (ms: number) =>
    act(() => {
      vi.advanceTimersByTime(ms)
    })

  it('does not run while the item is not showing', () => {
    const { result, onTimeUp } = clock({ running: false })
    advance(60_000)
    expect(onTimeUp).not.toHaveBeenCalled()
    expect(result.current).toMatchObject({ run: 0, running: false, expired: false })
  })

  it('fires once, at the limit', () => {
    const { result, onTimeUp } = clock({ running: true })
    expect(result.current).toMatchObject({ run: 1, running: true, replays: 0 })
    advance(4999)
    expect(onTimeUp).not.toHaveBeenCalled()
    advance(1)
    expect(onTimeUp).toHaveBeenCalledTimes(1)
    expect(onTimeUp).toHaveBeenCalledWith('t1')
    expect(result.current).toMatchObject({ running: false, expired: true })
    advance(60_000)
    expect(onTimeUp).toHaveBeenCalledTimes(1)
  })

  it('a pause restarts it in full and counts a replay', () => {
    const { result, rerender, onTimeUp } = clock({ running: true })
    advance(4000)
    rerender({ running: false })
    advance(30_000)
    expect(onTimeUp).not.toHaveBeenCalled()
    rerender({ running: true })
    expect(result.current).toMatchObject({ run: 2, replays: 1, running: true })
    // the full 5 s again, not the 1 s that was left
    advance(4999)
    expect(onTimeUp).not.toHaveBeenCalled()
    advance(1)
    expect(onTimeUp).toHaveBeenCalledTimes(1)
  })

  it('another try starts afresh', () => {
    const { result, rerender, onTimeUp } = clock({ running: true })
    advance(3000)
    rerender({ running: true, runKey: 't2' })
    expect(result.current).toMatchObject({ run: 1, replays: 0 })
    advance(4999)
    expect(onTimeUp).not.toHaveBeenCalled()
    advance(1)
    expect(onTimeUp).toHaveBeenCalledWith('t2')
  })

  it('nothing fires after unmount', () => {
    const { unmount, onTimeUp } = clock({ running: true })
    advance(2000)
    unmount()
    advance(60_000)
    expect(onTimeUp).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('level 1 has no clock', () => {
    const { result, onTimeUp } = clock({ running: true, limitMs: undefined })
    advance(60_000)
    expect(onTimeUp).not.toHaveBeenCalled()
    expect(result.current).toMatchObject({ run: 0, running: false, expired: false })
    expect(vi.getTimerCount()).toBe(0)
  })
})
