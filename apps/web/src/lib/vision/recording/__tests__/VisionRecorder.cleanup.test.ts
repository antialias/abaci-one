// @vitest-environment node

/**
 * Expired vision recordings are removed from disk and the database, against
 * an in-memory SQLite and a temp uploads folder.
 */
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { sql } from 'drizzle-orm'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '@/db'
import { visionProblemVideos } from '@/db/schema/vision-problem-videos'
import { VisionRecorder } from '../VisionRecorder'

vi.mock('@/db', async () => {
  const schema = await vi.importActual<typeof import('@/db/schema')>('@/db/schema')
  const { createClient } = await import('@libsql/client')
  const { drizzle } = await import('drizzle-orm/libsql')
  return { db: drizzle(createClient({ url: ':memory:' }), { schema }), schema }
})

const DAY_S = 24 * 60 * 60
const NOW_S = 1_769_018_596 // a stored expires_at value, in seconds
const NOW = new Date(NOW_S * 1000)

let uploadDir: string
let recorder: VisionRecorder

/** Insert a row the way production stores it: expires_at in unix seconds */
async function row(
  id: string,
  opts: { player?: string; session?: string; problem?: number; status?: string; expiresS: number }
) {
  const problem = opts.problem ?? 1
  const filename = `problem_${String(problem).padStart(3, '0')}_e0_a1.mp4`
  await db.run(sql`INSERT INTO vision_problem_videos
    (id, session_id, player_id, problem_number, part_index, epoch_number, attempt_number,
     filename, started_at, status, expires_at, created_at)
    VALUES (${id}, ${opts.session ?? 'session-1'}, ${opts.player ?? 'player-1'}, ${problem}, 0, 0, 1,
     ${filename}, ${opts.expiresS - 7 * DAY_S}, ${opts.status ?? 'ready'}, ${opts.expiresS},
     ${opts.expiresS - 7 * DAY_S})`)
  return filename.replace('.mp4', '')
}

function files(player: string, session: string, base: string, frames = false) {
  const dir = join(uploadDir, player, session)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, `${base}.mp4`), 'video')
  writeFileSync(join(dir, `${base}.meta.json`), '{}')
  if (frames) {
    mkdirSync(join(dir, `${base}.frames`))
    writeFileSync(join(dir, `${base}.frames`, 'frame_00001.jpg'), 'jpg')
  }
  return dir
}

const ids = async () =>
  (await db.select({ id: visionProblemVideos.id }).from(visionProblemVideos))
    .map((r) => r.id)
    .sort()

beforeAll(async () => {
  await db.run(
    sql.raw(`CREATE TABLE vision_problem_videos (
      id text PRIMARY KEY NOT NULL, session_id text NOT NULL, player_id text NOT NULL,
      problem_number integer NOT NULL, part_index integer NOT NULL,
      epoch_number integer DEFAULT 0 NOT NULL, attempt_number integer DEFAULT 1 NOT NULL,
      is_retry integer DEFAULT 0 NOT NULL, is_manual_redo integer DEFAULT 0 NOT NULL,
      filename text NOT NULL, file_size integer, duration_ms integer, frame_count integer,
      avg_fps real, started_at integer NOT NULL, ended_at integer, is_correct integer,
      status text DEFAULT 'recording' NOT NULL, processing_error text,
      expires_at integer NOT NULL, created_at integer NOT NULL)`)
  )
})

beforeEach(async () => {
  await db.run(sql.raw('DELETE FROM vision_problem_videos'))
  uploadDir = mkdtempSync(join(tmpdir(), 'vision-recordings-'))
  VisionRecorder.resetInstance()
  recorder = VisionRecorder.getInstance({ uploadDir })
  vi.spyOn(console, 'log').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
  rmSync(uploadDir, { recursive: true, force: true })
  VisionRecorder.resetInstance()
})

