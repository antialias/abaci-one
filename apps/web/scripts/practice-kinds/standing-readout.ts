#!/usr/bin/env npx tsx
/**
 * Standing readout (multiply-divide §4.4, T20): for a local copy of a
 * database, where every kid would stand in each practice kind if its flag
 * were on: the standing with its reason and progress, the level they would
 * start at, and the facts that decide it (rods, Multiply's level, table
 * facts). READ-ONLY: the file is opened with SQLITE_OPEN_READONLY, so any
 * write throws, and anything that is not a local file (an http, https,
 * libsql or ws URL) is refused before a connection is made. The flags are
 * read as on, at their stored configs; nothing reaches Redis.
 *
 * Usage:
 *   npx tsx scripts/practice-kinds/standing-readout.ts /path/to/copy.db [kind…]
 *   … multiply divide    only these kinds (ids; default every kind with a planner)
 *   … --player <id>      one kid; repeat for more (default every kid not archived)
 *   … --json             rows as JSON instead of the table
 *
 * `DATABASE_URL` and `REDIS_URL` are ignored. The rows are the core's
 * (`standing-readout-core.ts`).
 */

import { createRequire } from 'node:module'
import { censusDbFile, swapModule, useReadOnlyDb } from '../census-entry'

const USAGE = 'standing-readout.ts /path/to/copy.db [kind…] [--player <id>]… [--json]'

export interface ReadoutArgs {
  /** The checked local database file */
  file: string
  players: string[]
  kinds: string[]
  json: boolean
}

/** The arguments: the file first, then kind ids; `--player <id>` repeatable, `--json` */
export function parseReadoutArgs(argv: readonly string[]): ReadoutArgs {
  const players: string[] = []
  const positional: string[] = []
  let json = false
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--json') json = true
    else if (arg === '--player') {
      const id = argv[++i]
      if (!id || id.startsWith('--')) throw new Error(`--player needs an id: ${USAGE}`)
      players.push(id)
    } else if (arg.startsWith('--')) throw new Error(`Unknown option ${arg}: ${USAGE}`)
    else positional.push(arg)
  }
  const [fileArg, ...kinds] = positional
  return { file: censusDbFile(fileArg, USAGE), players, kinds, json }
}

/** Modules that would connect elsewhere; none may be loaded once the swaps are in place */
const CONNECTS = [/[\\/]node_modules[\\/].*@libsql[\\/]/, /[\\/]node_modules[\\/].*ioredis[\\/]/]

async function main() {
  const args = parseReadoutArgs(process.argv.slice(2))
  process.env.CENSUS_DB_FILE = args.file
  const load = createRequire(__filename)
  useReadOnlyDb()
  swapModule('../src/lib/feature-flags', load('./readout-flags'))
  const { standingReadout, formatReadout } = load(
    './standing-readout-core'
  ) as typeof import('./standing-readout-core')
  const connecting = Object.keys(load.cache).filter((f) => CONNECTS.some((re) => re.test(f)))
  if (connecting.length > 0) {
    throw new Error(`Refusing to run: a module that connects was loaded: ${connecting.join(', ')}`)
  }
  const rows = await standingReadout({ players: args.players, kinds: args.kinds })
  console.log(args.json ? JSON.stringify(rows, null, 2) : formatReadout(rows))
}

if (process.argv[1]?.endsWith('standing-readout.ts')) {
  main().then(
    () => process.exit(0),
    (err) => {
      console.error(err instanceof Error ? err.message : err)
      process.exit(1)
    }
  )
}
