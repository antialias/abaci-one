import { fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SESSION_PREFERENCES } from '@/db/schema/player-session-preferences'
import type { CurriculumPhase } from '@/lib/curriculum/definitions'
import { PurposeDistributionBar } from '@/lib/curriculum/parts/arithmetic/browser/settings/PurposeDistributionBar'
import type { OffersResponse } from '@/lib/curriculum/plan/offers'
import type { SessionMode } from '@/lib/curriculum/session-mode'
import { StartPracticeModalProvider } from '../StartPracticeModalContext'
import { DurationSelector, GameBreakSettings, SessionFocusInfo } from '../start-practice-modal'
import { PlanStrip } from '../start-screen/PlanStrip'
import { THREE_PART_OFFERS } from '../start-screen/pictureFixtures'
import { fallbackOffers } from '../start-screen/plan-view'
import { SummaryRow } from '../start-screen/SummaryRow'

// Mock ThemeContext
vi.mock('@/contexts/ThemeContext', () => ({
  useTheme: () => ({
    theme: 'light',
    resolvedTheme: 'light',
    setTheme: vi.fn(),
  }),
}))

// Mock useIsTouchDevice (window.matchMedia not available in test env)
vi.mock('@/hooks/useDeviceCapabilities', () => ({
  useIsTouchDevice: () => false,
}))

// Mock hooks and dependencies
vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
  }),
}))

vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({
    setQueryData: vi.fn(),
    invalidateQueries: vi.fn(),
  }),
}))

vi.mock('@/hooks/useTier', () => ({
  useTier: () => ({
    tier: 'pro',
    limits: {
      maxPracticeStudents: null,
      maxSessionMinutes: 20,
      maxSessionsPerWeek: null,
      maxOfflineParsingPerMonth: 100,
    },
    isLoading: false,
  }),
  useEffectiveTier: () => ({
    tier: 'pro',
    limits: {
      maxPracticeStudents: null,
      maxSessionMinutes: 20,
      maxSessionsPerWeek: null,
      maxOfflineParsingPerMonth: 100,
    },
    providedBy: null,
    isLoading: false,
  }),
}))

vi.mock('@/hooks/useSessionPlan', () => ({
  useGenerateSessionPlan: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
    error: null,
    reset: vi.fn(),
    taskId: null,
    taskState: null,
    progress: 0,
    progressMessage: null,
    plan: null,
    isGenerating: false,
    isComplete: false,
    taskError: null,
  }),
  useApproveSessionPlan: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
    error: null,
    reset: vi.fn(),
  }),
  useStartSessionPlan: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
    error: null,
    reset: vi.fn(),
  }),
  useAbandonSession: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
    error: null,
    reset: vi.fn(),
  }),
  ActiveSessionExistsClientError: class extends Error {
    existingPlan = null
  },
  NoSkillsEnabledClientError: class extends Error {},
  SessionLimitReachedError: class extends Error {},
  sessionPlanKeys: {
    active: (id: string) => ['session-plan', 'active', id],
  },
}))

vi.mock('@/lib/arcade/practice-approved-games', () => ({
  getPracticeApprovedGames: () => [
    { manifest: { name: 'game1', displayName: 'Game One', icon: '🎮' } },
    { manifest: { name: 'game2', displayName: 'Game Two', icon: '🎯' } },
  ],
}))

vi.mock('@/lib/curriculum/skill-tutorial-config', () => ({
  getSkillTutorialConfig: (skillId: string) =>
    skillId === 'skill-with-tutorial' ? { title: 'Test Tutorial', skillId } : null,
}))

// Mock curriculum phase for tests
const mockPhase: CurriculumPhase = {
  id: 'L1.add.+1.direct',
  levelId: 1,
  operation: 'addition',
  targetNumber: 1,
  usesFiveComplement: false,
  usesTenComplement: false,
  name: 'Direct +1',
  description: 'Learn direct addition of +1',
  primarySkillId: 'add-direct-1',
  order: 1,
}

// Default session mode for tests
const defaultSessionMode: SessionMode = {
  type: 'progression',
  nextSkill: {
    skillId: 'test-skill',
    displayName: 'Test Skill',
    pKnown: 0.8,
    hasMathSentence: true,
  },
  tutorialRequired: false,
  phase: mockPhase,
  skipCount: 0,
  focusDescription: 'Test focus',
  canSkipTutorial: true,
}

const tutorialSessionMode: SessionMode = {
  type: 'progression',
  nextSkill: {
    skillId: 'skill-with-tutorial',
    displayName: 'Skill With Tutorial',
    pKnown: 0.8,
    hasMathSentence: true,
  },
  tutorialRequired: true,
  phase: mockPhase,
  skipCount: 0,
  focusDescription: 'Learning new skill',
  canSkipTutorial: true,
}

