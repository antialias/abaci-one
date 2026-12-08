// @vitest-environment node
/**
 * The report route (A58): the `view` right (a viewer reads, a stranger is
 * turned away), the answer's shape (the report as of now, the stored request
 * without who asked, the latest lean, the zone, `canStart`), and a bad zone
 * read as UTC. The kid's sessions are made up; the database is a stand-in
 * that answers each of the loader's queries with the made-up rows (they
 * carry no size, so they make one page).
 */

import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { canPerformAction } from '@/lib/classroom'
import { loadNextSessionFocus } from '@/lib/curriculum/plan/preferences'
import { KIDS, START } from '@/lib/curriculum/kid-report/__tests__/made-up-kids'

const rows = vi.hoisted(() => ({ current: [] as Record<string, unknown>[] }))

vi.mock('@/db', () => {
  const chain = { from: () => chain, where: async () => rows.current }
  return {
    db: { select: () => chain },
    schema: {
      sessionPlans: {
        id: 'id',
        playerId: 'playerId',
        status: 'status',
        createdAt: 'createdAt',
        startedAt: 'startedAt',
        completedAt: 'completedAt',
        parts: 'parts',
        results: 'results',
        summary: 'summary',
      },
    },
  }
})
vi.mock('drizzle-orm', () => ({
  and: () => null,
  eq: () => null,
  inArray: () => null,
  sql: () => null,
}))
vi.mock('@/lib/auth/withAuth', () => ({ withAuth: (handler: unknown) => handler }))
vi.mock('@/lib/viewer', () => ({ getUserId: vi.fn(async () => 'made-up-grown-up') }))
vi.mock('@/lib/classroom', () => ({ canPerformAction: vi.fn(async () => true) }))
vi.mock('@/lib/curriculum/plan/preferences', () => ({
  loadNextSessionFocus: vi.fn(async () => null),
}))

import { GET } from '../route'

const PLAYER = 'made-up-kid'
const MOVE = 'tenComplements.7=10-3'
const can = vi.mocked(canPerformAction)
const stored = vi.mocked(loadNextSessionFocus)

const ctx = () => ({ params: Promise.resolve({ playerId: PLAYER }) }) as any
const get = (tz?: string) =>
  GET(
    new NextRequest(
      `http://localhost/api/curriculum/${PLAYER}/report${tz === undefined ? '' : `?tz=${encodeURIComponent(tz)}`}`
    ),
    ctx()
  )

/** The made-up kid stuck on one move; its last session carried a request that leaned */
function stuckKid() {
  const sessions = KIDS.stuckOnOneMove()
  const last = sessions[sessions.length - 1]
  const summary = {
    composition: {
      version: 1,
      focusRequest: {
        id: 'req-1',
        skillId: MOVE,
        requestedBy: 'made-up-grown-up',
        requestedAt: '2026-01-05T08:00:00.000Z',
        parts: [
          {
            part: 'arithmetic:abacus',
            type: 'abacus',
            sessionParts: [1],
            leaned: true,
            targetedSlots: 1,
            slotsUsingMove: 1,
            slots: 1,
          },
        ],
      },
    },
  }
  return sessions.map((s) => ({
    ...s,
    summary: s === last ? summary : { composition: { version: 1 } },
  }))
}

describe('GET /api/curriculum/[playerId]/report', () => {
  beforeEach(() => {
    can.mockReset()
    can.mockResolvedValue(true)
    stored.mockReset()
    stored.mockResolvedValue(null)
    rows.current = stuckKid()
  })

  it('a stranger is turned away, and nothing is read', async () => {
    can.mockResolvedValue(false)
    const res = await get('UTC')
    expect(res.status).toBe(403)
    expect(can).toHaveBeenCalledWith('made-up-grown-up', PLAYER, 'view')
    expect(stored).not.toHaveBeenCalled()
  })

  it('a viewer reads the report, the request, the last lean; canStart is the start-session right', async () => {
    can.mockImplementation(async (_u, _p, action) => action === 'view')
    stored.mockResolvedValue({
      id: 'req-2',
      skillId: MOVE,
      requestedBy: 'made-up-grown-up',
      requestedAt: '2026-01-06T08:00:00.000Z',
    })
    const res = await get('America/Chicago')
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(Object.keys(body).sort()).toEqual(
      ['canStart', 'focusRequest', 'lastLean', 'report', 'timeZone'].sort()
    )
    expect(body.canStart).toBe(false)
    expect(body.timeZone).toBe('America/Chicago')
    expect(body.report.focus).toMatchObject({ kind: 'move', move: { skillId: MOVE } })
    expect(body.report.asOf).toBeGreaterThan(START)
    // Who asked stays out
    expect(body.focusRequest).toEqual({
      id: 'req-2',
      skillId: MOVE,
      requestedAt: '2026-01-06T08:00:00.000Z',
    })
    expect(body.lastLean).toMatchObject({
      isLastSession: true,
      lean: { id: 'req-1', skillId: MOVE, leaned: true },
    })
    expect(body.lastLean.lean.tries.answered).toBeGreaterThan(0)
  })

  it('a session after the lean: the lean is still the latest one with a request, not the last session', async () => {
    const sessions = stuckKid()
    const later = {
      ...sessions[0],
      id: 'made-up-later',
      completedAt: (sessions.at(-1)?.completedAt ?? 0) + 86400,
    }
    rows.current = [...sessions, later]
    const body = await (await get('UTC')).json()
    expect(body.lastLean.isLastSession).toBe(false)
    expect(body.canStart).toBe(true)
  })

  it('a bad or missing zone is read as UTC', async () => {
    for (const tz of ['Not/AZone', '../../etc', 'x'.repeat(100), '']) {
      expect((await (await get(tz)).json()).timeZone).toBe('UTC')
    }
    expect((await (await get()).json()).timeZone).toBe('UTC')
  })
})
