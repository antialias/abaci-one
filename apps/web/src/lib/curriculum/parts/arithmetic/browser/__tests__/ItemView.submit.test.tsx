/**
 * The answer pad's ✓ in arithmetic (plan of record A40). With no docked
 * abacus to gate it, ✓ is the kid's whole say:
 * - on a running total (a prefix sum) it opens the help for the next term,
 *   whether or not an abacus is docked;
 * - on any other typed answer it sends the try as typed (the server judges);
 * - on an empty answer it does nothing.
 *
 * The pad's abacus face (A44): offered where the part is worked on the
 * abacus, not in Visualize; the beads are the answer (a right one is sent
 * at once, as a typed one is), a running total on them waits for ✓.
 *
 * The coach's help abacus is drawn in the pad's keys' place (A46): the
 * problem stays where it is, ✕ in ⌫'s cell puts the help abacus away.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { moveBeads, swapButton } from '@/components/practice/input/__tests__/abacusDockStub'
import {
  memoryFace,
  memoryVisibility,
  padFace,
  padState,
  pressPadKey,
  renderWithAnswerPad,
} from '@/components/practice/input/__tests__/testPad'
import { SessionShell } from '@/components/practice/session/SessionShell'
import type { RecordReply } from '@/components/practice/session/sessionKind'
import type { SessionPlan } from '@/db/schema/session-plans'
import type { ReceivedAbacusControl } from '@/hooks/useSessionBroadcast'
import { liveMidPartOneSession } from '@/test/fixtures/session-report'
import { entryMarkerKey } from '../entryMarker'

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
vi.mock('../PracticeHelpOverlay', () => ({
  // Its target reached is a tap here (the real one is the beads at it)
  PracticeHelpOverlay: ({ onTargetReached }: { onTargetReached?: () => void }) => (
    <div data-testid="help-overlay">
      <button type="button" data-testid="reach-target" onClick={() => onTargetReached?.()} />
    </div>
  ),
}))

const student = { id: 'kid-1', name: 'Kid', emoji: '🦊', color: 'blue' }

/** Part 1, slot 3 of the fixture: 13 + 6 (running totals 13, 19), or the terms given */
function renderItem(
  terms?: number[],
  { linear = false, visualize = false, face = 'keys' as 'keys' | 'abacus', debug = false } = {}
) {
  const plan: SessionPlan = liveMidPartOneSession().plan
  if (visualize) {
    plan.parts[0] = {
      ...plan.parts[0],
      type: 'visualization',
      useAbacus: false,
    } as SessionPlan['parts'][number]
  }
  if (linear) {
    plan.parts[0] = {
      ...plan.parts[0],
      type: 'linear',
      format: 'linear',
      presentation: 'linear',
    } as SessionPlan['parts'][number]
  }
  const slot = plan.parts[0].slots[3]
  expect(slot.problem?.terms).toEqual([13, 6])
  if (terms) {
    slot.problem = { ...slot.problem!, terms, answer: terms.reduce((a, b) => a + b, 0) }
  }
  const onAnswer = vi.fn((_r: unknown) => new Promise<RecordReply | null>(() => {}))
  const client = new QueryClient()
  const shell = (
    manualPauseRequest = false,
    teacherControl?: ReceivedAbacusControl,
    resyncRequest = 0
  ) => (
    <QueryClientProvider client={client}>
      <SessionShell
        plan={plan}
        student={student}
        onAnswer={onAnswer}
        onEndEarly={vi.fn()}
        manualPauseRequest={manualPauseRequest}
        teacherControl={teacherControl ?? null}
        debug={debug}
        resyncRequest={resyncRequest}
      />
    </QueryClientProvider>
  )
  const page = renderWithAnswerPad(shell(), memoryVisibility(), memoryFace(face))
  const phase = () =>
    document.querySelector('[data-component="active-session"]')?.getAttribute('data-phase')
  /** The HUD's pause, as the page asks it */
  const pause = () => page.rerender(shell(true))
  /** A teacher's control, as the broadcast hands it over */
  const teach = (control: ReceivedAbacusControl) => page.rerender(shell(false, control))
  /** The try's marker for an interrupted try (A51) */
  const markerKey = entryMarkerKey({
    planId: plan.id,
    partIndex: 0,
    slotId: slot.slotId,
    round: 0,
    doOver: false,
  })
  /** The outbox drained and the server's plan applied (the same plan): a resync */
  const resync = (n: number) => page.rerender(shell(false, undefined, n))
  return { onAnswer, phase, pause, teach, resync, markerKey, unmount: page.unmount }
}

