/**
 * The kid's report (practice-kinds A58).
 *
 * GET /api/curriculum/[playerId]/report?tz=<IANA zone>
 *   → { report, focusRequest, lastLean, timeZone, canStart }
 *
 * The report as of now: the reading (`kid-report/reading.ts`) over the kid's
 * finished sessions, the stored "Make it the focus" request (A57) and what
 * the latest finished session that carried one held (`readLean`). Numbers
 * only; the browser writes the words with `words.ts`, days in `timeZone`:
 * the browser's zone when it names a real one, else UTC.
 *
 * Right: `view`, as the dashboard's other reads of the kid. `canStart` says
 * whether this viewer may press "Make it the focus" (the `start-session`
 * right of the focus route).
 */

import { NextResponse } from 'next/server'
import { withAuth } from '@/lib/auth/withAuth'
import { canPerformAction } from '@/lib/classroom'
import { loadKidReportData, timeZoneOf } from '@/lib/curriculum/kid-report/load'
import { getUserId } from '@/lib/viewer'

export const GET = withAuth(async (request, { params }) => {
  try {
    const { playerId } = ((await params) ?? {}) as { playerId?: string }
    if (!playerId) {
      return NextResponse.json({ error: 'Player ID required' }, { status: 400 })
    }
    const userId = await getUserId()
    if (!(await canPerformAction(userId, playerId, 'view'))) {
      return NextResponse.json({ error: 'Not authorized' }, { status: 403 })
    }
    const timeZone = timeZoneOf(new URL(request.url).searchParams.get('tz'))
    const [data, canStart] = await Promise.all([
      loadKidReportData(playerId, Math.floor(Date.now() / 1000)),
      canPerformAction(userId, playerId, 'start-session'),
    ])
    return NextResponse.json({ ...data, timeZone, canStart })
  } catch (error) {
    console.error("Error reading the kid's report:", error)
    return NextResponse.json({ error: "Failed to read the kid's report" }, { status: 500 })
  }
})
