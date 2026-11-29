/**
 * Listening's player (A36): its own small Web Audio player, used by nothing
 * else in the app and playing nothing through the app's audio manager.
 *
 * - `unlock()` starts the audio clock (in the kid's tap) and asks the
 *   browser, where it offers `navigator.audioSession`, for `playback`, so a
 *   phone's silent switch does not mute the part.
 * - `prepare(clipIds)` picks the first recorded voice of the site's chain
 *   that has every clip, fetches each clip once, decodes it and finds the
 *   word in it (`wordSpanOf`). If no voice has them all, or one cannot be
 *   fetched, decoded or holds no word: the browser's own speech; if there
 *   is none: `none` (the screen's C62).
 * - `play(...)` schedules every piece on the audio clock before the first
 *   sound (`scheduleOf`) and reports each utterance's start, each word's end
 *   and the end of the last from the sources' own `ended` events: a silent
 *   source stopped at each utterance's start marks it. No timer, no polling.
 *   The browser's speech says one utterance at a time; its gap (and the
 *   lead-in) is a silent source on the same clock.
 * - `stop()` silences at once; nothing is reported after it. A second
 *   `play` stops the first, so two items never speak over each other.
 *
 * The device's audio-help switch does not silence it (the sound is the
 * problem; the kid's tap is the yes); its volume is the device's setting.
 */

import { scheduleOf } from './schedule'
import { type WordSpan, wordSpanOf } from './trim'

/** The slice of an AudioBufferSourceNode the player uses */
export interface SourceLike {
  buffer: AudioBufferLike | null
  loop: boolean
  onended: (() => void) | null
  connect(node: unknown): unknown
  disconnect(): void
  start(when?: number, offset?: number, duration?: number): void
  stop(when?: number): void
}

export interface GainLike {
  gain: { value: number }
  connect(node: unknown): unknown
  disconnect(): void
}

export interface AudioBufferLike {
  readonly numberOfChannels: number
  readonly sampleRate: number
  readonly length: number
  readonly duration: number
  getChannelData(channel: number): Float32Array
}

/** The slice of a BaseAudioContext the player uses (an OfflineAudioContext will do) */
export interface AudioClockLike {
  readonly currentTime: number
  readonly state: string
  readonly sampleRate: number
  readonly destination: unknown
  createBufferSource(): SourceLike
  createGain(): GainLike
  createBuffer(channels: number, length: number, sampleRate: number): AudioBufferLike
  decodeAudioData(data: ArrayBuffer): Promise<AudioBufferLike>
  resume?(): Promise<void>
  close?(): Promise<void>
  addEventListener?(type: 'statechange', listener: () => void): void
  removeEventListener?(type: 'statechange', listener: () => void): void
}

export interface SpeechUtteranceLike {
  text: string
  volume: number
  onstart: (() => void) | null
  onend: (() => void) | null
  onerror: (() => void) | null
}

/** The slice of `speechSynthesis` the player uses */
export interface SpeechLike {
  speak(utterance: SpeechUtteranceLike): void
  cancel(): void
  utterance(text: string): SpeechUtteranceLike
}

export interface PlayerDeps {
  createClock(): AudioClockLike
  fetchClip(voice: string, clipId: string): Promise<ArrayBuffer>
  /** The first recorded voice of the site's chain with every one of these clips, else null */
  voiceFor(clipIds: readonly string[]): string | null
  /** 0 to 1: the device's audio setting */
  volume(): number
  speech: SpeechLike | null
  /** Where `audioSession` may be (the browser's navigator) */
  navigator?: unknown
}

/** How a prepared part is said: the clips, the browser's speech, or not at all (C62) */
export type PreparedMode = 'clips' | 'browser' | 'none'

export interface PlayItem {
  /** Each utterance's clips (for the clips) */
  clipIds: readonly (readonly string[])[]
  /** Each utterance's words (for the browser's speech) */
  texts: readonly string[]
}

export interface PlayCallbacks {
  onStart(utterance: number): void
  onWordEnd(utterance: number): void
  onEnd(): void
  /** The browser's speech failed mid-item */
  onError(): void
}

export interface ListeningPlayer {
  /** Start the audio clock (call it in a tap); true when it runs */
  unlock(): Promise<boolean>
  /** Whether the audio clock runs now */
  isRunning(): boolean
  /** Called whenever the audio clock starts or stops; returns the unsubscribe */
  onClockChange(listener: () => void): () => void
  prepare(clipIds: readonly string[]): Promise<PreparedMode>
  /** The last prepare's answer */
  readonly mode: PreparedMode | null
  play(item: PlayItem, gapMs: number, leadInMs: number, callbacks: PlayCallbacks): void
  stop(): void
  dispose(): void
}

/** Ask for `playback` where the browser has an audio session (guarded: most have none) */
export function requestPlaybackSession(nav: unknown): void {
  const session = (nav as { audioSession?: unknown } | null | undefined)?.audioSession
  if (!session || typeof session !== 'object' || !('type' in session)) return
  try {
    ;(session as { type: string }).type = 'playback'
  } catch {
    // A browser that refuses it keeps its own
  }
}

interface Clip {
  buffer: AudioBufferLike
  span: WordSpan
}

