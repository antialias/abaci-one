/**
 * Listening's player (A36) over a fake audio clock: every piece scheduled
 * before the first sound, 60 ms inside an utterance and exactly the gap
 * between utterances; `ended` drives the reports in order; `stop()` silences
 * and nothing is reported after; a second play cannot overlap; a clip that
 * cannot be had falls to the browser's speech, and none gives C62's `none`.
 */
import { describe, expect, it, vi } from 'vitest'
import { browserPlayerDeps } from '../browser/browserDeps'
import {
  createListeningPlayer,
  type PlayCallbacks,
  requestPlaybackSession,
} from '../browser/player'
import { utterancesOf } from '../utterances'
import { FakeClock, FakeSpeech, fakeDeps } from './fakeAudio'

function itemOf(terms: number[]) {
  const u = utterancesOf(terms)
  return { clipIds: u.map((x) => x.clipIds), texts: u.map((x) => x.text) }
}

function recorder() {
  const events: string[] = []
  const callbacks: PlayCallbacks = {
    onStart: (i) => events.push(`start ${i}`),
    onWordEnd: (i) => events.push(`end ${i}`),
    onEnd: () => events.push('done'),
    onError: () => events.push('error'),
  }
  return { events, callbacks }
}

async function ready(terms: number[], over = {}) {
  const clock = new FakeClock()
  const deps = fakeDeps(clock, over)
  const player = createListeningPlayer(deps)
  expect(await player.unlock()).toBe(true)
  const item = itemOf(terms)
  const mode = await player.prepare(item.clipIds.flat())
  return { clock, deps, player, item, mode }
}

describe('the schedule', () => {
  it('every piece before the first sound; 60 ms inside a number; exactly the gap after the word', async () => {
    const { clock, player, item } = await ready([23, -7, 5])
    const { callbacks } = recorder()
    player.play(item, 1200, 700, callbacks)
    expect(clock.currentTime).toBe(0)
    const pieces = clock.played()
    expect(pieces.map((p) => p.startedAt !== null)).toEqual([true, true, true, true, true])
    const at = pieces.map((p) => p.startedAt!)
    const end = (i: number) => at[i] + pieces[i].duration!
    // number-20 · number-3, then operator-minus · number-7, then number-5
    expect(at[0]).toBeCloseTo(0.7, 9)
    expect(at[1] - end(0)).toBeCloseTo(0.06, 9)
    expect(at[2] - end(1)).toBeCloseTo(1.2, 9)
    expect(at[3] - end(2)).toBeCloseTo(0.06, 9)
    expect(at[4] - end(3)).toBeCloseTo(1.2, 9)
    // Each piece is its word: the trim's span, never the whole clip
    for (const p of pieces) {
      expect(p.offset).toBeCloseTo(0.28, 2)
      expect(p.duration!).toBeLessThan(0.7)
    }
    // The volume is the device's
    expect(clock.gains.some((g) => g.gain.value === 0.8)).toBe(true)
  })

  it('reports each start, each word end and the end, in order, from the ended events', async () => {
    const { clock, player, item } = await ready([4, 30])
    const { events, callbacks } = recorder()
    player.play(item, 500, 700, callbacks)
    expect(events).toEqual([])
    clock.advanceTo(0.69)
    expect(events).toEqual([])
    clock.advanceTo(0.71)
    expect(events).toEqual(['start 0'])
    clock.advanceTo(10)
    expect(events).toEqual(['start 0', 'end 0', 'start 1', 'end 1', 'done'])
  })

  it('stop() mid-utterance silences every source and nothing is reported after', async () => {
    const { clock, player, item } = await ready([21, 3])
    const { events, callbacks } = recorder()
    player.play(item, 1200, 700, callbacks)
    clock.advanceTo(0.9)
    expect(events).toEqual(['start 0'])
    player.stop()
    for (const s of clock.sources) expect(s.stoppedAt).not.toBeNull()
    clock.advanceTo(20)
    expect(events).toEqual(['start 0'])
  })

  it('a second play before the first ends cannot overlap it', async () => {
    const { clock, player, item } = await ready([2, 3])
    const first = recorder()
    const second = recorder()
    player.play(item, 500, 700, first.callbacks)
    clock.advanceTo(0.8)
    const firstSources = [...clock.sources]
    player.play(item, 500, 700, second.callbacks)
    for (const s of firstSources) expect(s.ended || s.stoppedAt !== null).toBe(true)
    clock.advanceTo(30)
    expect(first.events).toEqual(['start 0'])
    expect(second.events).toEqual(['start 0', 'end 0', 'start 1', 'end 1', 'done'])
    // Every second-run piece starts after the stop
    const sounding = clock.played().filter((s) => !firstSources.includes(s))
    for (const s of sounding) expect(s.startedAt!).toBeGreaterThanOrEqual(0.8)
  })

  it('fetches each clip once across items', async () => {
    const { deps, player } = await ready([5, 5, 5])
    await player.prepare(['number-5'])
    expect(deps.fetched).toEqual(['onyx/number-5'])
  })
})

