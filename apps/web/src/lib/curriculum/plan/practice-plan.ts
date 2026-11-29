/**
 * The practice plan's pure edits and derivations (practice-kinds A28.1–A28.3,
 * A28.11 "Game marks on insert and remove").
 *
 * A plan is saved with the kid and used until a grown-up changes it
 * (`PlayerSessionPreferencesConfig.plan`). Until the first change it is
 * derived from today's `partWeights` at every read (`planFromWeights`); an
 * older tab's start request derives one from its body (`planFromLegacy`).
 * The screen's edits (`moveMinute`, `addPart`, `removePart`) work in minutes:
 * the first one turns shares into minutes (`normalizeToMinutes`).
 *
 * Kind-blind: a part's family and order come from the registry
 * (`parts/registry.ts`, each kind's presentations). Client-safe and pure.
 */

import type { PlanPart, PracticePlan } from '@/db/schema/player-session-preferences'
import { FAMILY_ORDER, type Presentation } from '../parts/kind'
import { partKinds } from '../parts/registry'
import { FLOOR_MINUTES, FLOOR_TOLERANCE } from './minutes'

/** Today's three arithmetic presentations, as `partWeights` and the legacy body key them. */
export type LegacyPartKey = 'abacus' | 'visualization' | 'linear'
export const LEGACY_PART_KEYS: readonly LegacyPartKey[] = ['abacus', 'visualization', 'linear']
export type LegacyWeights = Record<LegacyPartKey, number>
export type LegacyEnabled = Partial<Record<LegacyPartKey, boolean>>

const ARITHMETIC = 'arithmetic'

/**
 * Whether a value has the shape of a `PracticePlan` (the planner checks the
 * kinds): the plans route's body check, the preferences PUT's, and the read
 * of a stored plan, which treats one without it as absent.
 */
export function isPracticePlanBody(value: unknown): value is PracticePlan {
  if (typeof value !== 'object' || value === null) return false
  const parts = (value as { parts?: unknown }).parts
  if (!Array.isArray(parts)) return false
  return parts.every((part) => {
    if (typeof part !== 'object' || part === null) return false
    const p = part as Record<string, unknown>
    return (
      typeof p.kind === 'string' &&
      typeof p.presentation === 'string' &&
      typeof p.share === 'number' &&
      Number.isFinite(p.share) &&
      p.share > 0 &&
      typeof p.gameAfter === 'boolean'
    )
  })
}

/** A plan part's key: unique in a plan (A28.1). */
export function planKey(part: Pick<PlanPart, 'kind' | 'presentation'>): string {
  return `${part.kind}:${part.presentation}`
}

/** The registered presentation of a plan part, or undefined for one this image does not know. */
export function presentationOfPlanPart(
  part: Pick<PlanPart, 'kind' | 'presentation'>
): Presentation | undefined {
  return partKinds.get(part.kind)?.presentations.get(part.presentation)
}

/** Sort key of a registered part (A28.2a): family, then kind in registry order, then the kind's own order. */
function orderOf(part: Pick<PlanPart, 'kind' | 'presentation'>): [number, number, number] | null {
  const kinds = [...partKinds.keys()]
  const kindIndex = kinds.indexOf(part.kind)
  if (kindIndex < 0) return null
  const presentations = [...(partKinds.get(part.kind)?.presentations.values() ?? [])]
  const presentationIndex = presentations.findIndex((p) => p.id === part.presentation)
  if (presentationIndex < 0) return null
  const familyIndex = FAMILY_ORDER.indexOf(presentations[presentationIndex].family)
  return [familyIndex, kindIndex, presentationIndex]
}

function compareOrder(a: [number, number, number], b: [number, number, number]): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2]
}

/** A part `canonicalize` left out, and why (traced as the plan's `satOut`, A28.9). */
export interface DroppedPart {
  key: string
  reason: 'unknown' | 'off'
  detail?: string
}