async function tick(ms: number) {
  await act(async () => {
    vi.advanceTimersByTime(ms)
  })
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('arithmetic ✓ on the answer pad', () => {
  it('on an empty answer does nothing', async () => {
    const { onAnswer, phase } = renderItem()
    await tick(0)
    expect(padState()).toMatchObject({ keys: 'full', enabled: true })
    pressPadKey('submit')
    await tick(100)
    expect(onAnswer).not.toHaveBeenCalled()
    expect(phase()).toBe('inputting')
  })

  it('on a running total opens the help for the next term, with no abacus docked', async () => {
    // 1 + 9: "1" is the running total and the start of the answer 10, so the
    // typing alone waits; ✓ settles it as the running total
    const { onAnswer, phase } = renderItem([1, 9])
    await tick(0)
    pressPadKey('1')
    expect(phase()).toBe('awaitingDisambiguation')
    pressPadKey('submit')
    await tick(100)
    expect(phase()).toBe('helpMode')
    expect(onAnswer).not.toHaveBeenCalled()
  })

  it('in Linear (no bead help), a running total is sent as a try, not swallowed', async () => {
    // 7 + 5: the kid types the running total 7 and presses ✓
    const { onAnswer, phase } = renderItem([7, 5], { linear: true })
    await tick(0)
    pressPadKey('7')
    pressPadKey('submit')
    await tick(100)
    expect(phase()).not.toBe('helpMode')
    expect(onAnswer).toHaveBeenCalledTimes(1)
    expect(onAnswer.mock.calls[0][0]).toMatchObject({ studentAnswer: 7 })
  })

  it('on any other typed answer sends it as typed', async () => {
    const { onAnswer } = renderItem()
    await tick(0)
    pressPadKey('1')
    pressPadKey('submit')
    await tick(100)
    expect(onAnswer).toHaveBeenCalledTimes(1)
    expect(onAnswer.mock.calls[0][0]).toMatchObject({ studentAnswer: 1 })
  })

  it('a key typed into a text field is not an answer', async () => {
    const { onAnswer } = renderItem()
    await tick(0)
    const field = document.createElement('input')
    document.body.appendChild(field)
    act(() => {
      fireEvent.keyDown(field, { key: '1' })
      fireEvent.keyDown(field, { key: 'Enter' })
    })
    await tick(100)
    expect(onAnswer).not.toHaveBeenCalled()
    pressPadKey('submit')
    await tick(100)
    // Nothing was typed into the item: ✓ on its empty answer sends nothing
    expect(onAnswer).not.toHaveBeenCalled()
    field.remove()
  })
})

describe('the try’s record of its digits on the wire (A51)', () => {
  it('a refused digit, then the answer: the try carries the refusal', async () => {
    // 13 + 6: running totals 13 and 19, so a leading 5 is refused
    const { onAnswer } = renderItem()
    await tick(0)
    pressPadKey('5')
    pressPadKey('1')
    pressPadKey('9')
    await tick(100)
    expect(onAnswer).toHaveBeenCalledTimes(1)
    expect(onAnswer.mock.calls[0][0]).toMatchObject({
      studentAnswer: 19,
      payload: {
        kind: 'arithmetic',
        entry: { refused: [{ step: 0, after: '', digit: '5' }], backspaces: 0 },
      },
    })
  })

  it('a clean answer carries an empty record (present means recorded)', async () => {
    const { onAnswer } = renderItem()
    await tick(0)
    pressPadKey('1')
    pressPadKey('9')
    await tick(100)
    expect(onAnswer.mock.calls[0][0]).toMatchObject({
      payload: { entry: { refused: [], backspaces: 0 } },
    })
  })

  it('an answer set on the beads carries none, even after a refused key', async () => {
    const { onAnswer } = renderItem(undefined, { face: 'abacus' })
    await tick(0)
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: '5', bubbles: true }))
    })
    moveBeads(19)
    await tick(100)
    expect(onAnswer).toHaveBeenCalledTimes(1)
    const sent = onAnswer.mock.calls[0][0] as { payload?: Record<string, unknown> }
    expect(sent.payload?.entry).toBeUndefined()
  })

  const entryOf = (onAnswer: { mock: { calls: unknown[][] } }) =>
    (onAnswer.mock.calls[0][0] as { payload?: Record<string, unknown> }).payload?.entry

  it('an answer the teacher sets carries none, even after a refused key', async () => {
    const { onAnswer, teach } = renderItem()
    await tick(0)
    pressPadKey('5')
    teach({ type: 'set-value', value: 19 })
    await tick(100)
    pressPadKey('submit')
    await tick(100)
    expect(onAnswer).toHaveBeenCalledTimes(1)
    expect(onAnswer.mock.calls[0][0]).toMatchObject({ studentAnswer: 19 })
    expect(entryOf(onAnswer)).toBeUndefined()
  })

  it('the debug submit (?debug=1) carries none, even after a refused key', async () => {
    const { onAnswer } = renderItem(undefined, { debug: true })
    await tick(0)
    pressPadKey('5')
    await act(async () => {
      fireEvent.click(document.querySelector('[data-action="debug-submit-correct"]')!)
    })
    await tick(100)
    expect(onAnswer).toHaveBeenCalledTimes(1)
    expect(onAnswer.mock.calls[0][0]).toMatchObject({ studentAnswer: 19 })
    expect(entryOf(onAnswer)).toBeUndefined()
  })

  describe('a try whose record started again before it was sent (its marker)', () => {
    beforeEach(() => {
      sessionStorage.clear()
    })
    afterEach(() => {
      vi.restoreAllMocks()
      sessionStorage.clear()
    })

    it('a fresh try marks itself at its first key, sends its record, and clears the marker', async () => {
      const { onAnswer, markerKey } = renderItem()
      await tick(0)
      pressPadKey('5')
      expect(sessionStorage.getItem(markerKey)).not.toBeNull()
      pressPadKey('1')
      pressPadKey('9')
      await tick(100)
      expect(entryOf(onAnswer)).toEqual({
        refused: [{ step: 0, after: '', digit: '5' }],
        backspaces: 0,
      })
      expect(sessionStorage.getItem(markerKey)).toBeNull()
    })

    it('a try whose marker another try (an earlier page load) left sends none', async () => {
      const { onAnswer, markerKey } = renderItem()
      sessionStorage.setItem(markerKey, 'an-earlier-page-load')
      await tick(0)
      pressPadKey('1')
      pressPadKey('9')
      await tick(100)
      expect(onAnswer).toHaveBeenCalledTimes(1)
      expect(onAnswer.mock.calls[0][0]).toMatchObject({ studentAnswer: 19 })
      expect(entryOf(onAnswer)).toBeUndefined()
      expect(sessionStorage.getItem(markerKey)).toBeNull()
    })

    it('in the same page load, a try built afresh after another try of its item was touched sends none', async () => {
      // The kid types, leaves the practice page by an in-app link and comes
      // back: the same page load, the attempt (and its record) made again
      const first = renderItem()
      await tick(0)
      pressPadKey('5') // refused, recorded, and the item marked
      expect(sessionStorage.getItem(first.markerKey)).not.toBeNull()
      first.unmount()

      const { onAnswer, markerKey } = renderItem()
      expect(markerKey).toBe(first.markerKey)
      await tick(0)
      pressPadKey('1')
      pressPadKey('9')
      await tick(100)
      expect(onAnswer).toHaveBeenCalledTimes(1)
      expect(onAnswer.mock.calls[0][0]).toMatchObject({ studentAnswer: 19 })
      expect(entryOf(onAnswer)).toBeUndefined()
      expect(sessionStorage.getItem(markerKey)).toBeNull()
    })

    it('storage that throws changes nothing: the record goes as before', async () => {
      const boom = () => {
        throw new Error('storage unavailable')
      }
      vi.spyOn(Storage.prototype, 'getItem').mockImplementation(boom)
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(boom)
      vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(boom)
      const { onAnswer } = renderItem()
      await tick(0)
      pressPadKey('5')
      pressPadKey('1')
      pressPadKey('9')
      await tick(100)
      expect(onAnswer).toHaveBeenCalledTimes(1)
      expect(entryOf(onAnswer)).toEqual({
        refused: [{ step: 0, after: '', digit: '5' }],
        backspaces: 0,
      })
    })
  })
})