describe('when the clips cannot be had', () => {
  it('a failed fetch: the browser speech, one utterance at a time, the gap from its end', async () => {
    const speech = new FakeSpeech()
    const clock = new FakeClock()
    const player = createListeningPlayer(
      fakeDeps(clock, {
        speech,
        fetchClip: async () => {
          throw new Error('offline')
        },
      })
    )
    await player.unlock()
    expect(await player.prepare(['number-7', 'number-2'])).toBe('browser')
    const { events, callbacks } = recorder()
    player.play(itemOf([7, -2]), 500, 700, callbacks)
    expect(speech.spoken).toHaveLength(0)
    clock.advanceTo(0.7)
    expect(speech.spoken.map((u) => u.text)).toEqual(['7'])
    speech.spoken[0].onstart?.()
    speech.spoken[0].onend?.()
    expect(events).toEqual(['start 0', 'end 0'])
    clock.advanceTo(0.7 + 0.49)
    expect(speech.spoken).toHaveLength(1)
    clock.advanceTo(0.7 + 0.5)
    expect(speech.spoken.map((u) => u.text)).toEqual(['7', 'minus 2'])
    speech.spoken[1].onstart?.()
    speech.spoken[1].onend?.()
    expect(events).toEqual(['start 0', 'end 0', 'start 1', 'end 1', 'done'])
    // A stop cancels the speech
    player.stop()
    expect(speech.cancelled).toBe(1)
  })

  it('a clip that cannot be decoded, or a voice that lacks one: the browser speech', async () => {
    const speech = new FakeSpeech()
    const clock = new FakeClock()
    const player = createListeningPlayer(fakeDeps(clock, { speech }))
    expect(await player.prepare(['number-1', 'broken-clip'])).toBe('browser')
    const noVoice = createListeningPlayer(
      fakeDeps(new FakeClock(), { speech, voiceFor: () => null })
    )
    expect(await noVoice.prepare(['number-1'])).toBe('browser')
  })

  it('no speech either: none (the C62 card)', async () => {
    const player = createListeningPlayer(
      fakeDeps(new FakeClock(), { speech: null, voiceFor: () => null })
    )
    expect(await player.prepare(['number-1'])).toBe('none')
    const { events, callbacks } = recorder()
    player.play(itemOf([1, 2]), 500, 700, callbacks)
    expect(events).toEqual(['error'])
  })

  it('a stopped speech reports nothing after', async () => {
    const speech = new FakeSpeech()
    const clock = new FakeClock()
    const player = createListeningPlayer(fakeDeps(clock, { speech, voiceFor: () => null }))
    await player.unlock()
    await player.prepare(['number-1'])
    const { events, callbacks } = recorder()
    player.play(itemOf([1, 2]), 500, 700, callbacks)
    clock.advanceTo(1)
    speech.spoken[0].onstart?.()
    player.stop()
    speech.spoken[0].onend?.()
    clock.advanceTo(10)
    expect(events).toEqual(['start 0'])
    expect(speech.spoken).toHaveLength(1)
  })
})

describe('the clock and the session', () => {
  it('reports the clock starting and stopping', async () => {
    const clock = new FakeClock()
    const player = createListeningPlayer(fakeDeps(clock))
    const seen: boolean[] = []
    player.onClockChange(() => seen.push(player.isRunning()))
    expect(player.isRunning()).toBe(false)
    await player.unlock()
    clock.setState('suspended')
    expect(seen).toEqual([true, false])
  })

  it('asks for playback where an audio session exists, and does nothing where none does', () => {
    const nav = { audioSession: { type: 'auto' } }
    requestPlaybackSession(nav)
    expect(nav.audioSession.type).toBe('playback')
    expect(() => requestPlaybackSession({})).not.toThrow()
    expect(() => requestPlaybackSession(undefined)).not.toThrow()
    const frozen = { audioSession: Object.freeze({ type: 'auto' }) }
    expect(() => requestPlaybackSession(frozen)).not.toThrow()
  })
})

describe("the app's audio manager", () => {
  it('is read for its chain, manifest and volume; nothing is spoken or subtitled through it', async () => {
    const manager = {
      getClipAvailability: vi.fn((clipId: string) => [
        { source: { type: 'pregenerated', name: 'nova' }, hasClip: clipId !== 'number-9' },
        { source: { type: 'pregenerated', name: 'onyx' }, hasClip: true },
        { source: { type: 'browser-tts' }, hasClip: true },
      ]),
      getSnapshot: vi.fn(() => ({ volume: 0.35, subtitleText: null })),
      speak: vi.fn(),
      speakSequence: vi.fn(),
      register: vi.fn(),
      preloadForSpeak: vi.fn(),
      dismissSubtitle: vi.fn(),
      configure: vi.fn(),
    }
    const deps = browserPlayerDeps(manager as never)
    expect(deps.voiceFor(['number-1', 'number-2'])).toBe('nova')
    expect(deps.voiceFor(['number-1', 'number-9'])).toBe('onyx')
    expect(deps.volume()).toBe(0.35)
    // The whole player run, with the manager's reads
    const clock = new FakeClock()
    const player = createListeningPlayer({
      ...fakeDeps(clock),
      voiceFor: deps.voiceFor,
      volume: deps.volume,
    })
    await player.unlock()
    await player.prepare(['number-9', 'number-1'])
    player.play(itemOf([9, 1]), 500, 700, recorder().callbacks)
    clock.advanceTo(10)
    expect(clock.gains.some((g) => g.gain.value === 0.35)).toBe(true)
    for (const fn of [
      manager.speak,
      manager.speakSequence,
      manager.register,
      manager.preloadForSpeak,
      manager.dismissSubtitle,
      manager.configure,
    ]) {
      expect(fn).not.toHaveBeenCalled()
    }
  })
})
