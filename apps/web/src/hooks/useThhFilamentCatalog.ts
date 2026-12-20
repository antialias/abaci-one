'use client'

import { type QueryClient, type QueryKey, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo } from 'react'
import {
  type FilamentCatalog,
  loadoutSignature as loadoutSignatureOf,
  thhFilamentsToCatalog,
} from '@/components/create/abacus/abacus-catalog'
import type {
  PrintUnavailableReason,
  ThhFilamentsResponse,
  ThhPrintersResponse,
} from '@/lib/abacus/print/filament-wire'
import {
  type NotAnsweringReason,
  notAnsweringReason,
  PrintNotAnswering,
  reasonOfError,
  recheckWhileNotAnswering,
  statusIsNotAnswering,
} from '@/lib/abacus/print/not-answering'
import { api } from '@/lib/queryClient'
import { abacusPrintKeys } from '@/lib/queryKeys'

/**
 * A read whose failures are data. The proxy expresses its failure modes as HTTP
 * statuses; we turn EVERY non-2xx into a surfaced reason so (a) React Query never
 * retry-storms a printer that's simply offline, and (b) nothing gets swallowed
 * into a dead loader. "Falling back" used to mean an unmapped status threw, React
 * Query went to `isError`, and the panel — which only reads `data` — showed an
 * eternal spinner with no error and no remediation. Now the status becomes a
 * `reason` the panel can act on.
 *
 * `notAnswered` marks the failures that say nothing about the printer — the proxy
 * could not reach it, it faulted, the request never left the browser — as opposed
 * to an answer of "no" (not paired, bad token). See `not-answering.ts`.
 */
type Degradable<T> =
  | { ok: true; value: T }
  | { ok: false; reason: PrintUnavailableReason; notAnswered?: false }
  | { ok: false; reason: NotAnsweringReason; notAnswered: true }

function degradeReason(status: number): PrintUnavailableReason {
  if (status === 404) return 'not-configured'
  if (status === 401 || status === 403) return 'unauthorized'
  // 400 (ambiguous connection), anything else: a real failure the user must see.
  // Surfaced generically rather than masked.
  return 'error'
}

async function fetchDegradable<T>(path: string): Promise<Degradable<T>> {
  try {
    const res = await api(path)
    if (!res.ok) {
      return statusIsNotAnswering(res.status)
        ? { ok: false, reason: notAnsweringReason(res.status), notAnswered: true }
        : { ok: false, reason: degradeReason(res.status) }
    }
    return { ok: true, value: (await res.json()) as T }
  } catch {
    // A rejected fetch or malformed body — the proxy itself is down or broke.
    // Surface it as state instead of throwing into React Query's error path
    // (which the studio renders as a contentless loader).
    return { ok: false, reason: 'error', notAnswered: true }
  }
}

/**
 * A read that went unanswered must not REPLACE an answer already in hand.
 *
 * With nothing earlier to keep, the failure is returned as data exactly as
 * before, and the panel says the service is unreachable. With a good answer in
 * the cache, the failure is THROWN instead: React Query keeps the good answer as
 * `data`, records the failure as `error`, and the studio goes on showing the
 * filaments last read from the AMS (with a note) instead of dropping to the
 * designed colors because one read timed out.
 */
async function keepingLastAnswer<T>(
  queryClient: QueryClient,
  queryKey: QueryKey,
  read: () => Promise<Degradable<T>>
): Promise<Degradable<T>> {
  const result = await read()
  if (!result.ok && result.notAnswered) {
    const last = queryClient.getQueryData<Degradable<T>>(queryKey)
    if (last?.ok) throw new PrintNotAnswering(result.reason)
  }
  return result
}

