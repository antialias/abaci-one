/**
 * Listening's item view in the real shell (A36), its player on a fake
 * audio clock: the one-tap card first (C60, then C61 while loading); the
 * numbers said with the ear and dots and never a number in the page; keys
 * ignored until the last word ends, then the answer listens and Enter
 * sends; a cover (the part transition, a retry interlude) or a pause (the
 * kid's, the end-early question's) silences the sound at once and the item
 * starts again from its first number; nothing sounds after unmount; and
 * C62 when nothing can say the numbers.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SessionShell } from '@/components/practice/session/SessionShell'
import type { RecordReply } from '@/components/practice/session/sessionKind'
import type { SessionPlan } from '@/db/schema/session-plans'
import { tenProblemSession } from '@/test/fixtures/session-report'
import {
  padState,
  pressPadKey,
  renderWithAnswerPad,
} from '@/components/practice/input/__tests__/testPad'
import type { PlayerDeps } from '../browser/player'
import { PREPARE_LIMIT_MS } from '../browser/useListeningGate'
import { FakeClock, FakeSpeech, fakeDeps } from './fakeAudio'

const audio = vi.hoisted(() => ({
  clock: null as unknown as FakeClock,
  over: {} as Partial<PlayerDeps>,
}))
vi.mock('../browser/browserDeps', async () => {
  const { fakeDeps: deps } = await import('./fakeAudio')
  return { browserPlayerDeps: () => deps(audio.clock, audio.over) }
})
vi.mock('@/contexts/ThemeContext', () => ({ useTheme: () => ({ resolvedTheme: 'light' }) }))
vi.mock('@/contexts/MyAbacusContext', () => ({
  useMyAbacus: () => ({
    isDockedByUser: false,
    requestDock: vi.fn(),
    undock: vi.fn(),
    dock: vi.fn(),
    setDockedValue: vi.fn(),
    visionConfig: { enabled: false, remoteCameraSessionId: null },
    setVisionRemoteSession: vi.fn(),
  }),
}))
vi.mock('@/hooks/useSessionPlan', () => ({
  useSetRemoteCameraSession: () => ({ mutate: vi.fn() }),
}))

const student = { id: 'kid-1', name: 'Kid', emoji: '🦊', color: 'blue' }
const TERMS = [23, 7, -5]

function listeningPlan(): SessionPlan {
  const part = {
    kind: 'arithmetic',
    partNumber: 1,
    type: 'listening',
    presentation: 'listening',
    format: 'vertical',
    useAbacus: false,
    estimatedMinutes: 2,
    level: 4,
    pacing: { gapMs: 500, perTermMs: 1400 },
    slots: [TERMS, [14, 2, 3]].map((terms, index) => ({
      slotId: `l${index}`,
      index,
      purpose: 'focus',
      constraints: {},
      problem: {
        terms,
        answer: terms.reduce((a, b) => a + b, 0),
        skillsRequired: ['basic.directAddition'],
      },
    })),
  }
  return {
    ...tenProblemSession().plan,
    id: 'listening-view-plan',
    parts: [part],
    currentPartIndex: 0,
    results: [],
    partStates: {},
  } as unknown as SessionPlan
}

type Sent = { studentAnswer: number; slotId: string; payload?: Record<string, unknown> }

function renderView(first: { covered?: boolean; pause?: boolean } = {}, { pad = false } = {}) {
  const onAnswer = vi.fn((_r: Sent) => new Promise<RecordReply | null>(() => {}))
  const client = new QueryClient()
  const plan = listeningPlan()
  const ui = (o: { covered?: boolean; pause?: boolean }) => (
    <QueryClientProvider client={client}>
      <SessionShell
        plan={plan}
        student={student}
        onAnswer={onAnswer}
        onEndEarly={vi.fn()}
        covered={o.covered ?? false}
        manualPauseRequest={o.pause ?? false}
        onManualPauseHandled={() => {}}
      />
    </QueryClientProvider>
  )
  const page = (pad ? renderWithAnswerPad : render)(ui(first))
  return {
    onAnswer,
    page,
    set: (o: { covered?: boolean; pause?: boolean }) => page.rerender(ui(o)),
  }
}

const q = (sel: string) => document.querySelector(sel)
const view = () => q('[data-presentation="listening"]') ?? q('[data-listening]')
const step = () => q('[data-listening]')?.getAttribute('data-listening')
const press = (key: string) =>
  act(() => {
    fireEvent.keyDown(document, { key })
  })
/** Move the audio clock on by `dt` seconds */
const advance = (dt: number) =>
  act(() => {
    audio.clock.advanceTo(audio.clock.currentTime + dt)
  })
