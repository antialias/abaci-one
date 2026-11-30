/**
 * @vitest-environment node
 *
 * The standing readout (`scripts/practice-kinds/standing-readout.ts`,
 * multiply-divide §4.4, T20) against a test database, copied to a file and
 * opened the way the readout opens it (read-only), with the flags as the
 * readout reads them (every flag on, `readout-flags.ts`): a kid with no
 * history gets a row for every kind with a planner, at level 1 with the
 * true not-yet reasons; a seeded kid with solid addition (the ladder's Advanced) is ready for
 * Multiply and not yet for Divide, which waits on Multiply's level; a saved
 * "my abacus" shows as saved. `--player` and the kind filter narrow the
 * rows; a write through the readout's client throws, and a URL is refused
 * before any connection.
 */

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import * as schema from '@/db/schema'
import { SeededRandom } from '@/lib/SeededRandom'
import { createTestStudent as seedStudent } from '@/lib/seed/create-student'
import { TEST_PROFILES } from '@/lib/seed/profiles'
import {
  createEphemeralDatabase,
  type EphemeralDbResult,
  getCurrentEphemeralDb,
  setCurrentEphemeralDb,
} from './journey-simulator/EphemeralDatabase'

vi.mock('server-only', () => ({}))
vi.mock('@/db', () => ({
  get db() {
    return getCurrentEphemeralDb()
  },
  schema,
}))
vi.mock('../db', () => ({
  get db() {
    return getCurrentEphemeralDb()
  },
  schema,
}))
// As the entry swaps it: every flag on, at its stored config
vi.mock('@/lib/feature-flags', () => import('../../scripts/practice-kinds/readout-flags'))

const { standingReadout, formatReadout, readoutKinds } = await import(
  '../../scripts/practice-kinds/standing-readout-core'
)
const { parseReadoutArgs } = await import('../../scripts/practice-kinds/standing-readout')
const { openReadOnlyDb } = await import('../../scripts/census-readonly-db')
const { censusDbFile } = await import('../../scripts/census-entry')
const { partPlanners } = await import('@/lib/curriculum/parts/planner-registry')

