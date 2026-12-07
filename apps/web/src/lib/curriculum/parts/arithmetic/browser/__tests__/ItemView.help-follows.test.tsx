/**
 * The help abacus follows help (practice-kinds A54): when a key moves help
 * to another number while it is open, forward or back, the help abacus
 * starts over at the running total that number starts from, so a target is
 * met only by moving beads. Through the real `PracticeHelpOverlay` and
 * `HelpAbacus` (the submit tests mock the overlay, so they cannot see this).
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pressPadKey, renderWithAnswerPad } from '@/components/practice/input/__tests__/testPad'
import { memoryFace, memoryVisibility } from '@/components/practice/input/__tests__/testPad'
import { SessionShell } from '@/components/practice/session/SessionShell'
import { PracticeHelpOverlay } from '@/lib/curriculum/parts/arithmetic/browser/PracticeHelpOverlay'
import type { RecordReply } from '@/components/practice/session/sessionKind'
import type { SessionPlan } from '@/db/schema/session-plans'
import { liveMidPartOneSession } from '@/test/fixtures/session-report'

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
vi.mock('@/contexts/ThemeContext', () => ({ useTheme: () => ({ resolvedTheme: 'light' }) }))
vi.mock('@soroban/abacus-react', async (importActual) => ({
  ...(await importActual<typeof import('@soroban/abacus-react')>()),
  useAbacusDisplay: () => ({ config: {} }),
}))
vi.mock('@/hooks/useSessionPlan', () => ({
  useSetRemoteCameraSession: () => ({ mutate: vi.fn() }),
}))
vi.mock('@/components/practice/input/AbacusDock', async () => ({
  AbacusDock: (await import('@/components/practice/input/__tests__/abacusDockStub')).AbacusDockStub,
}))
vi.mock('@/components/decomposition', () => ({
  DecompositionProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
}))
vi.mock('../DecompositionSection', () => ({ DecompositionSection: () => null }))
vi.mock('../AssistanceDebugPanel', () => ({ AssistanceDebugPanel: () => null }))
vi.mock('../ProblemDebugPanel', () => ({ ProblemDebugPanel: () => null }))

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as never

const student = { id: 'kid-1', name: 'Kid', emoji: '🦊', color: 'blue' }

/** The fixture's part 1, slot 3, its terms these */
function renderItem(terms: number[]) {
  const plan: SessionPlan = liveMidPartOneSession().plan
  const slot = plan.parts[0].slots[3]
  slot.problem = { ...slot.problem!, terms, answer: terms.reduce((a, b) => a + b, 0) }
  const onAnswer = vi.fn((_r: unknown) => new Promise<RecordReply | null>(() => {}))
  const client = new QueryClient()
  renderWithAnswerPad(
    <QueryClientProvider client={client}>
      <SessionShell
        plan={plan}
        student={student}
        onAnswer={onAnswer}
        onEndEarly={vi.fn()}
        manualPauseRequest={false}
        teacherControl={null}
      />
    </QueryClientProvider>,
    memoryVisibility(),
    memoryFace('keys')
  )
  const phase = () =>
    document.querySelector('[data-component="active-session"]')?.getAttribute('data-phase')
  return { onAnswer, phase }
}

async function tick(ms: number) {
  await act(async () => {
    vi.advanceTimersByTime(ms)
  })
}

/** A key on the keyboard (in help the help abacus has the pad keys' place) */
function typeKey(key: string) {
  act(() => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
  })
}

const term = () =>
  document.querySelector('[data-element="help-area"]')?.getAttribute('data-help-term-index')

const bead = (place: number, which: string) =>
  document.querySelector(
    `[data-component="help-abacus"] [data-testid="bead-place-${place}-${which}"]`
  )

/** The number the help abacus's beads show */
function helpBeads(): number {
  let v = 0
  for (const el of document.querySelectorAll(
    '[data-component="help-abacus"] [data-testid^="bead-place-"]'
  )) {
    if (!el.classList.contains('active')) continue
    const m = /^bead-place-(\d+)-(heaven|earth)/.exec(el.getAttribute('data-testid') ?? '')
    if (m) v += (m[2] === 'heaven' ? 5 : 1) * 10 ** Number(m[1])
  }
  return v
}

async function tap(place: number, which: string) {
  await act(async () => {
    fireEvent.click(bead(place, which)!)
  })
}

type Sent = { hadHelp?: boolean; studentAnswer?: number; payload?: { helpedTerms?: number[] } }
const sent = (onAnswer: { mock: { calls: unknown[][] } }) => onAnswer.mock.calls[0][0] as Sent