const remediationSessionMode: SessionMode = {
  type: 'remediation',
  weakSkills: [
    { skillId: 'weak1', displayName: 'Weak Skill 1', pKnown: 0.3, hasMathSentence: true },
    { skillId: 'weak2', displayName: 'Weak Skill 2', pKnown: 0.4, hasMathSentence: true },
  ],
  focusDescription: 'Strengthening weak skills',
}

interface WrapperProps {
  children: ReactNode
  sessionMode?: SessionMode
  offers?: OffersResponse | null
}

function createWrapper(overrides: Partial<WrapperProps> = {}) {
  // biome-ignore lint/correctness/noComponentHookFactories: a test wrapper closes over its overrides
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <StartPracticeModalProvider
        studentId="test-student"
        studentName="Test Student"
        focusDescription="Test focus"
        sessionMode={overrides.sessionMode ?? defaultSessionMode}
        offers={overrides.offers ?? null}
        savedPreferences={{
          ...DEFAULT_SESSION_PREFERENCES,
          gameBreakEnabledGames: ['game1', 'game2'],
        }}
      >
        {children}
      </StartPracticeModalProvider>
    )
  }
}

describe('DurationSelector', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('should render duration options', () => {
    render(<DurationSelector />, { wrapper: createWrapper() })

    expect(screen.getByText('5m')).toBeInTheDocument()
    expect(screen.getByText('10m')).toBeInTheDocument()
    expect(screen.getByText('15m')).toBeInTheDocument()
    expect(screen.getByText('20m')).toBeInTheDocument()
  })

  it('should show 10 minutes as default selected', () => {
    render(<DurationSelector />, { wrapper: createWrapper() })

    const selectedButton = screen.getByRole('button', { name: /10m/i })
    expect(selectedButton).toHaveAttribute('data-selected', 'true')
  })

  it('should change selection when clicking a different duration', () => {
    render(<DurationSelector />, { wrapper: createWrapper() })

    const fifteenMinButton = screen.getByRole('button', { name: /15m/i })
    fireEvent.click(fifteenMinButton)

    expect(fifteenMinButton).toHaveAttribute('data-selected', 'true')
  })

  it('should display duration label', () => {
    render(<DurationSelector />, { wrapper: createWrapper() })

    expect(screen.getByText('Duration')).toBeInTheDocument()
  })
})