/**
 * The live filament roster for the Abacus Studio print projection (#8.5),
 * read through the abacus print proxy: discover printers, prefer the
 * multi-material one, project its loaded-AMS roster onto FilamentCatalog.
 *
 * Server state, so it lives behind React Query (never `fetch()` in a
 * component). Returns `catalog: null` plus an `unavailable` reason whenever
 * the service isn't paired, or isn't reachable and no roster was read earlier —
 * the studio then falls back to the params-derived, color-only catalog. AMS
 * state changes slowly, so reads are cached for a minute; doorbell invalidations
 * (#8.4) refresh them early.
 *
 * Once a roster HAS been read, a later read that goes unanswered keeps it:
 * `catalog` stays, `unavailable` stays null, `notAnswering` turns true, and the
 * read is asked again every `NOT_ANSWERING_RECHECK_MS` until the printer answers.
 *
 * `enabled` gates the whole read: the paper/express fabrication lane passes
 * false so it never touches the print service (no printer discovery, no AMS
 * poll) — only the 3D-print target pays for the filament roster.
 */
export interface UseThhFilamentCatalogOptions {
  enabled?: boolean
  /** The connection to read against. Omit to let the proxy fall back to the
   *  user's sole connection; required once they've paired more than one, or the
   *  proxy 400s ("Multiple connections — pass ?connectionId="). */
  connectionId?: string
}

/** How often the printers read is asked again while a bed check holds the bed. */
const BED_CHECK_RECHECK_MS = 5_000

function bedCheckHoldsAPrinter(data: Degradable<ThhPrintersResponse> | undefined): boolean {
  return data?.ok === true && (data.value.printers ?? []).some((p) => p.bedCheckActive === true)
}

