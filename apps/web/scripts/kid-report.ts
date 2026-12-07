#!/usr/bin/env npx tsx
/**
 * The per-kid report in plain words, as of any date: the reading module
 * (`src/lib/curriculum/kid-report/reading.ts`) and its words (`words.ts`),
 * printed. Prints no child's name and at most the first four characters of
 * any id.
 *
 * Usage:
 *   npx tsx scripts/kid-report.ts --sessions <path.jsonl> [--as-of YYYY-MM-DD] [--trace <n>]
 *   npx tsx scripts/kid-report.ts --player <id> [--db <file>] [--as-of YYYY-MM-DD] [--trace <n>]
 *
 * --sessions  one kid's finished sessions, one `session_plans` row per line
 *             as JSON: id, playerId, status, createdAt, startedAt,
 *             completedAt (seconds since the epoch), parts, results (the
 *             stored JSON). No database is opened.
 * --player    the kid's sessions from a local SQLite file (default
 *             data/sqlite.db), opened READ-ONLY; anything that is not a
 *             local file is refused. DATABASE_URL is ignored.
 * --as-of     the report as of the end of that day (UTC); default the day
 *             of the kid's last finished session.
 * --trace n   after the report, one line per session for the last n
 *             sessions: date, the five marks, the focus.
 */

import { readFileSync } from 'node:fs'
import type { StoredSession } from '../src/lib/curriculum/kid-report/answers'
import {
  kidReportAsOf,
  type KidReport,
  walkKidReport,
} from '../src/lib/curriculum/kid-report/reading'
import { focusShort, kidReportWords, stateWords } from '../src/lib/curriculum/kid-report/words'

const USAGE =
  'kid-report.ts (--sessions <path.jsonl> | --player <id> [--db <file>]) [--as-of YYYY-MM-DD] [--trace <n>]'

export interface KidReportArgs {
  sessions?: string
  player?: string
  db: string
  asOf?: string
  trace: number
}

export function parseKidReportArgs(argv: readonly string[]): KidReportArgs {
  const args: KidReportArgs = { db: 'data/sqlite.db', trace: 0 }
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i]
    const value = argv[i + 1]
    const need = () => {
      if (value === undefined || value.startsWith('--'))
        throw new Error(`${flag} needs a value: ${USAGE}`)
      i++
      return value
    }
    if (flag === '--sessions') args.sessions = need()
    else if (flag === '--player') args.player = need()
    else if (flag === '--db') args.db = need()
    else if (flag === '--as-of') args.asOf = need()
    else if (flag === '--trace') {
      const n = Number(need())
      if (!Number.isInteger(n) || n < 0) throw new Error(`--trace takes a whole number: ${USAGE}`)
      args.trace = n
    } else throw new Error(`Unknown argument ${flag}: ${USAGE}`)
  }
  if (!args.sessions === !args.player)
    throw new Error(`Give --sessions or --player, one of them: ${USAGE}`)
  if (args.asOf !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(args.asOf)) {
    throw new Error(`--as-of takes YYYY-MM-DD: ${USAGE}`)
  }
  return args
}

/** The last second of a day (UTC), in seconds since the epoch */
export function endOfDay(day: string): number {
  const [y, m, d] = day.split('-').map(Number)
  return Date.UTC(y, m - 1, d + 1) / 1000 - 1
}

const dayOf = (seconds: number) => new Date(seconds * 1000).toISOString().slice(0, 10)
const short = (id: string) => id.slice(0, 4)

function jsonColumn(value: unknown): unknown[] {
  const v = typeof value === 'string' ? JSON.parse(value) : value
  return Array.isArray(v) ? v : []
}

function seconds(value: unknown): number | null {
  if (value instanceof Date) return Math.floor(value.getTime() / 1000)
  return typeof value === 'number' ? value : null
}

/** A row (from the file or the database) as the reading takes it */
export function storedSessionOf(row: Record<string, unknown>): StoredSession {
  return {
    id: String(row.id),
    playerId: String(row.playerId ?? ''),
    status: String(row.status),
    createdAt: seconds(row.createdAt),
    startedAt: seconds(row.startedAt),
    completedAt: seconds(row.completedAt),
    parts: jsonColumn(row.parts),
    results: jsonColumn(row.results),
  }
}

/** The sessions of a JSONL file, one row per line (blank lines skipped) */
export function sessionsFromJsonl(text: string): StoredSession[] {
  return text
    .split('\n')
    .map((line, i) => [line.trim(), i + 1] as const)
    .filter(([line]) => line.length > 0)
    .map(([line, n]) => {
      try {
        return storedSessionOf(JSON.parse(line))
      } catch (e) {
        throw new Error(`Line ${n} is not a session row: ${(e as Error).message}`)
      }
    })
}

async function sessionsFromDb(file: string, playerId: string): Promise<StoredSession[]> {
  const { censusDbFile } = await import('./census-entry')
  const { openReadOnlyDb } = await import('./census-readonly-db')
  const { eq } = await import('drizzle-orm')
  const { sessionPlans } = await import('../src/db/schema')
  const db = openReadOnlyDb(censusDbFile(file, USAGE))
  const rows = await db.select().from(sessionPlans).where(eq(sessionPlans.playerId, playerId))
  return rows.map((r) => storedSessionOf(r as unknown as Record<string, unknown>))
}

function traceLine(step: { sessionId: string; report: KidReport }): string {
  const r = step.report
  const m = (s: Parameters<typeof stateWords>[0]) => stateWords(s).padEnd(14)
  return [
    dayOf(r.asOf),
    short(step.sessionId),
    `right ${m(r.getsItRight.state)}`,
    `moves ${m(r.knowsTheMoves.state)}`,
    `steady ${m(r.steady.state)}`,
    `quick ${m(r.quick.state)}`,
    `holds ${m(r.holdsNumbers.state)}`,
    `focus: ${focusShort(r.focus)}`,
  ].join('  ')
}

/** The tool's whole output */
export function kidReportText(
  sessions: readonly StoredSession[],
  asOfDay: string | undefined,
  trace: number,
  kidId: string | undefined
): string {
  const finished = sessions
    .map((s) => s.completedAt)
    .filter((t): t is number => typeof t === 'number')
  const day = asOfDay ?? (finished.length ? dayOf(Math.max(...finished)) : undefined)
  if (!day) return 'No finished sessions, and no --as-of date: nothing to report.'
  const asOf = endOfDay(day)
  const report = kidReportAsOf(sessions, asOf)
  const who = kidId ? `Kid ${short(kidId)}` : 'Kid'
  const out = [`${who}, as of ${day}`, '', kidReportWords(report)]
  if (trace > 0) {
    const steps = walkKidReport(sessions, asOf).slice(-trace)
    out.push('', `The last ${steps.length} sessions, the marks after each`)
    for (const s of steps) out.push(`  ${traceLine(s)}`)
  }
  return out.join('\n')
}

async function main(): Promise<void> {
  const args = parseKidReportArgs(process.argv.slice(2))
  const sessions = args.sessions
    ? sessionsFromJsonl(readFileSync(args.sessions, 'utf8'))
    : await sessionsFromDb(args.db, args.player as string)
  const kidId = args.player ?? sessions.find((s) => s.playerId)?.playerId
  console.log(kidReportText(sessions, args.asOf, args.trace, kidId))
}

if (process.argv[1]?.endsWith('kid-report.ts')) {
  main().then(
    () => process.exit(0),
    (err) => {
      console.error(err instanceof Error ? err.message : err)
      process.exit(1)
    }
  )
}
