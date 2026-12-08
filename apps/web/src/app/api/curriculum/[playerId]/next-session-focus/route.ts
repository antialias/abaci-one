/**
 * "Make it the focus" (practice-kinds A57): a grown-up asks that the kid's
 * next session lean on one move.
 *
 * PUT    /api/curriculum/[playerId]/next-session-focus  { skillId }  → { focus }
 * DELETE /api/curriculum/[playerId]/next-session-focus?id=<id>       → { cleared }
 *
 * The only writer of `nextSessionFocus` on the kid's preferences: the general
 * preferences PUT never sets or drops it. A PUT replaces any stored request
 * with a new one (a fresh id, the server's time, the asking user). A DELETE
 * names the request it takes off (A58): it clears only that one, a
 * compare-and-swap as a session start's clear; another request stored
 * answers 409 and clears nothing; none stored answers `{ cleared: false }`. Same right as the preferences PUT
 * (`start-session`). The skill must be a known one (`SKILL_CATEGORIES`).
 *
 * The session planner reads the stored request itself (`generateSessionPlan`);
 * no caller can hand it one. Starting a session planned for it clears it.
 */

import { NextResponse } from 'next/server'
import { getSkillCategory } from '@/constants/skillCategories'
import { withAuth } from '@/lib/auth/withAuth'
import { canPerformAction } from '@/lib/classroom'
import {
  clearNextSessionFocusIf,
  PreferencesConflictError,
  setNextSessionFocus,
} from '@/lib/curriculum/plan/preferences'
import { getUserId } from '@/lib/viewer'

type Authorized =
  | { ok: true; playerId: string; userId: string }
  | { ok: false; error: NextResponse }

async function authorize(params: Promise<unknown> | undefined): Promise<Authorized> {
  const { playerId } = ((await params) ?? {}) as { playerId?: string }
  if (!playerId) {
    return { ok: false, error: NextResponse.json({ error: 'Player ID required' }, { status: 400 }) }
  }
  const userId = await getUserId()
  if (!(await canPerformAction(userId, playerId, 'start-session'))) {
    return { ok: false, error: NextResponse.json({ error: 'Not authorized' }, { status: 403 }) }
  }
  return { ok: true, playerId, userId }
}

function failed(error: unknown, doing: string) {
  if (error instanceof PreferencesConflictError) {
    return NextResponse.json({ error: error.message }, { status: 409 })
  }
  console.error(`Error ${doing} the next session's focus:`, error)
  return NextResponse.json({ error: `Failed ${doing} the next session's focus` }, { status: 500 })
}

export const PUT = withAuth(async (request, { params }) => {
  try {
    const auth = await authorize(params)
    if (!auth.ok) return auth.error

    let body: unknown
    try {
      body = await request.json()
    } catch {
      return NextResponse.json({ error: 'body must be JSON' }, { status: 400 })
    }
    const skillId = (body as { skillId?: unknown } | null)?.skillId
    if (typeof skillId !== 'string' || getSkillCategory(skillId) === null) {
      return NextResponse.json({ error: 'skillId must be a known skill id' }, { status: 400 })
    }

    const focus = await setNextSessionFocus(auth.playerId, skillId, auth.userId)
    return NextResponse.json({ focus })
  } catch (error) {
    return failed(error, 'setting')
  }
})

export const DELETE = withAuth(async (request, { params }) => {
  try {
    const auth = await authorize(params)
    if (!auth.ok) return auth.error
    const id = new URL(request.url).searchParams.get('id')
    if (!id) return NextResponse.json({ error: 'id of the request is required' }, { status: 400 })
    const outcome = await clearNextSessionFocusIf(auth.playerId, id)
    if (outcome === 'changed') {
      return NextResponse.json(
        { error: 'Another request is stored now', changed: true },
        { status: 409 }
      )
    }
    return NextResponse.json({ cleared: outcome === 'cleared' })
  } catch (error) {
    return failed(error, 'clearing')
  }
})