beforeEach(() => {
  vi.useFakeTimers()
  sessionStorage.clear()
})
afterEach(() => {
  vi.useRealTimers()
  sessionStorage.clear()
})

describe('the help abacus follows help moved by a key (A54)', () => {
  it('forward: 3 then 8 moves help from "+ 5" to "+ 2", the beads at 8, not 3', async () => {
    const { phase } = renderItem([3, 5, 2])
    await tick(0)
    pressPadKey('3')
    await tick(2000)
    expect(phase()).toBe('helpMode')
    expect(term()).toBe('1')
    expect(helpBeads()).toBe(3)
    typeKey('8')
    await tick(100)
    expect(term()).toBe('2')
    expect(helpBeads()).toBe(8)
  })

  it('back: 8 then 3 moves help from "+ 2" to "+ 5", no bead moved: nothing recorded as helped', async () => {
    const { onAnswer, phase } = renderItem([3, 5, 2])
    await tick(0)
    pressPadKey('8')
    await tick(2000)
    expect(phase()).toBe('helpMode')
    expect(term()).toBe('2')
    typeKey('3')
    await tick(100)
    expect(term()).toBe('1')
    // Long past a celebration: no bead moved, so no target can have been met
    await tick(4000)
    // Help put away (if still open), the kid answers
    await act(async () => {
      fireEvent.keyDown(document, { key: 'Escape' })
    })
    await tick(100)
    pressPadKey('1')
    pressPadKey('0')
    await tick(100)
    expect(onAnswer).toHaveBeenCalledTimes(1)
    expect(sent(onAnswer)).toMatchObject({
      studentAnswer: 10,
      hadHelp: false,
      payload: { helpedTerms: [] },
    })
  })

  it('back, then the beads moved to 8: "+ 5" is helped', async () => {
    const { onAnswer, phase } = renderItem([3, 5, 2])
    await tick(0)
    pressPadKey('8')
    await tick(2000)
    typeKey('3')
    await tick(100)
    expect(helpBeads()).toBe(3)
    await tap(0, 'heaven') // 3 + 5 = 8 on the beads
    expect(helpBeads()).toBe(8)
    await tick(4000)
    expect(phase()).not.toBe('helpMode')
    pressPadKey('1')
    pressPadKey('0')
    await tick(100)
    expect(sent(onAnswer)).toMatchObject({ hadHelp: true, payload: { helpedTerms: [1] } })
  })

  it('3 + 5 + 2, help moved on to "+ 2", the beads moved to 10: hadHelp beside [2]', async () => {
    const { onAnswer, phase } = renderItem([3, 5, 2])
    await tick(0)
    pressPadKey('3')
    await tick(2000)
    typeKey('8')
    await tick(100)
    expect(helpBeads()).toBe(8)
    await tap(1, 'earth-pos-0') // 18
    await tap(0, 'heaven') // 13
    await tap(0, 'earth-pos-0') // 10
    expect(helpBeads()).toBe(10)
    await tick(4000)
    expect(phase()).not.toBe('helpMode')
    pressPadKey('1')
    pressPadKey('0')
    await tick(100)
    expect(sent(onAnswer)).toMatchObject({
      studentAnswer: 10,
      hadHelp: true,
      payload: { helpedTerms: [2] },
    })
  })
})

