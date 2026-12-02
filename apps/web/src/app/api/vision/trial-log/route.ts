/**
 * POST /api/vision/trial-log
 *
 * Writes the camera trial log to the server's disk so each try at reading a
 * physical abacus can be looked at afterwards: what the phone found in each
 * frame (markers, their corners and how sure the detector was), the pictures
 * it saw, and what the computer read from each straightened picture.
 *
 * Off unless VISION_TRIAL_LOG_DIR is set (a local server only); then 404.
 * The pictures show a desk and hands, so the folder lives outside the
 * repository and is never served back.
 *
 * Body: { trial, side: 'phone' | 'desk', lines?: object[], frames?: [{ name, jpeg }] }
 * where jpeg is base64 without the data-URL prefix. Writes
 *   <dir>/<trial>/<side>.jsonl        one JSON object per line, appended
 *   <dir>/<trial>/frames/<name>.jpg
 */

import { mkdir, appendFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { NextResponse } from 'next/server'
import { withAuth } from '@/lib/auth/withAuth'
import { parseTrialLogBody } from '@/lib/vision/trialLogBody'

export const dynamic = 'force-dynamic'

export const POST = withAuth(async (request) => {
  const dir = process.env.VISION_TRIAL_LOG_DIR
  if (!dir) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const body = parseTrialLogBody(await request.json().catch(() => null))
  if (!body) return NextResponse.json({ error: 'Bad trial log' }, { status: 400 })

  const trialDir = path.join(dir, body.trial)
  await mkdir(path.join(trialDir, 'frames'), { recursive: true })
  if (body.lines.length > 0) {
    const text = body.lines.map((line) => JSON.stringify(line)).join('\n') + '\n'
    await appendFile(path.join(trialDir, `${body.side}.jsonl`), text)
  }
  for (const frame of body.frames) {
    await writeFile(
      path.join(trialDir, 'frames', `${frame.name}.jpg`),
      Buffer.from(frame.jpeg, 'base64')
    )
  }
  return NextResponse.json({ ok: true })
})
