/**
 * Number size census, its core (number size N9.4): which kids each rule
 * would open the size level for. Reads only, through `@/db`; the entry
 * (`number-size-census.ts`) points `@/db` at a read-only connection to a
 * local database file before this module loads.
 *
 * One row per kid (not archived, with at least one completed session) per
 * presentation (Abacus, Visualize, Linear): the solid skills (count, the
 * frontier's name, solid of total), the length window (right of count, on
 * problems of `minTerms` or more numbers), the entry's answer and code, the
 * level the saved plan would run at and whether the part would stretch, the kid's
 * current term range (the newest completed session's), the widest answer
 * worked, and the rods. The rules run at the flag's stored config when the
 * database has the flag, else at the defaults.
 */

import { and, desc, eq } from 'drizzle-orm'
import { db, schema } from '../src/db'
import type { SessionPart } from '../src/db/schema/session-plans'
import { abacusRodsOf } from '../src/lib/curriculum/abacus-rods'
import { computeBktFromHistory } from '../src/lib/curriculum/bkt'
import { BKT_INTEGRATION_CONFIG } from '../src/lib/curriculum/config'
import { resolveLinearEntryPolicy } from '../src/lib/curriculum/linear-entry-policy'
import { explainLinearReadiness } from '../src/lib/curriculum/linear-readiness'
import { widestAnswerDigitsOf } from '../src/lib/curriculum/parts/arithmetic/facts'
import { arithmeticPresentationOf } from '../src/lib/curriculum/parts/arithmetic/presentations'
import { loadPacedHistoryRows } from '../src/lib/curriculum/parts/arithmetic/presentations/paced/history-query'
import {
  lengthWindowOf,
  parseSizeConfig,
  SIZE_FLAG,
  SIZE_PRESENTATIONS,
  type SizeConfig,
  type SizePresentation,
} from '../src/lib/curriculum/parts/arithmetic/size/entry'
import { sizeContextOf, sizePlanOf } from '../src/lib/curriculum/parts/arithmetic/size/planner'
import {
  getAllSkillMastery,
  getLinearReadinessVetoes,
} from '../src/lib/curriculum/progress-manager'
import { getRecentSessionResults } from '../src/lib/curriculum/session-history'
import { loadPreferences, planOfPreferences } from '../src/lib/curriculum/plan/preferences'
import { settingsOf } from '../src/lib/curriculum/plan/practice-plan'
import type { PracticePlan } from '../src/db/schema/player-session-preferences'

/** The settings of the kid's plan's part of a presentation, as the planner reads them */
function settingsOfPlan(plan: PracticePlan, presentation: string): unknown {
  const part = plan.parts.find((p) => p.kind === 'arithmetic' && p.presentation === presentation)
  return part ? settingsOf(part) : undefined
}

export interface CensusRow {
  playerId: string
  name: string
  presentation: SizePresentation
  solidCount: number
  frontier: string
  /** `ready` or the entry's code */
  entry: string
  lengthWindow: { right: number; count: number }
  /** The level the kid's saved plan would run at (history, nudges, caps), and the cap */
  level: number
  cap: number
  /** Would a part of this presentation stretch, and to how many digits */
  stretchDigits: number | null
  /** The newest completed session's term range for this presentation, if it ran one */
  termRange: string
  widestAnswerDigits: number | null
  rods: number
}

/** A stored flag row's config, without the flag cache (a read of one row) */
async function storedFlag(key: string): Promise<{ enabled: boolean; config: unknown } | null> {
  const rows = await db
    .select()
    .from(schema.featureFlags)
    .where(eq(schema.featureFlags.key, key))
    .limit(1)
  const row = rows[0]
  if (!row) return null
  let config: unknown = row.config
  if (typeof config === 'string') {
    try {
      config = JSON.parse(config)
    } catch {
      config = null
    }
  }
  return { enabled: row.enabled, config }
}

/** The kids the census reads: not archived, with a completed session */
async function kids(only?: string): Promise<{ id: string; name: string }[]> {
  const players = await db
    .select({ id: schema.players.id, name: schema.players.name })
    .from(schema.players)
    .where(only ? eq(schema.players.id, only) : eq(schema.players.isArchived, false))
  const out: { id: string; name: string }[] = []
  for (const p of players) {
    const done = await db
      .select({ id: schema.sessionPlans.id })
      .from(schema.sessionPlans)
      .where(
        and(eq(schema.sessionPlans.playerId, p.id), eq(schema.sessionPlans.status, 'completed'))
      )
      .limit(1)
    if (done.length > 0) out.push(p)
  }
  return out
}

/** The newest completed session's term range per presentation (`termCountExplanation.finalRange`) */
async function termRangesOf(playerId: string): Promise<Map<string, string>> {
  const rows = await db
    .select({ parts: schema.sessionPlans.parts })
    .from(schema.sessionPlans)
    .where(
      and(eq(schema.sessionPlans.playerId, playerId), eq(schema.sessionPlans.status, 'completed'))
    )
    .orderBy(desc(schema.sessionPlans.completedAt))
    .limit(1)
  const ranges = new Map<string, string>()
  for (const part of (rows[0]?.parts ?? []) as SessionPart[]) {
    const range = part.slots?.[0]?.termCountExplanation?.finalRange
    const presentation = arithmeticPresentationOf(part)
    if (range && !ranges.has(presentation)) ranges.set(presentation, `${range.min}-${range.max}`)
  }
  return ranges
}