export interface CanonicalPlan {
  plan: PracticePlan
  dropped: DroppedPart[]
}

/**
 * The plan in canonical order (A28.2a), with what cannot run dropped: a key
 * this image does not register (`unknown`), a repeated key, a share that is
 * not a positive number, and a part whose kind or presentation is turned off
 * (`off`). A part's
 * settings the kind refuses are dropped (the kind's defaults then apply).
 */
export function canonicalize(
  plan: PracticePlan,
  isKindOn: (kind: string, presentation?: string) => boolean = () => true
): CanonicalPlan {
  const dropped: DroppedPart[] = []
  const seen = new Set<string>()
  const kept: { part: PlanPart; order: [number, number, number] }[] = []
  for (const part of plan.parts) {
    const key = planKey(part)
    const order = orderOf(part)
    if (!order) {
      dropped.push({ key, reason: 'unknown' })
      continue
    }
    if (seen.has(key)) {
      dropped.push({ key, reason: 'unknown', detail: 'repeated' })
      continue
    }
    if (typeof part.share !== 'number' || !Number.isFinite(part.share) || part.share <= 0) {
      dropped.push({ key, reason: 'unknown', detail: 'share' })
      continue
    }
    if (!isKindOn(part.kind, part.presentation)) {
      dropped.push({ key, reason: 'off' })
      continue
    }
    seen.add(key)
    const presentation = presentationOfPlanPart(part)
    const out: PlanPart = {
      kind: part.kind,
      presentation: part.presentation,
      share: part.share,
      gameAfter: part.gameAfter !== false,
    }
    if (part.settings !== undefined && presentation?.settings) {
      const parsed = presentation.settings.parse(part.settings)
      if (parsed !== null) out.settings = parsed
    }
    kept.push({ part: out, order })
  }
  kept.sort((a, b) => compareOrder(a.order, b.order))
  return { plan: { parts: kept.map((k) => k.part) }, dropped }
}

/** A part's settings as the kind reads them: the stored value when the kind accepts it, else its defaults. */
export function settingsOf<S>(part: PlanPart): S | undefined {
  const presentation = presentationOfPlanPart(part)
  if (!presentation?.settings) return undefined
  if (part.settings === undefined) return presentation.settings.defaults as S
  const parsed = presentation.settings.parse(part.settings)
  return (parsed ?? presentation.settings.defaults) as S
}

/** An arithmetic plan part for one of today's three presentations. */
function arithmeticPart(presentation: LegacyPartKey, share: number): PlanPart {
  return { kind: ARITHMETIC, presentation, share, gameAfter: true }
}

/**
 * The plan derived from today's `partWeights` (A28.1): one part per key with
 * weight > 0, in canonical order, its share the weight, a game after it.
 */
export function planFromWeights(partWeights: LegacyWeights): PracticePlan {
  return {
    parts: LEGACY_PART_KEYS.filter((key) => partWeights[key] > 0).map((key) =>
      arithmeticPart(key, partWeights[key])
    ),
  }
}

/**
 * `partWeights` projected from a plan (A28.1): each of today's keys gets its
 * part's share when the part is in the plan, else 0. What an older tab's
 * dialog reads.
 */
export function weightsFromPlan(plan: PracticePlan): LegacyWeights {
  const weights: LegacyWeights = { abacus: 0, visualization: 0, linear: 0 }
  for (const part of plan.parts) {
    if (part.kind !== ARITHMETIC) continue
    if ((LEGACY_PART_KEYS as readonly string[]).includes(part.presentation)) {
      weights[part.presentation as LegacyPartKey] = part.share
    }
  }
  return weights
}

/**
 * The plan an older start request means (A28.1): the parts its
 * `enabledParts` turns on (all three when it sends none; a key it leaves out
 * is off, as `generateSessionPlan` has always read it), each with its weight
 * as sent. No stored plan is read.
 */