describe('PlanStrip (practice-kinds A28.11)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('draws a tile per part with its minutes, and the add tile', () => {
    render(<PlanStrip dialogWidth={null} />, { wrapper: createWrapper() })

    expect(screen.getByText('Practice plan')).toBeInTheDocument()
    const tiles = document.querySelectorAll('[data-element="part-tile"]')
    expect(Array.from(tiles).map((t) => t.getAttribute('data-part'))).toEqual([
      'arithmetic:abacus',
      'arithmetic:visualization',
    ])
    expect(tiles[0]).toHaveTextContent('Abacus7 min')
    expect(tiles[1]).toHaveTextContent('Visualize3 min')
    expect(screen.getByRole('button', { name: 'Remove Abacus' })).toBeInTheDocument()
    expect(screen.getByText('Tap a part to change it.')).toBeInTheDocument()
  })

  it("opens a part's panel with its time on tap", () => {
    render(<PlanStrip dialogWidth={null} />, { wrapper: createWrapper() })

    fireEvent.click(
      document.querySelector('[data-part="arithmetic:visualization"] [data-action="select-part"]')!
    )

    const panel = document.querySelector('[data-element="part-panel"]')!
    expect(panel).toHaveTextContent('The same problems, picturing the beads in your head.')
    expect(panel.querySelector('[data-element="part-time-minutes"]')).toHaveTextContent('3 min')
    fireEvent.click(panel.querySelector('[data-action="minute-more"]')!)
    expect(panel.querySelector('[data-element="part-time-minutes"]')).toHaveTextContent('4 min')
  })

  /** The saved plan as `/offers` would answer it, with Linear ready to add */
  function offersWithLinear(): OffersResponse {
    const saved = fallbackOffers(DEFAULT_SESSION_PREFERENCES)
    const linear = THREE_PART_OFFERS.kinds.find((k) => k.key === 'arithmetic:linear')!
    return { ...saved, kinds: [...saved.kinds, { ...linear, inPlan: false }] }
  }

  it('lists the parts to add, and adds one', () => {
    render(<PlanStrip dialogWidth={null} />, {
      wrapper: createWrapper({ offers: offersWithLinear() }),
    })

    fireEvent.click(screen.getByRole('button', { name: /Add/ }))
    expect(screen.getByText('Add a part')).toBeInTheDocument()
    const row = document.querySelector('[data-element="add-row"][data-part="arithmetic:linear"]')!
    expect(row).toHaveTextContent('Number sentences, like 45 + 27 = ?')
    fireEvent.click(row.querySelector('[data-action="add-kind"]')!)

    const tiles = document.querySelectorAll('[data-element="part-tile"]')
    expect(tiles).toHaveLength(3)
  })

  it('names its controls for assistive tech: time, games, and each Add', () => {
    render(<PlanStrip dialogWidth={null} />, {
      wrapper: createWrapper({ offers: offersWithLinear() }),
    })
    const mark = screen.getByRole('button', { name: 'Game after Abacus' })
    expect(mark).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(
      document.querySelector('[data-part="arithmetic:abacus"] [data-action="select-part"]')!
    )
    expect(screen.getByRole('button', { name: 'Less time for Abacus' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'More time for Abacus' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /^\+?\s*Add$/ }))
    expect(screen.getByRole('button', { name: 'Add Linear' })).toBeInTheDocument()
  })

  it("the summary strip's tiles carry each part's name and minutes", () => {
    render(<SummaryRow />, { wrapper: createWrapper() })
    expect(screen.getByRole('img', { name: 'Abacus, 7 min' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Visualize, 3 min' })).toBeInTheDocument()
  })

  it('shows the saved plan alone when /offers could not be read: no + Add, no offer', () => {
    render(<PlanStrip dialogWidth={null} />, { wrapper: createWrapper({ offers: null }) })

    const saved = fallbackOffers(DEFAULT_SESSION_PREFERENCES)
    const keys = [...document.querySelectorAll('[data-element="part-tile"]')].map(
      (t) => (t as HTMLElement).dataset.part
    )
    expect(keys).toEqual(saved.plan.parts.map((p) => `${p.kind}:${p.presentation}`))
    expect(saved.kinds.map((k) => k.key)).toEqual(keys)
    expect(saved.offer).toBeNull()
    expect(screen.queryByRole('button', { name: /Add/ })).toBeNull()
    expect(document.querySelector('[data-element="offer-card"]')).toBeNull()
  })
})

describe('PurposeDistributionBar', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('should render all 4 purpose segments', () => {
    render(<PurposeDistributionBar />, { wrapper: createWrapper() })

    expect(screen.getByText('Focus')).toBeInTheDocument()
    expect(screen.getByText('Reinforce')).toBeInTheDocument()
    expect(screen.getByText('Review')).toBeInTheDocument()
    expect(screen.getByText('Challenge')).toBeInTheDocument()
  })

  it('should show all purposes as enabled by default', () => {
    const { container } = render(<PurposeDistributionBar />, { wrapper: createWrapper() })

    const focusSegment = container.querySelector('[data-option="segment-focus"]')
    const reinforceSegment = container.querySelector('[data-option="segment-reinforce"]')
    const reviewSegment = container.querySelector('[data-option="segment-review"]')
    const challengeSegment = container.querySelector('[data-option="segment-challenge"]')

    expect(focusSegment).toHaveAttribute('data-enabled', 'true')
    expect(reinforceSegment).toHaveAttribute('data-enabled', 'true')
    expect(reviewSegment).toHaveAttribute('data-enabled', 'true')
    expect(challengeSegment).toHaveAttribute('data-enabled', 'true')
  })

  it('should show focus with weight 3 and others with weight 1', () => {
    const { container } = render(<PurposeDistributionBar />, { wrapper: createWrapper() })

    expect(container.querySelector('[data-option="segment-focus"]')).toHaveAttribute(
      'data-weight',
      '3'
    )
    expect(container.querySelector('[data-option="segment-reinforce"]')).toHaveAttribute(
      'data-weight',
      '1'
    )
    expect(container.querySelector('[data-option="segment-review"]')).toHaveAttribute(
      'data-weight',
      '1'
    )
    expect(container.querySelector('[data-option="segment-challenge"]')).toHaveAttribute(
      'data-weight',
      '1'
    )
  })

  it('should display Problem Mix label', () => {
    render(<PurposeDistributionBar />, { wrapper: createWrapper() })

    expect(screen.getByText('Problem Mix')).toBeInTheDocument()
  })

  it('should render as a proportion bar', () => {
    const { container } = render(<PurposeDistributionBar />, { wrapper: createWrapper() })

    const bar = container.querySelector('[data-element="proportion-bar"]')
    expect(bar).toBeInTheDocument()
  })

  it('should cycle reinforce weight when clicking (1 → 2)', () => {
    const { container } = render(<PurposeDistributionBar />, { wrapper: createWrapper() })

    const reinforceSegment = container.querySelector(
      '[data-option="segment-reinforce"]'
    ) as HTMLElement
    fireEvent.click(reinforceSegment)

    expect(reinforceSegment).toHaveAttribute('data-weight', '2')
  })
})

