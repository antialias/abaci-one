/**
 * A fake audio clock for Listening's tests: sources record what they were
 * scheduled to do, and `advanceTo(t)` moves the clock and fires each
 * source's `ended` at its end, in order. Synthetic clips: silence, a tone
 * (the word), silence, as the real clips are laid out.
 */

import type {
  AudioBufferLike,
  AudioClockLike,
  GainLike,
  PlayerDeps,
  SourceLike,
  SpeechLike,
  SpeechUtteranceLike,
} from '../browser/player'

export const RATE = 8000

export function bufferOf(channels: Float32Array[], sampleRate = RATE): AudioBufferLike {
  return {
    numberOfChannels: channels.length,
    sampleRate,
    length: channels[0].length,
    duration: channels[0].length / sampleRate,
    getChannelData: (c) => channels[c],
  }
}

/** `before` s of silence, `word` s of a tone at `amplitude`, `after` s of silence */
export function clipSamples(before: number, word: number, after: number, amplitude = 0.5) {
  const n = (s: number) => Math.round(s * RATE)
  const out = new Float32Array(n(before) + n(word) + n(after))
  for (let i = 0; i < n(word); i++) {
    out[n(before) + i] = amplitude * Math.sin((2 * Math.PI * 220 * i) / RATE)
  }
  return out
}

export interface FakeSource extends SourceLike {
  startedAt: number | null
  offset: number
  duration: number | null
  stoppedAt: number | null
  ended: boolean
  /** When its `ended` comes, if nothing stops it first */
  endTime(): number | null
}

export class FakeClock implements AudioClockLike {
  currentTime = 0
  state = 'suspended'
  sampleRate = RATE
  destination = { destination: true }
  sources: FakeSource[] = []
  gains: (GainLike & { connected: boolean; ramps: [string, number, number][] })[] = []
  private listeners = new Set<() => void>()

  createBufferSource(): FakeSource {
    const clock = this
    const source: FakeSource = {
      buffer: null,
      loop: false,
      onended: null,
      startedAt: null,
      offset: 0,
      duration: null,
      stoppedAt: null,
      ended: false,
      connect: () => undefined,
      disconnect: () => {},
      start(when = clock.currentTime, offset = 0, duration?: number) {
        source.startedAt = when
        source.offset = offset
        source.duration = duration ?? null
      },
      stop(when = clock.currentTime) {
        source.stoppedAt = when
        // A stop now ends it now
        if (when <= clock.currentTime) clock.end(source)
      },
      endTime() {
        if (source.startedAt === null) return null
        const natural =
          source.loop || !source.buffer
            ? Number.POSITIVE_INFINITY
            : source.startedAt + (source.duration ?? source.buffer.duration - source.offset)
        return Math.min(natural, source.stoppedAt ?? Number.POSITIVE_INFINITY)
      },
    }
    this.sources.push(source)
    return source
  }

  createGain() {
    const ramps: [string, number, number][] = []
    const gain = {
      gain: {
        value: 1,
        setValueAtTime: (value: number, time: number) => ramps.push(['set', value, time]),
        linearRampToValueAtTime: (value: number, time: number) => ramps.push(['ramp', value, time]),
      },
      ramps,
      connected: false,
      connect: () => {
        gain.connected = true
        return undefined
      },
      disconnect: () => {
        gain.connected = false
      },
    }
    this.gains.push(gain)
    return gain
  }

  createBuffer(channels: number, length: number, sampleRate: number) {
    return bufferOf(
      Array.from({ length: channels }, () => new Float32Array(length)),
      sampleRate
    )
  }

  decodeAudioData = async (data: ArrayBuffer): Promise<AudioBufferLike> => {
    const id = new TextDecoder().decode(data)
    if (id.startsWith('broken')) throw new Error('cannot decode')
    // A two-part tens word is longer than a unit
    const word = id.endsWith('0') && id !== 'number-10' ? 0.6 : 0.45
    return bufferOf([clipSamples(0.3, word, 1.2)])
  }

  async resume() {
    this.setState('running')
  }

  async close() {
    this.setState('closed')
  }

  setState(state: string) {
    this.state = state
    for (const l of this.listeners) l()
  }

  addEventListener(_type: 'statechange', listener: () => void) {
    this.listeners.add(listener)
  }

  removeEventListener(_type: 'statechange', listener: () => void) {
    this.listeners.delete(listener)
  }

  end(source: FakeSource) {
    if (source.ended) return
    source.ended = true
    source.onended?.()
  }

  /** Move the clock to `t`, firing every `ended` due by then in time order */
  advanceTo(t: number) {
    for (;;) {
      const due = this.sources
        .filter((s) => !s.ended && (s.endTime() ?? Number.POSITIVE_INFINITY) <= t)
        .sort((a, b) => (a.endTime() ?? 0) - (b.endTime() ?? 0))
      if (due.length === 0) break
      this.currentTime = Math.max(this.currentTime, due[0].endTime() ?? t)
      this.end(due[0])
    }
    this.currentTime = t
  }

  /** The pieces that make sound: sources with a decoded clip */
  played() {
    return this.sources.filter((s) => s.buffer !== null && !s.loop)
  }
}

export class FakeSpeech implements SpeechLike {
  spoken: SpeechUtteranceLike[] = []
  cancelled = 0
  speak(u: SpeechUtteranceLike) {
    this.spoken.push(u)
  }
  cancel() {
    this.cancelled++
  }
  utterance(text: string): SpeechUtteranceLike {
    return { text, volume: 1, onstart: null, onend: null, onerror: null }
  }
}

export function fakeDeps(
  clock: FakeClock,
  over: Partial<PlayerDeps> = {}
): PlayerDeps & { fetched: string[] } {
  const fetched: string[] = []
  return {
    createClock: () => clock,
    fetchClip: async (voice, clipId, _signal) => {
      fetched.push(`${voice}/${clipId}`)
      if (clipId.startsWith('missing')) throw new Error('404')
      return new TextEncoder().encode(clipId).buffer as ArrayBuffer
    },
    voiceFor: async () => 'onyx',
    volume: () => 0.8,
    speech: null,
    ...over,
    fetched,
  }
}
