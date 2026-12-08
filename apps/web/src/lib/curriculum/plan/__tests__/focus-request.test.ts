/**
 * @vitest-environment node
 *
 * "Make it the focus" (practice-kinds A57), the half nobody sees yet: the
 * stored request, its route, the planner's lean, the record on the plan and
 * the once-only clear, on a made-up kid seeded with several weak moves
 * (`TEST_PROFILES`' Multi-Weak Remediation; no real data), through the real
 * planner on `EphemeralDatabase`.
 */

import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import * as schema from '@/db/schema'
import type { PracticePlan } from '@/db/schema/player-session-preferences'
import type { ProblemSlot, SessionPlan } from '@/db/schema/session-plans'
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
vi.mock('@/lib/feature-flags', () => ({
  getFlag: async (key: string) =>
    key === 'practice_kinds.read_abacus' ? { enabled: true, config: null } : null,
  getFlagEnabled: async (key: string) => key === 'practice_kinds.read_abacus',
  getFlagConfig: async <T>(_key: string, defaultValue: T) => defaultValue,
}))
const auth = { userId: 'focus-user', allowed: true }
vi.mock('@/lib/auth/withAuth', () => ({ withAuth: (handler: unknown) => handler }))
vi.mock('@/lib/viewer', () => ({ getUserId: async () => auth.userId }))
vi.mock('@/lib/classroom', () => ({ canPerformAction: async () => auth.allowed }))

const { focusTracePartOf, generateSessionPlan, startSessionPlan } = await import(
  '@/lib/curriculum/session-planner'
)
const { traceOf } = await import('../trace')
const { loadNextSessionFocus, setNextSessionFocus, clearNextSessionFocus } = await import(
  '../preferences'
)
const focusRoute = await import('@/app/api/curriculum/[playerId]/next-session-focus/route')
const prefsRoute = await import('@/app/api/curriculum/[playerId]/session-preferences/route')

const FROZEN_NOW = new Date('2026-06-01T12:00:00.000Z')
/** Weak by BKT in the seeded kid and open in Abacus (checked below) */
const MOVE = 'fiveComplements.3=5-2'
/** A known move the kid does not practise: open in no part */
const CLOSED_MOVE = 'tenComplements.9=10-1'

const ABACUS_ONLY: PracticePlan = {
  parts: [{ kind: 'arithmetic', presentation: 'abacus', share: 1, gameAfter: true }],
}

async function call(
  handler: unknown,
  playerId: string,
  init?: { method: string; body?: unknown; query?: string }
): Promise<{ status: number; json: Record<string, unknown> }> {
  const req = new Request(`http://test/api/curriculum/${playerId}/x${init?.query ?? ''}`, {
    method: init?.method ?? 'GET',
    headers: { 'Content-Type': 'application/json' },
    ...(init?.body !== undefined && { body: JSON.stringify(init.body) }),
  })
  const res = await (handler as (r: Request, c: unknown) => Promise<Response>)(req, {
    params: Promise.resolve({ playerId }),
  })
  return { status: res.status, json: (await res.json()) as Record<string, unknown> }
}

/** One plan with `Math.random` pinned to `seed`; the caller deletes it unless `keep` */
async function planWith(
  playerId: string,
  seed: number,
  extra: Record<string, unknown> = {}
): Promise<SessionPlan> {
  const originalRandom = Math.random
  Math.random = new SeededRandom(seed).createMathRandomMock()
  try {
    return await generateSessionPlan({
      playerId,
      durationMinutes: 10,
      problemGenerationMode: 'adaptive-bkt',
      ...extra,
    } as Parameters<typeof generateSessionPlan>[0])
  } finally {
    Math.random = originalRandom
  }
}

async function dropPlan(id: string) {
  await getCurrentEphemeralDb().delete(schema.sessionPlans).where(eq(schema.sessionPlans.id, id))
}

