/**
 * The dialog on a real QueryClient (practice-kinds K6b, review A): an edit
 * saved in one visit is the plan the next visit shows and Start sends, even
 * when an older `/offers` answer is still cached. A fake server stores the
 * preferences as the PUT route does (merged one level deep) and answers
 * `/offers` from what is stored.
 */

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_SESSION_PREFERENCES,
  type PlayerSessionPreferencesConfig,
} from '@/db/schema/player-session-preferences'
import type { CurriculumPhase } from '@/lib/curriculum/definitions'
import type { OffersResponse } from '@/lib/curriculum/plan/offers'
import { planKey } from '@/lib/curriculum/plan/practice-plan'
import type { SessionMode } from '@/lib/curriculum/session-mode'
import { StartPracticeModal } from '../StartPracticeModal'
import { THREE_PART_OFFERS } from '../start-screen/pictureFixtures'

const generate = vi.fn(async () => ({ id: 'plan-1' }))

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/contexts/ThemeContext', () => ({ useTheme: () => ({ resolvedTheme: 'light' }) }))
vi.mock('@/hooks/useSessionPlan', () => ({
  useGenerateSessionPlan: () => ({
    mutateAsync: generate,
    isPending: false,
    error: null,
    reset: vi.fn(),
    progress: 0,
    progressMessage: null,
    plan: null,
    taskError: null,
  }),
  useApproveSessionPlan: () => ({ mutateAsync: vi.fn(), isPending: false, reset: vi.fn() }),
  useStartSessionPlan: () => ({ mutateAsync: vi.fn(), isPending: false, reset: vi.fn() }),
  useAbandonSession: () => ({ mutateAsync: vi.fn(), isPending: false, reset: vi.fn() }),
  ActiveSessionExistsClientError: class extends Error {
    existingPlan = null
  },
  NoSkillsEnabledClientError: class extends Error {},
  SessionLimitReachedError: class extends Error {},
  sessionPlanKeys: { active: (id: string) => ['session-plan', 'active', id] },
}))
vi.mock('@/lib/arcade/practice-approved-games', () => ({
  getPracticeApprovedGames: () => [
    { manifest: { name: 'game1', displayName: 'Game One', icon: 'G1' } },
    { manifest: { name: 'game2', displayName: 'Game Two', icon: 'G2' } },
  ],
}))
vi.mock('@/lib/curriculum/skill-tutorial-config', () => ({ getSkillTutorialConfig: () => null }))

/** The fake server: the stored row, and the PUT bodies it received */
const server = {
  stored: null as PlayerSessionPreferencesConfig | null,
  puts: [] as Partial<PlayerSessionPreferencesConfig>[],
}

function offersOf(stored: PlayerSessionPreferencesConfig): OffersResponse {
  const plan = stored.plan ?? THREE_PART_OFFERS.plan
  const inPlan = new Set(plan.parts.map(planKey))
  return {
    ...THREE_PART_OFFERS,
    plan,
    durationMinutes: stored.durationMinutes,
    kinds: THREE_PART_OFFERS.kinds.map((k) => ({ ...k, inPlan: inPlan.has(k.key) })),
    offer: null,
  }
}

vi.mock('@/lib/queryClient', () => ({
  api: async (path: string, init?: RequestInit) => {
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 })
    if (path.endsWith('/session-preferences') && init?.method === 'PUT') {
      const { preferences } = JSON.parse(String(init.body)) as {
        preferences: Partial<PlayerSessionPreferencesConfig>
      }
      server.puts.push(preferences)
      server.stored = { ...server.stored!, ...preferences }
      return json({ preferences: server.stored })
    }
    if (path.endsWith('/session-preferences')) return json({ preferences: server.stored })
    if (path.endsWith('/offers')) return json(offersOf(server.stored!))
    return new Response('{}', { status: 404 })
  },
}))

const phase = {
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
} as CurriculumPhase

const sessionMode: SessionMode = {
  type: 'progression',
  nextSkill: { skillId: 's', displayName: 'S', pKnown: 0.8, hasMathSentence: true },
  tutorialRequired: false,
  phase,
  skipCount: 0,
  focusDescription: 'Test focus',
  canSkipTutorial: true,
}

function Dialog({ client, onClose }: { client: QueryClient; onClose: () => void }) {
  return (
    <QueryClientProvider client={client}>
      <StartPracticeModal
        studentId="kid"
        studentName="Kid"
        focusDescription="Test focus"
        sessionMode={sessionMode}
        onClose={onClose}
        open
        initialExpanded
      />
    </QueryClientProvider>
  )
}

const tileKeys = () =>
  [...document.querySelectorAll('[data-element="part-tile"]')].map(
    (t) => (t as HTMLElement).dataset.part
  )

async function open(client: QueryClient) {
  let closed = false
  const view = render(<Dialog client={client} onClose={() => (closed = true)} />)
  await waitFor(() => expect(tileKeys().length).toBeGreaterThan(0))
  return { ...view, closed: () => closed }
}

async function closeAndSettle(client: QueryClient, unmount: () => void) {
  fireEvent.click(screen.getByRole('button', { name: /close/i }))
  unmount()
  await waitFor(() => expect(client.isMutating()).toBe(0))
}

beforeEach(() => {
  generate.mockClear()
  server.puts = []
  server.stored = {
    ...DEFAULT_SESSION_PREFERENCES,
    durationMinutes: 20,
    plan: THREE_PART_OFFERS.plan,
    gameBreakEnabledGames: ['game1', 'game2'],
  }
})

describe('reopening the dialog (review A)', () => {
  it('× Linear, close, reopen: Linear is gone, and Start does not send it', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const first = await open(client)
    expect(tileKeys()).toContain('arithmetic:linear')
    const linear = document.querySelector(
      '[data-element="part-tile"][data-part="arithmetic:linear"]'
    )!
    fireEvent.click(linear.querySelector('[data-action="remove-part"]')!)
    expect(tileKeys()).not.toContain('arithmetic:linear')
    await closeAndSettle(client, first.unmount)
    expect(server.puts.at(-1)?.plan?.parts.map(planKey)).not.toContain('arithmetic:linear')

    await open(client)
    expect(tileKeys()).toEqual(['arithmetic:abacus', 'arithmetic:visualization'])
    await act(async () => {
      fireEvent.click(document.querySelector('[data-action="start-practice"]')!)
    })
    await waitFor(() => expect(generate).toHaveBeenCalled())
    const sent = JSON.stringify(generate.mock.calls)
    expect(sent).not.toContain('"presentation":"linear"')
  })

  it('a later visit that changes only the length leaves the stored plan alone', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const first = await open(client)
    const linear = document.querySelector(
      '[data-element="part-tile"][data-part="arithmetic:linear"]'
    )!
    fireEvent.click(linear.querySelector('[data-action="remove-part"]')!)
    await closeAndSettle(client, first.unmount)

    const second = await open(client)
    fireEvent.click(document.querySelector('[data-option="duration-5"]')!)
    await closeAndSettle(client, second.unmount)

    expect(server.puts).toHaveLength(2)
    expect(server.puts[1].durationMinutes).toBe(5)
    expect(server.puts[1]).not.toHaveProperty('plan')
    expect(server.puts[1]).not.toHaveProperty('offersPutAway')
    expect(server.stored?.plan?.parts.map(planKey)).toEqual([
      'arithmetic:abacus',
      'arithmetic:visualization',
    ])
  })
})
