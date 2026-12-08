#!/usr/bin/env npx tsx
/**
 * The per-kid report in plain words, as of any date: the reading module
 * (`src/lib/curriculum/kid-report/reading.ts`) and its words (`words.ts`),
 * printed. Prints no child's name and at most the first four characters of
 * any id.
 *
 * Usage:
 *   npx tsx scripts/kid-report.ts --sessions <path.jsonl> [--as-of YYYY-MM-DD] [--tz <zone>] [--trace <n>]
 *   npx tsx scripts/kid-report.ts --player <id> [--db <file>] [--as-of YYYY-MM-DD] [--tz <zone>] [--trace <n>]
 *
 * --sessions  one kid's finished sessions, one `session_plans` row per line
 *             as JSON: id, playerId, status, createdAt, startedAt,
 *             completedAt (seconds since the epoch), parts, results (the
 *             stored JSON). No database is opened. A file holding more
 *             than one player is refused; a line that will not parse is
 *             named by its number, never quoted.
 * --player    the kid's sessions from a local SQLite file (default
 *             data/sqlite.db), opened READ-ONLY; anything that is not a
 *             local file is refused. DATABASE_URL is ignored.
 * --as-of     the report as of the end of that day in the time zone;
 *             default the day of the kid's last finished session.
 * --tz        the reader's time zone (IANA name, e.g. America/Chicago):
 *             every day printed and --as-of are in it. Default: this
 *             machine's zone.
 * --trace n   after the report, one line per session for the last n
 *             sessions: date, the five marks, the focus.
 *
 * When a move is the focus, its card follows the report: the plain name,
 * the sum to try, each step with its caption, what is happening, what to say.
 */

import { readFileSync } from 'node:fs'
import type { StoredSession } from '../src/lib/curriculum/kid-report/answers'
import {
  kidReportAsOf,
  type KidReport,
  walkKidReport,
} from '../src/lib/curriculum/kid-report/reading'
import {
  dayIn,
  focusCard,
  focusShort,
  kidReportWords,
  moveCardWords,
  stateWords,
} from '../src/lib/curriculum/kid-report/words'

const USAGE =
  'kid-report.ts (--sessions <path.jsonl> | --player <id> [--db <file>]) [--as-of YYYY-MM-DD] [--tz <zone>] [--trace <n>]'

export interface KidReportArgs {
  sessions?: string
  player?: string
  db: string
  asOf?: string
  /** IANA time zone; undefined = this machine's */
  tz?: string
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
    else if (flag === '--tz') args.tz = need()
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
  if (args.tz !== undefined) {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: args.tz })
    } catch {
      throw new Error(`--tz takes a time zone name such as America/Chicago: ${USAGE}`)
    }
  }
  return args
}

/** This machine's time zone */
export function machineTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone
}

/** The zone's offset from UTC at a moment, in seconds */
function offsetAt(seconds: number, timeZone: string): number {
  const p = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(new Date(seconds * 1000))
  const n = (type: string) => Number(p.find((x) => x.type === type)?.value)
  const asUtc = Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'), n('second'))
  return asUtc / 1000 - seconds
}

/** The last second of a day in a time zone, in seconds since the epoch */
export function endOfDay(day: string, timeZone = 'UTC'): number {
  const [y, m, d] = day.split('-').map(Number)
  const nextMidnightAsUtc = Date.UTC(y, m - 1, d + 1) / 1000
  // The zone's midnight: shift by the offset, then again by the offset there
  let t = nextMidnightAsUtc - offsetAt(nextMidnightAsUtc, timeZone)
  t = nextMidnightAsUtc - offsetAt(t, timeZone)
  return t - 1
}

/** A moment's day in a time zone, YYYY-MM-DD */
export function dayOf(seconds: number, timeZone = 'UTC'): string {
  const { y, m, d } = dayIn(seconds, timeZone)
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}
const short = (id: string) => id.slice(0, 4)

/** A JSON column as stored; text that will not parse is kept as it is, so the reading finds it unreadable */
function jsonColumn(value: unknown): unknown {
  if (typeof value !== 'string') return value
  try {
    return JSON.parse(value)
  } catch {
    return value
  }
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
      let row: unknown
      try {
        row = JSON.parse(line)
      } catch {
        row = undefined
      }
      // By number only: the line itself is never quoted
      if (typeof row !== 'object' || row === null || Array.isArray(row)) {
        throw new Error(`Line ${n} is not a session row.`)
      }
      return storedSessionOf(row as Record<string, unknown>)
    })
}

/** A file of one kid only: more than one player is refused, with how many */
export function onePlayer(sessions: readonly StoredSession[]): StoredSession[] {
  const players = new Set(sessions.map((s) => s.playerId))
  if (players.size > 1) {
    throw new Error(
      `The file holds sessions of ${players.size} players; give it one kid's sessions only.`
    )
  }
  return [...sessions]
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

function traceLine(step: { sessionId: string; report: KidReport }, timeZone: string): string {
  const r = step.report
  const m = (s: Parameters<typeof stateWords>[0]) => stateWords(s).padEnd(14)
  return [
    dayOf(r.asOf, timeZone),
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
  kidId: string | undefined,
  timeZone = 'UTC'
): string {
  const finished = sessions
    .filter((s) => s.status === 'completed')
    .map((s) => s.completedAt)
    .filter((t): t is number => typeof t === 'number')
  const day = asOfDay ?? (finished.length ? dayOf(Math.max(...finished), timeZone) : undefined)
  if (!day) return 'No finished sessions, and no --as-of date: nothing to report.'
  const asOf = endOfDay(day, timeZone)
  const report = kidReportAsOf(sessions, asOf)
  const who = kidId ? `Kid ${short(kidId)}` : 'Kid'
  const out = [`${who}, as of ${day} (${timeZone})`, '', kidReportWords(report, { timeZone })]
  const card = focusCard(report.focus)
  if (card) out.push('', 'The move to teach', moveCardWords(card))
  if (trace > 0) {
    const steps = walkKidReport(sessions, asOf).slice(-trace)
    out.push('', `The last ${steps.length} sessions, the marks after each`)
    for (const s of steps) out.push(`  ${traceLine(s, timeZone)}`)
  }
  return out.join('\n')
}

async function main(): Promise<void> {
  const args = parseKidReportArgs(process.argv.slice(2))
  const sessions = args.sessions
    ? onePlayer(sessionsFromJsonl(readFileSync(args.sessions, 'utf8')))
    : await sessionsFromDb(args.db, args.player as string)
  const kidId = args.player ?? sessions.find((s) => s.playerId)?.playerId
  console.log(kidReportText(sessions, args.asOf, args.trace, kidId, args.tz ?? machineTimeZone()))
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
