'use client'

import {
  type FilamentPlanRequestV1,
  type FilamentPlanResponseV1,
  readFilamentPlanResponse,
} from '@eink/print-dialog'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { filamentPlanRequestKey } from '@/components/create/abacus/abacus-plan-request'
import type { PrintUnavailableReason } from '@/lib/abacus/print/filament-wire'
import {
  type NotAnsweringReason,
  notAnsweringReason,
  PrintNotAnswering,
  reasonOfError,
  recheckWhileUnanswered,
  statusIsNotAnswering,
} from '@/lib/abacus/print/not-answering'
import { api } from '@/lib/queryClient'
import { abacusPrintKeys } from '@/lib/queryKeys'

/**
 * The service's filament plan for a design (THH#442 / Gitea #37) — which loaded
 * spool each palette role prints in, decided by the printer rather than by a
 * local color approximation.
 *
 * This read is what makes the swap from `materialize`'s synchronous redmean
 * match honest: the question "which spool is closest, compatible, and actually
 * loaded" cannot be answered from the browser, so the answer arrives over the
 * wire and therefore arrives late. The cost of `late` is paid entirely by the
 * query key (see `abacusPrintKeys.filamentPlan`), which names both inputs the
 * plan depends on — the request bytes and the roster bytes — so a cached plan is
 * correct by construction and a changed roster cannot be painted stale.
 *
 * AN ANSWER degrades rather than throws, matching `useThhFilamentCatalog`: a
 * print service that is unpaired, or that refuses the request, leaves the studio
 * rendering the DESIGNED colors with the print path closed, never an error page
 * and never a spinner with no way out.
 *
 * NO ANSWER (the proxy could not reach the printer, the service faulted, the
 * request never left the browser) is different, and is never stored: the key's
 * `staleTime` is Infinity, so a stored failure would be the plan for that design
 * until the design changed. It is thrown instead, which leaves the key without
 * an answer, and the hook then
 *   • keeps showing that printer's LAST answer for the same loaded spools, so the
 *     mapping and the preview stay on the real filaments (`notAnswering` says so);
 *   • asks again every `NOT_ANSWERING_RECHECK_MS` until the printer answers.
 * No second matcher fills the gap (Gitea #37): the held answer is the printer's
 * own, a pin still echoes locally in `materialize`, and a role that answer never
 * mentioned shows its designed color until the printer is asked.
 *
 * What the hook reports is one of four states, and a consumer that gates on the
 * plan (the submit) must treat only the first as "the printer has judged this":
 *   answered      `plan` is this question's own answer
 *   asking        first attempt in flight — `isLoading`, or `isPlaceholder` with
 *                 the previous question's answer held on screen
 *   notAnswering  unanswered, with the printer's last answer held on screen
 *   unavailable   an answer of no, or unanswered with nothing to hold
 */

type PlanResult =
  | { ok: true; value: FilamentPlanResponseV1 }
  | { ok: false; reason: PrintUnavailableReason; detail?: string }

function degradeReason(status: number): PrintUnavailableReason {
  if (status === 404) return 'not-configured'
  if (status === 401 || status === 403) return 'unauthorized'
  return 'error'
}

/**
 * The planner's REFUSAL, told apart from every other 4xx by SHAPE, not status.
 *
 * abaci's own proxy emits `{error: string}` for its failures (an ambiguous
 * connection is a 400), while THH's are relayed byte-faithfully as
 * `{detail: {code, message}}` — so the envelope, not the number, is what says
 * "the planner read this request and said no".
 *
 * Statuses `degradeReason` already answers precisely are left to it: THH relays
 * its auth 4xx in this same envelope, and an expired token must stay
 * `unauthorized` (which has a real remediation) rather than becoming a refusal
 * with none. 5xx never refuses — a 500 with a detail is a fault, not a verdict,
 * and retrying may help.
 */
function refusalMessage(status: number, body: unknown): string | null {
  if (status < 400 || status >= 500) return null
  if (status === 404 || status === 401 || status === 403) return null
  const detail = (body as { detail?: unknown } | null)?.detail
  if (typeof detail !== 'object' || detail === null) return null
  const { code, message } = detail as { code?: unknown; message?: unknown }
  if (typeof code !== 'string' || typeof message !== 'string' || message === '') return null
  return message
}