/** Plan, read, drop */
async function planned(playerId: string, seed: number, extra: Record<string, unknown> = {}) {
  const plan = await planWith(playerId, seed, extra)
  await dropPlan(plan.id)
  return plan
}

const slotsOf = (plan: SessionPlan, type: string): ProblemSlot[] =>
  plan.parts.filter((p) => p.type === type).flatMap((p) => p.slots)

const targetsOf = (slot: ProblemSlot): string[] =>
  Object.entries(slot.constraints.targetSkills ?? {}).flatMap(([cat, keys]) =>
    Object.entries(keys as Record<string, boolean>)
      .filter(([, on]) => on)
      .map(([k]) => `${cat}.${k}`)
  )

const usesMove = (slot: ProblemSlot, move = MOVE) =>
  (slot.problem?.skillsRequired ?? []).includes(move)

describe('Make it the focus (A57)', () => {
  let eph: EphemeralDbResult
  let kid: string
  let otherKid: string
  /** A broad-set made-up kid: the Advanced rung's slow twin, every L1 move and four tens */
  let broadKid: string

  beforeAll(async () => {
    vi.setSystemTime(FROZEN_NOW)
    eph = createEphemeralDatabase()
    setCurrentEphemeralDb(eph.db)
    await eph.db
      .insert(schema.users)
      .values({ id: 'focus-user', guestId: 'guest-focus', createdAt: FROZEN_NOW })
    const profile = TEST_PROFILES.find((p) => p.name.includes('Multi-Weak'))!
    const originalRandom = Math.random
    try {
      Math.random = new SeededRandom(5701).createMathRandomMock()
      kid = (await seedStudent(profile, 'focus-user')).playerId
      Math.random = new SeededRandom(5702).createMathRandomMock()
      // Seeding replaces a kid of the same name
      otherKid = (await seedStudent({ ...profile, name: 'Made-up second kid' }, 'focus-user'))
        .playerId
      Math.random = new SeededRandom(5703).createMathRandomMock()
      const broad = TEST_PROFILES.find((p) => p.name === 'Advanced (slow & inaccurate)')!
      broadKid = (await seedStudent(broad, 'focus-user')).playerId
    } finally {
      Math.random = originalRandom
    }
  }, 300_000)

  afterAll(() => {
    vi.useRealTimers()
    setCurrentEphemeralDb(null)
    eph.cleanup()
  })

  beforeEach(async () => {
    auth.allowed = true
    vi.spyOn(console, 'log').mockImplementation(() => {})
    await clearNextSessionFocus(kid)
    await clearNextSessionFocus(otherKid)
    await clearNextSessionFocus(broadKid)
  })

  describe('the planner', () => {
    it('a leaning part aims its focus and reinforce slots at the move alone; review and challenge are unchanged', async () => {
      const before = await planned(kid, 11, { plan: ABACUS_ONLY })
      const focus = await setNextSessionFocus(kid, MOVE, 'focus-user')
      const after = await planned(kid, 11, { plan: ABACUS_ONLY })

      // Without the request the kid's several weak moves are the targets
      const aimedBefore = slotsOf(before, 'abacus').filter(
        (s) => s.purpose === 'focus' || s.purpose === 'reinforce'
      )
      expect(aimedBefore.length).toBeGreaterThan(0)
      expect(aimedBefore.every((s) => targetsOf(s).length > 1)).toBe(true)

      const slots = slotsOf(after, 'abacus')
      const aimed = slots.filter((s) => s.purpose === 'focus' || s.purpose === 'reinforce')
      expect(aimed.length).toBe(aimedBefore.length)
      for (const slot of aimed) expect(targetsOf(slot)).toEqual([MOVE])
      // The cap does not count the move on the leaning slots, and only there
      for (const slot of aimed) expect(slot.constraints.askedForMove).toBe(MOVE)
      for (const slot of slots.filter((s) => !aimed.includes(s))) {
        expect(slot.constraints.askedForMove).toBeUndefined()
      }
      for (const slot of slotsOf(before, 'abacus')) {
        expect(slot.constraints.askedForMove).toBeUndefined()
      }

      const others = (p: SessionPlan) =>
        slotsOf(p, 'abacus')
          .filter((s) => s.purpose === 'review' || s.purpose === 'challenge')
          .map((s) => ({ purpose: s.purpose, constraints: s.constraints }))
      expect(others(after)).toEqual(others(before))
      expect(others(after).length).toBeGreaterThan(0)

      // The record, counted from the slots
      const record = traceOf(after.summary)?.focusRequest
      expect(record).toMatchObject({
        id: focus.id,
        skillId: MOVE,
        requestedBy: 'focus-user',
        requestedAt: FROZEN_NOW.toISOString(),
      })
      expect(record?.parts).toEqual([
        {
          part: 'arithmetic:abacus',
          type: 'abacus',
          sessionParts: [1],
          leaned: true,
          targetedSlots: aimed.length,
          slotsUsingMove: slots.filter((s) => usesMove(s)).length,
          slots: slots.length,
        },
      ])
      expect(slots.filter((s) => usesMove(s)).length).toBeGreaterThan(0)
    })

    it('a part whose skills lack the move does not lean, keeps its weak skills and says why; a kind without a lean says so', async () => {
      const plan: PracticePlan = {
        parts: [
          { kind: 'arithmetic', presentation: 'abacus', share: 2, gameAfter: true },
          { kind: 'read_abacus', presentation: 'static', share: 1, gameAfter: true },
        ],
      }
      const before = await planned(kid, 12, { plan })
      await setNextSessionFocus(kid, CLOSED_MOVE, 'focus-user')
      const after = await planned(kid, 12, { plan })

      const aimed = (p: SessionPlan) =>
        slotsOf(p, 'abacus')
          .filter((s) => s.purpose === 'focus' || s.purpose === 'reinforce')
          .map(targetsOf)
      expect(aimed(after)).toEqual(aimed(before))

      const record = traceOf(after.summary)?.focusRequest
      const abacus = record?.parts.find((p) => p.type === 'abacus')
      expect(abacus).toMatchObject({ leaned: false, reason: 'not-open', targetedSlots: 0 })
      expect(abacus?.slotsUsingMove).toBe(0)
      for (const slot of slotsOf(after, 'abacus')) {
        expect(slot.constraints.askedForMove).toBeUndefined()
      }
      const read = record?.parts.find((p) => p.part.startsWith('read_abacus:'))
      expect(read, 'the read-the-abacus part runs').toBeDefined()
      expect(read).toMatchObject({ leaned: false, reason: 'kind-cannot-lean', targetedSlots: 0 })
    })

    it('a caller cannot hand the planner a focus: not in the options, not in sessionMode', async () => {
      const base = await planned(kid, 14, { plan: ABACUS_ONLY })
      const injected = await planned(kid, 14, {
        plan: ABACUS_ONLY,
        focusMove: MOVE,
        focusRequest: { id: 'x', skillId: MOVE },
        nextSessionFocus: { id: 'x', skillId: MOVE },
        sessionMode: {
          type: 'maintenance',
          focusDescription: 'x',
          skillCount: 1,
          nextSessionFocus: { id: 'x', skillId: MOVE },
          focusMove: MOVE,
        },
      })
      expect(traceOf(injected.summary)?.focusRequest).toBeUndefined()
      const aimed = (p: SessionPlan) =>
        slotsOf(p, 'abacus')
          .filter((s) => s.purpose === 'focus')
          .map(targetsOf)
      // Maintenance names no weak skills: nothing aimed, as without the options
      expect(aimed(injected).every((t) => t.length === 0)).toBe(true)
      expect(aimed(base).every((t) => t.length > 1)).toBe(true)

      // With a stored request, a client's remediation list does not displace the move
      await setNextSessionFocus(kid, MOVE, 'focus-user')
      const stored = await planned(kid, 14, {
        plan: ABACUS_ONLY,
        sessionMode: {
          type: 'remediation',
          weakSkills: [{ skillId: 'basic.heavenBead', displayName: 'x', pKnown: 0.1 }],
          focusDescription: 'x',
        },
      })
      for (const t of aimed(stored)) expect(t).toEqual([MOVE])
    })
  })

  describe('the record', () => {
    const built = [{ partNumber: 1 }] as unknown as Parameters<typeof focusTracePartOf>[3]

    it('a part leaned only when a slot was aimed at the move; one that could lean with none says no-focus-slots', () => {
      const counts = (targetedSlots: number) => ({ targetedSlots, slotsUsingMove: 1, slots: 4 })
      expect(
        focusTracePartOf('arithmetic:abacus', 'abacus', { leans: true }, built, counts(2))
      ).toMatchObject({ leaned: true, targetedSlots: 2 })
      expect(
        focusTracePartOf('arithmetic:abacus', 'abacus', { leans: true }, built, counts(0))
      ).toMatchObject({ leaned: false, reason: 'no-focus-slots', targetedSlots: 0 })
      expect(
        focusTracePartOf(
          'arithmetic:abacus',
          'abacus',
          { leans: false, reason: 'not-open' },
          built,
          counts(0)
        )
      ).toMatchObject({ leaned: false, reason: 'not-open' })
      // A kind that counts nothing: all zero, and it did not lean
      expect(focusTracePartOf('x:y', 'y', { leans: true }, built, undefined)).toMatchObject({
        leaned: false,
        reason: 'no-focus-slots',
        slots: 0,
      })
    })

    it('a preferences row that will not parse reads as no request and the default plan: generation goes on, logged', async () => {
      await setNextSessionFocus(kid, MOVE, 'focus-user')
      const row = eq(schema.playerSessionPreferences.playerId, kid)
      const [stored] = await getCurrentEphemeralDb()
        .select()
        .from(schema.playerSessionPreferences)
        .where(row)
      await getCurrentEphemeralDb()
        .update(schema.playerSessionPreferences)
        .set({ config: '{"nextSessionFocus": {"id": "f1", ' })
        .where(row)
      const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
      const plan = await planned(kid, 15)
      expect(traceOf(plan.summary)?.focusRequest).toBeUndefined()
      expect(traceOf(plan.summary)?.source).toBe('derived')
      expect(slotsOf(plan, 'abacus').length).toBeGreaterThan(0)
      expect(logged.mock.calls.some(([line]) => String(line).includes('will not parse'))).toBe(true)
      logged.mockRestore()
      // The row as it was, for the tests after
      await getCurrentEphemeralDb()
        .update(schema.playerSessionPreferences)
        .set({ config: stored.config })
        .where(row)
    })
  })

  describe('used once', () => {
    it('an unstarted draft leaves the request; starting the plan made with it clears it', async () => {
      const focus = await setNextSessionFocus(kid, MOVE, 'focus-user')
      const draft = await planWith(kid, 21, { plan: ABACUS_ONLY })
      expect(traceOf(draft.summary)?.focusRequest?.id).toBe(focus.id)
      expect(await loadNextSessionFocus(kid)).toEqual(focus)
      await startSessionPlan(draft.id)
      expect(await loadNextSessionFocus(kid)).toBeNull()
      await dropPlan(draft.id)
    })

    it('a stale id does not clear a newer request; a plan made before any request uses none up', async () => {
      const older = await setNextSessionFocus(kid, MOVE, 'focus-user')
      const plan = await planWith(kid, 22, { plan: ABACUS_ONLY })
      expect(traceOf(plan.summary)?.focusRequest?.id).toBe(older.id)
      const newer = await setNextSessionFocus(kid, 'basic.heavenBead', 'focus-user')
      await startSessionPlan(plan.id)
      expect(await loadNextSessionFocus(kid)).toEqual(newer)
      await dropPlan(plan.id)

      await clearNextSessionFocus(kid)
      const before = await planWith(kid, 23, { plan: ABACUS_ONLY })
      const later = await setNextSessionFocus(kid, MOVE, 'focus-user')
      await startSessionPlan(before.id)
      expect(await loadNextSessionFocus(kid)).toEqual(later)
      await dropPlan(before.id)
    })
  })

  describe('the route', () => {
    it('sets and clears; refuses an unknown skill and a user without the right', async () => {
      const set = await call(focusRoute.PUT, kid, { method: 'PUT', body: { skillId: MOVE } })
      expect(set.status).toBe(200)
      const focus = set.json.focus as Record<string, unknown>
      expect(focus).toMatchObject({ skillId: MOVE, requestedBy: 'focus-user' })
      expect(await loadNextSessionFocus(kid)).toEqual(focus)

      for (const body of [{ skillId: 'fiveComplements.nope' }, { skillId: 7 }, {}]) {
        const bad = await call(focusRoute.PUT, kid, { method: 'PUT', body })
        expect(bad.status).toBe(400)
      }
      expect(await loadNextSessionFocus(kid)).toEqual(focus)

      auth.allowed = false
      expect(
        (await call(focusRoute.PUT, kid, { method: 'PUT', body: { skillId: MOVE } })).status
      ).toBe(403)
      const del = (id: string) =>
        call(focusRoute.DELETE, kid, { method: 'DELETE', query: `?id=${id}` })
      expect((await del(String(focus.id))).status).toBe(403)
      expect(await loadNextSessionFocus(kid)).toEqual(focus)
      auth.allowed = true

      const cleared = await del(String(focus.id))
      expect(cleared).toEqual({ status: 200, json: { cleared: true } })
      expect(await loadNextSessionFocus(kid)).toBeNull()
    })

    it('DELETE takes off only the request it names (A58)', async () => {
      const del = (query: string) => call(focusRoute.DELETE, kid, { method: 'DELETE', query })
      const first = (await call(focusRoute.PUT, kid, { method: 'PUT', body: { skillId: MOVE } }))
        .json.focus as { id: string }
      const second = (await call(focusRoute.PUT, kid, { method: 'PUT', body: { skillId: MOVE } }))
        .json.focus as { id: string }

      // No id: refused, nothing cleared
      expect((await del('')).status).toBe(400)
      // The old one, replaced since: 409, the new one stays
      const stale = await del(`?id=${first.id}`)
      expect(stale.status).toBe(409)
      expect(stale.json.changed).toBe(true)
      expect((await loadNextSessionFocus(kid))?.id).toBe(second.id)
      // The one stored: cleared; again: nothing stored, nothing to clear
      expect(await del(`?id=${second.id}`)).toEqual({ status: 200, json: { cleared: true } })
      expect(await del(`?id=${second.id}`)).toEqual({ status: 200, json: { cleared: false } })
      expect(await loadNextSessionFocus(kid)).toBeNull()
    })

    it('a kid with no preferences row gets whole defaults beside the request', async () => {
      await getCurrentEphemeralDb()
        .delete(schema.playerSessionPreferences)
        .where(eq(schema.playerSessionPreferences.playerId, otherKid))
      await call(focusRoute.PUT, otherKid, { method: 'PUT', body: { skillId: MOVE } })
      const got = await call(prefsRoute.GET, otherKid)
      const prefs = got.json.preferences as Record<string, unknown>
      expect(prefs.durationMinutes).toBe(10)
      expect(prefs.nextSessionFocus).toMatchObject({ skillId: MOVE })
    })

    it('the general preferences PUT can neither set, drop nor bring back a request', async () => {
      const put = (preferences: Record<string, unknown>) =>
        call(prefsRoute.PUT, kid, { method: 'PUT', body: { preferences } })
      const forged = { id: 'forged', skillId: MOVE, requestedBy: 'x', requestedAt: 'x' }

      // Cannot set
      expect((await put({ durationMinutes: 12, nextSessionFocus: forged })).status).toBe(200)
      expect(await loadNextSessionFocus(kid)).toBeNull()

      // Cannot drop, by null or by omission
      const focus = await setNextSessionFocus(kid, MOVE, 'focus-user')
      await put({ durationMinutes: 13, nextSessionFocus: null })
      await put({ durationMinutes: 14 })
      expect(await loadNextSessionFocus(kid)).toEqual(focus)

      // A tab that read the request and saves its config back after it was used
      const read = (await call(prefsRoute.GET, kid)).json.preferences as Record<string, unknown>
      expect(read.nextSessionFocus).toEqual(focus)
      await clearNextSessionFocus(kid, focus.id)
      expect((await put({ ...read, durationMinutes: 15 })).status).toBe(200)
      expect(await loadNextSessionFocus(kid)).toBeNull()
      const after = (await call(prefsRoute.GET, kid)).json.preferences as Record<string, unknown>
      expect(after.durationMinutes).toBe(15)
    })
  })

  // Measured 2026-12-07 (A57): broad kid 4.2% → 72.4% of 3,800 Abacus sums;
  // small-set kid 52.6% → 74.3% of 7,800; leaning slots 0% / 68.6% → 100%
  it('the lean lifts the Abacus part’s share of sums needing the move well above today’s, on both made-up kids (measured 4% → 72% and 53% → 74%, 200 plans each)', async () => {
    /** Over 200 plans (seeds 9000–9199, the stored or default plan, 10 minutes) */
    const measure = async (playerId: string, move: string, withRequest: boolean) => {
      if (withRequest) await setNextSessionFocus(playerId, move, 'focus-user')
      else await clearNextSessionFocus(playerId)
      let using = 0
      let sums = 0
      let aimedUsing = 0
      let aimed = 0
      const targets = new Set<string>()
      for (let i = 0; i < 200; i++) {
        const plan = await planned(playerId, 9000 + i)
        for (const slot of slotsOf(plan, 'abacus')) {
          sums++
          if (usesMove(slot, move)) using++
          if (slot.purpose === 'focus' || slot.purpose === 'reinforce') {
            aimed++
            if (usesMove(slot, move)) aimedUsing++
            for (const t of targetsOf(slot)) targets.add(t)
          }
        }
      }
      return { share: using / sums, sums, aimedShare: aimedUsing / aimed, targets: [...targets] }
    }
    const pct = (x: number) => `${(x * 100).toFixed(1)}%`
    const results = []
    for (const [name, playerId, move] of [
      ['broad kid', broadKid, 'tenComplements.6=10-4'],
      ['small-set kid', kid, MOVE],
    ] as const) {
      const without = await measure(playerId, move, false)
      const withIt = await measure(playerId, move, true)
      // The measurement for the written record (A57)
      process.stdout.write(
        `[A57 lean] ${name}, ${move}: Abacus sums needing it without ${pct(without.share)} of ${without.sums}, with ${pct(withIt.share)} of ${withIt.sums}; focus+reinforce slots: without ${pct(without.aimedShare)} (aimed at ${without.targets.join(' ')}), with ${pct(withIt.aimedShare)}\n`
      )
      expect(without.targets, 'the move is weak by BKT: today it is among the targets').toContain(
        move
      )
      results.push({ name, move, without, withIt })
    }
    for (const { name, move, without, withIt } of results) {
      const said = `${name}, ${move}: without ${pct(without.share)}, with ${pct(withIt.share)}; leaning slots with ${pct(withIt.aimedShare)}`
      expect(withIt.share - without.share, said).toBeGreaterThan(0.15)
      expect(withIt.share, said).toBeGreaterThan(0.6)
      expect(withIt.aimedShare, said).toBeGreaterThan(0.95)
    }
  }, 600_000)
})
