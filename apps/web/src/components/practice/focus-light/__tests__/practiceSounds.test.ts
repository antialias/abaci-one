import { describe, expect, it, vi } from 'vitest'
import { CALL_HZ, createPracticeSounds, PLUCK_HZ, readSoundSettings, SOUND } from '../practiceSounds'

/** A fake AudioContext that records each note's pitch and peak */
function fakeContext(state: AudioContextState = 'suspended') {
  const notes: { hz: number; peak: number; at: number }[] = []
  const ctx = {
    state: state as string,
    currentTime: 1,
    destination: {},
    // A resume runs the context (in the browser: once the promise settles)
    resume: vi.fn(() => {
      ctx.state = 'running'
      return Promise.resolve()
    }),
    createOscillator() {
      const note = { hz: 0, peak: 0, at: 0 }
      notes.push(note)
      return {
        type: 'sine',
        frequency: {
          setValueAtTime: (hz: number, at: number) => {
            note.hz = hz
            note.at = at
          },
        },
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      }
    },
    createBiquadFilter: () => ({
      type: 'lowpass',
      frequency: { setValueAtTime: vi.fn() },
      connect: vi.fn(),
    }),
    createGain() {
      return {
        gain: {
          setValueAtTime: vi.fn(),
          linearRampToValueAtTime: (v: number) => {
            notes[notes.length - 1].peak = v
          },
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
      }
    },
  }
  return { ctx, notes }
}

function setup(settings = { enabled: true, volume: 1 }) {
  const { ctx, notes } = fakeContext()
  const createContext = vi.fn(() => ctx as never)
  const sounds = createPracticeSounds({ createContext, settings: () => settings })
  return { sounds, ctx, notes, createContext, settings }
}

describe('practice sounds', () => {
  it('nothing before a gesture: no context made, no note', () => {
    const { sounds, notes, createContext } = setup()
    sounds.right(2)
    sounds.call()
    expect(createContext).not.toHaveBeenCalled()
    expect(notes).toHaveLength(0)
  })

  it('the gesture makes one context and resumes it', () => {
    const { sounds, ctx, createContext } = setup()
    sounds.unlock()
    sounds.unlock()
    expect(createContext).toHaveBeenCalledTimes(1)
    expect(ctx.resume).toHaveBeenCalled()
  })

  it('a right answer plucks C5, E5, G5, C6 by level, at 0.15 × volume', () => {
    const { sounds, notes } = setup({ enabled: true, volume: 0.5 })
    sounds.unlock()
    for (const level of [0, 1, 2, 3] as const) sounds.right(level)
    expect(notes.map((n) => n.hz)).toEqual([PLUCK_HZ[0], PLUCK_HZ[1], PLUCK_HZ[2], PLUCK_HZ[3]])
    expect(notes.map((n) => Math.round(n.hz))).toEqual([523, 659, 784, 1047])
    expect(notes.every((n) => n.peak === SOUND.pluckPeak * 0.5)).toBe(true)
  })

  it('the call: G4 then C5, 140 ms apart, quieter than the pluck', () => {
    const { sounds, notes } = setup()
    sounds.unlock()
    sounds.call()
    expect(notes.map((n) => n.hz)).toEqual([...CALL_HZ])
    expect(notes[1].at - notes[0].at).toBeCloseTo(0.14)
    expect(notes[0].peak).toBeLessThan(SOUND.pluckPeak)
  })

  it('silent when sound is off: no context even on a gesture', () => {
    const { sounds, notes, createContext } = setup({ enabled: false, volume: 1 })
    sounds.unlock()
    sounds.right(3)
    sounds.call()
    expect(createContext).not.toHaveBeenCalled()
    expect(notes).toHaveLength(0)
  })

  it('silent once turned off after the gesture, and at zero volume', () => {
    const { sounds, notes, settings } = setup()
    sounds.unlock()
    settings.enabled = false
    sounds.right(1)
    settings.enabled = true
    settings.volume = 0
    sounds.right(1)
    expect(notes).toHaveLength(0)
  })

  it('a gesture resumes any context not running: suspended, and iOS interrupted', () => {
    const { sounds, ctx } = setup()
    sounds.unlock()
    expect(ctx.resume).toHaveBeenCalledTimes(1)
    sounds.unlock()
    expect(ctx.resume).toHaveBeenCalledTimes(1)
    ctx.state = 'interrupted'
    sounds.unlock()
    expect(ctx.resume).toHaveBeenCalledTimes(2)
  })

  it('no sound is queued while the context is not running (it would play late, at the next tap)', () => {
    const { sounds, ctx, notes } = setup()
    sounds.unlock()
    for (const state of ['suspended', 'interrupted', 'closed']) {
      ctx.state = state
      sounds.right(2)
      sounds.call()
    }
    expect(notes).toHaveLength(0)
    ctx.state = 'running'
    sounds.right(2)
    expect(notes).toHaveLength(1)
  })

  it("reads the app's audio setting", () => {
    const store = (v: Record<string, string>) => ({ getItem: (k: string) => v[k] ?? null })
    expect(readSoundSettings(store({}))).toEqual({ enabled: true, volume: 0.8 })
    expect(readSoundSettings(store({ 'audio-help-enabled': 'false' })).enabled).toBe(false)
    expect(readSoundSettings(store({ 'audio-help-volume': '40' })).volume).toBe(0.4)
  })
})
