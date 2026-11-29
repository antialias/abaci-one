/**
 * GET /api/curriculum/[playerId]/offers (practice-kinds A28.5)
 *
 * The kid's practice plan (derived when none is stored), every registered
 * part with the kid's standing on it, and at most one offer: what the start
 * screen draws. A thin caller of `lib/curriculum/plan/offers.ts`, which MCP's
 * `get_practice_plan` shares.
 */

import { NextResponse } from 'next/server'
import { withAuth } from '@/lib/auth/withAuth'
import { canPerformAction } from '@/lib/classroom'
import { getOffers } from '@/lib/curriculum/plan/offers'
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

    return NextResponse.json(await getOffers(playerId))
  } catch (error) {
    console.error('Error fetching practice offers:', error)
    return NextResponse.json({ error: 'Failed to fetch practice offers' }, { status: 500 })
  }
})