export function planFromLegacy(
  enabledParts: LegacyEnabled | undefined,
  partTimeWeights: LegacyWeights
): PracticePlan {
  const enabled = enabledParts ?? { abacus: true, visualization: true, linear: true }
  return {
    parts: LEGACY_PART_KEYS.filter((key) => enabled[key] === true).map((key) =>
      arithmeticPart(key, partTimeWeights[key])
    ),
  }
}

// ============================================================================
// The screen's edits (A28.3), in minutes
// ============================================================================

function totalShare(plan: PracticePlan): number {
  let total = 0
  for (const part of plan.parts) total += part.share
  return total
}

/**
 * Every share as minutes: `durationMinutes × (share / Σ every share)`, the
 * plain split over every part, sitting out or not, with no floor. A no-op
 * when the shares already sum to the length.
 */
export function normalizeToMinutes(plan: PracticePlan, durationMinutes: number): PracticePlan {
  const total = totalShare(plan)
  if (Math.abs(total - durationMinutes) < FLOOR_TOLERANCE) return plan
  return {
    parts: plan.parts.map((part) => ({
      ...part,
      share: durationMinutes * (part.share / total),
    })),
  }
}

/** The index of the longest part other than `except` (ties: the earlier); -1 when there is none. */
function longestOther(plan: PracticePlan, except: number): number {
  let best = -1
  plan.parts.forEach((part, i) => {
    if (i === except) return
    if (best < 0 || part.share > plan.parts[best].share) best = i
  })
  return best
}

export type MinuteDirection = 1 | -1

/**
 * Whether `±` on this part can move a minute: `+` takes one from the longest
 * other part, which must keep the floor; `−` gives one to it, and this part
 * must keep the floor. A one-part plan has neither.
 */
export function canMoveMinute(
  plan: PracticePlan,
  key: string,
  direction: MinuteDirection,
  durationMinutes: number
): boolean {
  const minutes = normalizeToMinutes(plan, durationMinutes)
  const index = minutes.parts.findIndex((p) => planKey(p) === key)
  if (index < 0) return false
  const other = longestOther(minutes, index)
  if (other < 0) return false
  const giver = direction === 1 ? minutes.parts[other] : minutes.parts[index]
  return giver.share - 1 >= FLOOR_MINUTES - FLOOR_TOLERANCE
}

/** `±` on a part: one minute between it and the longest other part. Unchanged when disabled. */
export function moveMinute(
  plan: PracticePlan,
  key: string,
  direction: MinuteDirection,
  durationMinutes: number
): PracticePlan {
  if (!canMoveMinute(plan, key, direction, durationMinutes)) return plan
  const minutes = normalizeToMinutes(plan, durationMinutes)
  const index = minutes.parts.findIndex((p) => planKey(p) === key)
  const other = longestOther(minutes, index)
  return {
    parts: minutes.parts.map((part, i) => {
      if (i === index) return { ...part, share: part.share + direction }
      if (i === other) return { ...part, share: part.share - direction }
      return part
    }),
  }
}

/** Where `part` goes in canonical order among the plan's parts. */
function insertionIndex(plan: PracticePlan, part: PlanPart): number {
  const order = orderOf(part)
  if (!order) return plan.parts.length
  const index = plan.parts.findIndex((p) => {
    const o = orderOf(p)
    return o !== null && compareOrder(o, order) > 0
  })
  return index < 0 ? plan.parts.length : index
}

function familyOf(part: PlanPart): string | undefined {
  return presentationOfPlanPart(part)?.family
}

/**
 * The minutes a new part would take from the longest part (A28.3):
 * `min(startingMinutes, longestOther − FLOOR_MINUTES)`; under the floor, no
 * part has minutes to give and the new part joins taking nothing (`addPart`).
 * With no part to take from, its starting minutes.
 */
export function addPartMinutes(
  plan: PracticePlan,
  startingMinutes: number,
  durationMinutes: number
): number {
  const minutes = normalizeToMinutes(plan, durationMinutes)
  const longest = longestOther(minutes, -1)
  if (longest < 0) return startingMinutes
  return Math.min(startingMinutes, minutes.parts[longest].share - FLOOR_MINUTES)
}

