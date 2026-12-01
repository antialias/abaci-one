/**
 * The hide clock counts only while the kid can see the picture (K7 review C)
 * on a still item (A38): not while it slides in. Again shows it once more for
 * the same time.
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

  type Props = { showing: boolean; tryId: string; sliding?: boolean }
  function clock(showing: boolean, tryId = 't1', sliding = false) {
    return renderHook((p: Props) => usePictureClock(p.tryId, 2000, p.showing, p.sliding ?? false), {
      initialProps: { showing, tryId, sliding } as Props,
    })
  }
  const tick = (ms: number) =>
    act(() => {
      vi.advanceTimersByTime(ms)
    })

  it('stays through 10 s of not showing (a part transition), hides 2 s after showing', () => {
    const { result, rerender } = clock(false)
    act(() => {
      vi.advanceTimersByTime(10_000)
    })
    expect(result.current.picture).toBe('shown')
    rerender({ showing: true, tryId: 't1' })
    act(() => {
      vi.advanceTimersByTime(1999)
    })
    expect(result.current.picture).toBe('shown')
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(result.current.picture).toBe('hidden')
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
    expect(result.current.picture).toBe('shown')
    rerender({ showing: true, tryId: 't1' })
    act(() => {
      vi.advanceTimersByTime(799)
    })
    expect(result.current.picture).toBe('shown')
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(result.current.picture).toBe('hidden')
  })

  it('the next try starts its own clock', () => {
    const { result, rerender } = clock(true)
    act(() => {
      vi.advanceTimersByTime(2000)
    })
    expect(result.current.picture).toBe('hidden')
    rerender({ showing: true, tryId: 't2' })
    expect(result.current.picture).toBe('shown')
    act(() => {
      vi.advanceTimersByTime(2000)
    })
    expect(result.current.picture).toBe('hidden')
  })

  it('no hide time (levels 1–4): never hides', () => {
    const { result } = renderHook(() => usePictureClock('t1', undefined, true, true))
    act(() => {
      vi.advanceTimersByTime(60_000)
    })
    expect(result.current.picture).toBe('shown')
  })

  it('waits while the item slides in, and counts the whole time from the slide’s end', () => {
    const { result, rerender } = clock(true, 't1', true)
    expect(result.current.picture).toBe('waiting')
    tick(5000)
    expect(result.current.picture).toBe('waiting')
    rerender({ showing: true, tryId: 't1', sliding: false })
    expect(result.current.picture).toBe('shown')
    tick(1999)
    expect(result.current.picture).toBe('shown')
    tick(1)
    expect(result.current.picture).toBe('hidden')
  })

  it('Again shows it once more for the same time, as often as asked, and counts', () => {
    const { result } = clock(true)
    expect(result.current.again).toBe(0)
    // Not while the picture shows
    act(() => result.current.lookAgain())
    expect(result.current.again).toBe(0)
    tick(2000)
    expect(result.current.picture).toBe('hidden')
    for (const n of [1, 2, 3]) {
      act(() => result.current.lookAgain())
      expect(result.current.again).toBe(n)
      expect(result.current.picture).toBe('shown')
      tick(1999)
      expect(result.current.picture).toBe('shown')
      tick(1)
      expect(result.current.picture).toBe('hidden')
    }
  })

  it('a second look holds its time over a pause', () => {
    const { result, rerender } = clock(true)
    tick(2000)
    act(() => result.current.lookAgain())
    tick(1500)
    rerender({ showing: false, tryId: 't1' })
    tick(30_000)
    expect(result.current.picture).toBe('shown')
    rerender({ showing: true, tryId: 't1' })
    tick(499)
    expect(result.current.picture).toBe('shown')
    tick(1)
    expect(result.current.picture).toBe('hidden')
  })

  it('the next try starts with no looks again', () => {
    const { result, rerender } = clock(true)
    tick(2000)
    act(() => result.current.lookAgain())
    expect(result.current.again).toBe(1)
    rerender({ showing: true, tryId: 't2' })
    expect(result.current.again).toBe(0)
    expect(result.current.picture).toBe('shown')
  })
})
