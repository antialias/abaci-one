/**
 * @vitest-environment node
 *
 * The number size census (`scripts/number-size-census.ts`, N9.4) against a
 * test database, copied to a file and opened the way the census opens it
 * (read-only): seeded kids with a completed session get one row per
 * presentation with the entry's answer, the stored flag config is the one
 * used (the migration seeds it), an archived kid and a kid with no completed
 * session are left out. A write through the census's client throws, and a
 * remote database URL is refused before any connection.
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

const { numberSizeCensus, formatCensus } = await import('../../scripts/number-size-census-core')
const { censusDbFile } = await import('../../scripts/number-size-census')
const { openReadOnlyDb } = await import('../../scripts/census-readonly-db')

describe('the number size census (N9.4)', () => {
  let eph: EphemeralDbResult
  const ids = new Map<string, string>()
  const dir = mkdtempSync(path.join(tmpdir(), 'number-size-census-'))
  let copies = 0

  /** The seeded database as a file, and the census's read-only client on it, set as `@/db` */
  async function readOnlyCopy() {
    const file = path.join(dir, `copy-${copies++}.db`)
    await eph.sqlite.backup(file)
    const ro = openReadOnlyDb(censusDbFile(file))
    setCurrentEphemeralDb(ro as never)
    return ro
  }

  beforeAll(async () => {
    eph = createEphemeralDatabase()
    setCurrentEphemeralDb(eph.db)
    await eph.db
      .insert(schema.users)
      .values({ id: 'census-user', guestId: 'guest-census', createdAt: new Date() })
    for (const [i, name] of (['Beginner', 'Advanced', 'Intermediate'] as const).entries()) {
      const profile = TEST_PROFILES.find((p) => p.name === name)!
      const originalRandom = Math.random
      Math.random = new SeededRandom(900 + i).createMathRandomMock()
      try {
        const { playerId } = await seedStudent(profile, 'census-user')
        ids.set(name, playerId)
      } finally {
        Math.random = originalRandom
      }
    }
    // Intermediate archived: left out
    await eph.db
      .update(schema.players)
      .set({ isArchived: true })
      .where(eq(schema.players.id, ids.get('Intermediate')!))
    // A kid with no completed session: left out
    await eph.db.insert(schema.players).values({
      id: 'no-sessions',
      userId: 'census-user',
      name: 'New',
      emoji: '🙂',
      color: '#fff',
      createdAt: new Date(),
    })
  }, 300_000)

  afterAll(() => {
    setCurrentEphemeralDb(null)
    eph.cleanup()
    rmSync(dir, { recursive: true, force: true })
  })

  it('one row per kid per presentation, at the seeded flag config, through a read-only client', async () => {
    await readOnlyCopy()
    const { config, rows } = await numberSizeCensus()
    expect(config).toEqual({ stretchShare: 0.2, minTerms: 5 })
    const kids = new Set(rows.map((r) => r.playerId))
    expect(kids).toEqual(new Set([ids.get('Beginner'), ids.get('Advanced')]))
    expect(rows).toHaveLength(6)
    for (const row of rows) {
      expect(['ready', 'no-solid-skills', 'length']).toContain(row.entry)
      expect(row.rods).toBe(4)
      expect(row.level).toBe(1)
      expect(row.stretchDigits === null).toBe(row.entry !== 'ready' || row.cap === 1)
    }
    const advanced = rows.filter((r) => r.playerId === ids.get('Advanced'))
    expect(advanced[0].solidCount).toBeGreaterThan(0)
    const text = formatCensus(config, rows)
    expect(text).toMatch(/^Number size census: stretchShare 0\.2, minTerms 5; 2 kids/)
    expect(text.split('\n')).toHaveLength(5 + rows.length)
  })

  it('reads the flag’s stored config: minTerms 0 opens Abacus for a kid with solid skills', async () => {
    const flag = eq(schema.featureFlags.key, 'practice_kinds.number_size')
    const [seeded] = await eph.db.select().from(schema.featureFlags).where(flag)
    expect(seeded).toBeDefined()
    await eph.db
      .update(schema.featureFlags)
      .set({ config: JSON.stringify({ stretchShare: 0.25, minTerms: 0 }) })
      .where(flag)
    await readOnlyCopy()
    try {
      const { config, rows } = await numberSizeCensus(ids.get('Advanced'))
      expect(config).toEqual({ stretchShare: 0.25, minTerms: 0 })
      const abacus = rows.find((r) => r.presentation === 'abacus')!
      expect(abacus).toMatchObject({ entry: 'ready', level: 1, cap: 2, stretchDigits: 3 })
      // Visualize and Linear wait for Abacus
      expect(rows.find((r) => r.presentation === 'visualization')).toMatchObject({
        cap: 1,
        stretchDigits: null,
      })
    } finally {
      setCurrentEphemeralDb(eph.db)
      await eph.db.update(schema.featureFlags).set({ config: seeded.config }).where(flag)
    }
  })

  it('a write through the census’s client throws, and leaves the file as it was', async () => {
    const ro = await readOnlyCopy()
    const before = (await ro.select().from(schema.players)).length
    expect(() =>
      ro
        .update(schema.players)
        .set({ name: 'Changed' })
        .where(eq(schema.players.id, ids.get('Advanced')!))
        .run()
    ).toThrow(/readonly/i)
    expect(() =>
      ro
        .insert(schema.players)
        .values({
          id: 'x',
          userId: 'census-user',
          name: 'X',
          emoji: 'x',
          color: '#000',
          createdAt: new Date(),
        })
        .run()
    ).toThrow(/readonly/i)
    expect((await ro.select().from(schema.players)).length).toBe(before)
    setCurrentEphemeralDb(eph.db)
  })

  it('refuses anything but a local file, before any connection', () => {
    for (const url of [
      'http://libsql.abaci.svc.cluster.local:8080',
      'https://db.example.com',
      'libsql://db.example.turso.io',
      'ws://db.example.com',
      'wss://db.example.com',
    ]) {
      expect(() => censusDbFile(url), url).toThrow(/local database file only/)
    }
    expect(() => censusDbFile(undefined)).toThrow(/Give the census a database file/)
    expect(() => censusDbFile(path.join(dir, 'missing.db'))).toThrow(/No database file/)
    // Opening a missing file creates nothing
    expect(() => openReadOnlyDb(path.join(dir, 'missing.db'))).toThrow()
  })
})
