/**
 * @vitest-environment node
 *
 * The practice plan on real seeded students (practice-kinds A28.10, K6a-1):
 * the skill ladder's Beginner and Advanced, on `EphemeralDatabase` through
 * the real planner. What `/offers` and MCP's `get_practice_plan` say of them,
 * how a plan becomes a session (half-and-half, the floor, the trace), the
 * stored plan as Start's default, and the preferences PUT's merge.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import * as schema from '@/db/schema'
import type { PracticePlan } from '@/db/schema/player-session-preferences'
import { SeededRandom } from '@/lib/SeededRandom'
import { createTestStudent as seedStudent } from '@/lib/seed/create-student'
import { TEST_PROFILES } from '@/lib/seed/profiles'
import {
  createEphemeralDatabase,
  type EphemeralDbResult,
  getCurrentEphemeralDb,
  setCurrentEphemeralDb,
} from '@/test/journey-simulator/EphemeralDatabase'

vi.mock('server-only', () => ({}))
vi.mock('@/db', () => ({
  get db() {
    return getCurrentEphemeralDb()
  },
  schema,
}))
const flagState = { linearReadiness: false }
vi.mock('@/lib/feature-flags', () => ({
  getFlag: async (key: string) =>
    key === 'linear_readiness.enabled'
      ? { enabled: flagState.linearReadiness, config: null }
      : null,
  getFlagEnabled: async (key: string) =>
    key === 'linear_readiness.enabled' ? flagState.linearReadiness : false,
}))
vi.mock('@/lib/auth/withAuth', () => ({ withAuth: (handler: unknown) => handler }))
vi.mock('@/lib/viewer', () => ({ getUserId: async () => 'plan-user' }))
vi.mock('@/lib/classroom', () => ({ canPerformAction: async () => true }))
vi.mock('@/lib/subscription', () => ({
  getEffectiveTierForStudent: async () => ({ tier: 'family' }),
  getLimitsForTier: () => ({ maxSessionMinutes: 60, maxSessionsPerWeek: Infinity }),
}))

const { generateSessionPlan } = await import('@/lib/curriculum/session-planner')
const { getOffers, getPracticePlanReadout, isPutAway, readoutSessionsOf } = await import(
  '../offers'
)
const { traceOf } = await import('../trace')
const { describeSkippedPart } = await import('../../skipped-parts')
const { loadPreferences, savePreferences } = await import('../preferences')
const prefsRoute = await import('@/app/api/curriculum/[playerId]/session-preferences/route')
const offersRoute = await import('@/app/api/curriculum/[playerId]/offers/route')
const mcp = await import('@/lib/mcp/tools')
const plansRoute = await import('@/app/api/curriculum/[playerId]/sessions/plans/route')

const LADDER = ['Beginner', 'Advanced'] as const

function part(presentation: string, share: number, extra: Record<string, unknown> = {}) {
  return { kind: 'arithmetic', presentation, share, gameAfter: true, ...extra }
}

/** Drop a generated session, so the next one can be planned; the seeded history stays. */
async function deletePlan(sessionId: string) {
  const { eq } = await import('drizzle-orm')
  await getCurrentEphemeralDb()
    .delete(schema.sessionPlans)
    .where(eq(schema.sessionPlans.id, sessionId))
}

async function call(
  handler: unknown,
  playerId: string,
  init?: { method: string; body: unknown }
): Promise<{ status: number; json: Record<string, unknown> }> {
  const req = new Request(`http://test/api/curriculum/${playerId}/x`, {
    method: init?.method ?? 'GET',
    headers: { 'Content-Type': 'application/json' },
    ...(init && { body: JSON.stringify(init.body) }),
  })
  const res = await (handler as (r: Request, c: unknown) => Promise<Response>)(req, {
    params: Promise.resolve({ playerId }),
  })
  return { status: res.status, json: (await res.json()) as Record<string, unknown> }
}

