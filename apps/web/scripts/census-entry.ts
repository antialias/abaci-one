/**
 * What every read-only census script does before it loads anything that
 * reads: take a local database file (nothing that is not a local file is
 * ever opened), and put the read-only database (`census-readonly-db.ts`) in
 * place of `src/db` for every module loaded after. Shared by the number size
 * census (`number-size-census.ts`) and the standing readout
 * (`practice-kinds/standing-readout.ts`).
 */

import { existsSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

/**
 * The census's database file from its argument: a local path or a `file:`
 * URL to an existing file. Anything with another scheme is refused.
 */
export function censusDbFile(
  arg: string | undefined,
  usage = 'number-size-census.ts /path/to/copy.db'
): string {
  if (!arg) throw new Error(`Give the census a database file: ${usage}`)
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

const load = createRequire(__filename)

/**
 * Every later load of the module at `target` (a path `load.resolve` takes,
 * from this folder) gets `exports` instead: the module cache holds them under
 * the module's own file, so the module itself never runs
 */
export function swapModule(target: string, exports: unknown): void {
  const file = load.resolve(target)
  load.cache[file] = { id: file, filename: file, loaded: true, exports } as NodeJS.Module
}

/**
 * Every load of `src/db` (as `@/db` or by a relative path) gets the read-only
 * database on `CENSUS_DB_FILE` instead; call it before anything that reads
 */
export function useReadOnlyDb(): void {
  swapModule('../src/db', load('./census-readonly-db'))
}