describe('which numbers help was used on, on the wire (A52)', () => {
  type Sent = { payload?: Record<string, unknown>; hadHelp?: boolean; usedOnScreenAbacus?: boolean }
  /**
   * The try sent (the first, or the `at`th), checked for A54's invariant on
   * every path: `hadHelp` is never false beside a number help was used on
   */
  const sent = (onAnswer: { mock: { calls: unknown[][] } }, at = 0) => {
    const t = onAnswer.mock.calls[at][0] as Sent
    if (((t.payload?.helpedTerms as number[] | undefined) ?? []).length > 0) {
      expect(t.hadHelp).toBe(true)
    }
    return t
  }
  const reachTarget = async () =>
    act(async () => {
      fireEvent.click(document.querySelector('[data-testid="reach-target"]')!)
    })

  beforeEach(() => {
    sessionStorage.clear()
  })
  afterEach(() => {
    sessionStorage.clear()
  })

  it('no help: an empty list (present means recorded)', async () => {
    const { onAnswer } = renderItem()
    await tick(0)
    pressPadKey('1')
    pressPadKey('9')
    await tick(100)
    expect(sent(onAnswer)).toMatchObject({ hadHelp: false, payload: { helpedTerms: [] } })
  })

  it('help on the second number, its target reached, then the answer: [1]', async () => {
    // 13 + 6: typing 13 opens help on "+ 6", the second number
    const { onAnswer, phase } = renderItem()
    await tick(0)
    pressPadKey('1')
    pressPadKey('3')
    await tick(2000)
    expect(phase()).toBe('helpMode')
    await reachTarget()
    await tick(2000) // the celebration plays out and help closes
    expect(phase()).not.toBe('helpMode')
    pressPadKey('1')
    pressPadKey('9')
    await tick(100)
    expect(onAnswer).toHaveBeenCalledTimes(1)
    expect(sent(onAnswer)).toMatchObject({
      studentAnswer: 19,
      hadHelp: true,
      payload: { helpedTerms: [1] },
    })
  })

  it('the answer on the beads while help is on a number (usedOnScreenAbacus): that number', async () => {
    // 3 + 4 + 5: beads at 3, ✓ opens help on "+ 4"; ✕ puts it away, the beads answer
    const { onAnswer, phase } = renderItem([3, 4, 5], { face: 'abacus' })
    await tick(0)
    moveBeads(3)
    pressPadKey('submit')
    await tick(100)
    expect(phase()).toBe('helpMode')
    pressPadKey('backspace')
    await tick(0)
    moveBeads(12)
    pressPadKey('submit')
    await tick(100)
    expect(onAnswer).toHaveBeenCalledTimes(1)
    expect(sent(onAnswer)).toMatchObject({
      studentAnswer: 12,
      hadHelp: true,
      usedOnScreenAbacus: true,
      payload: { helpedTerms: [1] },
    })
    // the beads set the answer: no record of digits (A51), the help list still goes
    expect(sent(onAnswer).payload?.entry).toBeUndefined()
  })

  it('help opened and put away before its target: not recorded, as hadHelp does not count it', async () => {
    const { onAnswer, phase } = renderItem()
    await tick(0)
    pressPadKey('1')
    pressPadKey('3')
    await tick(2000)
    expect(phase()).toBe('helpMode')
    await act(async () => {
      fireEvent.keyDown(document, { key: 'Escape' })
    })
    pressPadKey('1')
    pressPadKey('9')
    await tick(100)
    expect(sent(onAnswer)).toMatchObject({ hadHelp: false, payload: { helpedTerms: [] } })
  })

  it('a skip after help reached its target sends that number', async () => {
    const { onAnswer } = renderItem()
    await tick(0)
    pressPadKey('1')
    pressPadKey('3')
    await tick(2000)
    await reachTarget() // help on "+ 6" reached its target, then closed
    await tick(2000)
    await act(async () => {
      fireEvent.click(document.querySelector('[data-action="skip"]')!)
    })
    await tick(100)
    expect(onAnswer).toHaveBeenCalledTimes(1)
    expect(sent(onAnswer)).toMatchObject({
      outcome: 'skipped',
      hadHelp: true,
      payload: { helpedTerms: [1] },
    })
  })

  it('3 + 5 + 2, help moved on by a key: hadHelp true beside helpedTerms [2] (A54)', async () => {
    // The kid types 3: help opens on "+ 5". The kid types 8: one key moves
    // help straight to "+ 2", the assistance machine idle (it counts no
    // help term there). The target 10 is reached, help closes, the kid
    // types 10. Before A54 this stored hadHelp: false
    const { onAnswer, phase } = renderItem([3, 5, 2])
    await tick(0)
    pressPadKey('3')
    await tick(2000)
    expect(phase()).toBe('helpMode')
    const term = () =>
      document.querySelector('[data-element="help-area"]')?.getAttribute('data-help-term-index')
    expect(term()).toBe('1')
    // the help abacus has the keys' place: a keyboard's 8
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: '8', bubbles: true }))
    })
    await tick(100)
    expect(term()).toBe('2')
    await reachTarget()
    await tick(2000)
    expect(phase()).not.toBe('helpMode')
    pressPadKey('1')
    pressPadKey('0')
    await tick(100)
    expect(onAnswer).toHaveBeenCalledTimes(1)
    expect(sent(onAnswer)).toMatchObject({
      studentAnswer: 10,
      hadHelp: true,
      payload: { helpedTerms: [2] },
    })
  })

  it('help reached its target, the attempt built afresh on the same item (a resync): hadHelp carries over (pinned, as before A54)', async () => {
    // Pins what main already did before A54: the machine's count carries
    // over on the same item key (the union keeps it); a resync rebuilds
    // only after the answer went
    const { onAnswer, phase, resync } = renderItem()
    await tick(0)
    pressPadKey('1')
    pressPadKey('3')
    await tick(2000)
    await reachTarget()
    await tick(2000)
    pressPadKey('1')
    pressPadKey('9')
    await tick(100)
    expect(onAnswer).toHaveBeenCalledTimes(1)
    resync(1)
    await tick(100)
    expect(phase()).toBe('inputting')
    pressPadKey('1')
    pressPadKey('9')
    await tick(100)
    expect(onAnswer).toHaveBeenCalledTimes(2)
    // The first try went, so this one's record is its own (not interrupted):
    // no help in it, an empty list beside the machine's carried-over word
    expect(sent(onAnswer, 1)).toMatchObject({
      studentAnswer: 19,
      hadHelp: true,
      payload: { helpedTerms: [] },
    })
  })

  it('a skip while help is open on a number counts that number', async () => {
    // As above, help moved on to "+ 2" by a key: the machine idle, Skip offered
    const { onAnswer, phase } = renderItem([3, 5, 2])
    await tick(0)
    pressPadKey('3')
    await tick(2000)
    // the help abacus has the keys' place: a keyboard's 8
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: '8', bubbles: true }))
    })
    await tick(100)
    expect(phase()).toBe('helpMode')
    await act(async () => {
      fireEvent.click(document.querySelector('[data-action="skip"]')!)
    })
    await tick(100)
    expect(onAnswer).toHaveBeenCalledTimes(1)
    expect(sent(onAnswer)).toMatchObject({
      outcome: 'skipped',
      hadHelp: true,
      payload: { helpedTerms: [2] },
    })
  })

  it('help opened, a reload, then the same item answered with no help: no payload at all', async () => {
    // Present means recorded: the try that opened help started again
    const first = renderItem()
    await tick(0)
    pressPadKey('1')
    pressPadKey('3')
    await tick(2000)
    expect(first.phase()).toBe('helpMode')
    first.unmount()
    // An earlier page load's try left the marker
    sessionStorage.setItem(first.markerKey, 'an-earlier-page-load')
    const { onAnswer } = renderItem()
    await tick(0)
    pressPadKey('1')
    pressPadKey('9')
    await tick(100)
    expect(sent(onAnswer).payload).toBeUndefined()
  })

  it('opening help marks the try, so a try built afresh after it sends no list', async () => {
    // The beads (no key) at the running total 13, ✓: help opens and marks the item
    const first = renderItem(undefined, { face: 'abacus' })
    await tick(0)
    moveBeads(13)
    pressPadKey('submit')
    await tick(100)
    expect(first.phase()).toBe('helpMode')
    expect(sessionStorage.getItem(first.markerKey)).not.toBeNull()
    first.unmount()

    const { onAnswer } = renderItem()
    await tick(0)
    pressPadKey('1')
    pressPadKey('9')
    await tick(100)
    expect(onAnswer).toHaveBeenCalledTimes(1)
    expect(sent(onAnswer).payload).toBeUndefined()
  })
})

