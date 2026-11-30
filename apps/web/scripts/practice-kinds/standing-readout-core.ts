/**
 * The standing readout, its core (multiply-divide §4.4, T20): for every kid,
 * where they would stand in each practice kind if its flag were on. Reads
 * only, through `@/db`; the entry (`standing-readout.ts`) points `@/db` at a
 * read-only connection to a local database file, and the flags at "every
 * flag on", before this module loads.
 *
 * Every kind comes through the planner registry, as a session's build and
 * `/offers` reach it: `loadPlanners` loads every registered planner's
 * context (all kinds on, whatever the flags say) and composes the kid's
 * facts across them, then `standingOf` and `levelOf` ask each kind. A kind
 * registered later appears here with no change. One row per kid per
 * presentation of each kind (Multiply, Divide and Times tables have one; the
 * level is the one the kid's saved plan would run at, with its nudge).
 */

import { eq, inArray } from 'drizzle-orm'
import { db, schema } from '../../src/db'
import type { KidFacts, LevelInfo, Standing } from '../../src/lib/curriculum/parts/kind'
import {
  levelOf,
  loadPlanners,
  partPlanners,
  standingOf,
} from '../../src/lib/curriculum/parts/planner-registry'
import { partKinds } from '../../src/lib/curriculum/parts/registry'
import { planKey, settingsOf } from '../../src/lib/curriculum/plan/practice-plan'
import { loadPreferences, planOfPreferences } from '../../src/lib/curriculum/plan/preferences'

/** Every kind on: the readout answers "if this were on" */
const ALL_ON = () => true

/** The facts that decide the standings and levels, as the readout shows them */
export interface ReadoutFacts {
  /** `KidFacts.abacusRods`, as arithmetic publishes it */
  rods: number
  /** Whether the rods are the kid's own saved "my abacus" (else the account's setting or the default) */
  rodsSaved: boolean
  /** Multiply's level from its history; null with none (Divide reads it as 1) */
  multiplyLevel: number | null
  /** Times tables lines known and shaky; null without a Times tables history */
  tableFacts: { known: number; shaky: number } | null
}

export interface ReadoutRow {
  playerId: string
  name: string
  /** The kind's id (`multiply`), and the presentation's (one row each) */
  kind: string
  presentation: string
  /** The presentation's name on screen (`Multiply`) */
  kindName: string
  standing: {
    state: 'ready' | 'not yet' | 'looks mastered'
    /** The sentence a grown-up sees (not-yet's reason, looks-mastered's detail) */
    reason: string | null
    /** The start screen's `done of total` */
    progress: { done: number; of: number } | null
  }
  /** The level the kid would start at; null for a kind without a ladder */
  level: Pick<LevelInfo, 'level' | 'of' | 'label' | 'note' | 'max'> | null
  facts: ReadoutFacts
}

/** A planner's presentations, as the part registry names them (the kind's id when it has none) */
function presentationsOf(kind: string): { id: string; label: string }[] {
  const presentations = partKinds.get(kind)?.presentations
  return presentations && presentations.size > 0
    ? [...presentations.values()].map((p) => ({ id: p.id, label: p.label }))
    : [{ id: kind, label: kind }]
}

/** The kinds the readout shows: the registered planners, or the named ones (each must be one) */
export function readoutKinds(only: readonly string[] = []): string[] {
  const known = [...partPlanners.keys()]
  const unknown = only.filter((k) => !known.includes(k))
  if (unknown.length > 0) {
    throw new Error(`No planner for ${unknown.join(', ')}; the kinds are ${known.join(', ')}`)
  }
  return only.length > 0 ? known.filter((k) => only.includes(k)) : known
}

/** The kids: every player not archived, or the named ones (archived or not), by name */
async function kids(only: readonly string[]): Promise<{ id: string; name: string }[]> {
  const players = await db
    .select({ id: schema.players.id, name: schema.players.name })
    .from(schema.players)
    .where(
      only.length > 0 ? inArray(schema.players.id, [...only]) : eq(schema.players.isArchived, false)
    )
  const missing = only.filter((id) => !players.some((p) => p.id === id))
  if (missing.length > 0) throw new Error(`No player ${missing.join(', ')}`)
  return players.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
}

/** Whether the kid's own saved "my abacus" gives the rods the facts carry */
async function rodsSaved(playerId: string, rods: number): Promise<boolean> {
  const [row] = await db
    .select({ columns: schema.playerAbacusIdentity.columns })
    .from(schema.playerAbacusIdentity)
    .where(eq(schema.playerAbacusIdentity.playerId, playerId))
    .limit(1)
  return row?.columns === rods
}

function standingRow(standing: Standing): ReadoutRow['standing'] {
  switch (standing.state) {
    case 'ready':
      return { state: 'ready', reason: null, progress: null }
    case 'not-yet':
      return { state: 'not yet', reason: standing.reason, progress: standing.progress ?? null }
    case 'looks-mastered':
      return { state: 'looks mastered', reason: standing.detail, progress: null }
  }
}

