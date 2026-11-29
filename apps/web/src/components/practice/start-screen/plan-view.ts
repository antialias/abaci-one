/**
 * What the start screen draws of a plan (practice-kinds A28.11), worked out
 * from the plan on screen and `/offers` alone: each part's minutes and why a
 * part sits out, the runs of parts the strip keeps on one line, the dialog's
 * width and the estimate of problems.
 *
 * Pure and client-safe. The minutes are `allotMinutes` over the parts whose
 * standing is not `not-yet`, in the plan's order: what the session will
 * store (A28.3).
 */

import {
  DEFAULT_SESSION_PREFERENCES,
  type PlanPart,
  type PlayerSessionPreferencesConfig,
  type PracticePlan,
} from '@/db/schema/player-session-preferences'
import { partKinds } from '@/lib/curriculum/parts/registry'
import { allotMinutes, displayMinutes } from '@/lib/curriculum/plan/minutes'
import type { KindOffer, OffersResponse } from '@/lib/curriculum/plan/offers'
import {
  canonicalize,
  isPracticePlanBody,
  planFromWeights,
  planKey,
} from '@/lib/curriculum/plan/practice-plan'
import { SKIP_REASONS } from '@/lib/curriculum/skipped-parts'

/** One part of the plan as the strip draws it. */
export interface PartView {
  key: string
  part: PlanPart
  /** The part's offer (name, emoji, standing); undefined for a key `/offers` does not list */
  offer: KindOffer | undefined
  name: string
  emoji: string
  /** Unrounded minutes the session will give it; 0 when it sits out */
  minutes: number
  /** Why it sits out (A28.11 C31, C32), or null when it runs */
  sitsOut: string | null
}

export interface PlanView {
  parts: PartView[]
  /** The parts that run */
  runningCount: number
}

/** The offers by key. */
export function offersByKey(kinds: readonly KindOffer[]): Map<string, KindOffer> {
  return new Map(kinds.map((k) => [k.key, k]))
}

/**
 * Each part with its minutes, or why it sits out: a `not-yet` standing gives
 * today's skip words (C32); a part under the floor gives `too short at {n}
 * min` (C31).
 */
export function planViewOf(
  plan: PracticePlan,
  kinds: readonly KindOffer[],
  durationMinutes: number
): PlanView {
  const byKey = offersByKey(kinds)
  const notYet = new Map<string, string>()
  for (const part of plan.parts) {
    const standing = byKey.get(planKey(part))?.standing
    if (standing?.state === 'not-yet') {
      const words =
        SKIP_REASONS[standing.code as keyof typeof SKIP_REASONS] ?? SKIP_REASONS['not-ready']
      notYet.set(planKey(part), words)
    }
  }
  const candidates = plan.parts
    .filter((part) => !notYet.has(planKey(part)))
    .map((part) => ({ key: planKey(part), share: part.share }))
  const { running, satOut } = allotMinutes(candidates, durationMinutes)
  const minutesOf = new Map(running.map((r) => [r.key, r.minutes]))
  const tooShort = new Set(satOut.map((s) => s.key))
  const parts = plan.parts.map((part): PartView => {
    const key = planKey(part)
    const offer = byKey.get(key)
    const sitsOut =
      notYet.get(key) ?? (tooShort.has(key) ? `too short at ${durationMinutes} min` : null)
    return {
      key,
      part,
      offer,
      name: offer?.name ?? part.presentation,
      emoji: offer?.emoji ?? '⭐',
      minutes: minutesOf.get(key) ?? 0,
      sitsOut,
    }
  })
  return { parts, runningCount: running.length }
}

/** A tile's minutes, as the row will store them. */
export function tileMinutes(view: PartView): number {
  return displayMinutes(view.minutes)
}

/**
 * The runs of parts the strip keeps on one line: a run ends after a part with
 * a game after it (A28.11 sizing: the strip wraps only at game marks).
 */
export function runsOf<T extends { part: PlanPart }>(parts: readonly T[]): T[][] {
  const runs: T[][] = []
  let run: T[] = []
  parts.forEach((view, i) => {
    run.push(view)
    if (view.part.gameAfter && i < parts.length - 1) {
      runs.push(run)
      run = []
    }
  })
  if (run.length > 0) runs.push(run)
  return runs
}

/** The settings strip's width rule (A28.11): 400 px up to three parts, 100 more per part, at most 720. */
export function dialogWidthFor(partCount: number): number {
  return Math.min(720, 400 + 100 * Math.max(0, partCount - 3))
}

/** A panel sets its sections side by side from this dialog width (A28.11). */
export const WIDE_DIALOG_PX = 600

/**
 * What the screen shows when `/offers` cannot be read: the plan the
 * preferences hold (derived when none is stored, A28.1), every registered
 * part, each ready, and no offer. The session's own standing still decides
 * what runs.
 */
export function fallbackOffers(
  prefs: PlayerSessionPreferencesConfig | null | undefined
): OffersResponse {
  const stored = prefs?.plan
  const raw =
    stored && isPracticePlanBody(stored)
      ? stored
      : planFromWeights(prefs?.partWeights ?? DEFAULT_SESSION_PREFERENCES.partWeights)
  const plan = canonicalize(raw).plan
  const inPlan = new Set(plan.parts.map(planKey))
  const kinds: KindOffer[] = []
  for (const [kindId, kind] of partKinds) {
    for (const presentation of kind.presentations.values()) {
      const key = planKey({ kind: kindId, presentation: presentation.id })
      kinds.push({
        key,
        kind: kindId,
        presentation: presentation.id,
        name: presentation.label,
        emoji: presentation.emoji,
        family: presentation.family,
        sentence: presentation.sentence,
        inPlan: inPlan.has(key),
        standing: { state: 'ready' },
        level: null,
        startingMinutes: presentation.startingMinutes,
        hasSettings: kindId === 'arithmetic' || presentation.settings !== undefined,
        secondsPerItem: null,
      })
    }
  }
  return {
    plan,
    durationMinutes: prefs?.durationMinutes ?? DEFAULT_SESSION_PREFERENCES.durationMinutes,
    kinds,
    offer: null,
  }
}

/** `{sentence}` with its first letter in lower case (A28.11 C11). */
export function lowerFirst(sentence: string): string {
  return sentence.length > 0 ? sentence[0].toLowerCase() + sentence.slice(1) : sentence
}

/** Names joined for a sentence: "A", "A and B", "A, B and C" (A28.11 C33). */
export function joinWithAnd(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? ''
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}