describe('the standing readout (multiply-divide §4.4, T20)', () => {
  let eph: EphemeralDbResult
  let seeded = ''
  let learnedOnly = ''
  const dir = mkdtempSync(path.join(tmpdir(), 'standing-readout-'))
  let copies = 0

  /** The seeded database as a file, and the readout's read-only client on it, set as `@/db` */
  async function readOnlyCopy() {
    const file = path.join(dir, `copy-${copies++}.db`)
    await eph.sqlite.backup(file)
    const ro = openReadOnlyDb(censusDbFile(file))
    setCurrentEphemeralDb(ro as never)
    return { ro, file }
  }

  beforeAll(async () => {
    eph = createEphemeralDatabase()
    setCurrentEphemeralDb(eph.db)
    await eph.db
      .insert(schema.users)
      .values({ id: 'readout-user', guestId: 'guest-readout', createdAt: new Date() })
    for (const [i, name] of (['Advanced', 'Intermediate'] as const).entries()) {
      const profile = TEST_PROFILES.find((p) => p.name === name)!
      const originalRandom = Math.random
      Math.random = new SeededRandom(910 + i).createMathRandomMock()
      try {
        const { playerId } = await seedStudent(profile, 'readout-user')
        if (name === 'Advanced') seeded = playerId
        else learnedOnly = playerId
      } finally {
        Math.random = originalRandom
      }
    }
    for (const [id, name] of [
      ['new-kid', 'New'],
      ['saved-rods', 'Wide'],
    ]) {
      await eph.db.insert(schema.players).values({
        id,
        userId: 'readout-user',
        name,
        emoji: '🙂',
        color: '#fff',
        createdAt: new Date(),
      })
    }
    await eph.db
      .insert(schema.playerAbacusIdentity)
      .values({ playerId: 'saved-rods', columns: 17, updatedAt: Date.now() })
    await readOnlyCopy()
  }, 120_000)

  afterAll(() => {
    setCurrentEphemeralDb(null)
    eph.cleanup()
    rmSync(dir, { recursive: true, force: true })
  })

  it('a kid with no history: a row per kind with a planner, level 1, the true not-yet reasons', async () => {
    const rows = await standingReadout({ players: ['new-kid'] })
    expect(new Set(rows.map((r) => r.kind))).toEqual(new Set(partPlanners.keys()))
    for (const row of rows) {
      expect(row).toMatchObject({ playerId: 'new-kid', name: 'New' })
      expect(row.facts).toEqual({
        rods: 4,
        rodsSaved: false,
        multiplyLevel: null,
        tableFacts: null,
      })
    }
    const byKind = (kind: string) => rows.find((r) => r.kind === kind)!
    expect(byKind('multiply').standing).toEqual({
      state: 'not yet',
      reason: 'opens when adding on the abacus is solid: 0 of 3 skills.',
      progress: { done: 0, of: 3 },
    })
    expect(byKind('multiply').level).toMatchObject({ level: 1, of: 8 })
    expect(byKind('divide').standing).toEqual({
      state: 'not yet',
      reason: 'opens when Multiply reaches level 6. Multiply is at level 1.',
      progress: { done: 1, of: 6 },
    })
    expect(byKind('divide').level).toMatchObject({ level: 1, of: 10, max: 8 })
    expect(byKind('times_tables').standing.state).toBe('ready')
    expect(byKind('times_tables').level).toMatchObject({ level: 1, of: 7 })
  }, 10_000)

  it('solid addition: Multiply ready, Divide not yet on Multiply’s level', async () => {
    const rows = await standingReadout({ players: [seeded], kinds: ['multiply', 'divide'] })
    expect(rows.map((r) => r.kind)).toEqual(['multiply', 'divide'])
    const [multiply, divide] = rows
    expect(multiply.standing).toEqual({ state: 'ready', reason: null, progress: null })
    expect(multiply.level).toMatchObject({ level: 1, of: 8, max: 6 })
    expect(multiply.level?.note).toMatch(/^Levels past 6 need a wider abacus/)
    expect(divide.standing).toEqual({
      state: 'not yet',
      reason: 'opens when Multiply reaches level 6. Multiply is at level 1.',
      progress: { done: 1, of: 6 },
    })
  }, 10_000)

  it('addition learned but not Linear-ready (Intermediate): Multiply ready, Linear not yet', async () => {
    const rows = await standingReadout({
      players: [learnedOnly],
      kinds: ['arithmetic', 'multiply'],
    })
    expect(rows.find((r) => r.presentation === 'linear')?.standing.state).toBe('not yet')
    expect(rows.find((r) => r.kind === 'multiply')?.standing).toEqual({
      state: 'ready',
      reason: null,
      progress: null,
    })
  }, 10_000)

  it('a saved "my abacus" is the rods, shown as saved, and uncaps the ladders', async () => {
    const [multiply, divide] = await standingReadout({
      players: ['saved-rods'],
      kinds: ['multiply', 'divide'],
    })
    expect(multiply.facts).toMatchObject({ rods: 17, rodsSaved: true })
    // No skills yet: Multiply's cap is the skills', not the rods'
    expect(multiply.level?.note).not.toMatch(/wider abacus/)
    expect(divide.level?.max).toBeUndefined()
  })

  it('every kid not archived by default; --player and the kind filter narrow; plain text', async () => {
    const all = await standingReadout({ kinds: ['times_tables'] })
    expect(all.map((r) => r.name)).toEqual(
      ['Advanced', 'Intermediate', 'New', 'Wide'].map(expect.stringContaining)
    )
    const two = await standingReadout({ players: ['new-kid', 'saved-rods'], kinds: ['divide'] })
    expect(two.map((r) => [r.playerId, r.kind])).toEqual([
      ['new-kid', 'divide'],
      ['saved-rods', 'divide'],
    ])
    await expect(standingReadout({ players: ['nobody'] })).rejects.toThrow(/No player nobody/)
    expect(() => readoutKinds(['multiply', 'nope'])).toThrow(/No planner for nope/)
    const text = formatReadout(two)
    // biome-ignore lint/suspicious/noControlCharactersInRegex: no colour codes
    expect(text).not.toMatch(/\x1b\[/)
    expect(text).toContain(
      'New (new-kid)\n  rods 4 (none saved for this kid) · Multiply level 1 (no Multiply history)'
    )
    expect(text).toContain('Wide (saved-rods)\n  rods 17 (saved)')
    expect(text).toMatch(/Divide +not yet +1 of 6 +1 of 10 \(max 8\)/)
  }, 10_000)

  it('arguments: the file first, kinds after it, --player repeatable, --json', () => {
    const file = path.join(dir, 'copy-0.db')
    expect(
      parseReadoutArgs([file, 'multiply', '--player', 'a', 'divide', '--player', 'b', '--json'])
    ).toEqual({ file, players: ['a', 'b'], kinds: ['multiply', 'divide'], json: true })
    expect(parseReadoutArgs([`file://${file}`])).toEqual({
      file,
      players: [],
      kinds: [],
      json: false,
    })
    expect(() => parseReadoutArgs([file, '--player'])).toThrow(/--player needs an id/)
    expect(() => parseReadoutArgs([file, '--colour'])).toThrow(/Unknown option --colour/)
  })

  it('a write through the readout’s client throws, and leaves the file as it was', async () => {
    const { ro } = await readOnlyCopy()
    const before = (await ro.select().from(schema.players)).length
    expect(() =>
      ro
        .update(schema.players)
        .set({ name: 'Changed' })
        .where(eq(schema.players.id, 'new-kid'))
        .run()
    ).toThrow(/readonly/i)
    expect(() =>
      ro
        .insert(schema.playerAbacusIdentity)
        .values({ playerId: 'new-kid', columns: 9, updatedAt: 0 })
        .run()
    ).toThrow(/readonly/i)
    expect((await ro.select().from(schema.players)).length).toBe(before)
    // The readout itself runs on it: it reads only
    expect((await standingReadout({ players: ['new-kid'] })).length).toBeGreaterThan(0)
  }, 10_000)

  it('refuses a URL before any connection', () => {
    for (const url of [
      'http://libsql.abaci.svc.cluster.local:8080',
      'https://db.example.com',
      'libsql://db.example.turso.io',
      'ws://db.example.com',
      'wss://db.example.com',
    ]) {
      expect(() => parseReadoutArgs([url, 'multiply']), url).toThrow(/local database file only/)
    }
    expect(() => parseReadoutArgs([])).toThrow(/Give the census a database file: standing-readout/)
    expect(() => parseReadoutArgs([path.join(dir, 'missing.db')])).toThrow(/No database file/)
  })
})