/** The census rows of one kid */
async function rowsOf(
  kid: { id: string; name: string },
  config: SizeConfig,
  linear: { enabled: boolean; config: unknown } | null
): Promise<CensusRow[]> {
  const linearOn = linear?.enabled ?? false
  const linearConfig = linear?.config
  const [skillMastery, history, vetoes, rows, rodsRead, termRanges, prefs] = await Promise.all([
    getAllSkillMastery(kid.id),
    getRecentSessionResults(kid.id, BKT_INTEGRATION_CONFIG.sessionHistoryDepth),
    getLinearReadinessVetoes(kid.id),
    loadPacedHistoryRows(kid.id),
    abacusRodsOf(kid.id),
    termRangesOf(kid.id),
    loadPreferences(kid.id),
  ])
  const explanation = explainLinearReadiness({
    skillMastery,
    problemHistory: history,
    bktResults:
      history.length > 0
        ? new Map(computeBktFromHistory(history).skills.map((s) => [s.skillId, s]))
        : undefined,
    vetoedCategories: vetoes,
    policy: resolveLinearEntryPolicy(linearConfig),
  })
  // The count is what sizes the ladder; where it came from is the start screen's
  const rods = rodsRead.count
  const plan = planOfPreferences(prefs).plan
  const size = sizeContextOf({
    config,
    rods,
    rodsSaved: rodsRead.saved,
    rows,
    explanation,
    skillMastery,
    linearReadySkillIds: linearOn ? explanation.readySkillIds : null,
    history,
    abacusSettings: settingsOfPlan(plan, 'abacus'),
  })
  const frontier = explanation.frontier
  return SIZE_PRESENTATIONS.map((presentation) => {
    const entry = size.entries[presentation]
    const level = sizePlanOf(size, presentation, settingsOfPlan(plan, presentation))
    return {
      playerId: kid.id,
      name: kid.name,
      presentation,
      solidCount: size.solidSkillIds.size,
      frontier: frontier ? `${frontier.name} ${frontier.solidCount} of ${frontier.total}` : '-',
      entry: entry.ready ? 'ready' : entry.code,
      lengthWindow: lengthWindowOf(history, presentation, config.minTerms),
      level: level.level,
      cap: level.cap,
      stretchDigits: level.stretchDigits,
      termRange: termRanges.get(presentation) ?? '-',
      widestAnswerDigits: widestAnswerDigitsOf(history) ?? null,
      rods,
    }
  })
}

/** Every kid's rows (or one kid's), at the flag's stored config else the defaults */
export async function numberSizeCensus(only?: string): Promise<{
  config: SizeConfig
  rows: CensusRow[]
}> {
  const [sizeFlag, linearFlag] = await Promise.all([
    storedFlag(SIZE_FLAG),
    storedFlag('linear_readiness.enabled'),
  ])
  const config = parseSizeConfig(sizeFlag?.config)
  const rows: CensusRow[] = []
  // The level each row shows is the one the kid's saved plan would run at:
  // the history, the plan's nudges, the rods and Abacus's cap
  for (const kid of await kids(only)) rows.push(...(await rowsOf(kid, config, linearFlag)))
  return { config, rows }
}

const COLUMNS = [
  'kid',
  'presentation',
  'solid',
  'frontier',
  'long right/count',
  'entry',
  'level/cap',
  'stretch',
  'terms',
  'widest answer',
  'rods',
] as const

export function formatCensus(config: SizeConfig, rows: readonly CensusRow[]): string {
  const table = rows.map((r) => [
    `${r.name} (${r.playerId})`,
    r.presentation,
    String(r.solidCount),
    r.frontier,
    `${r.lengthWindow.right}/${r.lengthWindow.count}`,
    r.entry,
    `${r.level}/${r.cap}`,
    r.stretchDigits === null ? '-' : `${r.stretchDigits}-digit`,
    r.termRange,
    r.widestAnswerDigits === null ? '-' : String(r.widestAnswerDigits),
    String(r.rods),
  ])
  const widths = COLUMNS.map((c, i) => Math.max(c.length, ...table.map((row) => row[i].length)))
  const line = (cells: readonly string[]) => cells.map((c, i) => c.padEnd(widths[i])).join('  ')
  const kidsCount = new Set(rows.map((r) => r.playerId)).size
  const opened = (p: SizePresentation) =>
    rows.filter((r) => r.presentation === p && r.stretchDigits !== null).length
  const held = (code: string) =>
    new Set(rows.filter((r) => r.entry === code).map((r) => r.playerId))
  return [
    `Number size census: stretchShare ${config.stretchShare}, minTerms ${config.minTerms}; ${kidsCount} kids`,
    `Would stretch: abacus ${opened('abacus')}, visualization ${opened('visualization')}, linear ${opened('linear')}`,
    `Held back somewhere by solid skills: ${held('no-solid-skills').size}; by length: ${held('length').size}; by rods (abacus cap 1): ${new Set(rows.filter((r) => r.presentation === 'abacus' && r.cap < 2).map((r) => r.playerId)).size}`,
    '',
    line(COLUMNS),
    ...table.map(line),
  ].join('\n')
}