describe('VisionRecorder.cleanupExpiredRecordings', () => {
  it('compares against expires_at stored in seconds', async () => {
    await row('expired', { session: 's-old', expiresS: NOW_S - 1 })
    await row('fresh', { session: 's-new', expiresS: NOW_S + DAY_S })

    expect(await recorder.cleanupExpiredRecordings(NOW)).toBe(1)
    expect(await ids()).toEqual(['fresh'])
  })

  it('stores what it compares against: a Date insert lands as seconds', async () => {
    await db.insert(visionProblemVideos).values({
      id: 'via-drizzle',
      sessionId: 's',
      playerId: 'p',
      problemNumber: 1,
      partIndex: 0,
      filename: 'problem_001_e0_a1.mp4',
      startedAt: NOW,
      expiresAt: NOW,
    })
    const stored = await db.run(sql.raw('SELECT expires_at FROM vision_problem_videos'))
    expect(Number(stored.rows[0].expires_at)).toBe(NOW_S)
    expect(await recorder.cleanupExpiredRecordings(new Date((NOW_S + 1) * 1000))).toBe(1)
  })

  it('removes the video, metadata and frames, then empty session and player folders', async () => {
    const a = await row('ready-1', { problem: 1, expiresS: NOW_S - DAY_S })
    const b = await row('stuck-recording', {
      problem: 2,
      status: 'recording',
      expiresS: NOW_S - DAY_S,
    })
    files('player-1', 'session-1', a)
    const sessionDir = files('player-1', 'session-1', b, true)

    expect(await recorder.cleanupExpiredRecordings(NOW)).toBe(2)
    expect(await ids()).toEqual([])
    expect(existsSync(sessionDir)).toBe(false)
    expect(existsSync(join(uploadDir, 'player-1'))).toBe(false)
  })

  it('leaves unexpired recordings, and folders still holding other files', async () => {
    const old = await row('old', { session: 'session-1', problem: 1, expiresS: NOW_S - 1 })
    const keep = await row('keep', { session: 'session-2', problem: 1, expiresS: NOW_S + 1 })
    const oldDir = files('player-1', 'session-1', old)
    writeFileSync(join(oldDir, 'not-ours.txt'), 'x')
    const keepDir = files('player-1', 'session-2', keep)

    expect(await recorder.cleanupExpiredRecordings(NOW)).toBe(1)
    expect(await ids()).toEqual(['keep'])
    expect(existsSync(join(oldDir, `${old}.mp4`))).toBe(false)
    expect(existsSync(join(oldDir, 'not-ours.txt'))).toBe(true)
    expect(existsSync(join(keepDir, `${keep}.mp4`))).toBe(true)
  })

  it('deletes thousands of file-less rows in bulk', async () => {
    for (let i = 0; i < 1200; i++) {
      await row(`nv-${i}`, {
        session: `s-${i % 300}`,
        problem: i,
        status: 'no_video',
        expiresS: NOW_S - DAY_S,
      })
    }
    const deletes = vi.spyOn(db, 'delete')

    expect(await recorder.cleanupExpiredRecordings(NOW)).toBe(1200)
    expect(await ids()).toEqual([])
    expect(deletes).toHaveBeenCalledTimes(3) // batches of 500
  })

  it('two replicas running it at once is harmless', async () => {
    const base = await row('r1', { problem: 1, expiresS: NOW_S - 1 })
    await row('r2', { problem: 2, status: 'no_video', expiresS: NOW_S - 1 })
    files('player-1', 'session-1', base, true)
    const other = VisionRecorder.getInstance({ uploadDir })
    VisionRecorder.resetInstance()
    const second = VisionRecorder.getInstance({ uploadDir })
    expect(second).not.toBe(other)

    const [x, y] = await Promise.all([
      other.cleanupExpiredRecordings(NOW),
      second.cleanupExpiredRecordings(NOW),
    ])
    expect(x + y).toBe(2)
    expect(await ids()).toEqual([])
    expect(existsSync(join(uploadDir, 'player-1'))).toBe(false)
  })

  it('skips a session this process is still recording', async () => {
    await row('live', { session: 'live-session', expiresS: NOW_S - 1 })
    recorder.startSession('live-session', 'player-1')

    expect(await recorder.cleanupExpiredRecordings(NOW)).toBe(0)
    expect(await ids()).toEqual(['live'])
  })
})

describe('VisionRecorder.cleanupExpiredRecordingsInBackground', () => {
  it('runs once, then not again within the hour; errors are logged, not thrown', async () => {
    const run = vi
      .spyOn(recorder, 'cleanupExpiredRecordings')
      .mockRejectedValue(new Error('db down'))
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})

    recorder.cleanupExpiredRecordingsInBackground()
    recorder.cleanupExpiredRecordingsInBackground()
    await vi.waitFor(() => expect(logged).toHaveBeenCalled())
    recorder.cleanupExpiredRecordingsInBackground()

    expect(run).toHaveBeenCalledTimes(1)
  })
})
