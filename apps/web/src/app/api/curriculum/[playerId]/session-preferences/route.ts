/**
 * API route for per-student session preferences
 *
 * GET /api/curriculum/[playerId]/session-preferences
 * PUT /api/curriculum/[playerId]/session-preferences
 *
 * Persists StartPracticeModal settings per student so they survive
 * across modal opens and browser refreshes.
 *
 * GET returns the practice plan filled in (derived from `partWeights` when
 * the row has none; practice-kinds A28.1); with no row it answers
 * `preferences: null`, as before. PUT merges the body onto the stored row
 * (one level deep, `offersPutAway` by key), so an older tab's save never
 * drops the stored plan, and the start dialog's save keeps the song fields.
 */

import { NextResponse } from 'next/server'
import type { PlayerSessionPreferencesConfig } from '@/db/schema/player-session-preferences'
import { withAuth } from '@/lib/auth/withAuth'
import { canPerformAction } from '@/lib/classroom'
import { canonicalize, isPracticePlanBody } from '@/lib/curriculum/plan/practice-plan'
import {
  loadPreferences,
  PreferencesConflictError,
  planOfPreferences,
  savePreferences,
} from '@/lib/curriculum/plan/preferences'
import { getUserId } from '@/lib/viewer'

export const GET = withAuth(async (_request, { params }) => {
  try {
    const { playerId } = (await params) as { playerId: string }

    if (!playerId) {
      return NextResponse.json({ error: 'Player ID required' }, { status: 400 })
    }

    const userId = await getUserId()
    const canView = await canPerformAction(userId, playerId, 'view')
    if (!canView) {
      return NextResponse.json({ error: 'Not authorized' }, { status: 403 })
    }

    const parsed = await loadPreferences(playerId)
    const preferences = parsed
      ? { ...parsed, plan: canonicalize(planOfPreferences(parsed).plan).plan }
      : null

    return NextResponse.json({ preferences })
  } catch (error) {
    console.error('Error fetching session preferences:', error)
    return NextResponse.json({ error: 'Failed to fetch session preferences' }, { status: 500 })
  }
})

export const PUT = withAuth(async (request, { params }) => {
  try {
    const { playerId } = (await params) as { playerId: string }

    if (!playerId) {
      return NextResponse.json({ error: 'Player ID required' }, { status: 400 })
    }

    const userId = await getUserId()
    const canEdit = await canPerformAction(userId, playerId, 'start-session')
    if (!canEdit) {
      return NextResponse.json({ error: 'Not authorized' }, { status: 403 })
    }

    const body = (await request.json()) as { preferences?: Partial<PlayerSessionPreferencesConfig> }
    if (!body.preferences || typeof body.preferences !== 'object') {
      return NextResponse.json({ error: 'preferences is required' }, { status: 400 })
    }
    const { plan } = body.preferences
    if (plan !== undefined && !isPracticePlanBody(plan)) {
      return NextResponse.json({ error: 'plan is not a practice plan' }, { status: 400 })
    }

    const preferences = await savePreferences(playerId, body.preferences)
    return NextResponse.json({ preferences })
  } catch (error) {
    if (error instanceof PreferencesConflictError) {
      return NextResponse.json({ error: error.message }, { status: 409 })
    }
    console.error('Error saving session preferences:', error)
    return NextResponse.json({ error: 'Failed to save session preferences' }, { status: 500 })
  }
})
