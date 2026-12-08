/**
 * The start screen's "Make it the focus" line (practice-kinds A58): with a
 * stored request it shows "This session leans on <move>" and Take it off;
 * Take it off sends the DELETE and the next Start builds a fresh draft
 * rather than reusing the one made with the request; the screen reads the
 * preferences fresh on every open, whatever the cache holds. A fake server
 * as in the reopen test; made-up kid.
 */

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_SESSION_PREFERENCES,
  type PlayerSessionPreferencesConfig,
} from '@/db/schema/player-session-preferences'
import type { CurriculumPhase } from '@/lib/curriculum/definitions'
import type { OffersResponse } from '@/lib/curriculum/plan/offers'
import { planKey } from '@/lib/curriculum/plan/practice-plan'
import type { SessionMode } from '@/lib/curriculum/session-mode'
import type { SessionPlan } from '@/db/schema/session-plans'
import { canonicalize } from '@/lib/curriculum/plan/practice-plan'
import { sessionPreferencesKeys } from '@/lib/queryKeys'
import { StartPracticeModal } from '../StartPracticeModal'
import { THREE_PART_OFFERS } from '../start-screen/pictureFixtures'

const generate = vi.fn(async () => ({ id: 'plan-1' }))
const approve = vi.fn(async () => ({}))
const start = vi.fn(async () => ({}))
const abandon = vi.fn(async () => ({}))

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
  useApproveSessionPlan: () => ({ mutateAsync: approve, isPending: false, reset: vi.fn() }),
  useStartSessionPlan: () => ({ mutateAsync: start, isPending: false, reset: vi.fn() }),
  useAbandonSession: () => ({ mutateAsync: abandon, isPending: false, reset: vi.fn() }),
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
  deletes: 0,
  preferenceReads: 0,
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
    if (path.endsWith('/next-session-focus') && init?.method === 'DELETE') {
      server.deletes++
      const { nextSessionFocus: _taken, ...rest } = server.stored!
      server.stored = rest as PlayerSessionPreferencesConfig
      return json({ cleared: true })
    }
    if (path.endsWith('/report')) return new Response('{}', { status: 404 })
    if (path.endsWith('/session-preferences')) {
      server.preferenceReads++
      return json({ preferences: server.stored })
    }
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

const REQUEST = {
  id: 'req-1',
  skillId: 'tenComplements.6=10-4',
  requestedBy: 'made-up-grown-up',
  requestedAt: new Date().toISOString(),
}

/** A draft nobody has started, made from the plan on screen at 20 minutes with the request */
function draftWithRequest(): SessionPlan {
  return {
    id: 'draft-1',
    status: 'draft',
    targetDurationMinutes: 20,
    summary: {
      composition: {
        version: 1,
        plan: canonicalize(THREE_PART_OFFERS.plan).plan,
        focusRequest: { ...REQUEST, parts: [] },
      },
    },
  } as unknown as SessionPlan
}

function Dialog({ client }: { client: QueryClient }) {
  return (
    <QueryClientProvider client={client}>
      <StartPracticeModal
        studentId="kid"
        studentName="Kid"
        focusDescription="Test focus"
        sessionMode={sessionMode}
        existingPlan={draftWithRequest()}
        onClose={() => {}}
        open
      />
    </QueryClientProvider>
  )
}

const line = () => document.querySelector('[data-component="focus-request-line"]')

async function open(client: QueryClient) {
  const view = render(<Dialog client={client} />)
  await waitFor(() =>
    expect(document.querySelector('[data-action="start-practice"]')).not.toBeNull()
  )
  return view
}

beforeEach(() => {
  for (const f of [generate, approve, start, abandon]) f.mockClear()
  server.puts = []
  server.deletes = 0
  server.preferenceReads = 0
  server.stored = {
    ...DEFAULT_SESSION_PREFERENCES,
    durationMinutes: 20,
    plan: THREE_PART_OFFERS.plan,
    gameBreakEnabledGames: ['game1', 'game2'],
    nextSessionFocus: REQUEST,
  }
})

describe('the start screen with a "Make it the focus" request', () => {
  it('shows the line, naming the move and the day', async () => {
    await open(new QueryClient({ defaultOptions: { queries: { retry: false } } }))
    expect(line()?.textContent).toContain('This session leans on')
    expect(line()?.textContent).toContain("Adding 6 when there's no room")
    expect(line()?.textContent).toContain('Asked for on the report, today.')
  })

  it('kept: Start reuses the draft made with the request', async () => {
    await open(new QueryClient({ defaultOptions: { queries: { retry: false } } }))
    await act(async () => {
      fireEvent.click(document.querySelector('[data-action="start-practice"]')!)
    })
    await waitFor(() => expect(start).toHaveBeenCalled())
    expect(abandon).not.toHaveBeenCalled()
    expect(generate).not.toHaveBeenCalled()
  })

  it('Take it off: DELETE, the line goes, and Start builds a fresh draft', async () => {
    await open(new QueryClient({ defaultOptions: { queries: { retry: false } } }))
    await act(async () => {
      fireEvent.click(line()!.querySelector('[data-action="take-it-off"]')!)
    })
    await waitFor(() => expect(line()).toBeNull())
    expect(server.deletes).toBe(1)
    await act(async () => {
      fireEvent.click(document.querySelector('[data-action="start-practice"]')!)
    })
    await waitFor(() => expect(generate).toHaveBeenCalled())
    expect(abandon).toHaveBeenCalledWith(expect.objectContaining({ planId: 'draft-1' }))
    expect(start).not.toHaveBeenCalled()
  })

  it('reads the preferences fresh on open, whatever the cache holds', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    // A cache read before the request was made, still within its 30 minutes
    const { nextSessionFocus: _n, ...before } = server.stored!
    client.setQueryData(sessionPreferencesKeys.detail('kid'), before)
    await open(client)
    expect(server.preferenceReads).toBe(1)
    expect(line()?.textContent).toContain("Adding 6 when there's no room")
  })

  it('no request: no line', async () => {
    const { nextSessionFocus: _n, ...rest } = server.stored!
    server.stored = rest as PlayerSessionPreferencesConfig
    await open(new QueryClient({ defaultOptions: { queries: { retry: false } } }))
    expect(line()).toBeNull()
  })
})
