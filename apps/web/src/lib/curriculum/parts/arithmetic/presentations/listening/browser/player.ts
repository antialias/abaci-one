/**
 * Listening's player (A36): its own small Web Audio player, used by nothing
 * else in the app and playing nothing through the app's audio manager.
 *
 * - `unlock()` starts the audio clock (in the kid's tap) and asks the
 *   browser, where it offers `navigator.audioSession`, for `playback`, so a
 *   phone's silent switch does not mute the part.
 * - `primeSpeech()` speaks one silent, empty utterance, in the tap: a phone
 *   (iOS Safari) lets a page speak only once it has spoken inside a tap.
 *   Not when the part is said by its clips: the part is prepared before its
 *   tap (A37.2), so the tap knows, and a tap that says nothing has only the
 *   clock to start.
 * - `prepare(clipIds, signal)` waits for the site's voice chain and its
 *   manifest, picks the first recorded voice that has every clip, fetches
 *   each clip once, decodes it and finds the word in it (`wordSpanOf`). If
 *   no voice has them all, or one cannot be fetched, decoded or holds no
 *   word, or `signal` aborts first (the screen's time limit): the browser's
 *   own speech; if there is none: `none` (the screen's C62).
 * - `play(...)` schedules every piece on the audio clock before the first
 *   sound (`scheduleOf`) and reports each utterance's start, each word's end
 *   and the end of the last from the sources' own `ended` events: a silent
 *   source stopped at each utterance's start marks it. No timer, no polling.
 *   Each piece fades in and out over `FADE_MS`, inside its span's padding,
 *   so a cut never clicks. The browser's speech says one utterance at a
 *   time; its gap (and the lead-in) is a silent source on the same clock.
 *   Each utterance is held while it speaks (Chrome drops the events of one
 *   nothing holds) and given a generous limit from its length
 *   (`speechLimitMs`): a browser that never says it ended fails the run
 *   (C62). That limit is a bounded wait on an answer the browser may never
 *   give, not a fix for a race.
 * - `stop()` silences at once; nothing is reported after it. A second
 *   `play` stops the first, so two items never speak over each other. The
 *   browser's `speechSynthesis.cancel()` is global (it would cut any other
 *   speech the app has started), so it is called only by a stop while one
 *   of this player's own utterances is still queued or speaking; a run that
 *   ends on its own never calls it.
 *
 * The device's audio-help switch does not silence it (the sound is the
 * problem; the kid's tap is the yes); its volume is the device's setting.
 */

import { scheduleOf } from './schedule'
import { FADE_MS, type WordSpan, wordSpanOf } from './trim'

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
  gain: {
    value: number
    setValueAtTime(value: number, time: number): unknown
    linearRampToValueAtTime(value: number, time: number): unknown
  }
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
  fetchClip(voice: string, clipId: string, signal?: AbortSignal): Promise<ArrayBuffer>
  /**
   * The first recorded voice of the site's chain with every one of these
   * clips, else null; it waits for the chain and its manifest
   */
  voiceFor(clipIds: readonly string[], signal?: AbortSignal): Promise<string | null>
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
  /**
   * Ask for the `playback` audio session where the browser has one: when the
   * card shows, ahead of its tap, so the tap does not also change the session
   */
  claimPlayback(): void
  /** Whether the audio clock runs now */
  isRunning(): boolean
  /** Called whenever the audio clock starts or stops; returns the unsubscribe */
  onClockChange(listener: () => void): () => void
  /** One silent utterance, in the tap, so the browser's speech may speak later (a phone); none when the clips say the part */
  primeSpeech(): void
  /**
   * Ready the part's clips; `signal` aborting (the time limit, or its view
   * going away) settles it at once. It needs no tap and no running clock.
   */
  prepare(clipIds: readonly string[], signal?: AbortSignal): Promise<PreparedMode>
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

/**
 * How long one utterance of the browser's speech may take before the run is
 * failed: generous (a number takes well under a second to say), from its
 * length, for a browser that never fires its end.
 */
export function speechLimitMs(text: string): number {
  return 3000 + 250 * text.length
}

/** Settles when `signal` aborts (never, without one) */
function abortedOf(signal: AbortSignal | undefined): Promise<null> {
  return new Promise((resolve) => {
    if (!signal) return
    if (signal.aborted) return resolve(null)
    signal.addEventListener('abort', () => resolve(null), { once: true })
  })
}

interface Run {
  /** Whether it may still report */
  live: boolean
  nodes: SourceLike[]
  gains: GainLike[]
  /** This player's utterances queued or speaking: held, so their events come */
  utterances: Set<SpeechUtteranceLike>
}

