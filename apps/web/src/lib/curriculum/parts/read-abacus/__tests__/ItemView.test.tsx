/**
 * Read the abacus's item view (A38): at level 5 the picture waits for the
 * slide to the item to end, hides after its time, and Again shows it once more;
 * the count goes out with the answer. Rendered in the real shell (its answer
 * channel and lifecycle), every write held so a try's record is the shell's
 * `onAnswer` call.
 *
 * The slide is held open by a stand-in for react-spring that keeps the
 * slide's `onRest` until the test lets it finish.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SessionShell } from '@/components/practice/session/SessionShell'
import type { RecordReply } from '@/components/practice/session/sessionKind'
import type { SessionPlan } from '@/db/schema/session-plans'
import { tenProblemSession } from '@/test/fixtures/session-report'
import { swapButton } from '@/components/practice/input/__tests__/abacusDockStub'
import {
  memoryFace,
  memoryVisibility,
  padFace,
  padState,
  pressPadKey,
  renderWithAnswerPad,
} from '@/components/practice/input/__tests__/testPad'
import type { ReadAbacusPart } from '../content'
import { readAbacusLevel } from '../levels'
import { readAbacusItemOf } from '../plan'

const spring = vi.hoisted(() => ({ onRest: null as null | (() => void) }))
vi.mock('@react-spring/web', async () => {
  const { createElement, forwardRef } = await import('react')
  const value = (v: unknown) => ({ to: () => v, get: () => v })
  return {
    animated: {
      div: forwardRef<HTMLDivElement, Record<string, unknown>>(({ style: _s, ...rest }, ref) =>
        createElement('div', { ...rest, ref })
      ),
    },
    useSpring: () => [
      { x: value(0), outgoingOpacity: value(1), activeOpacity: value(1) },
      {
        set: () => {},
        start: (o?: { onRest?: () => void }) => {
          if (o?.onRest) spring.onRest = o.onRest
        },
      },
    ],
  }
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
// The picture is the abacus drawing; a stand-in keeps the test on the frame
vi.mock('../browser/Picture', () => ({
  ReadAbacusPicture: ({ value, beads = 'shown' }: { value: number; beads?: string }) => (
    <div data-testid="picture" data-value={value} data-beads={beads} />
  ),
}))

const student = { id: 'kid-1', name: 'Kid', emoji: '🦊', color: 'blue' }

const VALUES = [1247, 3058, 4610, 7092]

/** Level 5's time on screen: the first level that hides */
const FLASH_MS = readAbacusLevel(5).hideAfterMs as number

function readPlan(level: number): SessionPlan {
  const columns = Math.min(level, 4)
  const part: ReadAbacusPart = {
    kind: 'read_abacus',
    presentation: 'static',
    partNumber: 1,
    content: {
      level,
      items: VALUES.map((v, i) => readAbacusItemOf(`r${i}`, v % 10 ** columns, columns)),
    },
  }
  return {
    ...tenProblemSession().plan,
    id: 'read-view-plan',
    parts: [part],
    currentPartIndex: 0,
    results: [],
    partStates: {},
  } as unknown as SessionPlan
}

type Sent = { studentAnswer: number; slotId: string; payload?: { kind: string; again?: number } }

function renderView(level = 5, { pad = false, face = 'keys' as 'keys' | 'abacus' } = {}) {
  const onAnswer = vi.fn((_r: Sent) => new Promise<RecordReply | null>(() => {}))
  const client = new QueryClient()
  const plan = readPlan(level)
  const ui = (pause: boolean) => (
    <QueryClientProvider client={client}>
      <SessionShell
        plan={plan}
        student={student}
        onAnswer={onAnswer}
        onEndEarly={vi.fn()}
        manualPauseRequest={pause}
        onManualPauseHandled={() => {}}
      />
    </QueryClientProvider>
  )
  const page = pad
    ? renderWithAnswerPad(ui(false), memoryVisibility(), memoryFace(face))
    : render(ui(false))
  return { onAnswer, pause: () => page.rerender(ui(true)) }
}

