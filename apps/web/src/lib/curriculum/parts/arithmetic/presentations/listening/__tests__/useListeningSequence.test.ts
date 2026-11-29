/**
 * An item's spoken numbers (A36) over the real player on a fake audio
 * clock: nothing starts while the item is not showing; a lead-in, then each
 * number; a pause mid-speech silences it and the item starts again from its
 * first number, one replay counted; done when the last word ends, the
 * answer's clock starting then; nothing after unmount; two runs never
 * overlap.
 */
import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { createListeningPlayer } from '../browser/player'
import { useListeningSequence } from '../browser/useListeningSequence'
import { utterancesOf } from '../utterances'
import { FakeClock, fakeDeps } from './fakeAudio'

function itemOf(terms: number[]) {
  const u = utterancesOf(terms)
  return { clipIds: u.map((x) => x.clipIds), texts: u.map((x) => x.text) }
}

async function setup(terms = [4, 30, -2]) {
  const clock = new FakeClock()
  const player = createListeningPlayer(fakeDeps(clock))
  await player.unlock()
  const item = itemOf(terms)
  await player.prepare(item.clipIds.flat())
  const props = { runKey: 'try-1' as string | undefined, item, gapMs: 500, active: false, player }
  const hook = renderHook((p: typeof props) => useListeningSequence(p), { initialProps: props })
  const set = (over: Partial<typeof props>) => {
    Object.assign(props, over)
    hook.rerender({ ...props })
  }
  const advance = (t: number) => act(() => clock.advanceTo(t))
  return { clock, hook, set, advance, now: () => hook.result.current }
}

/** Sounding sources: a clip scheduled and not yet ended or stopped */
const sounding = (clock: FakeClock) =>
  clock
    .played()
    .filter((s) => !s.ended && (s.stoppedAt === null || s.stoppedAt > clock.currentTime))

describe('useListeningSequence', () => {
  it('nothing starts while the item is not showing', async () => {
    const { clock, now, advance } = await setup()
    advance(30)
    expect(now().step).toBe('idle')
    expect(clock.played()).toHaveLength(0)
  })

  it('a lead-in, then each number, then done; the answer clock starts at the last word', async () => {
    const { clock, now, set, advance } = await setup()
    set({ active: true })
    expect(now()).toMatchObject({ step: 'lead', said: 0, spoke: 'clips', replays: 0 })
    advance(0.69)
    expect(now().step).toBe('lead')
    advance(0.71)
    expect(now()).toMatchObject({ step: 'speaking', index: 0, said: 1 })
    advance(1.6)
    expect(now()).toMatchObject({ step: 'between', index: null, said: 1 })
    advance(2.0)
    expect(now()).toMatchObject({ step: 'speaking', index: 1, said: 2 })
    expect(now().endedAt).toBeNull()
    const before = Date.now()
    advance(30)
    expect(now()).toMatchObject({ step: 'done', said: 3, replays: 0 })
    expect(now().endedAt).toBeGreaterThanOrEqual(before)
    expect(sounding(clock)).toHaveLength(0)
  })

  it('a pause mid-speech silences it; showing again starts from the first number, one replay', async () => {
    const { clock, now, set, advance } = await setup()
    set({ active: true })
    advance(2.0)
    expect(now().said).toBe(2)
    set({ active: false })
    expect(now()).toMatchObject({ step: 'idle', said: 2 })
    expect(sounding(clock)).toHaveLength(0)
    advance(10)
    expect(now().step).toBe('idle')
    set({ active: true })
    expect(now()).toMatchObject({ step: 'lead', said: 0, replays: 1 })
    advance(10.71)
    expect(now()).toMatchObject({ step: 'speaking', index: 0 })
    // A pause in the lead-in (nothing said) is not a replay
    set({ active: false })
    set({ active: true })
    expect(now().replays).toBe(2)
    set({ active: false })
    set({ active: true })
    expect(now().replays).toBe(2)
    advance(60)
    expect(now()).toMatchObject({ step: 'done', replays: 2 })
  })

  it('done stays done: showing again does not speak again', async () => {
    const { clock, now, set, advance } = await setup([1, 2])
    set({ active: true })
    advance(30)
    const pieces = clock.played().length
    set({ active: false })
    set({ active: true })
    expect(now().step).toBe('done')
    expect(clock.played()).toHaveLength(pieces)
  })

  it('another try starts afresh, and the first run never overlaps it', async () => {
    const { clock, now, set, advance } = await setup([1, 2])
    set({ active: true })
    advance(0.8)
    set({ runKey: 'try-2' })
    expect(now()).toMatchObject({ step: 'lead', said: 0, replays: 0 })
    advance(30)
    expect(now().step).toBe('done')
    // Never two pieces sounding at once (a piece stopped before its start never sounds)
    const spans = clock
      .played()
      .map((s) => [s.startedAt!, s.endTime()!])
      .filter(([from, to]) => to > from)
    spans.sort((a, b) => a[0] - b[0])
    for (let i = 1; i < spans.length; i++)
      expect(spans[i][0]).toBeGreaterThanOrEqual(spans[i - 1][1] - 1e-9)
  })

  it('nothing after unmount', async () => {
    const { clock, hook, set, advance } = await setup()
    set({ active: true })
    advance(0.8)
    const last = hook.result.current
    hook.unmount()
    expect(sounding(clock)).toHaveLength(0)
    advance(30)
    expect(hook.result.current).toBe(last)
  })
})
