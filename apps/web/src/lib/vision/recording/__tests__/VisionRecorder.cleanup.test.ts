// @vitest-environment node

/**
 * Expired vision recordings are removed from disk and the database, against
 * an in-memory SQLite and a temp uploads folder.
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  lutimesSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'fs'
import { tmpdir } from 'os'
import * as fsPromises from 'fs/promises'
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

// rm and lstat stay real unless a test changes them for one path
vi.mock('fs/promises', async () => {
  const actual = await vi.importActual<typeof import('fs/promises')>('fs/promises')
  return { ...actual, rm: vi.fn(actual.rm), lstat: vi.fn(actual.lstat) }
})

const DAY_S = 24 * 60 * 60
const NOW_S = 1_769_018_596 // a stored expires_at value, in seconds
const NOW = new Date(NOW_S * 1000)

let uploadDir: string
let recorder: VisionRecorder

/** Insert a row the way production stores it: expires_at in unix seconds */
async function row(
  id: string,
  opts: {
    player?: string
    session?: string
    problem?: number
    status?: string
    filename?: string
    expiresS: number
  }
) {
  const problem = opts.problem ?? 1
  const filename = opts.filename ?? `problem_${String(problem).padStart(3, '0')}_e0_a1.mp4`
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
  // Every test starts with the real rm (restoreAllMocks does not bring it back)
  const actual = await vi.importActual<typeof import('fs/promises')>('fs/promises')
  vi.mocked(fsPromises.rm).mockImplementation(actual.rm)
  vi.mocked(fsPromises.lstat).mockImplementation(actual.lstat)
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

describe('VisionRecorder.cleanupExpiredRecordings: safety', () => {
  it('never touches the disk outside the session folder; such rows leave the db', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    // Where the escapes would land
    const escapeTarget = join(uploadDir, 'x.mp4')
    writeFileSync(escapeTarget, 'not a recording')
    const dotTarget = join(uploadDir, 'problem_001_e0_a1.mp4')
    writeFileSync(dotTarget, 'not a recording')
    mkdirSync(join(uploadDir, 'player-1', 'session-1'), { recursive: true })

    await row('bad-filename', { filename: '../../x.mp4', expiresS: NOW_S - 1 })
    await row('bad-session', { session: '..', expiresS: NOW_S - 1 })

    expect(await recorder.cleanupExpiredRecordings(NOW)).toBe(2)
    expect(await ids()).toEqual([])
    expect(existsSync(escapeTarget)).toBe(true)
    expect(existsSync(dotTarget)).toBe(true)
    expect(warn).toHaveBeenCalledTimes(2) // one line per unsafe row (summary is a log)
  })

  it('deletes nothing when the uploads folder itself is missing', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    await row('r1', { expiresS: NOW_S - 1 })
    VisionRecorder.resetInstance()
    const lost = VisionRecorder.getInstance({ uploadDir: join(uploadDir, 'not-mounted') })

    expect(await lost.cleanupExpiredRecordings(NOW)).toBe(0)
    expect(await ids()).toEqual(['r1'])
    expect(logged).toHaveBeenCalledTimes(1)
  })

  it('keeps a row whose files could not be removed, deletes the rest, logs one line', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const stuck = await row('stuck', { problem: 2, expiresS: NOW_S - 1 })
    const fine = await row('fine', { problem: 3, expiresS: NOW_S - 1 })
    await row('elsewhere', { session: 'session-9', status: 'no_video', expiresS: NOW_S - 1 })
    const dir = files('player-1', 'session-1', stuck)
    files('player-1', 'session-1', fine)
    const rm = vi.mocked(fsPromises.rm)
    const { rm: realRm } = await vi.importActual<typeof import('fs/promises')>('fs/promises')
    rm.mockImplementation(async (p, opts) => {
      if (String(p).endsWith(`${stuck}.mp4`)) throw new Error('EACCES: permission denied')
      return realRm(p, opts)
    })

    expect(await recorder.cleanupExpiredRecordings(NOW)).toBe(2)
    expect(await ids()).toEqual(['stuck'])
    expect(existsSync(join(dir, `${stuck}.mp4`))).toBe(true)
    expect(existsSync(join(dir, `${fine}.mp4`))).toBe(false)
    expect(warn).toHaveBeenCalledTimes(1)
    expect(String(warn.mock.calls[0][0])).toMatch(/deleted 2 rows; kept 1 .*EACCES/)
    expect(error).not.toHaveBeenCalled()
  })

  it('removes an empty session folder with its rows', async () => {
    await row('r1', { expiresS: NOW_S - 1 })
    const dir = join(uploadDir, 'player-1', 'session-1')
    mkdirSync(dir, { recursive: true })

    expect(await recorder.cleanupExpiredRecordings(NOW)).toBe(1)
    expect(existsSync(join(uploadDir, 'player-1'))).toBe(false)
  })

  it('handles the old problem_001.mp4 naming', async () => {
    await row('old-name', { filename: 'problem_001.mp4', expiresS: NOW_S - 1 })
    const dir = files('player-1', 'session-1', 'problem_001', true)

    expect(await recorder.cleanupExpiredRecordings(NOW)).toBe(1)
    expect(await ids()).toEqual([])
    expect(existsSync(dir)).toBe(false)
  })
})

