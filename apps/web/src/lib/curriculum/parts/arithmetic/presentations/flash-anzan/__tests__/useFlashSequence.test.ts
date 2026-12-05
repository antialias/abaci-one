/**
 * The flash (K8), on fake timers: it waits for `showing`, shows each term
 * for 80 % of its interval and blanks the card for 20 %, replays from the
 * first term after a pause mid-flash, and fires nothing after unmount.
 */

import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LEAD_IN_MS, useFlashSequence } from '../browser/useFlashSequence'

const PER = 1000

function render(showing: boolean, runKey = 'try-1') {
  return renderHook(
    (props: { showing: boolean; runKey: string }) =>
      useFlashSequence({
        runKey: props.runKey,
        termCount: 3,
        perTermMs: PER,
        showing: props.showing,
      }),
    { initialProps: { showing, runKey } }
  )
}

/**
 * Advance the clock in steps of at most 50 ms, each in its own `act`: the
 * next step's timeout is scheduled by an effect, which runs when the `act`
 * that fired the last one ends
 */
function advance(ms: number) {
  for (let left = ms; left > 0; left -= 50) {
    act(() => {
      vi.advanceTimersByTime(Math.min(50, left))
    })
  }
}

describe('useFlashSequence', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('does not start while not showing', () => {
    const { result } = render(false)
    advance(10_000)
    expect(result.current.step).toBe('idle')
    expect(result.current.termsRevealedAtMs).toEqual([])
    expect(vi.getTimerCount()).toBe(0)
  })

  it('leads in blank, then shows each term for 80 % and blanks it for 20 %', () => {
    const { result } = render(true)
    expect(result.current.step).toBe('lead')
    advance(LEAD_IN_MS - 1)
    expect(result.current.step).toBe('lead')
    advance(1)
    expect(result.current).toMatchObject({ step: 'term', index: 0 })

    for (let i = 0; i < 3; i++) {
      advance(799)
      expect(result.current).toMatchObject({ step: 'term', index: i })
      advance(1)
      expect(result.current).toMatchObject({ step: 'gap', index: i })
      advance(199)
      expect(result.current).toMatchObject({ step: 'gap', index: i })
      advance(1)
      if (i < 2) expect(result.current).toMatchObject({ step: 'term', index: i + 1 })
    }
    expect(result.current.step).toBe('done')
    expect(result.current.termsRevealedAtMs).toEqual([700, 1700, 2700])
    // The answer's clock starts when the last term went blank
    expect(result.current.lastBlankAt).toBe(Date.parse('2026-01-01T00:00:00.000Z') + 700 + 2800)
    expect(result.current.replays).toBe(0)
    // One timeout at a time, none once done
    expect(vi.getTimerCount()).toBe(0)
  })

  it('a pause mid-flash stops it; shown again it replays from the first term and counts it', () => {
    const { result, rerender } = render(true)
    advance(LEAD_IN_MS + PER + 100) // the second term is on the card
    expect(result.current).toMatchObject({ step: 'term', index: 1 })

    rerender({ showing: false, runKey: 'try-1' })
    expect(result.current.step).toBe('idle')
    advance(10_000)
    expect(result.current.step).toBe('idle')
    expect(vi.getTimerCount()).toBe(0)

    rerender({ showing: true, runKey: 'try-1' })
    expect(result.current).toMatchObject({ step: 'lead', replays: 1 })
    advance(LEAD_IN_MS)
    expect(result.current).toMatchObject({ step: 'term', index: 0 })
    advance(3 * PER)
    expect(result.current.step).toBe('done')
    expect(result.current.replays).toBe(1)
    expect(result.current.termsRevealedAtMs).toEqual([700, 1700, 2700])

    // Once done, a pause and a resume change nothing
    rerender({ showing: false, runKey: 'try-1' })
    rerender({ showing: true, runKey: 'try-1' })
    expect(result.current).toMatchObject({ step: 'done', replays: 1 })
  })

  it('Watch again (A43) plays the same terms again from the lead-in and counts `again`, not `replays`', () => {
    const { result, rerender } = render(true)
    // Not while the flash runs
    advance(LEAD_IN_MS + 100)
    act(() => result.current.watchAgain())
    expect(result.current).toMatchObject({ step: 'term', index: 0, again: 0 })
    advance(3 * PER)
    expect(result.current.step).toBe('done')
    const firstEnd = result.current.lastBlankAt

    act(() => result.current.watchAgain())
    expect(result.current).toMatchObject({ step: 'lead', again: 1, replays: 0, lastBlankAt: null })
    advance(LEAD_IN_MS)
    expect(result.current).toMatchObject({ step: 'term', index: 0 })
    // The same pace: each term 80 %, then 20 % blank
    advance(800)
    expect(result.current).toMatchObject({ step: 'gap', index: 0 })
    advance(200)
    expect(result.current).toMatchObject({ step: 'term', index: 1 })
    advance(2 * PER)
    expect(result.current.step).toBe('done')
    expect(result.current.termsRevealedAtMs).toEqual([700, 1700, 2700])
    expect(result.current.lastBlankAt).toBeGreaterThan(firstEnd ?? 0)

    // A pause mid-replay restarts from the first term and counts a replay
    act(() => result.current.watchAgain())
    advance(LEAD_IN_MS + 100)
    rerender({ showing: false, runKey: 'try-1' })
    expect(result.current.step).toBe('idle')
    rerender({ showing: true, runKey: 'try-1' })
    expect(result.current).toMatchObject({ step: 'lead', again: 2, replays: 1 })
    advance(LEAD_IN_MS + 3 * PER)
    expect(result.current).toMatchObject({ step: 'done', again: 2, replays: 1 })
    expect(vi.getTimerCount()).toBe(0)

    // Another try counts afresh
    rerender({ showing: true, runKey: 'try-2' })
    expect(result.current).toMatchObject({ step: 'lead', again: 0, replays: 0 })
  })

  it('another try starts afresh', () => {
    const { result, rerender } = render(true)
    advance(LEAD_IN_MS + 3 * PER)
    expect(result.current.step).toBe('done')
    rerender({ showing: true, runKey: 'try-2' })
    expect(result.current).toMatchObject({ step: 'lead', replays: 0 })
  })

  it('fires nothing after unmount', () => {
    const { unmount } = render(true)
    advance(LEAD_IN_MS + 100)
    expect(vi.getTimerCount()).toBe(1)
    unmount()
    expect(vi.getTimerCount()).toBe(0)
  })
})
