/**
 * The hide clock counts only while the kid can see the picture (K7 review C).
 */

import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { usePictureClock } from '../browser/usePictureClock'

describe('usePictureClock: the picture hides 2 s after the kid first sees it', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  function clock(showing: boolean, tryId = 't1') {
    return renderHook(
      (p: { showing: boolean; tryId: string }) => usePictureClock(p.tryId, 2000, p.showing),
      { initialProps: { showing, tryId } }
    )
  }

  it('stays through 10 s of not showing (a part transition), hides 2 s after showing', () => {
    const { result, rerender } = clock(false)
    act(() => {
      vi.advanceTimersByTime(10_000)
    })
    expect(result.current).toBe(false)
    rerender({ showing: true, tryId: 't1' })
    act(() => {
      vi.advanceTimersByTime(1999)
    })
    expect(result.current).toBe(false)
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(result.current).toBe(true)
  })

  it('1.2 s shown, a pause, 0.8 s shown: hidden (the pause keeps the time left)', () => {
    const { result, rerender } = clock(true)
    act(() => {
      vi.advanceTimersByTime(1200)
    })
    rerender({ showing: false, tryId: 't1' })
    act(() => {
      vi.advanceTimersByTime(30_000)
    })
    expect(result.current).toBe(false)
    rerender({ showing: true, tryId: 't1' })
    act(() => {
      vi.advanceTimersByTime(799)
    })
    expect(result.current).toBe(false)
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(result.current).toBe(true)
  })

  it('the next try starts its own clock', () => {
    const { result, rerender } = clock(true)
    act(() => {
      vi.advanceTimersByTime(2000)
    })
    expect(result.current).toBe(true)
    rerender({ showing: true, tryId: 't2' })
    expect(result.current).toBe(false)
    act(() => {
      vi.advanceTimersByTime(2000)
    })
    expect(result.current).toBe(true)
  })

  it('no hide time (levels 1–4): never hides', () => {
    const { result } = renderHook(() => usePictureClock('t1', undefined, true))
    act(() => {
      vi.advanceTimersByTime(60_000)
    })
    expect(result.current).toBe(false)
  })
})
