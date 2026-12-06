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
vi.mock('../PracticeHelpOverlay', () => ({
  PracticeHelpOverlay: () => <div data-testid="help-overlay" />,
}))

const student = { id: 'kid-1', name: 'Kid', emoji: '🦊', color: 'blue' }

/** Part 1, slot 3 of the fixture: 13 + 6 (running totals 13, 19), or the terms given */
function renderItem(
  terms?: number[],
  { linear = false, visualize = false, face = 'keys' as 'keys' | 'abacus' } = {}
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
  renderWithAnswerPad(
    <QueryClientProvider client={new QueryClient()}>
      <SessionShell plan={plan} student={student} onAnswer={onAnswer} onEndEarly={vi.fn()} />
    </QueryClientProvider>,
    memoryVisibility(),
    memoryFace(face)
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