describe('a help celebration belongs to its number (A55)', () => {
  const answerRow = () =>
    (document.querySelector('[data-element="answer-row"]')?.textContent ?? '').replace(/\s/g, '')

  /** Help on "+ 5" (3 → 8), the beads to 8: the target met */
  async function meetFive() {
    pressPadKey('3')
    await tick(2000)
    expect(term()).toBe('1')
    await tap(0, 'heaven')
    expect(helpBeads()).toBe(8)
  }

  /** Help on "+ 2" (8 → 10), the beads to 10 */
  async function meetTwo() {
    expect(term()).toBe('2')
    expect(helpBeads()).toBe(8)
    await tap(1, 'earth-pos-0') // 18
    await tap(0, 'heaven') // 13
    await tap(0, 'earth-pos-0') // 10
    expect(helpBeads()).toBe(10)
  }

  for (const gap of [100, 500]) {
    it(`"+ 5" met, then within ${gap} ms a key moves help to "+ 2": "+ 2" stays open, untouched; the try says [1]`, async () => {
      const { onAnswer, phase } = renderItem([3, 5, 2])
      await tick(0)
      await meetFive()
      await tick(gap)
      typeKey('8')
      await tick(50)
      expect(term()).toBe('2')
      // Long past "+ 5"'s celebration: none of it lands on "+ 2"
      for (let ms = 0; ms < 4000; ms += 100) {
        await tick(100)
        expect(phase()).toBe('helpMode')
        expect(term()).toBe('2')
        expect(answerRow()).toBe('=')
      }
      expect(helpBeads()).toBe(8)
      // The kid puts help away and answers
      await act(async () => {
        fireEvent.keyDown(document, { key: 'Escape' })
      })
      await tick(100)
      pressPadKey('1')
      pressPadKey('0')
      await tick(100)
      expect(onAnswer).toHaveBeenCalledTimes(1)
      expect(sent(onAnswer)).toMatchObject({
        studentAnswer: 10,
        hadHelp: true,
        payload: { helpedTerms: [1] },
      })
    })
  }

  it('the same race, then the beads meet "+ 2" too: [1, 2]', async () => {
    const { onAnswer, phase } = renderItem([3, 5, 2])
    await tick(0)
    await meetFive()
    await tick(100)
    typeKey('8')
    await tick(50)
    await meetTwo()
    await tick(4000)
    expect(phase()).not.toBe('helpMode')
    pressPadKey('1')
    pressPadKey('0')
    await tick(100)
    expect(sent(onAnswer)).toMatchObject({
      studentAnswer: 10,
      hadHelp: true,
      payload: { helpedTerms: [1, 2] },
    })
  })

  it('pin (passes before and after A55): uninterrupted help on "+ 5" celebrates, closes and records as before', async () => {
    const { onAnswer, phase } = renderItem([3, 5, 2])
    await tick(0)
    await meetFive()
    // What the screen shows, sampled every 50 ms, each change with its time
    // after the beads met 8: as on main before A55
    const seen: string[] = []
    let last = ''
    for (let ms = 0; ms <= 4000; ms += 50) {
      const abacus = document.querySelector('[data-component="help-abacus"]') ? 'abacus' : '-'
      const now = `${phase()}|${term()}|${answerRow()}|${abacus}`
      if (now !== last) seen.push(`${ms}:${now}`)
      last = now
      await tick(50)
    }
    expect(seen).toEqual([
      '0:helpMode|1|=|abacus',
      '800:helpMode|1|=8|abacus',
      '1400:helpMode|undefined|=8|-',
      '2700:inputting|undefined|=|-',
    ])
    pressPadKey('1')
    pressPadKey('0')
    await tick(100)
    expect(sent(onAnswer)).toMatchObject({
      studentAnswer: 10,
      hadHelp: true,
      incorrectAttempts: 0,
      usedOnScreenAbacus: false,
      payload: { helpedTerms: [1] },
    })
  })

  it('help closed inside the delay: nothing lands later (as before), and "+ 5" is recorded, its beads having met 8 (new in A55)', async () => {
    const { onAnswer, phase } = renderItem([3, 5, 2])
    await tick(0)
    await meetFive()
    await tick(100)
    await act(async () => {
      fireEvent.keyDown(document, { key: 'Escape' })
    })
    await tick(50)
    expect(phase()).not.toBe('helpMode')
    pressPadKey('1')
    for (let ms = 0; ms < 4000; ms += 100) {
      await tick(100)
      expect(phase()).not.toBe('helpMode')
      expect(answerRow()).toBe('=1')
    }
    pressPadKey('0')
    await tick(100)
    // The beads met 8 before help closed: "+ 5" was helped
    expect(sent(onAnswer)).toMatchObject({
      studentAnswer: 10,
      hadHelp: true,
      payload: { helpedTerms: [1] },
    })
  })

  /** What the screen shows, sampled every 50 ms for `ms`, each change with its time */
  async function timeline(phase: () => string | null | undefined, ms = 4000) {
    const seen: string[] = []
    let last = ''
    for (let t = 0; t <= ms; t += 50) {
      const abacus = document.querySelector('[data-component="help-abacus"]') ? 'abacus' : '-'
      const now = `${phase()}|${term()}|${answerRow()}|${abacus}`
      if (now !== last) seen.push(`${t}:${now}`)
      last = now
      await tick(50)
    }
    return seen
  }

  it('pin (same before and after the A55 review fix): the beads pass 8 and come back inside the delay, the first meeting keeps its moment', async () => {
    const { onAnswer, phase } = renderItem([3, 5, 2])
    await tick(0)
    await meetFive()
    await tick(200)
    await tap(0, 'heaven') // 8 → 3
    await tick(200)
    await tap(0, 'heaven') // 3 → 8 again
    // Times from 400 ms after the beads first met 8
    expect(await timeline(phase)).toEqual([
      '0:helpMode|1|=|abacus',
      '400:helpMode|1|=8|abacus',
      '1000:helpMode|undefined|=8|-',
      '2300:inputting|undefined|=|-',
    ])
    pressPadKey('1')
    pressPadKey('0')
    await tick(100)
    expect(sent(onAnswer)).toMatchObject({ hadHelp: true, payload: { helpedTerms: [1] } })
  })

  it('pin (same before and after the A55 review fix): the beads pass 8 and move off, the celebration still runs as on main', async () => {
    const { onAnswer, phase } = renderItem([3, 5, 2])
    await tick(0)
    await meetFive()
    await tick(200)
    await tap(0, 'heaven') // 8 → 3, left there
    // Times from 200 ms after the beads met 8
    expect(await timeline(phase)).toEqual([
      '0:helpMode|1|=|abacus',
      '600:helpMode|1|=8|abacus',
      '1200:helpMode|undefined|=8|-',
      '2500:inputting|undefined|=|-',
    ])
    pressPadKey('1')
    pressPadKey('0')
    await tick(100)
    expect(sent(onAnswer)).toMatchObject({ hadHelp: true, payload: { helpedTerms: [1] } })
  })

  it('review: "+ 5" met, help re-entered on "+ 5" by a key, then moved to "+ 2": no "+ 5" timer closes "+ 2"', async () => {
    const { onAnswer, phase } = renderItem([3, 5, 2])
    await tick(0)
    await meetFive()
    await tick(100)
    typeKey('3') // the same number again: help re-entered on "+ 5"
    await tick(50)
    expect(term()).toBe('1')
    typeKey('8') // help moves to "+ 2"
    await tick(50)
    expect(term()).toBe('2')
    for (let ms = 0; ms < 4000; ms += 100) {
      await tick(100)
      expect(phase()).toBe('helpMode')
      expect(term()).toBe('2')
      expect(answerRow()).toBe('=')
    }
    await act(async () => {
      fireEvent.keyDown(document, { key: 'Escape' })
    })
    await tick(100)
    pressPadKey('1')
    pressPadKey('0')
    await tick(100)
    expect(sent(onAnswer)).toMatchObject({
      studentAnswer: 10,
      hadHelp: true,
      payload: { helpedTerms: [1] },
    })
  })
})