export function createListeningPlayer(deps: PlayerDeps): ListeningPlayer {
  let clock: AudioClockLike | null = null
  const listeners = new Set<() => void>()
  const notify = () => {
    for (const l of listeners) l()
  }
  /** Each clip once, per voice: the fetch and decode in flight or done */
  /** A clip being had: one fetch for every prepare that wants it, ended by the wait that started it */
  const clips = new Map<string, { clip: Promise<Clip | null>; signal: AbortSignal | undefined }>()
  /** The clips decoded, by the same key: what `play` schedules from, synchronously */
  const decoded = new Map<string, Clip>()
  let mode: PreparedMode | null = null
  /** How many prepares have begun: only the latest sets `voice` and `mode` */
  let prepares = 0
  let voice: string | null = null
  /** The play running */
  let run: Run | null = null
  /** The silent utterance of the last tap, held until it ends */
  let primed: SpeechUtteranceLike | null = null

  const clockOf = (): AudioClockLike => {
    if (!clock) {
      clock = deps.createClock()
      clock.addEventListener?.('statechange', notify)
    }
    return clock
  }

  const clipOf = (v: string, clipId: string, signal?: AbortSignal) => {
    const key = `${v}/${clipId}`
    let found = clips.get(key)
    if (!found) {
      const clip = deps
        .fetchClip(v, clipId, signal)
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
        .then((c: Clip | null) => {
          if (c) decoded.set(key, c)
          else clips.delete(key)
          return c
        })
      found = { clip, signal }
      clips.set(key, found)
    }
    return found
  }

  /**
   * A clip under this wait. One fetch serves every prepare that wants the
   * clip, and it ends with the wait that started it: a clip lost to another
   * wait's end is asked for once more, under this one. A clip that failed
   * for any other reason (not there, not decodable, no word in it) is not.
   */
  const clipFor = async (v: string, clipId: string, signal?: AbortSignal): Promise<Clip | null> => {
    const asked = clipOf(v, clipId, signal)
    const clip = await asked.clip
    const lostToAnother = asked.signal !== signal && asked.signal?.aborted === true
    if (clip || !lostToAnother || signal?.aborted) return clip
    return clipOf(v, clipId, signal).clip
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
    // Global: only while one of this run's own utterances is still in the queue
    if (ended.utterances.size > 0) {
      ended.utterances.clear()
      deps.speech?.cancel()
    }
  }

  /** A silent source on the clock that ends at `at`: its `ended` marks the moment */
  const markAt = (r: Run, mute: GainLike, at: number, then: () => void): SourceLike => {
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
    return silent
  }

  /** A mark no longer wanted: it reports nothing */
  const unmark = (silent: SourceLike) => {
    silent.onended = null
    try {
      silent.stop()
    } catch {
      // Already stopped
    }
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

    claimPlayback: () => requestPlaybackSession(deps.navigator),

    isRunning: () => clock?.state === 'running',

    onClockChange(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },

    get mode() {
      return mode
    },

    primeSpeech() {
      const speech = deps.speech
      if (!speech || mode === 'clips') return
      const u = speech.utterance('')
      u.volume = 0
      primed = u
      const release = () => {
        if (primed === u) primed = null
      }
      u.onend = release
      u.onerror = release
      try {
        speech.speak(u)
      } catch {
        release()
      }
    },

    async prepare(clipIds, signal) {
      const mine = ++prepares
      const work = (async (): Promise<string | null> => {
        const v = await deps.voiceFor(clipIds, signal).catch(() => null)
        // A wait already over fetches nothing
        if (!v || signal?.aborted) return null
        const loaded = await Promise.all(clipIds.map((id) => clipFor(v, id, signal)))
        return loaded.every((c) => c !== null) ? v : null
      })()
      // The time limit settles it: whatever has not come by then is not had
      const v = await Promise.race([work, abortedOf(signal)])
      const had = v && !signal?.aborted ? v : null
      const answer: PreparedMode = had ? 'clips' : deps.speech ? 'browser' : 'none'
      // The latest prepare says how the part is said: one ended for another changes nothing
      if (mine === prepares) {
        voice = had
        mode = answer
      }
      return answer
    },

    play(item, gapMs, leadInMs, callbacks) {
      stop()
      const c = clockOf()
      const r: Run = { live: true, nodes: [], gains: [], utterances: new Set() }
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
          // In and out over FADE_MS, inside the span's padding: a cut never clicks
          const fade = c.createGain()
          const f = Math.min(FADE_MS / 1000, piece.duration / 2)
          const endAt = piece.at + piece.duration
          fade.gain.setValueAtTime(0, piece.at)
          fade.gain.linearRampToValueAtTime(1, piece.at + f)
          fade.gain.setValueAtTime(1, endAt - f)
          fade.gain.linearRampToValueAtTime(0, endAt)
          fade.connect(out)
          r.gains.push(fade)
          source.connect(fade)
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
      const fail = () => {
        if (!r.live) return
        r.live = false
        callbacks.onError()
      }
      const say = (i: number) => {
        const text = item.texts[i]
        const u = speech.utterance(text)
        u.volume = Math.max(0, Math.min(1, deps.volume()))
        // Held while it speaks; a browser that never ends it fails the run
        r.utterances.add(u)
        const limit = markAt(r, mute, c.currentTime + speechLimitMs(text) / 1000, fail)
        const settle = () => {
          r.utterances.delete(u)
          unmark(limit)
        }
        u.onstart = () => {
          if (r.live) callbacks.onStart(i)
        }
        u.onend = () => {
          settle()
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
          settle()
          fail()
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
