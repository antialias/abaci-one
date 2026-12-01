'use client'

/**
 * The player's ties to this browser and this site (A36, A37): the browser's
 * Web Audio clock and speech; the site's voice chain, its clip manifest and
 * its clip route, fetched here (the same two routes the app's audio manager
 * reads, so the part can wait for them, within its time limit, rather than
 * find the manager not yet loaded); and, from the manager, only the
 * device's volume. Nothing is played through the manager.
 */

import type { TtsAudioManager } from '@/lib/audio/TtsAudioManager'
import type { VoiceSourceData } from '@/lib/audio/voiceSource'
import type { AudioClockLike, PlayerDeps, SpeechLike, SpeechUtteranceLike } from './player'

/** The recorded voices of the chain, in order, each with the clips it has */
export type RecordedVoices = { name: string; clipIds: ReadonlySet<string> }[]

/** The first recorded voice with every one of the clips */
export function voiceWithAll(voices: RecordedVoices, clipIds: readonly string[]): string | null {
  if (clipIds.length === 0) return null
  return voices.find((v) => clipIds.every((id) => v.clipIds.has(id)))?.name ?? null
}

/** The chain, then the manifest of its recorded voices */
export async function recordedVoices(
  fetcher: typeof fetch,
  signal?: AbortSignal
): Promise<RecordedVoices> {
  const chainRes = await fetcher('/api/settings/voice-chain', { signal })
  if (!chainRes.ok) throw new Error(`voice chain: ${chainRes.status}`)
  const { voiceChain } = (await chainRes.json()) as { voiceChain?: VoiceSourceData[] }
  const names = (voiceChain ?? []).flatMap((v) =>
    v.type === 'pregenerated' || v.type === 'custom' ? [v.name] : []
  )
  if (names.length === 0) return []
  const manifestRes = await fetcher(
    `/api/audio/collected-clips/manifest?voices=${names.map(encodeURIComponent).join(',')}`,
    { signal }
  )
  if (!manifestRes.ok) throw new Error(`clip manifest: ${manifestRes.status}`)
  const { clipIdsByVoice } = (await manifestRes.json()) as {
    clipIdsByVoice?: Record<string, string[]>
  }
  return names.map((name) => ({ name, clipIds: new Set(clipIdsByVoice?.[name] ?? []) }))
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
  // Loaded once a player; a failed or aborted load is tried again by the next prepare
  // (and by one waiting on it)
  let voices: Promise<RecordedVoices> | null = null
  return {
    createClock: () => {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      return new Ctor() as unknown as AudioClockLike
    },
    fetchClip: async (voice, clipId, signal) => {
      const res = await fetch(
        `/api/audio/clips/${encodeURIComponent(voice)}/${encodeURIComponent(clipId)}`,
        { signal }
      )
      if (!res.ok) throw new Error(`clip ${voice}/${clipId}: ${res.status}`)
      return res.arrayBuffer()
    },
    voiceFor: async (clipIds, signal) => {
      // One load serves every prepare, and it ends with the wait that started
      // it (its limit, or its view going away): a wait that finds another's
      // load ended loads again, under its own signal
      for (;;) {
        const shared = voices
        const loading = shared ?? recordedVoices(fetch, signal)
        voices = loading
        try {
          return voiceWithAll(await loading, clipIds)
        } catch (error) {
          if (voices === loading) voices = null
          if (!shared || signal?.aborted) throw error
        }
      }
    },
    volume: () => manager.getSnapshot().volume,
    speech: browserSpeech(),
    navigator: typeof navigator === 'undefined' ? undefined : navigator,
  }
}
