/**
 * Shared setup for auth integration tests that use the real database.
 *
 * Runs Drizzle migrations to ensure all tables exist before tests run.
 * Import and call in a beforeAll() in any test file that does vi.unmock('@/db').
 */
import { sql } from 'drizzle-orm'
import { migrate } from 'drizzle-orm/libsql/migrator'
import { db } from '@/db'

let migrated = false

export async function ensureTestSchema() {
  if (migrated) return
  // Test files run in parallel on one database. Wait for a lock rather than fail
  // with SQLITE_BUSY; first, as switching to WAL takes a lock itself.
  await db.run(sql`PRAGMA busy_timeout = 5000`)
  await db.run(sql`PRAGMA journal_mode = WAL`)
  await migrate(db, { migrationsFolder: './drizzle' })
  migrated = true
}