const root = () => document.querySelector('[data-component="active-session"]')
const frame = () => document.querySelector('[data-element="read-abacus-frame"]')
const pictureState = () => frame()?.getAttribute('data-picture')
/** Whether the abacus on screen shows its beads; the abacus itself is always drawn */
const beads = () => frame()?.querySelector('[data-testid="picture"]')?.getAttribute('data-beads')
/** The picture of the item sliding out */
const outgoingPicture = () =>
  document.querySelector<HTMLElement>('[data-element="outgoing-picture"]')
const outgoingBeads = () =>
  outgoingPicture()?.querySelector('[data-testid="picture"]')?.getAttribute('data-beads')
const answerRow = () => document.querySelector('[data-element="read-abacus-answer-row"]')
const againButton = () =>
  document.querySelector<HTMLButtonElement>('[data-action="read-abacus-again"]')
const answerShown = () => document.querySelector('[data-element="read-abacus-answer"]')?.textContent
const type = (digits: string) => {
  for (const key of digits) {
    act(() => {
      fireEvent.keyDown(document, { key })
    })
  }
}
const tick = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms)
  })
const finishSlide = () =>
  act(() => {
    spring.onRest?.()
    spring.onRest = null
  })

beforeEach(() => {
  vi.useFakeTimers()
  spring.onRest = null
  // A laid-out item, so the slide runs (and waits for its onRest)
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
    configurable: true,
    get: () => 300,
  })
})
afterEach(() => {
  vi.useRealTimers()
  Reflect.deleteProperty(HTMLElement.prototype, 'offsetWidth')
})

describe('ReadAbacusItemView at level 5 — the flash waits for the slide (A38)', () => {
  it('shows the first item at once (no slide), hides it after its time', () => {
    renderView()
    expect(pictureState()).toBe('shown')
    expect(beads()).toBe('shown')
    tick(FLASH_MS - 1)
    expect(pictureState()).toBe('shown')
    tick(1)
    expect(pictureState()).toBe('hidden')
    // The abacus stays; only its beads go (A38.1)
    expect(beads()).toBe('hidden')
  })

  it('no beads while the next item slides in; its whole time from the slide’s end', () => {
    renderView()
    type('1247')
    act(() => {
      fireEvent.keyDown(document, { key: 'Enter' })
    })
    expect(root()?.getAttribute('data-phase')).toBe('showingFeedback')
    // The feedback ends; the slide starts and is held open
    tick(500)
    tick(150)
    expect(root()?.getAttribute('data-phase')).toBe('transitioning')
    expect(pictureState()).toBe('waiting')
    // The abacus slides in with no bead on it
    expect(beads()).toBe('hidden')
    expect(againButton()).toBeNull()
    // Nor are the old item's beads seen as it leaves: no number moves at this level.
    // Both abacuses are drawn all the while
    expect(outgoingPicture()?.getAttribute('data-picture')).toBe('hidden')
    expect(outgoingBeads()).toBe('hidden')
    expect(outgoingPicture()?.style.visibility).toBe('')
    // However long the slide takes, the clock does not count
    tick(5000)
    expect(pictureState()).toBe('waiting')
    finishSlide()
    expect(root()?.getAttribute('data-phase')).toBe('inputting')
    expect(pictureState()).toBe('shown')
    expect(beads()).toBe('shown')
    tick(FLASH_MS - 1)
    expect(pictureState()).toBe('shown')
    tick(1)
    expect(pictureState()).toBe('hidden')
  })
})