async function fetchPlan(path: string, request: FilamentPlanRequestV1): Promise<PlanResult> {
  let res: Response
  try {
    res = await api(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    })
  } catch {
    // The request never got an HTTP response — no answer.
    throw new PrintNotAnswering('error')
  }
  // A plan the printer can't fully satisfy is a 200 carrying `degraded` /
  // `unresolved` — the studio renders those as warnings. What lands here is
  // transport failures, and the planner's own refusal of a request it read.
  if (!res.ok) {
    // Guarded separately: a 502 whose body is an HTML error page must still
    // read as `unreachable`, not fall over on the body.
    const body = await res.json().catch(() => null)
    const message = refusalMessage(res.status, body)
    if (message !== null) return { ok: false, reason: 'refused', detail: message }
    // 5xx: the proxy could not reach the printer (502) or the service faulted.
    // Not an answer, so not stored — see the header.
    if (statusIsNotAnswering(res.status)) {
      throw new PrintNotAnswering(notAnsweringReason(res.status))
    }
    return { ok: false, reason: degradeReason(res.status) }
  }
  try {
    // Guard the boundary: `readFilamentPlanResponse` throws on anything that
    // isn't a plan, which is what keeps a proxy error page or a stray HTML body
    // from being consumed as assignments. It becomes a degrade, not a crash —
    // and it IS an answer (a 200 we cannot read will not read better on a retry),
    // so it is stored like any other.
    return { ok: true, value: readFilamentPlanResponse(await res.json()) }
  } catch {
    return { ok: false, reason: 'error' }
  }
}

/** The last thing the printer said — a plan, or null for an answer of "no" — with
 *  which printer said it (`who`) and what was loaded when it did (`loadout`). */
type LastAnswer = { plan: FilamentPlanResponseV1 | null; who: string; loadout: string }

/** That the printer (`who`) did not answer the latest question, and how. */
type Unanswered = { reason: NotAnsweringReason; who: string }

export interface UseFilamentPlanOptions {
  /** Null until a printer is discovered — the plan is printer-specific. */
  printerId: string | null
  /** The design's intent. Null disables the read (nothing to plan). */
  request: FilamentPlanRequestV1 | null
  /** Identity of the raw roster, from `useThhFilamentCatalog`. */
  rosterSignature: string
  /** Identity of WHAT IS LOADED (which spool sits where), from the same hook —
   *  the roster without the readings that move on their own. While the printer is
   *  not answering, its last answer is held on screen only for as long as this is
   *  unchanged. Omitted, the raw roster signature stands in, which is the
   *  strictest reading: any change to the roster's bytes drops the held answer. */
  loadoutSignature?: string
  connectionId?: string
  enabled?: boolean
}