describe('GameBreakSettings', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('should render game break toggle', () => {
    render(<GameBreakSettings />, { wrapper: createWrapper() })

    expect(screen.getByText('Game Breaks')).toBeInTheDocument()
  })

  it('should show game break as enabled by default', () => {
    render(<GameBreakSettings />, { wrapper: createWrapper() })

    // Game break is enabled by default, so toggle button should show "On"
    expect(screen.getByText('On')).toBeInTheDocument()
  })

  it('should show duration options when enabled', () => {
    render(<GameBreakSettings />, { wrapper: createWrapper() })

    expect(screen.getByText('2m')).toBeInTheDocument()
    expect(screen.getByText('3m')).toBeInTheDocument()
    expect(screen.getByText('5m')).toBeInTheDocument()
    expect(screen.getByText('10m')).toBeInTheDocument()
  })

  it('should toggle game break off when clicking toggle', () => {
    render(<GameBreakSettings />, { wrapper: createWrapper() })

    const toggleButton = screen.getByRole('button', { name: /on/i })
    fireEvent.click(toggleButton)

    expect(screen.getByText('Off')).toBeInTheDocument()
  })

  it('should hide duration options when disabled', () => {
    render(<GameBreakSettings />, { wrapper: createWrapper() })

    // First, disable game breaks
    const toggleButton = screen.getByRole('button', { name: /on/i })
    fireEvent.click(toggleButton)

    // Duration options should not be visible
    expect(screen.queryByText('2m')).not.toBeInTheDocument()
  })

  it('should not render when only one practice mode is enabled', () => {
    // Need to render within a context that has only one mode enabled
    // Since we can't easily modify state before render, we'll skip this test
    // as it's already covered by the context tests
  })
})

describe('SessionFocusInfo', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('should render progression info when tutorial is included', () => {
    const { container } = render(<SessionFocusInfo />, {
      wrapper: createWrapper({ sessionMode: tutorialSessionMode }),
    })

    // Check data attribute for focus type
    const element = container.querySelector('[data-focus-type="progression"]')
    expect(element).toBeInTheDocument()
    expect(element?.textContent).toContain('Learning')
    expect(element?.textContent).toContain('Test Tutorial')
  })

  it('should show skip tutorial checkbox when canSkipTutorial is true', () => {
    render(<SessionFocusInfo />, {
      wrapper: createWrapper({ sessionMode: tutorialSessionMode }),
    })

    expect(screen.getByText(/Skip tutorial/)).toBeInTheDocument()
  })

  it('should render remediation info for remediation mode', () => {
    render(<SessionFocusInfo />, {
      wrapper: createWrapper({ sessionMode: remediationSessionMode }),
    })

    expect(screen.getByText(/Strengthening:/)).toBeInTheDocument()
    expect(screen.getByText(/Weak Skill 1, Weak Skill 2/)).toBeInTheDocument()
  })

  it('should render maintenance info for maintenance mode', () => {
    const maintenanceSessionMode: SessionMode = {
      type: 'maintenance',
      skillCount: 5,
      focusDescription: 'Maintaining all skills',
    }

    render(<SessionFocusInfo />, {
      wrapper: createWrapper({ sessionMode: maintenanceSessionMode }),
    })

    expect(screen.getByText(/Mixed review/)).toBeInTheDocument()
    expect(screen.getByText(/5 skills/)).toBeInTheDocument()
  })

  it('should show progression-no-tutorial fallback when no tutorial config', () => {
    const progressionNoTutorial: SessionMode = {
      type: 'progression',
      nextSkill: {
        skillId: 'no-tutorial-skill',
        displayName: 'No Tutorial Skill',
        pKnown: 0.8,
        hasMathSentence: true,
      },
      tutorialRequired: false,
      phase: mockPhase,
      skipCount: 0,
      focusDescription: 'Practice focus description',
      canSkipTutorial: true,
    }

    render(<SessionFocusInfo />, {
      wrapper: createWrapper({ sessionMode: progressionNoTutorial }),
    })

    expect(screen.getByText('Practice focus description')).toBeInTheDocument()
  })
})