describe('ReadAbacusItemView at level 5 — Again (A38)', () => {
  it('is offered only once the picture has hidden, and a tap shows it for its time again', () => {
    renderView()
    expect(againButton()).toBeNull()
    tick(FLASH_MS)
    const button = againButton()
    expect(button?.tagName).toBe('BUTTON')
    expect(button?.textContent).toBe('Again')
    // Beside the answer, not on the abacus (A38.1)
    expect(answerRow()?.contains(button ?? null)).toBe(true)
    expect(frame()?.contains(button ?? null)).toBe(false)
    act(() => button?.click())
    expect(pictureState()).toBe('shown')
    expect(beads()).toBe('shown')
    expect(againButton()).toBeNull()
    tick(FLASH_MS - 1)
    expect(pictureState()).toBe('shown')
    tick(1)
    expect(pictureState()).toBe('hidden')
    expect(againButton()).not.toBeNull()
  })

  it('is not there under a pause', () => {
    const { pause } = renderView()
    tick(FLASH_MS)
    expect(againButton()).not.toBeNull()
    act(() => pause())
    expect(root()?.getAttribute('data-phase')).toBe('paused')
    expect(againButton()).toBeNull()
  })

  it('a look again is activity: the idle clock that pauses the session starts over', () => {
    renderView()
    tick(FLASH_MS)
    // Four idle minutes of the five (no history: the default threshold)
    tick(4 * 60_000)
    expect(root()?.getAttribute('data-phase')).toBe('inputting')
    act(() => againButton()?.click())
    tick(2 * 60_000)
    expect(root()?.getAttribute('data-phase')).toBe('inputting')
    tick(3 * 60_000)
    expect(root()?.getAttribute('data-phase')).toBe('paused')
  })

  it('the answer pad: bound while the item listens, dimmed under a pause; ✓ on empty sends nothing', () => {
    const { onAnswer, pause } = renderView(5, { pad: true })
    expect(padState()).toEqual({ keys: 'full', enabled: true, collapsed: false })
    pressPadKey('submit')
    expect(onAnswer).not.toHaveBeenCalled()
    pressPadKey('1')
    pressPadKey('2')
    expect(answerShown()).toBe('12')
    pause()
    expect(padState()).toEqual({ keys: 'full', enabled: false, collapsed: false })
  })

  it('the pad has no abacus face here (A44): the keys, no swap, whatever the kid chose', () => {
    renderView(5, { pad: true, face: 'abacus' })
    expect(padFace()).toBe('keys')
    expect(swapButton()).toBeNull()
  })

  it('keeps the digits typed and takes typing while the picture is up again', () => {
    renderView()
    type('12')
    tick(FLASH_MS)
    act(() => againButton()?.click())
    expect(answerShown()).toBe('12')
    type('47')
    expect(answerShown()).toBe('1,247')
  })

  it('sends the count with the answer; the try is still judged right', () => {
    const { onAnswer } = renderView()
    tick(FLASH_MS)
    act(() => againButton()?.click())
    tick(FLASH_MS)
    act(() => againButton()?.click())
    type('1247')
    act(() => {
      fireEvent.keyDown(document, { key: 'Enter' })
    })
    expect(onAnswer).toHaveBeenCalledTimes(1)
    const sent = onAnswer.mock.calls[0][0]
    expect(sent).toMatchObject({ slotId: 'r0', studentAnswer: 1247, isCorrect: true })
    expect(sent.payload).toEqual({ kind: 'read_abacus', again: 2 })
    // Not offered during the feedback
    expect(root()?.getAttribute('data-phase')).toBe('showingFeedback')
    expect(againButton()).toBeNull()
  })

  it('sends no count when Again was not tapped', () => {
    const { onAnswer } = renderView()
    tick(FLASH_MS)
    type('1247')
    act(() => {
      fireEvent.keyDown(document, { key: 'Enter' })
    })
    expect(onAnswer.mock.calls[0][0].payload).toBeUndefined()
  })
})

describe('ReadAbacusItemView at levels 1 to 4 — unchanged', () => {
  it('the picture rides the slide and never hides; no Again', () => {
    renderView(4)
    tick(60_000)
    expect(pictureState()).toBe('shown')
    expect(againButton()).toBeNull()
    type('1247')
    act(() => {
      fireEvent.keyDown(document, { key: 'Enter' })
    })
    tick(500)
    tick(150)
    expect(root()?.getAttribute('data-phase')).toBe('transitioning')
    expect(pictureState()).toBe('shown')
    expect(beads()).toBe('shown')
    expect(againButton()).toBeNull()
    expect(outgoingBeads()).toBe('shown')
  })
})