export function useFilamentPlan({
  printerId,
  request,
  rosterSignature,
  loadoutSignature,
  connectionId,
  enabled = true,
}: UseFilamentPlanOptions) {
  const requestKey = request ? filamentPlanRequestKey(request) : ''
  const cq = connectionId ? `?connectionId=${encodeURIComponent(connectionId)}` : ''

  // An empty roster signature means the roster read hasn't landed (or failed).
  // Planning against a roster we haven't seen would cache the answer under a key
  // that can't distinguish "no roster yet" from "roster with nothing loaded".
  const ready = enabled && printerId !== null && request !== null && rosterSignature !== ''

  const query = useQuery({
    queryKey: abacusPrintKeys.filamentPlan(
      printerId ?? 'none',
      requestKey,
      rosterSignature,
      connectionId
    ),
    queryFn: () =>
      fetchPlan(
        `abacus/print/printers/${encodeURIComponent(printerId ?? '')}/filament-plan${cq}`,
        request as FilamentPlanRequestV1
      ),
    enabled: ready,
    // The key already names every input, so a cached entry can never be wrong —
    // only evicted. `Infinity` says exactly that: don't re-ask a question whose
    // inputs are pinned in the key. Freshness comes from the roster read's own
    // 60s staleness moving the key, not from re-polling the planner.
    //
    // INVALIDATION is therefore structural, and there is deliberately nothing to
    // invalidate on a roster change: the doorbell's `filaments(printerId)` bust
    // refetches the roster, the new rows produce a new `rosterSignature`, and the
    // plan moves to a different key on its own. A prefix bust of
    // `abacusPrintKeys.all` (connection switch, manual refresh) still reaches this
    // query as a backstop.
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 10 * 60_000,
    // The one exception to "never re-ask": a question the printer did not ANSWER
    // has nothing cached, and is asked again until it is answered. A key that
    // already holds an answer is left alone even if a later refetch of it fails.
    refetchInterval: recheckWhileUnanswered,
    // Hold the previous answer while a new key resolves, so clicking a pin does
    // not blank the mapping panel and flip the 3D hero to the designed colors for
    // one frame. The stale answer is only ever wrong about the thing that just
    // changed, and the pin — the one thing the user is looking at — is echoed
    // locally by `materialize` on the same frame.
    //
    // The safety this rests on: `materialize` warns 'plan-unresolved' only for a
    // role the service EXPLICITLY could not place, never for one this answer
    // simply doesn't mention. Without that split, a design change would flash "no
    // loaded filament can serve this" about a role the planner has not been asked
    // about yet.
    placeholderData: keepPreviousData,
  })

  // ---- what the printer has said ---------------------------------------------
  // THIS question's own stored result — never the placeholder. A refetch that
  // failed over it (a "Try again" pressed while the service is down reaches every
  // print query) leaves it in place: the key names every input, so an answer
  // under it is still the answer.
  const own = query.data !== undefined && !query.isPlaceholderData ? query.data : undefined

  // Three things are remembered across renders. All use React's "adjust state
  // while rendering" pattern (a guarded setState in the render body) rather than
  // an effect, so what is shown changes in the SAME render the query does — no
  // frame of designed colors in between.
  const who = `${connectionId ?? ''}|${printerId ?? ''}`
  const loadout = loadoutSignature ?? rosterSignature

  // 1. The last thing the printer said, who said it, and what was loaded when it
  //    did. An answer of "no" (a refusal, a lapsed token) is an answer too, and
  //    replaces a plan: what is held is the last thing the printer SAID, never a
  //    plan from before it said no.
  const [lastAnswer, setLastAnswer] = useState<LastAnswer | null>(null)
  if (own !== undefined) {
    const said = own.ok ? own.value : null
    if (lastAnswer?.plan !== said || lastAnswer.who !== who || lastAnswer.loadout !== loadout) {
      setLastAnswer({ plan: said, who, loadout })
    }
  }

  // 2. That this printer left the latest question unanswered. Sticky on purpose:
  //    each re-ask puts the query back in flight, and neither the note nor what
  //    is on screen may change for the length of every attempt. It clears when a
  //    question is answered — by a plan or by a no — when nothing is being asked,
  //    or when the question is now for a different printer.
  const failed: NotAnsweringReason | null =
    ready && own === undefined && query.isError ? reasonOfError(query.error) : null
  const [unanswered, setUnanswered] = useState<Unanswered | null>(null)
  if (failed !== null) {
    if (unanswered?.reason !== failed || unanswered.who !== who) {
      setUnanswered({ reason: failed, who })
    }
  } else if (unanswered !== null && (!ready || own !== undefined || unanswered.who !== who)) {
    setUnanswered(null)
  }
  // The reason, for as long as that holds — including the first attempt at a NEW
  // question (a design change) while the printer is known not to be answering.
  const notAnsweringReasonNow: NotAnsweringReason | null =
    failed ?? (ready && own === undefined && unanswered?.who === who ? unanswered.reason : null)

  if (notAnsweringReasonNow !== null) {
    // 3. What to show meanwhile: this printer's last plan, if the same spools are
    //    still loaded. Decided HERE for the whole of the outage, re-asks included
    //    — never left to `keepPreviousData`, which hands back whatever the last
    //    key held, another printer's plan or a stale refusal among them.
    //
    //    "The same spools" is what makes holding honest. `materialize` joins a
    //    plan's slots onto the roster in hand; against a different loadout a held
    //    slot is a different spool, or none — and "no loaded filament can serve
    //    this" would then be said about a roster the planner never saw.
    const held =
      lastAnswer !== null && lastAnswer.who === who && lastAnswer.loadout === loadout
        ? lastAnswer.plan
        : null
    return {
      plan: held,
      // Unanswered with nothing to hold is the same `unreachable` it always was;
      // with a held plan it is not a failure at all — `notAnswering` reports it.
      unavailable: held === null ? notAnsweringReasonNow : null,
      unavailableDetail: null,
      // Settled, as far as the screen goes: the re-asks run underneath, and the
      // panel says one thing until the printer answers.
      isLoading: false,
      isFetching: query.isFetching,
      isPlaceholder: false,
      notAnswering: held !== null,
      // the held plan is re-asked every half minute until the printer answers
      awaitingAnswer: held !== null,
    }
  }

  // ---- answered, or asking for the first time --------------------------------
  // `query.data` is this key's answer, or — while its first attempt is in flight
  // — the previous key's, held by `keepPreviousData` (above).
  return {
    plan: query.data?.ok ? query.data.value : null,
    unavailable: query.data && !query.data.ok ? query.data.reason : null,
    /** The service's own sentence for a `refused`; null for every other reason.
     *  Read from the same `query.data` as `unavailable`, so the pair can never
     *  disagree and a resolved success replaces both atomically. */
    unavailableDetail: query.data && !query.data.ok ? (query.data.detail ?? null) : null,
    isLoading: ready && query.isLoading,
    isFetching: query.isFetching,
    /** True while `plan` is the PREVIOUS key's answer and a fresh one is in flight. */
    isPlaceholder: query.isPlaceholderData,
    /** True while `plan` is an EARLIER answer because the printer did not answer
     *  this question — from the failure until a question is answered again,
     *  including while it is being re-asked. The plan on screen has not been
     *  judged for the design as it stands, so the submit waits on this. */
    notAnswering: false,
    /** True while `plan` is an earlier answer AND a newer one is being asked for:
     *  this question's first attempt is in flight over the previous key's answer
     *  (here), or the printer's last answer is held and re-asked (above). Never
     *  true without `isPlaceholder` or `notAnswering`.
     *
     *  Narrower than `isPlaceholder` on purpose. A read that is switched OFF (no
     *  roster in hand, so no request to send) still reports the previous key's
     *  answer as a placeholder, and nothing is coming to replace it. A part that
     *  answer does not mention may be said to WAIT only while this is true. */
    awaitingAnswer: ready && query.isPlaceholderData,
  }
}
