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
import type { PlayerDeps } from '../browser/player'
import { FakeClock, fakeDeps } from './fakeAudio'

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
    captureTrainingColumns: vi.fn(),
    setVisionRemoteSession: vi.fn(),
  }),
}))
vi.mock('@/hooks/useSessionPlan', () => ({
  useSetRemoteCameraSession: () => ({ mutate: vi.fn() }),
}))
vi.mock('@/components/practice/input/NumericKeypad', () => ({ NumericKeypad: () => null }))
vi.mock('@/components/practice/input/useDeviceDetection', async (importActual) => ({
  ...(await importActual<typeof import('@/components/practice/input/useDeviceDetection')>()),
  useHasPhysicalKeyboard: () => true,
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

function renderView() {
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
  const page = render(ui({}))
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
/** The tap, and the clips loaded (microtasks) */
async function tapStart() {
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
})

describe('ListeningItemView', () => {
  it('the card first; the tap starts the clock and loads the clips; then the item is said', async () => {
    renderView()
    expect(view()).not.toBeNull()
    expect(q('[data-element="listening-card"]')?.getAttribute('data-status')).toBe('card')
    expect(document.body.textContent).toContain('Ready to listen?')
    expect(document.body.textContent).toContain('Turn the sound up, then tap.')
    noNumberShown()
    advance(30)
    expect(audio.clock.played()).toHaveLength(0)
    await tapStart()
    expect(audio.clock.state).toBe('running')
    expect(q('[data-element="listening-card"]')).toBeNull()
    expect(step()).toBe('lead')
    advance(0.71)
    expect(step()).toBe('speaking')
    expect(q('[data-element="listening-ear"]')?.getAttribute('data-said')).toBe('1')
    expect(document.querySelectorAll('[data-element="listening-dot"]')).toHaveLength(3)
    noNumberShown()
  })

  it('C61 while the clips load', async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((r) => {
      release = r
    })
    const base = fakeDeps(audio.clock)
    audio.over = { fetchClip: async (v, id) => gate.then(() => base.fetchClip(v, id)) }
    renderView()
    await tapStart()
    expect(q('[data-element="listening-card"]')?.getAttribute('data-status')).toBe('loading')
    expect(document.body.textContent).toContain('Getting the sounds…')
    await act(async () => release())
    expect(q('[data-element="listening-card"]')).toBeNull()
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

  it('a clock that stops (a phone suspends it): the card comes back, and its tap starts the item again', async () => {
    renderView()
    await tapStart()
    advance(1)
    act(() => audio.clock.setState('suspended'))
    expect(q('[data-element="listening-card"]')).not.toBeNull()
    expect(sounding()).toHaveLength(0)
    await tapStart()
    expect(step()).toBe('lead')
  })

  it('nothing sounds after unmount', async () => {
    const { page } = renderView()
    await tapStart()
    advance(1)
    page.unmount()
    expect(sounding()).toHaveLength(0)
    expect(audio.clock.state).toBe('closed')
  })

  it('no clips and no speech: C62, and Try again', async () => {
    audio.over = { voiceFor: () => null, speech: null }
    renderView()
    await tapStart()
    expect(q('[data-element="listening-card"]')?.getAttribute('data-status')).toBe('broken')
    expect(document.body.textContent).toContain("Sound isn't working on this device.")
    expect(q('[data-action="listening-try-again"]')?.textContent).toBe('Try again')
  })
})
