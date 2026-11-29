'use client'

/**
 * The plan on the start screen (practice-kinds A28.11): the draft a grown-up
 * edits and Start sends, and the offers put away. Every edit is a grown-up's
 * tap through one of the pure edits of `lib/curriculum/plan/practice-plan.ts`
 * (shared with the server); nothing here changes the plan by itself.
 *
 * The draft is saved with the rest of the preferences (the dialog's debounced
 * save, `useDebouncedSave`), and only what this visit changed (A30): `plan` and
 * the `partWeights` projected from it once a grown-up has edited the plan, and
 * the offers put away in this visit (the server merges them by key, A28.1,
 * A28.6). A save of the length or the games alone leaves the stored plan as
 * it is.
 */

import { useCallback, useMemo, useRef, useState } from 'react'
import type { OfferPutAway, PracticePlan } from '@/db/schema/player-session-preferences'
import type { KindOffer, Offer } from '@/lib/curriculum/plan/offers'
import {
  addPart as addPlanPart,
  type LegacyWeights,
  type MinuteDirection,
  moveMinute as movePlanMinute,
  planKey,
  removePart as removePlanPart,
  setPartSettings,
  setGameAfter as setPlanGameAfter,
  weightsFromPlan,
} from '@/lib/curriculum/plan/practice-plan'

export type OffersPutAway = Record<string, OfferPutAway>

export interface PlanDraft {
  draft: PracticePlan
  /** Whether a grown-up has changed the plan since the dialog opened */
  edited: boolean
  /** The offers put away in this visit, by record key (`<part key>:<type>`) */
  putAwayHere: OffersPutAway
  /** The fields the preferences save carries for the plan: only what this visit changed */
  savedFields: { plan?: PracticePlan; partWeights?: LegacyWeights; offersPutAway?: OffersPutAway }
  moveMinute: (key: string, direction: MinuteDirection) => void
  addPart: (offer: Pick<KindOffer, 'kind' | 'presentation' | 'startingMinutes'>) => void
  removePart: (key: string) => void
  setGameAfter: (key: string, gameAfter: boolean) => void
  setSettings: (key: string, settings: unknown) => void
  /**
   * "Not yet" on a ready offer (times 1, or 2 when the record the dialog
   * opened with already had 1), "Keep" on a mastered one (for good)
   */
  putAway: (offer: Offer) => void
}

export interface UsePlanDraftOptions {
  /** The plan `/offers` answered (canonical; derived when none is stored) */
  initialPlan: PracticePlan
  initialPutAway?: OffersPutAway
  durationMinutes: number
  /** The time an edit records (`offersPutAway[].at`); a test pins it */
  now?: () => Date
}

const currentTime = () => new Date()

export function usePlanDraft({
  initialPlan,
  initialPutAway,
  durationMinutes,
  now = currentTime,
}: UsePlanDraftOptions): PlanDraft {
  const [draft, setDraft] = useState<PracticePlan>(initialPlan)
  // What the dialog opened with: the plan to compare edits against, and the
  // put-away records `times` counts from
  const opened = useRef({ plan: JSON.stringify(initialPlan), putAway: initialPutAway ?? {} })
  const [putAwayHere, setPutAwayHere] = useState<OffersPutAway>({})

  const moveMinute = useCallback(
    (key: string, direction: MinuteDirection) =>
      setDraft((plan) => movePlanMinute(plan, key, direction, durationMinutes)),
    [durationMinutes]
  )

  const addPart = useCallback(
    (offer: Pick<KindOffer, 'kind' | 'presentation' | 'startingMinutes'>) =>
      setDraft((plan) =>
        addPlanPart(
          plan,
          { kind: offer.kind, presentation: offer.presentation },
          offer.startingMinutes,
          durationMinutes
        )
      ),
    [durationMinutes]
  )

  // Taking a part out puts its ready offer away for good (A28.6)
  const removePart = useCallback(
    (key: string) => {
      setDraft((plan) => removePlanPart(plan, key, durationMinutes))
      const at = now().toISOString()
      setPutAwayHere((prev) => ({ ...prev, [`${key}:ready`]: { at, times: 2 } }))
    },
    [durationMinutes, now]
  )

  const setGameAfter = useCallback(
    (key: string, gameAfter: boolean) => setDraft((plan) => setPlanGameAfter(plan, key, gameAfter)),
    []
  )

  const setSettings = useCallback(
    (key: string, settings: unknown) => setDraft((plan) => setPartSettings(plan, key, settings)),
    []
  )

  const putAway = useCallback(
    (offer: Offer) => {
      const at = now().toISOString()
      const record = `${offer.key}:${offer.type}`
      const before = opened.current.putAway[record]
      const times = offer.type === 'mastered' || before?.times === 1 ? 2 : 1
      setPutAwayHere((prev) => (prev[record] ? prev : { ...prev, [record]: { at, times } }))
    },
    [now]
  )

  const edited = JSON.stringify(draft) !== opened.current.plan
  const savedFields = useMemo(
    () => ({
      ...(edited ? { plan: draft, partWeights: weightsFromPlan(draft) } : {}),
      ...(Object.keys(putAwayHere).length > 0 ? { offersPutAway: putAwayHere } : {}),
    }),
    [draft, edited, putAwayHere]
  )

  return {
    draft,
    edited,
    putAwayHere,
    savedFields,
    moveMinute,
    addPart,
    removePart,
    setGameAfter,
    setSettings,
    putAway,
  }
}

/**
 * The one offer the screen shows (A28.11 `OfferCard`): `/offers`' offer, until
 * the draft answers it (a ready kind added, a mastered part removed) or a
 * grown-up puts it away here.
 */
export function visibleOffer(
  offer: Offer | null,
  draft: PracticePlan,
  putAwayHere: ReadonlySet<string>
): Offer | null {
  if (!offer) return null
  if (putAwayHere.has(`${offer.key}:${offer.type}`)) return null
  const inPlan = draft.parts.some((p) => planKey(p) === offer.key)
  if (offer.type === 'ready' && inPlan) return null
  if (offer.type === 'mastered' && !inPlan) return null
  return offer
}
