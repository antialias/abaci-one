'use client'

/**
 * The player's ties to this browser and this site (A36): the browser's
 * Web Audio clock and speech, the site's clip route, and, from the app's
 * audio manager, only what it read: the voice chain with its clip manifest,
 * and the device's volume. Nothing is played through the manager.
 */

import type { TtsAudioManager } from '@/lib/audio/TtsAudioManager'
import type { AudioClockLike, PlayerDeps, SpeechLike, SpeechUtteranceLike } from './player'

/** The first recorded voice of the chain with every one of the clips */
export function voiceForOf(manager: Pick<TtsAudioManager, 'getClipAvailability'>) {
  return (clipIds: readonly string[]): string | null => {
    if (clipIds.length === 0) return null
    const per = clipIds.map((id) => manager.getClipAvailability(id))
    const voices = per[0] ?? []
    for (let v = 0; v < voices.length; v++) {
      const source = voices[v].source
      if (source.type !== 'pregenerated' && source.type !== 'custom') continue
      if (per.every((availability) => availability[v]?.hasClip === true)) return source.name
    }
    return null
  }
}

function browserSpeech(): SpeechLike | null {
  if (typeof window === 'undefined') return null
  const synth = window.speechSynthesis
  const Utterance = window.SpeechSynthesisUtterance
  if (!synth || typeof Utterance !== 'function') return null
  return {
    speak: (u) => synth.speak(u as unknown as SpeechSynthesisUtterance),
    cancel: () => synth.cancel(),
    utterance: (text) => {
      const u = new Utterance(text)
      u.lang = 'en-US'
      return u as unknown as SpeechUtteranceLike
    },
  }
}

export function browserPlayerDeps(manager: TtsAudioManager): PlayerDeps {
  return {
    createClock: () => {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      return new Ctor() as unknown as AudioClockLike
    },
    fetchClip: async (voice, clipId) => {
      const res = await fetch(
        `/api/audio/clips/${encodeURIComponent(voice)}/${encodeURIComponent(clipId)}`
      )
      if (!res.ok) throw new Error(`clip ${voice}/${clipId}: ${res.status}`)
      return res.arrayBuffer()
    },
    voiceFor: voiceForOf(manager),
    volume: () => manager.getSnapshot().volume,
    speech: browserSpeech(),
    navigator: typeof navigator === 'undefined' ? undefined : navigator,
  }
}