/**
 * The plan with `part` added at its canonical place, its minutes taken from
 * the longest part, and the game marks moved (A28.11): when a part of its
 * family precedes it, that part's game moves to the new part and the
 * predecessor gets none; else when one follows, the new part gets none; else
 * it gets one. Unchanged when the key is already there.
 *
 * Adding always adds (A30, review E): when no part has the floor's minutes
 * to give, the new part joins with a share worth the floor and takes nothing. At this
 * length it then sits out as too short (the smallest, latest part), the
 * others keep their minutes; at a longer length it runs.
 */
export function addPart(
  plan: PracticePlan,
  part: Omit<PlanPart, 'share' | 'gameAfter'>,
  startingMinutes: number,
  durationMinutes: number
): PracticePlan {
  if (plan.parts.some((p) => planKey(p) === planKey(part))) return plan
  // Less than the floor would leave the new part sitting out anyway: take nothing
  const take = addPartMinutes(plan, startingMinutes, durationMinutes)
  const gives = take >= FLOOR_MINUTES - FLOOR_TOLERANCE
  const minutes = plan.parts.length > 0 ? normalizeToMinutes(plan, durationMinutes) : plan
  const longest = gives ? longestOther(minutes, -1) : -1
  const parts = minutes.parts.map((p, i) => (i === longest ? { ...p, share: p.share - take } : p))
  const added: PlanPart = { ...part, share: gives ? take : FLOOR_MINUTES, gameAfter: true }
  const at = insertionIndex({ parts }, added)
  const family = familyOf(added)
  const before = parts[at - 1]
  const after = parts[at]
  if (before && familyOf(before) === family) {
    added.gameAfter = before.gameAfter
    parts[at - 1] = { ...before, gameAfter: false }
  } else if (after && familyOf(after) === family) {
    added.gameAfter = false
  }
  parts.splice(at, 0, added)
  return { parts }
}

/**
 * The plan without the part of `key`: its minutes go to the longest other
 * part, and a game on either side of it survives (the predecessor keeps a
 * game when either it or the removed part had one). The sole part is never
 * removed.
 */
export function removePart(plan: PracticePlan, key: string, durationMinutes: number): PracticePlan {
  const minutes = normalizeToMinutes(plan, durationMinutes)
  const index = minutes.parts.findIndex((p) => planKey(p) === key)
  if (index < 0 || minutes.parts.length <= 1) return plan
  const removed = minutes.parts[index]
  const other = longestOther(minutes, index)
  const parts = minutes.parts.map((p, i) => {
    let next = p
    if (i === other) next = { ...next, share: next.share + removed.share }
    if (i === index - 1) next = { ...next, gameAfter: next.gameAfter || removed.gameAfter }
    return next
  })
  parts.splice(index, 1)
  return { parts }
}

/**
 * The plan with the game after the part of `key` turned on or off (the
 * start screen's game mark, A28.4). Shares and order are untouched; an
 * unknown key leaves the plan as it is.
 */
export function setGameAfter(plan: PracticePlan, key: string, gameAfter: boolean): PracticePlan {
  if (!plan.parts.some((p) => planKey(p) === key)) return plan
  return { parts: plan.parts.map((p) => (planKey(p) === key ? { ...p, gameAfter } : p)) }
}

/**
 * The plan with the part of `key` holding `settings` (the kind's own, A28.7;
 * the server checks them with the kind's `parse`). Shares, order and game
 * marks are untouched; an unknown key leaves the plan as it is.
 */
export function setPartSettings(plan: PracticePlan, key: string, settings: unknown): PracticePlan {
  if (!plan.parts.some((p) => planKey(p) === key)) return plan
  return { parts: plan.parts.map((p) => (planKey(p) === key ? { ...p, settings } : p)) }
}
