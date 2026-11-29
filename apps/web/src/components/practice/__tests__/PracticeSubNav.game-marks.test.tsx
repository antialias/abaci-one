/**
 * The sub-nav hands the progress dots the plan's break setting, not "a game is
 * still ahead" (practice-kinds A28.4). With Abacus (game) → Linear with abacus
 * → Linear without, once the kid is past the game no game is left, yet the
 * game already played must still be drawn as a game mark.
 */
import { render } from '@testing-library/react'
import type React from 'react'
import { describe, expect, it, vi } from 'vitest'
import type { SessionPart, SessionPlan } from '@/db/schema/session-plans'

const dotsProps: Array<Record<string, unknown>> = []

vi.mock('@/contexts/ThemeContext', () => ({
  useTheme: () => ({ theme: 'light', resolvedTheme: 'light', setTheme: vi.fn() }),
}))
vi.mock('../../../../styled-system/css', () => ({ css: vi.fn(() => 'mocked-css-class') }))
vi.mock('next/link', () => ({
  default: ({ children }: { children: React.ReactNode }) => children,
}))
vi.mock('@/hooks/useSessionPlan', () => ({ useActiveSessionPlan: () => ({ data: null }) }))
vi.mock('@/hooks/useStudentStakeholders', () => ({
  useStudentStakeholders: () => ({ data: undefined }),
}))
vi.mock('@/hooks/useStudentActions', () => ({
  useStudentActions: () => ({
    actions: {},
    handlers: {},
    modals: {
      shareAccess: { isOpen: false, close: vi.fn() },
      enroll: { isOpen: false, close: vi.fn() },
    },
    classrooms: {},
  }),
}))
vi.mock('@/components/classroom/EnrollChildModal', () => ({ EnrollChildModal: () => null }))
vi.mock('@/components/family', () => ({ FamilyCodeDisplay: () => null }))
vi.mock('@/components/my-stuff/PlayerStuffModal', () => ({ PlayerStuffModal: () => null }))
vi.mock('../BannerSlots', () => ({ NavBannerSlot: () => null }))
vi.mock('../RelationshipBadge', () => ({ RelationshipSummary: () => null }))
vi.mock('../RelationshipCard', () => ({ RelationshipCard: () => null }))
vi.mock('../SessionMoodIndicator', () => ({ SessionMoodIndicator: () => null }))
vi.mock('../SessionProgressIndicator', () => ({
  SessionProgressIndicator: (props: Record<string, unknown>) => {
    dotsProps.push(props)
    return null
  },
}))

const { PracticeSubNav } = await import('../PracticeSubNav')

function part(partNumber: number, type: SessionPart['type'], extra: Partial<SessionPart> = {}) {
  return {
    partNumber,
    type,
    format: type === 'linear' ? 'linear' : 'vertical',
    useAbacus: type === 'abacus',
    slots: [],
    estimatedMinutes: 3,
    ...extra,
  } as SessionPart
}

function renderAt(currentPartIndex: number, breaksOn: boolean) {
  const parts = [
    part(1, 'abacus', { gameAfter: true }),
    part(2, 'linear', { useAbacus: true, gameAfter: false }),
    part(3, 'linear', { gameAfter: true }),
  ]
  const plan = {
    id: 'plan-1',
    parts,
    gameBreakSettings: breaksOn ? { enabled: true, maxDurationMinutes: 5 } : { enabled: false },
  } as unknown as SessionPlan
  dotsProps.length = 0
  render(
    <PracticeSubNav
      student={{ id: 's1', name: 'Kid', emoji: '🦊', color: '#fff' }}
      pageContext="session"
      sessionHud={{
        isPaused: false,
        parts,
        currentPartIndex,
        currentPart: { type: parts[currentPartIndex].type, partNumber: currentPartIndex + 1 },
        results: [],
        dots: { parts, results: [], currentPartIndex, currentSlotIndex: 0 },
        isBrowseMode: false,
        onPause: vi.fn(),
        onResume: vi.fn(),
        onEndEarly: vi.fn(),
        onToggleBrowse: vi.fn(),
        plan,
      }}
    />
  )
  return dotsProps.at(-1)!
}

describe('PracticeSubNav — the dots keep the game already played', () => {
  it('past the only game (no game left), the dots still draw it', () => {
    expect(renderAt(1, true).gameBreakEnabled).toBe(true)
    expect(renderAt(2, true).gameBreakEnabled).toBe(true)
  })

  it('breaks off: no game marks', () => {
    expect(renderAt(1, false).gameBreakEnabled).toBe(false)
  })
})