async function factsRow(playerId: string, facts: KidFacts): Promise<ReadoutFacts> {
  // Arithmetic publishes the rods from both of its loads; 4 is the leaf's own default
  const rods = facts.abacusRods ?? 4
  return {
    rods,
    rodsSaved: await rodsSaved(playerId, rods),
    multiplyLevel: facts.multiplyLevel ?? null,
    tableFacts: facts.tableFacts
      ? { known: facts.tableFacts.known.length, shaky: facts.tableFacts.shaky.length }
      : null,
  }
}

/** One kid's rows, for the given kinds */
async function rowsOf(
  kid: { id: string; name: string },
  kinds: readonly string[],
  now: Date
): Promise<ReadoutRow[]> {
  // The host's own load and composition, every kind on (Divide reads Multiply's level)
  const [loaded, prefs] = await Promise.all([
    loadPlanners(kid.id, now, undefined, ALL_ON),
    loadPreferences(kid.id),
  ])
  const plan = planOfPreferences(prefs).plan
  const facts = await factsRow(kid.id, loaded.facts)
  const rows: ReadoutRow[] = []
  for (const kind of kinds) {
    for (const presentation of presentationsOf(kind)) {
      const planned = plan.parts.find(
        (p) => planKey(p) === planKey({ kind, presentation: presentation.id })
      )
      const level = levelOf(
        loaded,
        kind,
        presentation.id,
        planned ? settingsOf(planned) : undefined
      )
      rows.push({
        playerId: kid.id,
        name: kid.name,
        kind,
        presentation: presentation.id,
        kindName: presentation.label,
        // Every kind was loaded, so each has its planner's standing
        standing: standingRow(
          standingOf(loaded, kind, presentation.id) ?? { state: 'ready' as const }
        ),
        level: level && {
          level: level.level,
          of: level.of,
          label: level.label,
          ...(level.max !== undefined ? { max: level.max } : {}),
          ...(level.note !== undefined ? { note: level.note } : {}),
        },
        facts,
      })
    }
  }
  return rows
}

export interface ReadoutOptions {
  /** Player ids; none = every player not archived */
  players?: readonly string[]
  /** Kind ids; none = every kind with a planner */
  kinds?: readonly string[]
  now?: Date
}

/** Every kid's rows (or the named kids'), for every kind with a planner (or the named kinds) */
export async function standingReadout(options: ReadoutOptions = {}): Promise<ReadoutRow[]> {
  const kinds = readoutKinds(options.kinds)
  const now = options.now ?? new Date()
  const rows: ReadoutRow[] = []
  for (const kid of await kids(options.players ?? [])) {
    rows.push(...(await rowsOf(kid, kinds, now)))
  }
  return rows
}

const COLUMNS = ['kind', 'standing', 'progress', 'level', 'why'] as const

function factsLine(facts: ReadoutFacts): string {
  const rods = `rods ${facts.rods} (${facts.rodsSaved ? 'saved' : 'none saved for this kid'})`
  const multiply =
    facts.multiplyLevel === null
      ? 'Multiply level 1 (no Multiply history)'
      : `Multiply level ${facts.multiplyLevel}`
  const tables = facts.tableFacts
    ? `table facts ${facts.tableFacts.known} known, ${facts.tableFacts.shaky} shaky`
    : 'table facts none (no Times tables history)'
  return [rods, multiply, tables].join(' · ')
}

function levelCell(level: ReadoutRow['level']): string {
  if (!level) return '-'
  const cap = level.max !== undefined ? ` (max ${level.max})` : ''
  return `${level.level} of ${level.of}${cap} · ${level.label}`
}

/** Plain text, one block per kid: the facts that decide, then a line per kind */
export function formatReadout(rows: readonly ReadoutRow[]): string {
  const byKid = new Map<string, ReadoutRow[]>()
  for (const row of rows) byKid.set(row.playerId, [...(byKid.get(row.playerId) ?? []), row])
  const cells = (r: ReadoutRow) => [
    r.kindName,
    r.standing.state,
    r.standing.progress ? `${r.standing.progress.done} of ${r.standing.progress.of}` : '-',
    levelCell(r.level),
    r.standing.reason ?? '',
  ]
  const table = rows.map(cells)
  const widths = COLUMNS.map((c, i) => Math.max(c.length, ...table.map((row) => row[i].length)))
  const line = (row: readonly string[]) =>
    `  ${row.map((c, i) => (i === row.length - 1 ? c : c.padEnd(widths[i]))).join('  ')}`.trimEnd()
  const blocks = [...byKid.values()].map((kidRows) => {
    const first = kidRows[0]
    return [
      `${first.name} (${first.playerId})`,
      `  ${factsLine(first.facts)}`,
      line(COLUMNS),
      ...kidRows.flatMap((r) => [
        line(cells(r)),
        ...(r.level?.note ? [`  ${' '.repeat(widths[0])}  note: ${r.level.note}`] : []),
      ]),
    ].join('\n')
  })
  const kinds = [...new Set(rows.map((r) => r.kind))]
  return [
    `Standing readout: ${byKid.size} kids; kinds ${kinds.join(', ') || '-'}; every flag read as on, so a kind that waits on another (Divide on Multiply) needs that kind's switch on too`,
    ...blocks,
  ].join('\n\n')
}
