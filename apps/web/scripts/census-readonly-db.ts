/**
 * A read-only database for the census scripts: the same `db` and `schema`
 * as `src/db`, over a local SQLite file opened with SQLITE_OPEN_READONLY,
 * so every write through it throws. `census-entry.ts` (`useReadOnlyDb`) puts
 * this module in place of `src/db` for everything a census script loads.
 *
 * The file comes from `CENSUS_DB_FILE`, which `censusDbFile` has checked.
 */

import Database from 'better-sqlite3'
import { type BetterSQLite3Database, drizzle } from 'drizzle-orm/better-sqlite3'
import * as schema from '../src/db/schema'

export type ReadOnlyDb = BetterSQLite3Database<typeof schema>

/** A drizzle client over `file`, opened read-only; the file must exist */
export function openReadOnlyDb(file: string): ReadOnlyDb {
  const sqlite = new Database(file, { readonly: true, fileMustExist: true })
  return drizzle(sqlite, { schema })
}

let opened: ReadOnlyDb | null = null

function current(): ReadOnlyDb {
  if (!opened) {
    const file = process.env.CENSUS_DB_FILE
    if (!file) throw new Error('CENSUS_DB_FILE is not set: run the census through its entry script')
    opened = openReadOnlyDb(file)
  }
  return opened
}

/** As `src/db`'s `db`: opened on first use */
export const db = new Proxy({} as ReadOnlyDb, {
  get(_target, prop) {
    return current()[prop as keyof ReadOnlyDb]
  },
})

export { schema }
