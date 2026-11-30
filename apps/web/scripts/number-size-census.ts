#!/usr/bin/env npx tsx
/**
 * Number size census (number size N9.4): for a local copy of a database,
 * which kids each rule would open the size level for. READ-ONLY: the file
 * is opened with SQLITE_OPEN_READONLY, so any write throws, and anything
 * that is not a local file (an http, https, libsql or ws URL) is refused
 * before a connection is made. Meant for a copy of the production database,
 * taken before the flag `practice_kinds.number_size` goes on.
 *
 * Usage:
 *   npx tsx scripts/number-size-census.ts /path/to/copy.db
 *   … --player <id>     one kid only
 *   … --json            rows as JSON instead of a table
 *
 * `DATABASE_URL` is ignored. The rows are the core's (`number-size-census-core.ts`).
 */

import { existsSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

/**
 * The census's database file from its argument: a local path or a `file:`
 * URL to an existing file. Anything with another scheme is refused.
 */
export function censusDbFile(arg: string | undefined): string {
  if (!arg)
    throw new Error('Give the census a database file: number-size-census.ts /path/to/copy.db')
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(arg)?.[1]?.toLowerCase()
  // A Windows drive letter is a path, not a scheme
  const isDrive = scheme !== undefined && scheme.length === 1
  if (scheme && scheme !== 'file' && !isDrive) {
    throw new Error(`The census reads a local database file only, not a ${scheme}: URL`)
  }
  const raw = scheme === 'file' ? arg.replace(/^file:(\/\/)?/i, '') : arg
  const file = path.resolve(raw.split('?')[0])
  if (!existsSync(file) || !statSync(file).isFile()) {
    throw new Error(`No database file at ${file}`)
  }
  return file
}

/**
 * Every load of `src/db` (as `@/db` or by a relative path) gets the read-only
 * database instead: the module cache holds it under `src/db`'s own file
 * before anything the census reads is loaded
 */
function useReadOnlyDb(): void {
  const load = createRequire(__filename)
  const target = load.resolve('../src/db')
  const readOnly = load('./census-readonly-db') as typeof import('./census-readonly-db')
  load.cache[target] = {
    id: target,
    filename: target,
    loaded: true,
    exports: readOnly,
  } as NodeJS.Module
}

async function main() {
  const args = process.argv.slice(2)
  const at = args.indexOf('--player')
  const only = at >= 0 ? args[at + 1] : undefined
  const fileArg = args.find((a, i) => !a.startsWith('--') && (at < 0 || i !== at + 1))
  process.env.CENSUS_DB_FILE = censusDbFile(fileArg)
  useReadOnlyDb()
  const { numberSizeCensus, formatCensus } = createRequire(__filename)(
    './number-size-census-core'
  ) as typeof import('./number-size-census-core')
  const { config, rows } = await numberSizeCensus(only)
  console.log(args.includes('--json') ? JSON.stringify(rows, null, 2) : formatCensus(config, rows))
}

if (process.argv[1]?.endsWith('number-size-census.ts')) {
  main().then(
    () => process.exit(0),
    (err) => {
      console.error(err instanceof Error ? err.message : err)
      process.exit(1)
    }
  )
}
