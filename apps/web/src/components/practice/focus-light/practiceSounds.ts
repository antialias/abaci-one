/**
 * The practice screen's two soft sounds (A45): a pluck on a right answer,
 * pitched by the light the screen now shows, and a two-note call when the
 * kid has stalled. Nothing on a wrong answer.
 *
 * One shared AudioContext, made lazily inside the kid's first answering
 * gesture (`unlock`, from a tap, a key or a bead move) and resumed there, so
 * iOS lets it play; never made before a gesture, so nothing sounds before
 * one. Honours the app's sound setting (`audio-help-enabled`, default on) and
 * volume (`audio-help-volume`, 0–100, default 80). Leaves the page's audio
 * session type and Listening's own player alone.
 */

import type { LightLevel } from './lightOf'

/** The pluck's pitch by the light's level: C5, E5, G5, C6 */
export const PLUCK_HZ: Record<LightLevel, number> = { 0: 523.25, 1: 659.26, 2: 783.99, 3: 1046.5 }
/** The call: G4 then C5 */
export const CALL_HZ = [392, 523.25] as const

export const SOUND = {
  /** The pluck's peak gain at full volume */
  pluckPeak: 0.15,
  attackS: 0.01,
  pluckDecayS: 0.25,
  /** The call is quieter than the pluck */
  callPeak: 0.08,
  callDecayS: 0.3,
  /** The call's second note after its first */
  callGapS: 0.14,
  /** The low-pass that softens both */
  lowPassHz: 2_400,
} as const

export interface SoundSettings {
  enabled: boolean
  /** 0–1 */
  volume: number
}

/** The app's sound setting, as the audio manager stores it */
export function readSoundSettings(storage: Pick<Storage, 'getItem'> | null): SoundSettings {
  let enabled = true
  let volume = 0.8
  try {
    if (storage) {
      enabled = (storage.getItem('audio-help-enabled') ?? 'true') !== 'false'
      const raw = Number(storage.getItem('audio-help-volume') ?? '80')
      volume = Number.isFinite(raw) ? Math.min(1, Math.max(0, raw / 100)) : 0.8
    }
  } catch {
    // storage refused (private mode): the defaults
  }
  return { enabled, volume }
}

export interface PracticeSounds {
  /** Inside the kid's gesture: make the context (once) and resume it */
  unlock(): void
  /** A right answer, at the light the screen now shows */
  right(level: LightLevel): void
  /** The stall cue's call */
  call(): void
}

type AudioContextLike = Pick<
  AudioContext,
  'state' | 'currentTime' | 'destination' | 'resume' | 'createOscillator' | 'createGain' | 'createBiquadFilter'
>

export interface PracticeSoundsDeps {
  /** Makes the context (called at most once, inside a gesture) */
  createContext: () => AudioContextLike | null
  settings: () => SoundSettings
}

function browserContext(): AudioContextLike | null {
  if (typeof window === 'undefined') return null
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctor) return null
  try {
    return new Ctor()
  } catch {
    return null
  }
}

export function createPracticeSounds(deps: PracticeSoundsDeps): PracticeSounds {
  let ctx: AudioContextLike | null = null
  let made = false

  /** One soft note: a triangle through a low-pass, a quick attack and a decay */
  const note = (c: AudioContextLike, hz: number, at: number, peak: number, decayS: number) => {
    const osc = c.createOscillator()
    const filter = c.createBiquadFilter()
    const gain = c.createGain()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(hz, at)
    filter.type = 'lowpass'
    filter.frequency.setValueAtTime(SOUND.lowPassHz, at)
    gain.gain.setValueAtTime(0, at)
    gain.gain.linearRampToValueAtTime(peak, at + SOUND.attackS)
    gain.gain.exponentialRampToValueAtTime(0.0001, at + SOUND.attackS + decayS)
    osc.connect(filter)
    filter.connect(gain)
    gain.connect(c.destination)
    osc.start(at)
    osc.stop(at + SOUND.attackS + decayS + 0.05)
  }

  /**
   * The context, when a gesture has made it, it is running and the setting
   * is on. A context not running would queue the note to play late, at the
   * next gesture's resume: no sound is better than a late one.
   */
  const ready = (): { c: AudioContextLike; volume: number } | null => {
    const s = deps.settings()
    if (!s.enabled || s.volume <= 0 || !ctx || ctx.state !== 'running') return null
    return { c: ctx, volume: s.volume }
  }

  return {
    unlock() {
      if (!deps.settings().enabled) return
      if (!made) {
        made = true
        ctx = deps.createContext()
      }
      // Any state but running (suspended; iOS's interrupted), but not a closed one
      if (ctx && ctx.state !== 'running' && ctx.state !== 'closed') {
        void ctx.resume().catch(() => {})
      }
    },
    right(level) {
      const r = ready()
      if (!r) return
      note(r.c, PLUCK_HZ[level], r.c.currentTime, SOUND.pluckPeak * r.volume, SOUND.pluckDecayS)
    },
    call() {
      const r = ready()
      if (!r) return
      const t = r.c.currentTime
      note(r.c, CALL_HZ[0], t, SOUND.callPeak * r.volume, SOUND.callDecayS)
      note(r.c, CALL_HZ[1], t + SOUND.callGapS, SOUND.callPeak * r.volume, SOUND.callDecayS)
    },
  }
}

/** The page's one set of sounds (its context made in the first gesture) */
export const practiceSounds: PracticeSounds = createPracticeSounds({
  createContext: browserContext,
  settings: () => readSoundSettings(typeof window === 'undefined' ? null : window.localStorage),
})