export function createListeningPlayer(deps: PlayerDeps): ListeningPlayer {
  let clock: AudioClockLike | null = null
  const listeners = new Set<() => void>()
  const notify = () => {
    for (const l of listeners) l()
  }
  /** Each clip once, per voice: the fetch and decode in flight or done */
  const clips = new Map<string, Promise<Clip | null>>()
  /** The clips decoded, by the same key: what `play` schedules from, synchronously */
  const decoded = new Map<string, Clip>()
  let mode: PreparedMode | null = null
  let voice: string | null = null
  /** The play running: its nodes, and whether it may still report */
  let run: { live: boolean; nodes: SourceLike[]; gains: GainLike[]; speaking: boolean } | null =
    null

  const clockOf = (): AudioClockLike => {
    if (!clock) {
      clock = deps.createClock()
      clock.addEventListener?.('statechange', notify)
    }
    return clock
  }

  const clipOf = (v: string, clipId: string): Promise<Clip | null> => {
    const key = `${v}/${clipId}`
    let found = clips.get(key)
    if (!found) {
      found = deps
        .fetchClip(v, clipId)
        .then((data) => clockOf().decodeAudioData(data))
        .then((buffer) => {
          const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) =>
            buffer.getChannelData(c)
          )
          const span = wordSpanOf(channels, buffer.sampleRate)
          return span ? { buffer, span } : null
        })
        .catch(() => null)
      // A failed clip is tried again by the next prepare
      found = found.then((c) => {
        if (c) decoded.set(key, c)
        else clips.delete(key)
        return c
      })
      clips.set(key, found)
    }
    return found
  }

  const stop = () => {
    if (!run) return
    const ended = run
    run = null
    ended.live = false
    for (const node of ended.nodes) {
      node.onended = null
      try {
        node.stop()
      } catch {
        // Already stopped
      }
      node.disconnect()
    }
    for (const gain of ended.gains) gain.disconnect()
    if (ended.speaking) deps.speech?.cancel()
  }

  /** A silent source on the clock that ends at `at`: its `ended` marks the moment */
  const markAt = (r: NonNullable<typeof run>, mute: GainLike, at: number, then: () => void) => {
    const c = clockOf()
    const silent = c.createBufferSource()
    silent.buffer = c.createBuffer(1, 1, c.sampleRate)
    silent.loop = true
    silent.connect(mute)
    silent.onended = () => {
      if (r.live) then()
    }
    silent.start(c.currentTime)
    silent.stop(Math.max(at, c.currentTime))
    r.nodes.push(silent)
  }

  return {
    async unlock() {
      requestPlaybackSession(deps.navigator)
      const c = clockOf()
      try {
        await c.resume?.()
      } catch {
        // Refused: the card stays
      }
      return c.state === 'running'
    },

    isRunning: () => clock?.state === 'running',

    onClockChange(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },

    get mode() {
      return mode
    },

    async prepare(clipIds) {
      const v = deps.voiceFor(clipIds)
      const loaded = v ? await Promise.all(clipIds.map((id) => clipOf(v, id))) : []
      if (v && loaded.every((c) => c !== null)) {
        voice = v
        mode = 'clips'
      } else {
        voice = null
        mode = deps.speech ? 'browser' : 'none'
      }
      return mode
    },

    play(item, gapMs, leadInMs, callbacks) {
      stop()
      const c = clockOf()
      const r = { live: true, nodes: [] as SourceLike[], gains: [] as GainLike[], speaking: false }
      run = r
      const mute = c.createGain()
      mute.gain.value = 0
      mute.connect(c.destination)
      r.gains.push(mute)
      const startAt = c.currentTime + leadInMs / 1000

      if (mode === 'clips' && voice) {
        const v = voice
        const ids = item.clipIds.flat()
        const missing = ids.some((id) => !decoded.has(`${v}/${id}`))
        if (missing) {
          // Not prepared for this item: nothing is said
          callbacks.onError()
          return
        }
        const spans = new Map(ids.map((id) => [id, decoded.get(`${v}/${id}`)!.span]))
        const out = c.createGain()
        out.gain.value = Math.max(0, Math.min(1, deps.volume()))
        out.connect(c.destination)
        r.gains.push(out)
        // Every piece and every mark on the clock now, before the first sound
        const schedule = scheduleOf(item.clipIds, spans, startAt, gapMs)
        schedule.starts.forEach((at, i) => markAt(r, mute, at, () => callbacks.onStart(i)))
        const lastOf = new Map<number, number>()
        schedule.pieces.forEach((p, k) => lastOf.set(p.utterance, k))
        schedule.pieces.forEach((piece, k) => {
          const source = c.createBufferSource()
          source.buffer = decoded.get(`${v}/${piece.clipId}`)!.buffer
          source.connect(out)
          if (lastOf.get(piece.utterance) === k) {
            const last = piece.utterance === item.clipIds.length - 1
            source.onended = () => {
              if (!r.live) return
              callbacks.onWordEnd(piece.utterance)
              if (last) {
                r.live = false
                callbacks.onEnd()
              }
            }
          }
          source.start(piece.at, piece.offset, piece.duration)
          r.nodes.push(source)
        })
        return
      }

      const speech = deps.speech
      if (mode !== 'browser' || !speech) {
        callbacks.onError()
        return
      }
      r.speaking = true
      const say = (i: number) => {
        const u = speech.utterance(item.texts[i])
        u.volume = Math.max(0, Math.min(1, deps.volume()))
        u.onstart = () => {
          if (r.live) callbacks.onStart(i)
        }
        u.onend = () => {
          if (!r.live) return
          callbacks.onWordEnd(i)
          if (i === item.texts.length - 1) {
            r.live = false
            callbacks.onEnd()
          } else {
            // The gap from the end of the word, on the audio clock
            markAt(r, mute, c.currentTime + gapMs / 1000, () => say(i + 1))
          }
        }
        u.onerror = () => {
          if (r.live) callbacks.onError()
        }
        speech.speak(u)
      }
      markAt(r, mute, startAt, () => say(0))
    },

    stop,

    dispose() {
      stop()
      listeners.clear()
      if (clock) {
        clock.removeEventListener?.('statechange', notify)
        void clock.close?.()
        clock = null
      }
    },
  }
}
