/**
 * Migration 0151 seeds the four practice-kind flags, disabled, with
 * `INSERT OR IGNORE`: run twice it leaves one row per key, and a row that
 * already exists (production's, switched on by the owner) keeps its
 * `enabled`, description and times.
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createClient } from '@libsql/client'
import { describe, expect, it } from 'vitest'

const SQL = readFileSync(
  join(__dirname, '../../../drizzle/0151_seed_practice_kind_flags.sql'),
  'utf8'
)
const KEYS = [
  'practice_kinds.read_abacus',
  'practice_kinds.flash_anzan',
  'practice_kinds.friends',
  'practice_kinds.listening',
]

describe('0151_seed_practice_kind_flags', () => {
  it('inserts each flag once, off, and never touches a row that exists', async () => {
    const db = createClient({ url: ':memory:' })
    await db.execute(
      'CREATE TABLE `feature_flags` (`key` text PRIMARY KEY NOT NULL, `enabled` integer DEFAULT false NOT NULL, `config` text, `description` text, `allowed_roles` text, `created_at` integer NOT NULL, `updated_at` integer NOT NULL)'
    )
    await db.execute(
      "INSERT INTO feature_flags (key, enabled, description, created_at, updated_at) VALUES ('practice_kinds.flash_anzan', 1, 'the owner''s', 100, 200)"
    )
    // No statement breakpoint is needed: the file is one statement
    expect(SQL).not.toContain('statement-breakpoint')
    expect(SQL).not.toMatch(/\b(UPDATE|REPLACE|ON CONFLICT)\b/i)
    await db.executeMultiple(SQL)
    await db.executeMultiple(SQL)

    const rows = (
      await db.execute(
        "SELECT key, enabled, description, created_at, updated_at FROM feature_flags WHERE key LIKE 'practice_kinds.%' ORDER BY key"
      )
    ).rows
    expect(rows.map((r) => r.key)).toEqual([...KEYS].sort())
    const byKey = new Map(rows.map((r) => [r.key, r]))
    expect(byKey.get('practice_kinds.flash_anzan')).toMatchObject({
      enabled: 1,
      description: "the owner's",
      created_at: 100,
      updated_at: 200,
    })
    for (const key of KEYS.filter((k) => k !== 'practice_kinds.flash_anzan')) {
      const row = byKey.get(key)!
      expect(row.enabled).toBe(0)
      expect(String(row.description).length).toBeGreaterThan(10)
      // Integer seconds, not milliseconds
      expect(Number(row.created_at)).toBeLessThan(10_000_000_000)
      expect(Number(row.created_at)).toBeGreaterThan(1_700_000_000)
    }
    db.close()
  })
})

/**
 * Migration 0154 seeds the three multiplication and division flags
 * (multiply-divide §12.1) the same way: off, once, never over a row that
 * exists.
 */
const SQL_0154 = readFileSync(
  join(__dirname, '../../../drizzle/0154_seed_multiply_divide_flags.sql'),
  'utf8'
)
const KEYS_0154 = [
  'practice_kinds.times_tables',
  'practice_kinds.multiply',
  'practice_kinds.divide',
]

describe('0154_seed_multiply_divide_flags', () => {
  it('inserts each flag once, off, and never touches a row that exists', async () => {
    const db = createClient({ url: ':memory:' })
    await db.execute(
      'CREATE TABLE `feature_flags` (`key` text PRIMARY KEY NOT NULL, `enabled` integer DEFAULT false NOT NULL, `config` text, `description` text, `allowed_roles` text, `created_at` integer NOT NULL, `updated_at` integer NOT NULL)'
    )
    await db.execute(
      "INSERT INTO feature_flags (key, enabled, description, created_at, updated_at) VALUES ('practice_kinds.multiply', 1, 'the owner''s', 100, 200)"
    )
    expect(SQL_0154).not.toContain('statement-breakpoint')
    expect(SQL_0154).not.toMatch(/\b(UPDATE|REPLACE|ON CONFLICT)\b/i)
    await db.executeMultiple(SQL_0154)
    await db.executeMultiple(SQL_0154)

    const rows = (
      await db.execute(
        "SELECT key, enabled, config, description, created_at, updated_at FROM feature_flags WHERE key LIKE 'practice_kinds.%' ORDER BY key"
      )
    ).rows
    expect(rows.map((r) => r.key)).toEqual([...KEYS_0154].sort())
    const byKey = new Map(rows.map((r) => [r.key, r]))
    expect(byKey.get('practice_kinds.multiply')).toMatchObject({
      enabled: 1,
      description: "the owner's",
      created_at: 100,
      updated_at: 200,
    })
    for (const key of KEYS_0154.filter((k) => k !== 'practice_kinds.multiply')) {
      const row = byKey.get(key)!
      expect(row.enabled).toBe(0)
      expect(row.config).toBeNull()
      expect(String(row.description).length).toBeGreaterThan(10)
      expect(Number(row.created_at)).toBeLessThan(10_000_000_000)
      expect(Number(row.created_at)).toBeGreaterThan(1_700_000_000)
    }
    db.close()
  })
})
