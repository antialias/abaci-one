import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { useFrameStability } from '../useFrameStability'

describe('useFrameStability', () => {
  it.each([
    7, 4096, 83150,
  ])('accepts %i after three matching reads, in one render or several', (value) => {
    const { result } = renderHook(() => useFrameStability())
    act(() => result.current.pushFrame(value, 0.9))
    act(() => {
      result.current.pushFrame(value, 0.8)
    })
    expect(result.current.stableValue).toBeNull()
    act(() => result.current.pushFrame(value, 0.95))
    expect(result.current.stableValue).toBe(value)
    expect(result.current.consecutiveFrames).toBe(3)

    act(() => {
      for (const confidence of [0.9, 0.8, 0.95]) result.current.pushFrame(value + 1, confidence)
    })
    expect(result.current.stableValue).toBe(value + 1)
  })

  it.each([7, 4096])('a reset in the same render as the third read of %i wins', (value) => {
    const { result } = renderHook(() => useFrameStability())
    act(() => result.current.pushFrame(value, 0.9))
    act(() => result.current.pushFrame(value, 0.8))
    act(() => {
      // A new confidence queues an update first, so React would run a state
      // updater only at render, after the reset
      result.current.pushFrame(value, 0.95)
      result.current.reset()
    })
    expect(result.current.stableValue).toBeNull()
    expect(result.current.consecutiveFrames).toBe(0)
    expect(result.current.generation).toBe(1)

    act(() => result.current.pushFrame(value, 0.9))
    act(() => result.current.pushFrame(value, 0.8))
    expect(result.current.stableValue).toBeNull()
    act(() => result.current.pushFrame(value, 0.95))
    expect(result.current.stableValue).toBe(value)
  })

  it('keeps pushFrame and reset the same across renders', () => {
    const { result } = renderHook(() => useFrameStability())
    const { pushFrame, reset } = result.current
    act(() => pushFrame(52, 0.9))
    expect(result.current.pushFrame).toBe(pushFrame)
    expect(result.current.reset).toBe(reset)
  })
})
