import type { Meta, StoryObj } from '@storybook/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ThemeProvider } from '@/contexts/ThemeContext'
import {
  DEFAULT_SESSION_PREFERENCES,
  type PlayerSessionPreferencesConfig,
} from '@/db/schema/player-session-preferences'
import type { EffectiveTierResponse } from '@/hooks/useTier'
import type { OffersResponse } from '@/lib/curriculum/plan/offers'
import type { MaintenanceMode } from '@/lib/curriculum/session-mode'
import type { PaceAssessment } from '@/lib/curriculum/timing/pace-estimation'
import { billingKeys, sessionPreferencesKeys } from '@/lib/queryKeys'
import { TIER_LIMITS } from '@/lib/tier-limits'
import { css } from '../../../../styled-system/css'
import { StartPracticeModal } from '../StartPracticeModal'
import type { GameInfo } from '../StartPracticeModalContext'
import {
  FIVE_PART_MASTERED_OFFERS,
  FIVE_PART_OFFERS,
  PICTURE_SECONDS_PER_TERM,
  THREE_PART_OFFERS,
} from './pictureFixtures'

/**
 * The start screen as the six agreed pictures draw it
 * (`docs/practice-kinds/design/start-screen/`, practice-kinds A28.11). Each
 * story is one picture, from `/offers` fixtures. The strip is measured: a
 * story whose strip overflows says so on the page.
 */

const STUDENT = 'picture-student'

const GAMES = [
  { manifest: { name: 'matching', displayName: 'Matching Pairs Battle', icon: '⚔️' } },
  { manifest: { name: 'memory-quiz', displayName: 'Memory Quiz', icon: '🧠' } },
  { manifest: { name: 'complement-race', displayName: 'Complement Race', icon: '🏃' } },
] as unknown as GameInfo[]

const SESSION_MODE = {
  type: 'maintenance',
  focusDescription: 'Mixed practice',
  skillCount: 12,
  deferredProgression: {
    nextSkill: {
      skillId: 'fiveComplements.1=10-9',
      displayName: '+1 = +10 - 9',
      pKnown: 0.4,
      hasMathSentence: true,
    },
    readiness: {},
    phase: {},
  },
} as unknown as MaintenanceMode

/** Timing history with nothing to review: the quiet "Review timing data" link. */
const PACE: PaceAssessment = {
  avgSecondsPerProblem: 14,
  secondsPerTerm: PICTURE_SECONDS_PER_TERM,
  secondsPerProblemExcludingFlagged: null,
  sampleCount: 120,
  isDefault: false,
  tier1Count: 0,
  tier2Count: 0,
  unresolvedCount: 0,
  affectedSessions: [],
  windowSessionCount: 10,
}

function familyTier(): EffectiveTierResponse {
  const limits = TIER_LIMITS.family
  return {
    tier: 'family',
    limits: {
      maxPracticeStudents:
        limits.maxPracticeStudents === Infinity ? null : limits.maxPracticeStudents,
      maxSessionMinutes: limits.maxSessionMinutes,
      maxSessionsPerWeek: limits.maxSessionsPerWeek === Infinity ? null : limits.maxSessionsPerWeek,
      maxOfflineParsingPerMonth: limits.maxOfflineParsingPerMonth,
    },
    providedBy: null,
  }
}

function Picture({
  offers,
  expanded = false,
  open,
}: {
  offers: OffersResponse
  expanded?: boolean
  /** A part's key, or `add` */
  open?: string
}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  })
  queryClient.setQueryData(billingKeys.effectiveTier(STUDENT), familyTier())
  const prefs: PlayerSessionPreferencesConfig = {
    ...DEFAULT_SESSION_PREFERENCES,
    durationMinutes: offers.durationMinutes,
    plan: offers.plan,
    gameBreakEnabledGames: GAMES.map((g) => g.manifest.name),
  }
  queryClient.setQueryData(sessionPreferencesKeys.detail(STUDENT), prefs)
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <div className={css({ minHeight: '100vh', backgroundColor: '#f5f5f5' })}>
          <StartPracticeModal
            studentId={STUDENT}
            studentName="Advanced"
            focusDescription="Mixed practice"
            sessionMode={SESSION_MODE}
            secondsPerTerm={PICTURE_SECONDS_PER_TERM}
            paceAssessment={PACE}
            onClose={() => {}}
            open
            initialExpanded={expanded}
            initialPlanOpen={open}
            practiceApprovedGamesOverride={GAMES}
            offersOverride={offers}
          />
        </div>
      </ThemeProvider>
    </QueryClientProvider>
  )
}

/** Fails the story when the strip does not fit its line (A28.11 sizing). */
async function measureStrip() {
  await new Promise((resolve) => requestAnimationFrame(() => resolve(null)))
  const strips = document.querySelectorAll<HTMLElement>(
    '[data-element="plan-strip"], [data-element="summary-strip"], [data-element="plan-unit"]'
  )
  for (const strip of strips) {
    if (strip.scrollWidth > strip.clientWidth + 1) {
      throw new Error(
        `${strip.dataset.element} overflows: ${strip.scrollWidth}px in ${strip.clientWidth}px`
      )
    }
  }
}

const meta: Meta<typeof Picture> = {
  title: 'Practice/StartScreen',
  component: Picture,
  parameters: {
    layout: 'fullscreen',
    nextjs: { appDirectory: true },
  },
  play: measureStrip,
}

export default meta
type Story = StoryObj<typeof Picture>

/** Picture 1: first open, three parts, Flash is ready. */
export const Start: Story = {
  name: '1-start',
  args: { offers: THREE_PART_OFFERS },
}

/** Picture 2: the settings open. */
export const Settings: Story = {
  name: '2-settings',
  args: { offers: THREE_PART_OFFERS, expanded: true },
}

/** Picture 3: Linear's panel. */
export const Part: Story = {
  name: '3-part',
  args: { offers: THREE_PART_OFFERS, expanded: true, open: 'arithmetic:linear' },
}

/** Picture 4: the + Add list. */
export const Add: Story = {
  name: '4-add',
  args: { offers: THREE_PART_OFFERS, expanded: true, open: 'add' },
}

/** Picture 5: five parts, Flash's panel, the wide dialog. */
export const BiggerPlan: Story = {
  name: '5-bigger-plan',
  args: { offers: FIVE_PART_OFFERS, expanded: true, open: 'flash:flash' },
}

/** Picture 6: first open with five parts, Read the abacus looks mastered. */
export const StartBiggerPlan: Story = {
  name: '6-start-bigger-plan',
  args: { offers: FIVE_PART_MASTERED_OFFERS },
}