/** The part's sounds, fetched before any tap, are in (microtasks): Start is offered */
async function soundsLoad() {
  await act(async () => {})
}
/** The tap (once the sounds are in), and the clock started (microtasks) */
async function tapStart() {
  await soundsLoad()
  await act(async () => {
    fireEvent.click(q('[data-action="listening-start"], [data-action="listening-try-again"]')!)
  })
}
const sounding = () =>
  audio.clock
    .played()
    .filter((s) => !s.ended && (s.stoppedAt === null || s.stoppedAt > audio.clock.currentTime))
/** No number of the problem anywhere in the page's text */
function noNumberShown() {
  const text = document.body.textContent ?? ''
  for (const n of [23, 7, 5, 25]) expect(text).not.toMatch(new RegExp(`(^|\\D)${n}(\\D|$)`))
}

beforeEach(() => {
  audio.clock = new FakeClock()
  audio.over = {}
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
    configurable: true,
    get: () => 300,
  })
})
afterEach(() => {
  Reflect.deleteProperty(HTMLElement.prototype, 'offsetWidth')
  vi.useRealTimers()
})

const status = () => q('[data-element="listening-card"]')?.getAttribute('data-status')
/** The tap's time limit runs out (fake timers), and what it settles is drawn */
async function limitPasses() {
  await act(async () => {
    vi.advanceTimersByTime(PREPARE_LIMIT_MS)
  })
}

