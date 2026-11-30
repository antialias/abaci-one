/**
 * Presentations by id, across every registered kind (practice-kinds plan
 * §1.3, §3.1, K1b).
 *
 * A try's evidence names the presentation it was practiced in; the mastery
 * mode it counts toward is resolved here, at read time, never stamped (K2).
 * So "flash anzan counts toward visualization" will be one line in a
 * presentation list, with no backfill (D8).
 *
 * Built from the registry (`partKinds`, each kind's `presentations`, K3):
 * a kind's presentations are registered with the kind.
 *
 * Client-safe: pure, no kind vocabulary.
 */

import type { Presentation, PresentationName, PresentationStyle, StoredPart } from './kind'
import { findPartKind, kindIdOf, partKinds } from './registry'

/**
 * Every registered presentation, in kind-registration order then the kind's
 * own. Read from the registry at each call, so a kind registered after this
 * module loaded (a test's stub kind) is seen.
 */
export function registeredPresentations(): Presentation[] {
  return [...partKinds.values()].flatMap((kind) => [...kind.presentations.values()])
}

/** A registered presentation, or undefined for an id no registry knows. */
export function findPresentation(id: string): Presentation | undefined {
  for (const kind of partKinds.values()) {
    const presentation = kind.presentations.get(id)
    if (presentation) return presentation
  }
  return undefined
}

/**
 * Whether a try was of a presentation that paces its own items (`autoPause`
 * false; K8's Flash): its response time measures the screen's clock, not the
 * kid's pace, so no pace, timing-review or auto-pause statistic reads it. A
 * try whose payload names no presentation, or one no registry knows, is not.
 */
export function isSelfPacedTry(result: { payload?: unknown }): boolean {
  const id = (result.payload as { presentation?: unknown } | null | undefined)?.presentation
  return typeof id === 'string' && findPresentation(id)?.autoPause === false
}

/**
 * The tries whose response time is the kid's own pace: every reader of a
 * pace, a threshold or a speed takes its tries through this (K8 review F2).
 */
export function pacedTries<T extends { payload?: unknown }>(results: readonly T[]): T[] {
  return results.filter((r) => !isSelfPacedTry(r))
}

/**
 * A try's whole time on its item: the answer time, plus, for a self-paced
 * try, the display its part paces (`pacing.perTermMs` a term; K8 review F4).
 */
export function itemTimeMsOf(
  result: { payload?: unknown; responseTimeMs: number; problem?: { terms?: readonly unknown[] } },
  part: object | undefined
): number {
  const perTermMs = (part as { pacing?: { perTermMs?: unknown } } | undefined)?.pacing?.perTermMs
  const terms = result.problem?.terms?.length ?? 0
  if (!isSelfPacedTry(result) || typeof perTermMs !== 'number') return result.responseTimeMs
  return result.responseTimeMs + perTermMs * terms
}

/**
 * The mastery mode a presentation's evidence counts toward: the registered
 * presentation's `masteryMode` (null = not evidence), or, for an id no
 * registry knows (a newer image's presentation, read after a rollback), the
 * id itself: its own mode, recorded and reported, consulted by no decision
 * (§3.1).
 */
export function masteryModeOf(presentationId: string): string | null {
  const presentation = findPresentation(presentationId)
  return presentation ? presentation.masteryMode : presentationId
}

/**
 * How a screen names a presentation (practice-kinds K5b): its id, and its
 * label and emoji in the screen's style (`full` = `label`/`emoji`, else the
 * presentation's `styles[style]`, else its `label`/`emoji`). An id no
 * registry knows is named by the id, with ⭐ (`registered: false`), as every
 * screen's switch named it before K5b.
 */
export interface PresentationLabel extends PresentationName {
  id: string
  registered: boolean
}

function nameIn(presentation: Presentation, style: PresentationStyle | 'full'): PresentationName {
  const styled = style === 'full' ? undefined : presentation.styles?.[style]
  return styled ?? { label: presentation.label, emoji: presentation.emoji }
}

/** A presentation by id (a report row's `presentation`), named in a screen's style. */
export function presentationLabelOf(
  id: string,
  style: PresentationStyle | 'full' = 'full'
): PresentationLabel {
  const presentation = findPresentation(id)
  if (!presentation) return { id, label: id, emoji: '⭐', registered: false }
  return { id, ...nameIn(presentation, style), registered: true }
}

/**
 * A presentation named through its own kind: two kinds may share an id
 * (Friends' and Times tables' are both `quickfire`), so a caller that knows
 * the kind asks it. A kind this image does not know, or a presentation it
 * does not have, is named by id as `presentationLabelOf` names it.
 */
export function kindPresentationLabelOf(
  kind: string | undefined,
  id: string,
  style: PresentationStyle | 'full' = 'full'
): PresentationLabel {
  const presentation = partKinds.get(kind ?? 'arithmetic')?.presentations.get(id)
  if (!presentation) return presentationLabelOf(id, style)
  return { id, ...nameIn(presentation, style), registered: true }
}

/**
 * A stored part's presentation, named in a screen's style: its kind's
 * `presentationOf`; a part of a kind this image does not know is named by its
 * own `presentation`, else its `type`, else its kind id (⭐, unregistered).
 */
export function partPresentationLabelOf(
  part: StoredPart & { type?: unknown },
  style: PresentationStyle | 'full' = 'full'
): PresentationLabel {
  const kind = findPartKind(part)
  if (kind) {
    const presentation = kind.presentationOf(part)
    const registered = kind.presentations.has(presentation.id)
    return registered
      ? { id: presentation.id, ...nameIn(presentation, style), registered }
      : { id: presentation.id, label: presentation.id, emoji: '⭐', registered }
  }
  const own =
    typeof part.presentation === 'string'
      ? part.presentation
      : typeof part.type === 'string'
        ? part.type
        : kindIdOf(part)
  return { id: own, label: own, emoji: '⭐', registered: false }
}