describe('arithmetic on the pad’s abacus face (A44)', () => {
  it('an abacus part offers the face; beads at the right answer send it at once', async () => {
    const { onAnswer } = renderItem(undefined, { face: 'abacus' })
    await tick(0)
    expect(padFace()).toBe('abacus')
    moveBeads(19)
    await tick(100)
    expect(onAnswer).toHaveBeenCalledTimes(1)
    expect(onAnswer.mock.calls[0][0]).toMatchObject({ studentAnswer: 19 })
  })

  it('a running total on the beads waits (no help by itself); ✓ on it opens the help', async () => {
    const { onAnswer, phase } = renderItem(undefined, { face: 'abacus' })
    await tick(0)
    moveBeads(13)
    await tick(2000)
    expect(phase()).toBe('inputting')
    pressPadKey('submit')
    await tick(100)
    expect(phase()).toBe('helpMode')
    expect(onAnswer).not.toHaveBeenCalled()
  })

  it('(on the keys the same running total opens the help by itself)', async () => {
    const { phase } = renderItem()
    await tick(0)
    pressPadKey('1')
    pressPadKey('3')
    await tick(2000)
    expect(phase()).toBe('helpMode')
  })

  it('✓ answers with a wrong count on the beads as typed', async () => {
    const { onAnswer } = renderItem(undefined, { face: 'abacus' })
    await tick(0)
    moveBeads(21)
    pressPadKey('submit')
    await tick(100)
    expect(onAnswer).toHaveBeenCalledTimes(1)
    expect(onAnswer.mock.calls[0][0]).toMatchObject({ studentAnswer: 21 })
  })

  it('Visualize: no abacus face, whatever the kid chose', async () => {
    renderItem(undefined, { visualize: true, face: 'abacus' })
    await tick(0)
    expect(padState()).toMatchObject({ keys: 'full', enabled: true })
    expect(padFace()).toBe('keys')
    expect(swapButton()).toBeNull()
  })
})

