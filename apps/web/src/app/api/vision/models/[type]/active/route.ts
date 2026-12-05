/**
 * GET /api/vision/models/[type]/active
 *
 * The id of the model served for this type: { id, activatedAt }, or 404 when
 * none is, or 503 when the store could not be read (devices ask again later). Public (guest via `/api/vision/*` in the route policy): every
 * practising device asks, as it once fetched public/models/. Never cached:
 * activating a model must reach the next page load.
 */

import { NextResponse } from 'next/server'
import { withAuth } from '@/lib/auth/withAuth'
import { isVisionModelType } from '@/lib/vision/activeModel'
import { readActiveModel } from '@/lib/vision/modelStore'

export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'no-store' }

export const GET = withAuth(async (_request, { params }) => {
  const { type } = (await params) as { type: string }
  let active: Awaited<ReturnType<typeof readActiveModel>>
  try {
    active = isVisionModelType(type) ? await readActiveModel(type) : null
  } catch (error) {
    console.error('[vision/models/active] Could not read the active model:', error)
    return NextResponse.json(
      { error: 'Could not read the active model' },
      { status: 503, headers: NO_STORE }
    )
  }
  if (!active) {
    return NextResponse.json({ error: 'No active model' }, { status: 404, headers: NO_STORE })
  }
  return NextResponse.json(
    { id: active.id, activatedAt: active.activatedAt },
    { headers: NO_STORE }
  )
})