describe('the help overlay names its number (A55 review)', () => {
  // 5 - 5 + 5 + 2: number 0 (0 → 5) and number 2 (0 → 5) have the same start
  // and target. Help on number 0 opens only through the offered-help button,
  // so this is drawn at the overlay, as ItemView draws it
  it('help moved from number 0 to number 2 (both 0 → 5) inside the delay: number 2 is fresh, nothing recorded or celebrated for it', async () => {
    const met = { 0: vi.fn(), 2: vi.fn() }
    const reached = { 0: vi.fn(), 2: vi.fn() }
    const draw = (k: 0 | 2) => (
      <PracticeHelpOverlay
        currentValue={0}
        targetValue={5}
        columns={1}
        termIndex={k}
        onTargetMet={met[k]}
        onTargetReached={reached[k]}
        debugTiming={false}
      />
    )
    const page = render(draw(0))
    await tick(100)
    await tap(0, 'heaven')
    expect(helpBeads()).toBe(5)
    expect(met[0]).toHaveBeenCalled()
    await tick(100)
    page.rerender(draw(2))
    await tick(50)
    expect(helpBeads()).toBe(0)
    await tick(3000)
    expect(met[2]).not.toHaveBeenCalled()
    expect(reached[2]).not.toHaveBeenCalled()
    expect(reached[0]).not.toHaveBeenCalled()
    page.unmount()
  })

  // An update that is not an input event (a timer, a socket message) can
  // commit help's new number, and with it a callback bound to that number,
  // before the old number's timer is cleared by the effect that follows the
  // commit. Drawn here as that gap: the callback rebound, the timer pending
  it('a celebration pending for number 1 reports to number 1 even when the callback is rebound to number 2 before its cleanup', async () => {
    const reached = { 1: vi.fn(), 2: vi.fn() }
    const draw = (bound: 1 | 2) => (
      <PracticeHelpOverlay
        currentValue={3}
        targetValue={8}
        columns={1}
        termIndex={1}
        onTargetReached={reached[bound]}
        debugTiming={false}
      />
    )
    const page = render(draw(1))
    await tick(100)
    await tap(0, 'heaven')
    expect(helpBeads()).toBe(8)
    await tick(100)
    page.rerender(draw(2))
    await tick(3000)
    expect(reached[2]).not.toHaveBeenCalled()
    expect(reached[1]).toHaveBeenCalled()
    page.unmount()
  })
})