describe('ListeningItemView', () => {
  it('the card first, its sounds fetched before the tap; the tap starts the clock; then the item is said', async () => {
    const asked: string[] = []
    const base = fakeDeps(audio.clock)
    audio.over = {
      fetchClip: async (v, id) => {
        asked.push(id)
        return base.fetchClip(v, id)
      },
    }
    renderView()
    expect(view()).not.toBeNull()
    // No tap yet: the part's clips are asked for, and Start comes when they are in
    expect(status()).toBe('loading')
    expect(q('[data-action="listening-start"]')).toBeNull()
    await soundsLoad()
    expect(status()).toBe('card')
    expect(asked.length).toBeGreaterThan(0)
    expect(audio.clock.state).toBe('suspended')
    expect(document.body.textContent).toContain('Ready to listen?')
    expect(document.body.textContent).toContain('Turn the sound up, then tap.')
    noNumberShown()
    advance(30)
    expect(audio.clock.played()).toHaveLength(0)
    const before = asked.length
    // The tap itself: nothing to wait for but the clock, so "Getting the sounds…" never shows
    fireEvent.click(q('[data-action="listening-start"]')!)
    expect(status()).not.toBe('loading')
    await act(async () => {})
    expect(audio.clock.state).toBe('running')
    expect(q('[data-element="listening-card"]')).toBeNull()
    expect(asked).toHaveLength(before)
    expect(step()).toBe('lead')
    advance(0.71)
    expect(step()).toBe('speaking')
    expect(q('[data-element="listening-ear"]')?.getAttribute('data-said')).toBe('1')
    expect(document.querySelectorAll('[data-element="listening-dot"]')).toHaveLength(3)
    noNumberShown()
  })

  it('C61 while the clips load: no Start until they are in', async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((r) => {
      release = r
    })
    const base = fakeDeps(audio.clock)
    audio.over = { fetchClip: async (v, id) => gate.then(() => base.fetchClip(v, id)) }
    renderView()
    await soundsLoad()
    expect(status()).toBe('loading')
    expect(document.body.textContent).toContain('Getting the sounds…')
    expect(q('[data-action="listening-start"]')).toBeNull()
    await act(async () => release())
    expect(status()).toBe('card')
    await tapStart()
    expect(q('[data-element="listening-card"]')).toBeNull()
  })

  it('a part said by its clips: the tap says no silent word, only starts the clock (an iPhone lost its clock to it)', async () => {
    const speech = new FakeSpeech()
    audio.over = { speech }
    renderView()
    await tapStart()
    expect(step()).toBe('lead')
    expect(speech.spoken).toHaveLength(0)
  })

  it('a clock that will not start: C62, and Try again', async () => {
    renderView()
    await soundsLoad()
    audio.clock.resume = async () => {}
    await tapStart()
    expect(status()).toBe('broken')
    audio.clock.resume = async () => audio.clock.setState('running')
    await tapStart()
    expect(q('[data-element="listening-card"]')).toBeNull()
    expect(step()).toBe('lead')
  })

  it('a clock whose start never answers: C62 at the limit, never a dead Start', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    renderView()
    await soundsLoad()
    audio.clock.resume = () => new Promise<void>(() => {})
    await tapStart()
    expect(status()).toBe('card')
    await limitPasses()
    expect(status()).toBe('broken')
  })

  it('keys are ignored until the last word ends; then the answer listens and Enter sends', async () => {
    const { onAnswer } = renderView()
    await tapStart()
    advance(1)
    press('2')
    press('5')
    press('Enter')
    expect(onAnswer).not.toHaveBeenCalled()
    expect(q('[data-element="listening-answer"]')).toBeNull()
    advance(60)
    expect(step()).toBe('done')
    expect(q('[data-element="listening-answer"]')).not.toBeNull()
    // Watch again is Flash's alone (A43): Listening offers no replay
    expect(q('[data-action="flash-again"]')).toBeNull()
    // Nor a give-up (A48): an empty Enter is still ignored
    expect(q('[data-action="give-up"]')).toBeNull()
    press('Enter')
    expect(onAnswer).not.toHaveBeenCalled()
    press('2')
    press('5')
    // No auto-submit
    expect(onAnswer).not.toHaveBeenCalled()
    press('Enter')
    expect(onAnswer).toHaveBeenCalledTimes(1)
    expect(onAnswer.mock.calls[0][0]).toMatchObject({ slotId: 'l0', studentAnswer: 25 })
    expect(onAnswer.mock.calls[0][0].payload).toMatchObject({
      kind: 'arithmetic',
      presentation: 'listening',
      level: 4,
      pacing: { gapMs: 500, perTermMs: 1400 },
      replays: 0,
      spoke: 'clips',
    })
  })

  it('a first wrong answer keeps its rounds (A50 is Flash’s alone): the total stays hidden', async () => {
    const { onAnswer } = renderView()
    await tapStart()
    advance(60)
    expect(step()).toBe('done')
    press('2')
    press('4')
    press('Enter')
    expect(onAnswer).toHaveBeenCalledTimes(1)
    expect(q('[data-element="practice-feedback"]')?.textContent).toBe('Not quite.')
    noNumberShown()
  })

  it('the answer pad: drawn dimmed while the numbers are said, live once the last word ends', async () => {
    const { onAnswer } = renderView({}, { pad: true })
    expect(padState()).toEqual({ keys: 'full', enabled: false, collapsed: false })
    await tapStart()
    advance(1)
    expect(padState().enabled).toBe(false)
    pressPadKey('2')
    expect(q('[data-element="listening-answer"]')).toBeNull()
    advance(60)
    expect(step()).toBe('done')
    expect(padState()).toEqual({ keys: 'full', enabled: true, collapsed: false })
    pressPadKey('2')
    pressPadKey('5')
    pressPadKey('submit')
    expect(onAnswer).toHaveBeenCalledTimes(1)
    expect(onAnswer.mock.calls[0][0]).toMatchObject({ studentAnswer: 25 })
  })

  it('a cover mid-speech silences it at once; uncovered, it starts from the first number, one replay', async () => {
    const { onAnswer, set } = renderView()
    await tapStart()
    advance(2.6)
    expect(Number(q('[data-element="listening-ear"]')?.getAttribute('data-said'))).toBe(2)
    set({ covered: true })
    expect(sounding()).toHaveLength(0)
    advance(30)
    expect(step()).not.toBe('done')
    set({ covered: false })
    expect(step()).toBe('lead')
    expect(q('[data-element="listening-ear"]')?.getAttribute('data-said')).toBe('0')
    advance(90)
    press('2')
    press('5')
    press('Enter')
    expect(onAnswer.mock.calls[0][0].payload).toMatchObject({ replays: 1 })
  })

  it('a pause mid-speech silences it; the resume says it again from the first number', async () => {
    const { set } = renderView()
    await tapStart()
    advance(1)
    set({ pause: true })
    expect(sounding()).toHaveLength(0)
    expect(step()).toBe('idle')
    const pieces = audio.clock.played().length
    advance(30)
    expect(audio.clock.played()).toHaveLength(pieces)
    // The pause modal's resume
    await act(async () => {
      fireEvent.click(q('[data-action="resume"]') ?? q('button[aria-label*="esume"]')!)
    })
    expect(step()).toBe('lead')
  })

  it('a clock that stops (a phone suspends it): the card comes back, and its one tap starts the item again, nothing fetched', async () => {
    const asked: string[] = []
    const base = fakeDeps(audio.clock)
    audio.over = {
      fetchClip: async (v, id) => {
        asked.push(id)
        return base.fetchClip(v, id)
      },
    }
    renderView()
    await tapStart()
    advance(1)
    act(() => audio.clock.setState('suspended'))
    expect(status()).toBe('card')
    expect(sounding()).toHaveLength(0)
    const before = asked.length
    await tapStart()
    expect(asked).toHaveLength(before)
    expect(q('[data-element="listening-card"]')).toBeNull()
    expect(step()).toBe('lead')
  })

  it("the limit is the kid's wait: sounds that come slowly under the part-change screen are still the clips'", async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const speech = new FakeSpeech()
    let answer: (voice: string) => void = () => {}
    audio.over = {
      speech,
      voiceFor: () =>
        new Promise<string>((resolve) => {
          answer = resolve
        }),
    }
    const { set } = renderView({ covered: true })
    await soundsLoad()
    await act(async () => {
      vi.advanceTimersByTime(PREPARE_LIMIT_MS * 3)
    })
    await act(async () => answer('onyx'))
    set({ covered: false })
    await soundsLoad()
    expect(status()).toBe('card')
    await tapStart()
    expect(step()).toBe('lead')
    advance(0.71)
    expect(step()).toBe('speaking')
    expect(speech.spoken).toHaveLength(0)
  })

  it('…and the limit counts from when the card is seen', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    audio.over = { speech: new FakeSpeech(), voiceFor: () => new Promise(() => {}) }
    const { set } = renderView({ covered: true })
    await act(async () => {
      vi.advanceTimersByTime(PREPARE_LIMIT_MS * 3)
    })
    set({ covered: false })
    await soundsLoad()
    expect(status()).toBe('loading')
    await act(async () => {
      vi.advanceTimersByTime(PREPARE_LIMIT_MS - 1)
    })
    expect(status()).toBe('loading')
    await limitPasses()
    expect(status()).toBe('card')
  })

  it('nothing sounds after unmount', async () => {
    const { page } = renderView()
    await tapStart()
    advance(1)
    page.unmount()
    expect(sounding()).toHaveLength(0)
    expect(audio.clock.state).toBe('closed')
  })

  it('"Getting the sounds…" never hangs: at the limit the browser speech says the part', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const speech = new FakeSpeech()
    // A manifest that never comes
    audio.over = { speech, voiceFor: () => new Promise(() => {}) }
    renderView()
    await soundsLoad()
    expect(status()).toBe('loading')
    await act(async () => {
      vi.advanceTimersByTime(PREPARE_LIMIT_MS - 1)
    })
    expect(status()).toBe('loading')
    await limitPasses()
    // Start now: the part is the browser's speech, and its one tap primes it
    expect(status()).toBe('card')
    await tapStart()
    expect(q('[data-element="listening-card"]')).toBeNull()
    expect(step()).toBe('lead')
    advance(0.7)
    expect(speech.spoken.map((u) => u.text)).toEqual(['', '23'])
  })

  it('…and with no speech either, C62 with Try again', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const never = new Promise<ArrayBuffer>(() => {})
    audio.over = { speech: null, fetchClip: async () => never }
    renderView()
    await soundsLoad()
    expect(status()).toBe('loading')
    await limitPasses()
    expect(status()).toBe('broken')
    expect(q('[data-action="listening-try-again"]')).not.toBeNull()
  })

  it('a part said by the browser speech: it is primed inside the tap itself', async () => {
    const speech = new FakeSpeech()
    audio.over = { speech, voiceFor: async () => null }
    renderView()
    await soundsLoad()
    expect(speech.spoken).toHaveLength(0)
    // Synchronously, in the click: no promise has settled yet
    fireEvent.click(q('[data-action="listening-start"]')!)
    expect(speech.spoken.map((u) => [u.text, u.volume])).toEqual([['', 0]])
  })

  it('a run that fails, then Try again: its replays carry on', async () => {
    const speech = new FakeSpeech()
    audio.over = { speech, voiceFor: async () => null }
    const { onAnswer } = renderView()
    await tapStart()
    advance(0.7)
    // The first number starts and its end never comes: the limit fails the run
    act(() => speech.spoken[1].onstart?.())
    advance(30)
    expect(status()).toBe('broken')
    await tapStart()
    advance(0.7)
    // The second tap primes again (the part is the browser's speech), then the item from its first number
    expect(speech.spoken.slice(2).map((u) => u.text)).toEqual(['', '23'])
    const said = speech.spoken.slice(3)
    act(() => said[0].onend?.())
    advance(0.5)
    act(() => speech.spoken[4].onend?.())
    advance(0.5)
    act(() => speech.spoken[5].onend?.())
    expect(speech.spoken.slice(3).map((u) => u.text)).toEqual(['23', '7', 'minus 5'])
    expect(step()).toBe('done')
    press('2')
    press('5')
    press('Enter')
    expect(onAnswer.mock.calls[0][0].payload).toMatchObject({ replays: 1, spoke: 'browser' })
  })

  it('no clips and no speech: C62, and Try again', async () => {
    audio.over = { voiceFor: async () => null, speech: null }
    renderView()
    await soundsLoad()
    expect(q('[data-element="listening-card"]')?.getAttribute('data-status')).toBe('broken')
    expect(document.body.textContent).toContain("Sound isn't working on this device.")
    expect(q('[data-action="listening-try-again"]')?.textContent).toBe('Try again')
  })
})