describe('arithmetic’s help in the pad’s keys’ place (A46)', () => {
  const inPad = (selector: string) =>
    document.querySelector(`[data-component="answer-pad"] ${selector}`)

  it('a running total opens the help abacus in the digit block; the problem keeps its place', async () => {
    const { phase } = renderItem()
    await tick(0)
    pressPadKey('1')
    pressPadKey('3')
    await tick(2000)
    expect(phase()).toBe('helpMode')
    expect(padFace()).toBe('help')
    expect(inPad('[data-element="help-area"] [data-testid="help-overlay"]')).not.toBeNull()
    expect(inPad('[data-key="1"]')).toBeNull()
    // Nothing of the help in the problem: its rows and answer row stay
    const problem = document.querySelector('[data-component="vertical-problem"]')
    expect(problem?.querySelector('[data-element="help-area"]')).toBeNull()
    expect(problem?.querySelector('[data-element="answer-row"]')).not.toBeNull()
  })

  it('✕ in ⌫’s cell puts the help abacus away: the keys, help still open for the panel', async () => {
    const { phase } = renderItem()
    await tick(0)
    pressPadKey('1')
    pressPadKey('3')
    await tick(2000)
    expect(inPad('[data-key="backspace"]')?.getAttribute('aria-label')).toBe('Close help')
    pressPadKey('backspace')
    await tick(0)
    expect(padFace()).toBe('keys')
    expect(inPad('[data-element="help-area"]')).toBeNull()
    expect(phase()).toBe('helpMode')
    // and it stays open for the panel
    await tick(5000)
    expect(phase()).toBe('helpMode')
    // The keys type again
    pressPadKey('1')
    pressPadKey('9')
    await tick(100)
    expect(phase()).not.toBe('helpMode')
  })

  it('help covers the abacus the kid chose', async () => {
    const { phase } = renderItem(undefined, { face: 'abacus' })
    await tick(0)
    moveBeads(13)
    pressPadKey('submit')
    await tick(100)
    expect(phase()).toBe('helpMode')
    expect(padFace()).toBe('help')
    // Its swap button keeps its room, unseen: the pad's size the same
    expect(swapButton()?.getAttribute('data-held')).toBe('true')
  })

  it('a pause keeps the help abacus as it was: still mounted, dimmed, back live on resume', async () => {
    const { phase, pause } = renderItem()
    await tick(0)
    pressPadKey('1')
    pressPadKey('3')
    await tick(2000)
    const overlay = inPad('[data-testid="help-overlay"]')
    expect(overlay).not.toBeNull()
    await act(async () => {
      pause()
    })
    await tick(0)
    expect(document.querySelector('[data-component="session-paused-modal"]')).not.toBeNull()
    // The same node: not unmounted, so her beads and its timer are kept
    expect(inPad('[data-testid="help-overlay"]')).toBe(overlay)
    expect(padState()).toMatchObject({ enabled: false })
    await act(async () => {
      fireEvent.click(document.querySelector('[data-action="resume"]')!)
    })
    await tick(0)
    expect(phase()).toBe('helpMode')
    expect(inPad('[data-testid="help-overlay"]')).toBe(overlay)
    expect(padState()).toMatchObject({ enabled: true })
  })

  it('✓ in help never sends a running total: not in the celebration, not from beads or keys after ✕', async () => {
    // 3 + 4 + 5: running totals 3, 7; the answer 12
    const { onAnswer, phase } = renderItem([3, 4, 5], { face: 'abacus' })
    await tick(0)
    moveBeads(3)
    pressPadKey('submit')
    await tick(100)
    expect(phase()).toBe('helpMode')
    const term = () =>
      document.querySelector('[data-element="help-area"]')?.getAttribute('data-help-term-index')
    expect(term()).toBe('1')
    // The target reached (reported twice, as the abacus and the overlay
    // each do): its running total shows, and ✓ takes no press
    const reach = async () =>
      act(async () => {
        fireEvent.click(document.querySelector('[data-testid="reach-target"]')!)
      })
    await reach()
    await tick(500)
    await reach()
    pressPadKey('submit')
    await tick(0)
    expect(onAnswer).not.toHaveBeenCalled()
    // Nor does it move help on: the celebration plays out
    expect(term()).toBe('1')
    await tick(100)
    pressPadKey('submit')
    await tick(1000)
    pressPadKey('submit')
    await tick(300)
    expect(onAnswer).not.toHaveBeenCalled()
    expect(phase()).not.toBe('helpMode')

    // Help again; ✕ puts the help abacus away and her abacus comes back
    moveBeads(3)
    pressPadKey('submit')
    await tick(100)
    expect(phase()).toBe('helpMode')
    pressPadKey('backspace')
    await tick(0)
    expect(padFace()).toBe('abacus')
    // Beads at a running total, ✓: help for the next term, no try
    moveBeads(7)
    pressPadKey('submit')
    await tick(100)
    expect(onAnswer).not.toHaveBeenCalled()
    expect(phase()).toBe('helpMode')
    expect(term()).toBe('2')
    // No late step of the last celebration closes this help
    await tick(3000)
    expect(phase()).toBe('helpMode')
    // The answer itself still goes
    pressPadKey('backspace')
    await tick(0)
    moveBeads(12)
    pressPadKey('submit')
    await tick(100)
    expect(onAnswer).toHaveBeenCalledTimes(1)
  })

  it('a physical key still reaches help: Escape closes it', async () => {
    const { phase } = renderItem()
    await tick(0)
    pressPadKey('1')
    pressPadKey('3')
    await tick(2000)
    expect(phase()).toBe('helpMode')
    await act(async () => {
      fireEvent.keyDown(document, { key: 'Escape' })
    })
    expect(phase()).not.toBe('helpMode')
    expect(padFace()).toBe('keys')
  })
})
