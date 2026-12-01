/**
 * Listening's gate (A37.2) by itself: what a part change and an unmount do
 * to a load or a tap still waiting. The view's own tests cover the card.
 */
import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createListeningPlayer } from '../browser/player'
import { PREPARE_LIMIT_MS, useListeningGate } from '../browser/useListeningGate'
import { FakeClock, fakeDeps } from './fakeAudio'

afterEach(() => {
  vi.useRealTimers()
})

const CLIPS = ['number-1']

function gateOf(player: ReturnType<typeof createListeningPlayer>) {
  return renderHook(({ part }) => useListeningGate(player, part, CLIPS, true), {
    initialProps: { part: 'plan:0' },
  })
}

describe('useListeningGate', () => {
  it('another part starts from nothing: its own sounds, then its own tap', async () => {
    const player = createListeningPlayer(fakeDeps(new FakeClock()))
    const { result, rerender } = gateOf(player)
    expect(result.current.status).toBe('loading')
    await act(async () => {})
    expect(result.current.status).toBe('card')
    expect(result.current.ready).toBe(false)
    await act(async () => result.current.tap())
    expect(result.current.ready).toBe(true)

    rerender({ part: 'plan:1' })
    expect(result.current.ready).toBe(false)
    expect(result.current.status).toBe('loading')
    await act(async () => {})
    // The clock still runs; the new part waits for its own tap all the same
    expect(player.isRunning()).toBe(true)
    expect(result.current.status).toBe('card')
    expect(result.current.ready).toBe(false)
    await act(async () => result.current.tap())
    expect(result.current.ready).toBe(true)
  })

  it('a load that answers after its part has gone changes nothing', async () => {
    const answers: ((voice: string | null) => void)[] = []
    const player = createListeningPlayer(
      fakeDeps(new FakeClock(), {
        voiceFor: () => new Promise((resolve) => answers.push(resolve)),
      })
    )
    const { result, rerender } = gateOf(player)
    rerender({ part: 'plan:1' })
    expect(answers).toHaveLength(2)
    // The first part's chain answers late: the part on screen is still loading
    await act(async () => answers[0]('onyx'))
    expect(result.current.status).toBe('loading')
    await act(async () => answers[1]('onyx'))
    expect(result.current.status).toBe('card')
  })

  it('leaving mid-load and mid-tap leaves no limit running', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const clock = new FakeClock()
    clock.resume = () => new Promise<void>(() => {})
    const player = createListeningPlayer(fakeDeps(clock, { voiceFor: () => new Promise(() => {}) }))
    const { result, unmount } = gateOf(player)
    await act(async () => result.current.tap())
    expect(vi.getTimerCount()).toBe(2)
    unmount()
    expect(vi.getTimerCount()).toBe(0)
    // Nothing fires later
    vi.advanceTimersByTime(PREPARE_LIMIT_MS * 2)
  })
})
