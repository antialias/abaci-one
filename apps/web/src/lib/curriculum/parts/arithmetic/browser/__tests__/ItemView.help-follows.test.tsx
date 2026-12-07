/**
 * The help abacus follows help (practice-kinds A54): when a key moves help
 * to another number while it is open, forward or back, the help abacus
 * starts over at the running total that number starts from, so a target is
 * met only by moving beads. Through the real `PracticeHelpOverlay` and
 * `HelpAbacus` (the submit tests mock the overlay, so they cannot see this).
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pressPadKey, renderWithAnswerPad } from '@/components/practice/input/__tests__/testPad'
import { memoryFace, memoryVisibility } from '@/components/practice/input/__tests__/testPad'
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
