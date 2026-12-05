import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FOCUS_LIGHT } from '../lightOf'
import { createStallCue, stallCueDueAt } from '../stallCue'

const T0 = 1_000_000

describe('the stall cue', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(T0)
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  const watch = (key = 'a', stallMs = 30_000, excludedMs = 0) => ({
    key,
    startedAt: T0,
    excludedMs,
    stallMs,
  })

  it('is due at the stall time, or 4 s after the last input, whichever is later', () => {
    expect(stallCueDueAt(watch(), Number.NEGATIVE_INFINITY)).toBe(T0 + 30_000)
    expect(stallCueDueAt(watch(), T0 + 29_000)).toBe(T0 + 29_000 + FOCUS_LIGHT.stallQuietMs)
    expect(stallCueDueAt(watch('a', 30_000, 5000), T0)).toBe(T0 + 35_000)
  })

  it('fires once, at the stall time', () => {
    const onCue = vi.fn()
    const cue = createStallCue({ onCue })
    cue.watch(watch())
    vi.advanceTimersByTime(29_999)
    expect(onCue).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(onCue).toHaveBeenCalledWith('a')
    // The same problem again (re-watched after an input): never twice
    cue.input()
    cue.watch(watch())
    vi.advanceTimersByTime(120_000)
    expect(onCue).toHaveBeenCalledTimes(1)
  })

  it('an input pushes it to 4 s of quiet', () => {
    const onCue = vi.fn()
    const cue = createStallCue({ onCue })
    cue.watch(watch())
    vi.advanceTimersByTime(28_000)
    cue.input()
    vi.advanceTimersByTime(3_999)
    expect(onCue).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(onCue).toHaveBeenCalledTimes(1)
  })

  it('nothing while not watched (a pause, help, a cover); a new problem may cue again', () => {
    const onCue = vi.fn()
    const cue = createStallCue({ onCue })
    cue.watch(watch())
    vi.advanceTimersByTime(20_000)
    cue.watch(null)
    vi.advanceTimersByTime(60_000)
    expect(onCue).not.toHaveBeenCalled()
    cue.watch(watch('b', 10_000))
    vi.advanceTimersByTime(0)
    expect(onCue).toHaveBeenCalledWith('b')
  })

  it('dispose: no cue', () => {
    const onCue = vi.fn()
    const cue = createStallCue({ onCue })
    cue.watch(watch())
    cue.dispose()
    vi.advanceTimersByTime(60_000)
    expect(onCue).not.toHaveBeenCalled()
  })
})