describe('VisionRecorder.cleanupExpiredRecordings: folders whose rows are gone', () => {
  const OLD_S = NOW_S - 8 * DAY_S // past the 7-day retention
  const RECENT_S = NOW_S - DAY_S

  /** Set mtime (and atime) in unix seconds */
  const age = (p: string, s: number) => utimesSync(p, s, s)

  /** A row-less session folder with one metadata file, all aged to `s` */
  function orphan(player: string, session: string, s: number) {
    const dir = join(uploadDir, player, session)
    mkdirSync(dir, { recursive: true })
    const meta = join(dir, 'problem_001_e0_a1.meta.json')
    writeFileSync(meta, '{}')
    age(meta, s)
    age(dir, s)
    age(join(uploadDir, player), s)
    return dir
  }

  it('removes an old row-less session folder, and its player folder left empty', async () => {
    const dir = orphan('player-1', 'gone-session', OLD_S)

    expect(await recorder.cleanupExpiredRecordings(NOW)).toBe(0)
    expect(existsSync(dir)).toBe(false)
    expect(existsSync(join(uploadDir, 'player-1'))).toBe(false)
    expect(String(vi.mocked(console.log).mock.calls.at(-1)?.[0])).toMatch(
      /removed 1 session folders/
    )
  })

  it('keeps a row-less session folder with a recently modified file', async () => {
    const dir = orphan('player-1', 'recent', OLD_S)
    age(join(dir, 'problem_001_e0_a1.meta.json'), RECENT_S)

    await recorder.cleanupExpiredRecordings(NOW)
    expect(existsSync(join(dir, 'problem_001_e0_a1.meta.json'))).toBe(true)
  })

  it('keeps an old session folder whose frames folder was modified recently', async () => {
    const dir = orphan('player-1', 'frames-recent', OLD_S)
    const frames = join(dir, 'problem_002_e0_a1.frames')
    mkdirSync(frames)
    age(frames, RECENT_S)
    age(dir, OLD_S)

    await recorder.cleanupExpiredRecordings(NOW)
    expect(existsSync(frames)).toBe(true)
  })

  it('keeps a session this process is recording, even when its folder looks old', async () => {
    recorder.startSession('live-session', 'player-1')
    const dir = orphan('player-1', 'live-session', OLD_S)

    await recorder.cleanupExpiredRecordings(NOW)
    expect(existsSync(join(dir, 'problem_001_e0_a1.meta.json'))).toBe(true)
  })

  it('neither follows nor removes a symlinked player or session folder', async () => {
    const outside = mkdtempSync(join(tmpdir(), 'vision-outside-'))
    try {
      // outside/p/s looks exactly like an old row-less session folder
      const target = join(outside, 'p', 's')
      mkdirSync(target, { recursive: true })
      writeFileSync(join(target, 'keep.json'), '{}')
      age(join(target, 'keep.json'), OLD_S)
      age(target, OLD_S)

      // A player-level link to a folder of old sessions, and a session-level link
      age(join(outside, 'p'), OLD_S)
      symlinkSync(join(outside, 'p'), join(uploadDir, 'linked-player'))
      lutimesSync(join(uploadDir, 'linked-player'), OLD_S, OLD_S)
      mkdirSync(join(uploadDir, 'player-2'))
      symlinkSync(target, join(uploadDir, 'player-2', 'linked-session'))
      lutimesSync(join(uploadDir, 'player-2', 'linked-session'), OLD_S, OLD_S)
      age(join(uploadDir, 'player-2'), OLD_S)

      await recorder.cleanupExpiredRecordings(NOW)
      expect(existsSync(join(target, 'keep.json'))).toBe(true)
      expect(existsSync(join(uploadDir, 'linked-player'))).toBe(true)
      expect(existsSync(join(uploadDir, 'player-2', 'linked-session'))).toBe(true)
    } finally {
      rmSync(outside, { recursive: true, force: true })
    }
  })

  it('removes an old, empty session folder', async () => {
    const dir = join(uploadDir, 'player-1', 'empty-session')
    mkdirSync(dir, { recursive: true })
    age(dir, OLD_S)
    age(join(uploadDir, 'player-1'), RECENT_S) // goes because this run emptied it

    await recorder.cleanupExpiredRecordings(NOW)
    expect(existsSync(dir)).toBe(false)
    expect(existsSync(join(uploadDir, 'player-1'))).toBe(false)
  })

  it('keeps a recent, empty session folder', async () => {
    const dir = join(uploadDir, 'player-1', 'new-session')
    mkdirSync(dir, { recursive: true })
    age(dir, RECENT_S)
    age(join(uploadDir, 'player-1'), OLD_S)

    await recorder.cleanupExpiredRecordings(NOW)
    expect(existsSync(dir)).toBe(true)
  })

  it('leaves a folder that still has a row to the rows pass, however old', async () => {
    // A row that has not expired, in a folder that looks old: only the row decides
    await row('live-row', { session: 'has-row', expiresS: NOW_S + DAY_S })
    const kept = orphan('player-1', 'has-row', OLD_S)
    const gone = orphan('player-1', 'no-row', OLD_S)

    expect(await recorder.cleanupExpiredRecordings(NOW)).toBe(0)
    expect(existsSync(join(kept, 'problem_001_e0_a1.meta.json'))).toBe(true)
    expect(existsSync(gone)).toBe(false)
    expect(await ids()).toEqual(['live-row'])
  })

  it('keeps a session that starts recording while its folder is being checked', async () => {
    const dir = orphan('player-1', 'starting', OLD_S)
    const meta = join(dir, 'problem_001_e0_a1.meta.json')
    const { lstat: realLstat } = await vi.importActual<typeof import('fs/promises')>('fs/promises')
    vi.mocked(fsPromises.lstat).mockImplementation(async (p, opts) => {
      if (String(p) === meta) recorder.startSession('starting', 'player-1')
      return realLstat(p, opts)
    })

    await recorder.cleanupExpiredRecordings(NOW)
    expect(existsSync(meta)).toBe(true)
  })

  it('a folder removed by someone else mid-pass is not a warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const dir = orphan('player-1', 'raced', OLD_S)
    const { lstat: realLstat } = await vi.importActual<typeof import('fs/promises')>('fs/promises')
    vi.mocked(fsPromises.lstat).mockImplementation(async (p, opts) => {
      if (String(p) === dir) rmSync(dir, { recursive: true, force: true }) // another replica
      return realLstat(p, opts)
    })

    await recorder.cleanupExpiredRecordings(NOW)
    expect(existsSync(dir)).toBe(false)
    expect(warn).not.toHaveBeenCalled()
  })

  it('removes an old empty player folder and keeps a recent one', async () => {
    const oldPlayer = join(uploadDir, 'player-old')
    const newPlayer = join(uploadDir, 'player-new')
    mkdirSync(oldPlayer)
    mkdirSync(newPlayer)
    age(oldPlayer, OLD_S)
    age(newPlayer, RECENT_S)

    await recorder.cleanupExpiredRecordings(NOW)
    expect(existsSync(oldPlayer)).toBe(false)
    expect(existsSync(newPlayer)).toBe(true)
  })
})
