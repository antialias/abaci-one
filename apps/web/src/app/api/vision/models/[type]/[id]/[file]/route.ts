/**
 * GET /api/vision/models/[type]/[id]/[file]
 *
 * One file of one model, from data/vision-training/models/<type>/<id>/.
 * Public (guest via `/api/vision/*` in the route policy). Only plain-named
 * .json / .bin files directly in the model folder are served; everything else
 * (subfolders such as heldout/, other extensions, traversal, symlinks that
 * leave the folder) is a 404. See resolveModelFile in the model store.
 *
 * A model id's files never change once published, so they cache forever.
 */

import { promises as fs } from 'fs'
import { NextResponse } from 'next/server'
import { withAuth } from '@/lib/auth/withAuth'
import { resolveModelFile } from '@/lib/vision/modelStore'

export const dynamic = 'force-dynamic'

export const GET = withAuth(async (_request, { params }) => {
  const { type, id, file } = (await params) as { type: string; id: string; file: string }
  const filePath = await resolveModelFile(type, id, file)
  if (!filePath) {
    return NextResponse.json(
      { error: 'Not found' },
      { status: 404, headers: { 'Cache-Control': 'no-store' } }
    )
  }
  const body = await fs.readFile(filePath)
  return new NextResponse(new Uint8Array(body), {
    headers: {
      'Content-Type': file.endsWith('.json')
        ? 'application/json; charset=utf-8'
        : 'application/octet-stream',
      'Content-Length': body.byteLength.toString(),
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  })
})