describe('the practice plan on the skill ladder (K6a-1)', () => {
  let eph: EphemeralDbResult
  const ids = new Map<string, string>()

  beforeAll(async () => {
    eph = createEphemeralDatabase()
    setCurrentEphemeralDb(eph.db)
    await eph.db
      .insert(schema.users)
      .values({ id: 'plan-user', guestId: 'guest-plan', createdAt: new Date() })
    for (const [i, name] of LADDER.entries()) {
      const profile = TEST_PROFILES.find((p) => p.name === name)!
      const originalRandom = Math.random
      Math.random = new SeededRandom(500 + i).createMathRandomMock()
      try {
        const { playerId } = await seedStudent(profile, 'plan-user')
        ids.set(name, playerId)
      } finally {
        Math.random = originalRandom
      }
    }
  }, 300_000)

  afterAll(() => {
    setCurrentEphemeralDb(null)
    eph.cleanup()
  })

  beforeEach(() => {
    flagState.linearReadiness = false
    vi.spyOn(console, 'log').mockImplementation(() => {})
  })

  it('/offers names the three parts and their standings; Beginner has none to offer', async () => {
    flagState.linearReadiness = true
    const playerId = ids.get('Beginner')!
    const { status, json } = await call(offersRoute.GET, playerId)
    expect(status).toBe(200)
    expect(json).toEqual(await getOffers(playerId))
    const offers = json as unknown as Awaited<ReturnType<typeof getOffers>>
    // No stored plan: derived from the defaults' weights (abacus 2, visualization 1)
    expect(offers.plan).toEqual({ parts: [part('abacus', 2), part('visualization', 1)] })
    expect(offers.kinds.map((k) => [k.key, k.name, k.emoji, k.family, k.inPlan])).toEqual([
      ['arithmetic:abacus', 'Abacus', '🧮', 'abacus', true],
      ['arithmetic:visualization', 'Visualize', '🧠', 'head', true],
      ['arithmetic:linear', 'Linear', '📝', 'sentences', false],
    ])
    expect(offers.kinds[2].standing).toEqual({
      state: 'not-yet',
      code: 'not-ready',
      reason: 'opens when Basic Skills are practiced and mastered. 1 of 6 there.',
      progress: { done: 1, of: 6 },
    })
    expect(offers.offer).toBeNull()
  })

  it('Advanced is offered Linear, until it is put away (once: five sessions; twice: for good)', async () => {
    flagState.linearReadiness = true
    const playerId = ids.get('Advanced')!
    expect((await getOffers(playerId)).offer).toEqual({ type: 'ready', key: 'arithmetic:linear' })

    const at = new Date().toISOString()
    await savePreferences(playerId, {
      offersPutAway: { 'arithmetic:linear:ready': { at, times: 1 } },
    })
    expect((await getOffers(playerId)).offer).toBeNull()

    // The pure rule: back after five completed plans since, never once put away twice
    const later = Array.from({ length: 5 }, (_, i) => new Date(Date.parse(at) + (i + 1) * 1000))
    expect(isPutAway({ at, times: 1 }, later.slice(0, 4))).toBe(true)
    expect(isPutAway({ at, times: 1 }, later)).toBe(false)
    expect(isPutAway({ at, times: 2 }, later)).toBe(true)

    await savePreferences(playerId, {
      offersPutAway: { 'arithmetic:linear:ready': { at, times: 2 } },
    })
    expect((await getOffers(playerId)).offer).toBeNull()
    // Clean up for the cases below
    await savePreferences(playerId, { offersPutAway: {} })
    const stored = await loadPreferences(playerId)
    expect(stored?.offersPutAway?.['arithmetic:linear:ready']?.times).toBe(2)
    await getCurrentEphemeralDb()
      .delete(schema.playerSessionPreferences)
      .where((await import('drizzle-orm')).eq(schema.playerSessionPreferences.playerId, playerId))
  })

  it("linear's half-and-half: two parts of half the minutes, no game between them, and the trace", async () => {
    flagState.linearReadiness = true
    const playerId = ids.get('Advanced')!
    const plan: PracticePlan = {
      parts: [part('linear', 1, { settings: { abacus: 'half' } }), part('abacus', 1)],
    }
    const session = await generateSessionPlan({ playerId, durationMinutes: 10, plan })
    await deletePlan(session.id)
    // Canonical order: abacus first, whatever order the body sent
    expect(session.parts.map((p) => [p.type, p.useAbacus, p.gameAfter])).toEqual([
      ['abacus', true, true],
      ['linear', true, false],
      ['linear', false, true],
    ])
    expect(session.parts.map((p) => p.presentation)).toEqual(['abacus', 'linear', 'linear'])
    expect(session.parts[1].slots.length).toBeGreaterThan(0)
    expect(session.parts[2].slots.length).toBeGreaterThan(0)
    const trace = traceOf(session.summary)!
    expect(trace).toMatchObject({
      version: 1,
      source: 'body',
      durationMinutes: 10,
      floorMinutes: 2,
      satOut: [],
    })
    expect(trace.plan.parts.map((p) => p.presentation)).toEqual(['abacus', 'linear'])
    expect(trace.parts.map((p) => [p.key, p.minutes, p.sessionParts])).toEqual([
      ['arithmetic:abacus', 5, [1]],
      ['arithmetic:linear', 5, [2, 3]],
    ])
    expect(trace.standing['arithmetic:linear']).toEqual({ state: 'ready' })
  })

  it('a part under the 2-minute floor sits out, named in the skipped note and the trace', async () => {
    const playerId = ids.get('Advanced')!
    const session = await generateSessionPlan({
      playerId,
      durationMinutes: 5,
      plan: { parts: [part('abacus', 1), part('visualization', 4)] },
    })
    await deletePlan(session.id)
    expect(session.parts.map((p) => p.type)).toEqual(['visualization'])
    expect(session.summary.skippedParts).toEqual([
      {
        type: 'abacus',
        reason: 'too-short',
        key: 'arithmetic:abacus',
        detail: 'too short at 5 min',
      },
    ])
    expect(describeSkippedPart(session.summary.skippedParts![0])).toBe(
      'Abacus skipped — too short at 5 min'
    )
    expect(traceOf(session.summary)!.satOut).toEqual([
      { key: 'arithmetic:abacus', reason: 'too-short', detail: 'too short at 5 min' },
    ])
  })

  it("the structure event keeps too-short out of skippedParts (the previous bundle can't name it) and in satOut", async () => {
    const playerId = ids.get('Advanced')!
    const events: Array<{ type: string; skippedParts?: unknown; satOut?: unknown }> = []
    const session = await generateSessionPlan({
      playerId,
      durationMinutes: 5,
      plan: { parts: [part('abacus', 2), part('visualization', 1)] },
      onProgress: (e) => events.push(e),
    })
    await deletePlan(session.id)
    expect(session.parts.map((p) => p.type)).toEqual(['abacus'])
    const ready = events.find((e) => e.type === 'plan_structure_ready')!
    expect(ready.skippedParts).toEqual([])
    expect(ready.satOut).toEqual([
      {
        type: 'visualization',
        reason: 'too-short',
        key: 'arithmetic:visualization',
        detail: 'too short at 5 min',
      },
    ])
  })

  it('Start with no body plan runs the stored plan; an older tab’s save keeps it', async () => {
    const playerId = ids.get('Beginner')!
    const put = await call(prefsRoute.PUT, playerId, {
      method: 'PUT',
      body: {
        preferences: {
          durationMinutes: 10,
          plan: { parts: [part('visualization', 1)] },
          sessionSongEnabled: false,
        },
      },
    })
    expect(put.status).toBe(200)
    // An older tab saves without a plan: the plan and the song field stay
    await call(prefsRoute.PUT, playerId, {
      method: 'PUT',
      body: {
        preferences: {
          durationMinutes: 15,
          partWeights: { abacus: 2, visualization: 1, linear: 0 },
        },
      },
    })
    const got = await call(prefsRoute.GET, playerId)
    const prefs = got.json.preferences as Record<string, unknown>
    expect(prefs.plan).toEqual({ parts: [part('visualization', 1)] })
    expect(prefs.sessionSongEnabled).toBe(false)
    expect(prefs.durationMinutes).toBe(15)

    const session = await generateSessionPlan({ playerId, durationMinutes: 10 })
    await deletePlan(session.id)
    expect(session.parts.map((p) => p.type)).toEqual(['visualization'])
    expect(traceOf(session.summary)?.source).toBe('stored')

    // An older tab's Start body still wins over the stored plan
    const legacy = await generateSessionPlan({
      playerId,
      durationMinutes: 10,
      enabledParts: { abacus: true, visualization: false, linear: false },
    })
    await deletePlan(legacy.id)
    expect(legacy.parts.map((p) => p.type)).toEqual(['abacus'])
    expect(traceOf(legacy.summary)?.source).toBe('legacy-body')
  })

  it('a save that only echoes the derived plan stores none; put-aways merge by key', async () => {
    const playerId = ids.get('Advanced')!
    const derived = (await getOffers(playerId)).plan
    await savePreferences(playerId, { durationMinutes: 10, plan: derived })
    expect((await loadPreferences(playerId))?.plan).toBeUndefined()
    // ...so the plan keeps following the weights
    await savePreferences(playerId, { partWeights: { abacus: 1, visualization: 0, linear: 0 } })
    expect((await getOffers(playerId)).plan).toEqual({ parts: [part('abacus', 1)] })

    const at = new Date().toISOString()
    await savePreferences(playerId, { offersPutAway: { 'a:x:ready': { at, times: 1 } } })
    await savePreferences(playerId, { offersPutAway: { 'b:y:ready': { at, times: 2 } } })
    expect(Object.keys((await loadPreferences(playerId))?.offersPutAway ?? {}).sort()).toEqual([
      'a:x:ready',
      'b:y:ready',
    ])
    await getCurrentEphemeralDb()
      .delete(schema.playerSessionPreferences)
      .where((await import('drizzle-orm')).eq(schema.playerSessionPreferences.playerId, playerId))
  })

  it("the preferences PUT refuses a plan without a plan's shape; a stored one reads as absent", async () => {
    const playerId = ids.get('Beginner')!
    const { eq } = await import('drizzle-orm')
    const clear = () =>
      getCurrentEphemeralDb()
        .delete(schema.playerSessionPreferences)
        .where(eq(schema.playerSessionPreferences.playerId, playerId))
    const kept = await loadPreferences(playerId)
    await clear()
    const put = (preferences: unknown) =>
      call(prefsRoute.PUT, playerId, { method: 'PUT', body: { preferences } })
    expect((await put({ plan: { parts: [null] } })).status).toBe(400)
    expect((await put({ plan: { parts: [{ kind: 'arithmetic' }] } })).status).toBe(400)
    expect(await loadPreferences(playerId)).toBeNull()

    // A row written before the PUT checked: GET, /offers and MCP start read it as derived
    await getCurrentEphemeralDb()
      .insert(schema.playerSessionPreferences)
      .values({
        playerId,
        config: JSON.stringify({ durationMinutes: 10, plan: { parts: [null] } }),
        updatedAt: Date.now(),
      })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const got = await call(prefsRoute.GET, playerId)
    expect(got.status).toBe(200)
    expect((got.json.preferences as { plan: PracticePlan }).plan).toEqual({
      parts: [part('abacus', 2), part('visualization', 1)],
    })
    const offers = await call(offersRoute.GET, playerId)
    expect(offers.status).toBe(200)
    const started = await mcp.startPracticeSession(playerId, 'plan-user', { durationMinutes: 10 })
    expect(
      ((await mcp.getActiveSession(playerId)) as { trace?: { source: string } }).trace?.source
    ).toBe('derived')
    await deletePlan(started.sessionId)
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
    // A good plan saved over it is stored
    expect((await put({ plan: { parts: [part('abacus', 1)] } })).status).toBe(200)
    expect((await loadPreferences(playerId))?.plan).toEqual({ parts: [part('abacus', 1)] })
    await clear()
    if (kept) await savePreferences(playerId, kept)
  })

  it('MCP: start without enabled_parts runs the stored plan; get_active_session carries the trace', async () => {
    const playerId = ids.get('Beginner')!
    await savePreferences(playerId, { plan: { parts: [part('visualization', 1)] } })
    const started = await mcp.startPracticeSession(playerId, 'plan-user', { durationMinutes: 10 })
    expect(started.summary.parts.map((p) => p.type)).toEqual(['visualization'])
    const active = await mcp.getActiveSession(playerId)
    expect(active.hasActiveSession).toBe(true)
    expect(active).toMatchObject({ trace: { source: 'stored' } })
    await deletePlan(started.sessionId)

    // With enabled_parts: those parts, a part left out on, marked as MCP's
    const withParts = await mcp.startPracticeSession(playerId, 'plan-user', {
      durationMinutes: 10,
      enabledParts: { visualization: false, linear: false },
    })
    expect(withParts.summary.parts.map((p) => p.type)).toEqual(['abacus'])
    expect(
      ((await mcp.getActiveSession(playerId)) as { trace?: { source: string } }).trace?.source
    ).toBe('mcp')
    await deletePlan(withParts.sessionId)
  })

  it('the plans route refuses an empty plan, a malformed one and an older tab asking for no part', async () => {
    const playerId = ids.get('Beginner')!
    const post = (body: unknown) => call(plansRoute.POST, playerId, { method: 'POST', body })
    const empty = await post({ durationMinutes: 10, plan: { parts: [] } })
    expect([empty.status, empty.json.code]).toEqual([400, 'NO_ELIGIBLE_PARTS'])
    const malformed = await post({ durationMinutes: 10, plan: { parts: [{ kind: 'arithmetic' }] } })
    expect(malformed.status).toBe(400)
    const none = await post({
      durationMinutes: 10,
      enabledParts: { abacus: false, visualization: false, linear: false },
    })
    expect([none.status, none.json.error, none.json.code]).toEqual([
      400,
      'At least one part must be enabled',
      'NO_ELIGIBLE_PARTS',
    ])
  })

  it("get_practice_plan's readout carries the last completed sessions' traces", async () => {
    const playerId = ids.get('Advanced')!
    const { eq } = await import('drizzle-orm')
    const before = await getPracticePlanReadout(playerId, 20)
    const session = await generateSessionPlan({
      playerId,
      durationMinutes: 10,
      plan: { parts: [part('abacus', 1)] },
    })
    await getCurrentEphemeralDb()
      .update(schema.sessionPlans)
      .set({ status: 'completed', completedAt: new Date(Date.now() + 60_000) })
      .where(eq(schema.sessionPlans.id, session.id))
    const readout = await getPracticePlanReadout(playerId, 1)
    expect(readout.recent).toHaveLength(1)
    expect(readout.recent[0].sessionId).toBe(session.id)
    expect(readout.recent[0].trace?.parts.map((p) => p.key)).toEqual(['arithmetic:abacus'])
    // Seeded history from before practice plans has no trace
    expect(before.recent.length).toBeGreaterThan(0)
    expect(before.recent.every((r) => r.trace === null)).toBe(true)
    await deletePlan(session.id)
  })

  it("get_practice_plan's sessions: an integer from 1 to 20, 5 for anything not a number", () => {
    expect(readoutSessionsOf(undefined)).toBe(5)
    expect(readoutSessionsOf('lots')).toBe(5)
    expect(readoutSessionsOf(Number.NaN)).toBe(5)
    expect(readoutSessionsOf(Number.POSITIVE_INFINITY)).toBe(5)
    expect(readoutSessionsOf(0)).toBe(1)
    expect(readoutSessionsOf(-3)).toBe(1)
    expect(readoutSessionsOf(7.9)).toBe(7)
    expect(readoutSessionsOf(500)).toBe(20)
  })
})