export function useThhFilamentCatalog({
  enabled = true,
  connectionId,
}: UseThhFilamentCatalogOptions = {}) {
  const cq = connectionId ? `?connectionId=${encodeURIComponent(connectionId)}` : ''
  const queryClient = useQueryClient()
  const printersKey = abacusPrintKeys.printers(connectionId)
  const printers = useQuery({
    queryKey: printersKey,
    queryFn: () =>
      keepingLastAnswer(queryClient, printersKey, () =>
        fetchDegradable<ThhPrintersResponse>(`abacus/print/printers${cq}`)
      ),
    enabled,
    staleTime: 60_000,
    // Ask again while the printer is not answering, so the studio picks back up
    // on its own when it does — and while a bed check holds the bed, so the
    // print button opens again within seconds of it letting go. Idle otherwise.
    refetchInterval: (query) =>
      recheckWhileNotAnswering(query) ||
      (bedCheckHoldsAPrinter(query.state.data) ? BED_CHECK_RECHECK_MS : false),
  })

  // The printer the roster + submit target: the AMS-equipped one if any, else the
  // first. We keep the whole row (not just the id) so the panel can word an
  // empty-roster notice correctly — an AMS printer with nothing loaded reads very
  // differently from a single-extruder printer that has no AMS at all.
  const chosenPrinter = useMemo(() => {
    if (!printers.data?.ok) return null
    const rows = printers.data.value.printers ?? []
    return rows.find((p) => p.multiMaterial) ?? rows[0] ?? null
  }, [printers.data])
  const printerId = chosenPrinter?.id ?? null

  const filamentsKey = abacusPrintKeys.filaments(printerId ?? 'none', connectionId)
  const filaments = useQuery({
    queryKey: filamentsKey,
    queryFn: () =>
      keepingLastAnswer(queryClient, filamentsKey, () =>
        fetchDegradable<ThhFilamentsResponse>(
          `abacus/print/printers/${encodeURIComponent(printerId ?? '')}/filaments${cq}`
        )
      ),
    enabled: enabled && printerId !== null,
    staleTime: 60_000,
    refetchInterval: recheckWhileNotAnswering,
  })

  const catalog: FilamentCatalog | null = useMemo(() => {
    if (!filaments.data?.ok) return null
    return thhFilamentsToCatalog(
      filaments.data.value.filaments ?? [],
      new Date(filaments.dataUpdatedAt || Date.now()).toISOString()
    )
  }, [filaments.data, filaments.dataUpdatedAt])

  // Identity of the roster the SERVICE would plan against — taken from the raw
  // rows, deliberately not from `catalog`. The catalog is a lossy projection: it
  // drops unidentifiable spools and ignores fields we don't render (brand,
  // product, remainingPct), any of which the planner may weigh. Signing the
  // projection would make two upstream-different rosters look identical and serve
  // a cached plan for spools the planner never saw.
  //
  // `fetchedAt` is excluded for the same reason it isn't in here: a poll that
  // returns byte-identical rows must NOT invalidate a plan, or the plan refetches
  // every minute forever.
  const rosterSignature = useMemo(
    () => (filaments.data?.ok ? JSON.stringify(filaments.data.value.filaments ?? []) : ''),
    [filaments.data]
  )

  // Which spool sits where, without the readings that move on their own — what a
  // held plan must still be a description of. See `loadoutSignature`.
  const loadoutSignature = useMemo(() => loadoutSignatureOf(catalog), [catalog])

  // A query in `error` with no data is not a state the reads above produce (an
  // unanswered read with nothing to keep is stored as data) — it would mean a
  // queryFn threw something else. It still surfaces as a reason, never a loader.
  const unavailable: PrintUnavailableReason | null =
    printers.data && !printers.data.ok
      ? printers.data.reason
      : !printers.data && printers.isError
        ? reasonOfError(printers.error)
        : printers.data?.ok && printerId === null
          ? 'no-printer'
          : filaments.data && !filaments.data.ok
            ? filaments.data.reason
            : !filaments.data && filaments.isError
              ? reasonOfError(filaments.error)
              : null

  // The roster on screen is the last one read from the AMS, and the latest read
  // went unanswered (see `keepingLastAnswer`). Not a failure — `unavailable` stays
  // null and everything downstream keeps working from that roster — but the panel
  // says so, with when it was read. Clears on the next read that answers.
  const notAnswering =
    enabled && filaments.data?.ok === true && (printers.isError || filaments.isError)

  // Printer found + roster read cleanly, but it reports zero loaded spools. This
  // is NOT a failure (unavailable stays null) — the service is fine, there's just
  // nothing loaded (empty AMS, or a single-extruder printer whose direct spool the
  // AMS-only roster never lists). The studio falls back to the params catalog for
  // the preview; the panel surfaces this explicitly rather than showing a mute
  // disabled button, since it's a distinct, actionable state.
  const rosterEmpty =
    filaments.data?.ok === true && (filaments.data.value.filaments?.length ?? 0) === 0

  // Live AMS presence from the roster read (things-haunt-house#382): true/false
  // when the service reports it, `undefined` against a pre-#382 service that omits
  // the flag. The panel resolves the tri-state with `amsPresent ?? printerMultiMaterial`
  // (?? not ||): a live `false` must NOT fall through to the static model capability —
  // that's the whole point of preferring the live signal — while an absent flag falls
  // back to exactly today's behavior.
  const amsPresent: boolean | undefined = filaments.data?.ok
    ? filaments.data.value.amsPresent
    : undefined

  // A spool IS loaded on the external holder, but THH couldn't resolve its material
  // (`external:true` with a null/empty family). The catalog dropped that row (no
  // PLA default — honest-unknown), so we recover the signal from the RAW rows here.
  // The panel uses it to say "loaded but unidentified" instead of "nothing loaded".
  const externalUnprintable =
    filaments.data?.ok === true &&
    (filaments.data.value.filaments ?? []).some((r) => r.external === true && !r.family)

  return {
    catalog,
    rosterSignature,
    loadoutSignature,
    printerId,
    printerMultiMaterial: chosenPrinter?.multiMaterial ?? false,
    printerBed: chosenPrinter?.bed,
    wipeTower: chosenPrinter?.wipeTower ?? null,
    /** A bed check holds the chosen printer's bed; a submit now is refused. */
    printerBedCheckActive: chosenPrinter?.bedCheckActive === true,
    rosterEmpty,
    amsPresent,
    externalUnprintable,
    unavailable,
    notAnswering,
    /** When the roster on screen was read from the printer (epoch ms), or null
     *  when there is none. */
    rosterReadAt: filaments.data?.ok ? filaments.dataUpdatedAt : null,
    isLoading: printers.isLoading || (printerId !== null && filaments.isLoading),
    isFetching: printers.isFetching || filaments.isFetching,
  }
}
