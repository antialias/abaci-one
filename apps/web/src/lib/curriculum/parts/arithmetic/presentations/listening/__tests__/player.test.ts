/**
 * Listening's player (A36) over a fake audio clock: every piece scheduled
 * before the first sound, 60 ms inside an utterance and exactly the gap
 * between the loud parts of two utterances; `ended` drives the reports in order; `stop()` silences
 * and nothing is reported after; a second play cannot overlap; a clip that
 * cannot be had (or not within the screen's limit) falls to the browser's
 * speech, and none gives C62's `none`; the browser's speech is primed in the
 * tap, held and bounded, and cancelled only while its own utterance speaks.
 */
import { describe, expect, it, vi } from 'vitest'
import { browserPlayerDeps, recordedVoices, voiceWithAll } from '../browser/browserDeps'
import {
  createListeningPlayer,
  type PlayCallbacks,
  requestPlaybackSession,
  speechLimitMs,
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
  it('every piece before the first sound; 60 ms inside a number; exactly the gap from loud part to loud part', async () => {
    const { clock, player, item } = await ready([23, -7, 5])
    const { callbacks } = recorder()
    player.play(item, 1200, 700, callbacks)
    expect(clock.currentTime).toBe(0)
    const pieces = clock.played()
    expect(pieces.map((p) => p.startedAt !== null)).toEqual([true, true, true, true, true])
    const at = pieces.map((p) => p.startedAt!)
    const end = (i: number) => at[i] + pieces[i].duration!
    // A synthetic clip's tone is its loud part; the piece is 20 ms wider each
    // side (one smoothed window and the padding)
    const EDGE = 0.02
    const loudStart = (i: number) => at[i] + EDGE
    const loudEnd = (i: number) => end(i) - EDGE
    // number-20 · number-3, then operator-minus · number-7, then number-5
    expect(at[0]).toBeCloseTo(0.7, 9)
    expect(at[1] - end(0)).toBeCloseTo(0.06, 9)
    expect(loudStart(2) - loudEnd(1)).toBeCloseTo(1.2, 6)
    expect(at[3] - end(2)).toBeCloseTo(0.06, 9)
    expect(loudStart(4) - loudEnd(3)).toBeCloseTo(1.2, 6)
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

  it('each piece fades in and out over 10 ms, inside its span', async () => {
    const { clock, player, item } = await ready([4])
    player.play(item, 500, 700, recorder().callbacks)
    const [piece] = clock.played()
    const at = piece.startedAt!
    const end = at + piece.duration!
    const fade = clock.gains.find((g) => g.ramps.length > 0)!
    expect(fade.ramps.map(([kind, value]) => [kind, value])).toEqual([
      ['set', 0],
      ['ramp', 1],
      ['set', 1],
      ['ramp', 0],
    ])
    expect(fade.ramps[0][2]).toBeCloseTo(at, 9)
    expect(fade.ramps[1][2]).toBeCloseTo(at + 0.01, 9)
    expect(fade.ramps[2][2]).toBeCloseTo(end - 0.01, 9)
    expect(fade.ramps[3][2]).toBeCloseTo(end, 9)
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
    // A run that ended on its own never cancels: the browser's cancel is global
    player.stop()
    expect(speech.cancelled).toBe(0)
  })

  it('an utterance whose end never comes fails the run at its limit; the stop then cancels it', async () => {
    const speech = new FakeSpeech()
    const clock = new FakeClock()
    const player = createListeningPlayer(fakeDeps(clock, { speech, voiceFor: async () => null }))
    await player.unlock()
    await player.prepare(['operator-minus', 'number-4'])
    const { events, callbacks } = recorder()
    player.play(itemOf([-4, 4]), 500, 700, callbacks)
    clock.advanceTo(0.7)
    speech.spoken[0].onstart?.()
    const limit = speechLimitMs('minus 4') / 1000
    expect(limit).toBeGreaterThan(4)
    clock.advanceTo(0.7 + limit - 0.01)
    expect(events).toEqual(['start 0'])
    clock.advanceTo(0.7 + limit)
    expect(events).toEqual(['start 0', 'error'])
    // The failed run's stop cancels its own utterance, still in the queue
    player.stop()
    expect(speech.cancelled).toBe(1)
    // Nothing after, even if the browser answers late
    speech.spoken[0].onend?.()
    clock.advanceTo(30)
    expect(events).toEqual(['start 0', 'error'])
  })

  it('an utterance that ends in time clears its limit', async () => {
    const speech = new FakeSpeech()
    const clock = new FakeClock()
    const player = createListeningPlayer(fakeDeps(clock, { speech, voiceFor: async () => null }))
    await player.unlock()
    await player.prepare(['number-4', 'number-5'])
    const { events, callbacks } = recorder()
    player.play(itemOf([4, 5]), 500, 700, callbacks)
    clock.advanceTo(0.7)
    speech.spoken[0].onend?.()
    clock.advanceTo(1.2)
    // The second is held and slow, but inside its own limit
    clock.advanceTo(1.2 + speechLimitMs('5') / 1000 - 0.1)
    speech.spoken[1].onend?.()
    clock.advanceTo(60)
    expect(events).toEqual(['end 0', 'end 1', 'done'])
  })

  it('a clip that cannot be decoded, or a voice that lacks one: the browser speech', async () => {
    const speech = new FakeSpeech()
    const clock = new FakeClock()
    const player = createListeningPlayer(fakeDeps(clock, { speech }))
    expect(await player.prepare(['number-1', 'broken-clip'])).toBe('browser')
    const noVoice = createListeningPlayer(
      fakeDeps(new FakeClock(), { speech, voiceFor: async () => null })
    )
    expect(await noVoice.prepare(['number-1'])).toBe('browser')
  })

  it('no speech either: none (the C62 card)', async () => {
    const player = createListeningPlayer(
      fakeDeps(new FakeClock(), { speech: null, voiceFor: async () => null })
    )
    expect(await player.prepare(['number-1'])).toBe('none')
    const { events, callbacks } = recorder()
    player.play(itemOf([1, 2]), 500, 700, callbacks)
    expect(events).toEqual(['error'])
  })

  it('a stopped speech reports nothing after', async () => {
    const speech = new FakeSpeech()
    const clock = new FakeClock()
    const player = createListeningPlayer(fakeDeps(clock, { speech, voiceFor: async () => null }))
    await player.unlock()
    await player.prepare(['number-1'])
    const { events, callbacks } = recorder()
    player.play(itemOf([1, 2]), 500, 700, callbacks)
    clock.advanceTo(1)
    speech.spoken[0].onstart?.()
    player.stop()
    // Its own utterance was still speaking: cancelled
    expect(speech.cancelled).toBe(1)
    speech.spoken[0].onend?.()
    clock.advanceTo(10)
    expect(events).toEqual(['start 0'])
    expect(speech.spoken).toHaveLength(1)
  })

  it('the tap primes the browser speech with one silent, empty utterance; not once the clips are had', async () => {
    const speech = new FakeSpeech()
    const player = createListeningPlayer(fakeDeps(new FakeClock(), { speech }))
    player.primeSpeech()
    expect(speech.spoken.map((u) => [u.text, u.volume])).toEqual([['', 0]])
    expect(await player.prepare(['number-1'])).toBe('clips')
    player.primeSpeech()
    expect(speech.spoken).toHaveLength(1)
  })

  it('prepare waits for the chain and manifest before it decides', async () => {
    let answer: (v: string | null) => void = () => {}
    const player = createListeningPlayer(
      fakeDeps(new FakeClock(), {
        speech: new FakeSpeech(),
        voiceFor: () =>
          new Promise((resolve) => {
            answer = resolve
          }),
      })
    )
    const mode = player.prepare(['number-1'])
    answer('onyx')
    expect(await mode).toBe('clips')
  })

  it('the time limit settles prepare: its fetches are aborted, and the speech (or none) says the part', async () => {
    const signals: (AbortSignal | undefined)[] = []
    const never = new Promise<ArrayBuffer>(() => {})
    const over = {
      fetchClip: async (_v: string, _id: string, signal?: AbortSignal) => {
        signals.push(signal)
        return never
      },
    }
    const controller = new AbortController()
    const withSpeech = createListeningPlayer(
      fakeDeps(new FakeClock(), { ...over, speech: new FakeSpeech() })
    )
    const mode = withSpeech.prepare(['number-1', 'number-2'], controller.signal)
    await Promise.resolve()
    controller.abort()
    expect(await mode).toBe('browser')
    expect(signals.every((s) => s === controller.signal)).toBe(true)
    // No speech: none (C62); a manifest that never comes is the same
    const late = new AbortController()
    const silent = createListeningPlayer(
      fakeDeps(new FakeClock(), { speech: null, voiceFor: () => new Promise(() => {}) })
    )
    const none = silent.prepare(['number-1'], late.signal)
    late.abort()
    expect(await none).toBe('none')
  })

  it('a prepare whose wait ends takes nothing from another waiting on the same clips', async () => {
    const answers = new Map<
      string,
      { resolve(data: ArrayBuffer): void; reject(e: Error): void }[]
    >()
    const player = createListeningPlayer(
      fakeDeps(new FakeClock(), {
        speech: new FakeSpeech(),
        fetchClip: (_v, id, signal) =>
          new Promise<ArrayBuffer>((resolve, reject) => {
            answers.set(id, [...(answers.get(id) ?? []), { resolve, reject }])
            signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
          }),
      })
    )
    const data = (id: string) => new TextEncoder().encode(id).buffer as ArrayBuffer
    // The first wait (a view that went away) started the fetch; the second shares it
    const gone = new AbortController()
    const first = player.prepare(['number-1'], gone.signal)
    await Promise.resolve()
    const second = player.prepare(['number-1'], new AbortController().signal)
    await Promise.resolve()
    expect(answers.get('number-1')).toHaveLength(1)
    gone.abort()
    expect(await first).toBe('browser')
    // The second asks again, under its own wait, and has the clip
    await vi.waitFor(() => expect(answers.get('number-1')).toHaveLength(2))
    answers.get('number-1')?.[1].resolve(data('number-1'))
    expect(await second).toBe('clips')
    // A wait already over fetches nothing
    const over = new AbortController()
    over.abort()
    expect(await player.prepare(['number-2'], over.signal)).toBe('browser')
    expect(answers.has('number-2')).toBe(false)
  })

  it('a clip that is not there is asked for once a prepare, never twice', async () => {
    const deps = fakeDeps(new FakeClock(), { speech: new FakeSpeech() })
    const player = createListeningPlayer(deps)
    const clips = ['number-1', 'missing-9']
    expect(await player.prepare(clips, new AbortController().signal)).toBe('browser')
    expect(deps.fetched).toEqual(['onyx/number-1', 'onyx/missing-9'])
    // Try again asks once more, for the one it lacks
    expect(await player.prepare(clips, new AbortController().signal)).toBe('browser')
    expect(deps.fetched).toEqual(['onyx/number-1', 'onyx/missing-9', 'onyx/missing-9'])
  })

  it('the latest prepare says how the part is said: one ended for another changes nothing', async () => {
    const speech = new FakeSpeech()
    const base = fakeDeps(new FakeClock())
    const player = createListeningPlayer(
      fakeDeps(new FakeClock(), {
        speech,
        // number-1 never comes; every other clip does
        fetchClip: (v, id, signal) =>
          id === 'number-1'
            ? new Promise<ArrayBuffer>((_resolve, reject) => {
                signal?.addEventListener('abort', () => reject(new Error('aborted')), {
                  once: true,
                })
              })
            : base.fetchClip(v, id, signal),
      })
    )
    const gone = new AbortController()
    const first = player.prepare(['number-1'], gone.signal)
    expect(await player.prepare(['number-2'], new AbortController().signal)).toBe('clips')
    gone.abort()
    expect(await first).toBe('browser')
    // Still said by its clips: the tap says no silent word
    player.primeSpeech()
    expect(speech.spoken).toHaveLength(0)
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

  it('the session can be claimed ahead of the tap, with no clock made for it', () => {
    const nav = { audioSession: { type: 'auto' } }
    let clocks = 0
    const player = createListeningPlayer(
      fakeDeps(new FakeClock(), {
        navigator: nav,
        createClock: () => {
          clocks++
          return new FakeClock()
        },
      })
    )
    player.claimPlayback()
    expect(nav.audioSession.type).toBe('playback')
    expect(clocks).toBe(0)
  })
})

describe("the site's voices and the app's audio manager", () => {
  const response = (body: unknown, ok = true) =>
    Promise.resolve({ ok, status: ok ? 200 : 500, json: async () => body } as Response)

  it('the chain then the manifest of its recorded voices; the first voice with every clip', async () => {
    const asked: string[] = []
    const fetcher = vi.fn((url: string) => {
      asked.push(url)
      return url.startsWith('/api/settings/voice-chain')
        ? response({
            voiceChain: [
              { type: 'pregenerated', name: 'nova' },
              { type: 'browser-tts' },
              { type: 'pregenerated', name: 'onyx' },
            ],
          })
        : response({
            clipIdsByVoice: { nova: ['number-1', 'number-2'], onyx: ['number-1', 'number-9'] },
          })
    })
    const voices = await recordedVoices(fetcher as never)
    expect(asked).toEqual([
      '/api/settings/voice-chain',
      '/api/audio/collected-clips/manifest?voices=nova,onyx',
    ])
    expect(voiceWithAll(voices, ['number-1', 'number-2'])).toBe('nova')
    expect(voiceWithAll(voices, ['number-1', 'number-9'])).toBe('onyx')
    expect(voiceWithAll(voices, ['number-3'])).toBeNull()
    await expect(recordedVoices((() => response({}, false)) as never)).rejects.toThrow()
  })

  it('one load of the chain serves every wait; a wait that finds another has ended it loads again', async () => {
    const calls: { url: string; signal?: AbortSignal }[] = []
    const chain = { voiceChain: [{ type: 'pregenerated', name: 'onyx' }] }
    const manifest = { clipIdsByVoice: { onyx: ['number-1'] } }
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: { signal?: AbortSignal }) => {
        calls.push({ url, signal: init?.signal })
        // The first wait's chain never answers; it ends with its signal
        if (calls.length === 1)
          return new Promise<Response>((_resolve, reject) =>
            init?.signal?.addEventListener('abort', () => reject(new Error('aborted')), {
              once: true,
            })
          )
        return response(url.startsWith('/api/settings/voice-chain') ? chain : manifest)
      })
    )
    try {
      const deps = browserPlayerDeps({ getSnapshot: () => ({ volume: 1 }) } as never)
      const gone = new AbortController()
      const first = deps.voiceFor(['number-1'], gone.signal)
      const second = deps.voiceFor(['number-1'], new AbortController().signal)
      expect(calls).toHaveLength(1)
      gone.abort()
      await expect(first).rejects.toThrow()
      expect(await second).toBe('onyx')
      expect(calls.map((c) => c.url)).toEqual([
        '/api/settings/voice-chain',
        '/api/settings/voice-chain',
        '/api/audio/collected-clips/manifest?voices=onyx',
      ])
      // Had once: the next wait fetches nothing
      expect(await deps.voiceFor(['number-1'])).toBe('onyx')
      expect(calls).toHaveLength(3)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('the manager is read for its volume only; nothing is spoken or subtitled through it', async () => {
    const manager = {
      getClipAvailability: vi.fn(),
      getSnapshot: vi.fn(() => ({ volume: 0.35, subtitleText: null })),
      speak: vi.fn(),
      speakSequence: vi.fn(),
      register: vi.fn(),
      preloadForSpeak: vi.fn(),
      dismissSubtitle: vi.fn(),
      configure: vi.fn(),
    }
    const deps = browserPlayerDeps(manager as never)
    expect(deps.volume()).toBe(0.35)
    const clock = new FakeClock()
    const player = createListeningPlayer({ ...fakeDeps(clock), volume: deps.volume })
    await player.unlock()
    await player.prepare(['number-9', 'number-1'])
    player.play(itemOf([9, 1]), 500, 700, recorder().callbacks)
    clock.advanceTo(10)
    expect(clock.gains.some((g) => g.gain.value === 0.35)).toBe(true)
    for (const fn of [
      manager.getClipAvailability,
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
