/**
 * useFilamentPlan (Gitea #37) — the cache contract for THH's advisory planner.
 *
 * The authority swap made a synchronous local match into a network read, and the
 * user's directive on that was: async everywhere, correctness carried by keying
 * and invalidation rather than by purity. So this file tests the keying and the
 * invalidation, which is where that correctness now lives:
 *
 *   • the key names BOTH inputs the answer depends on — the request bytes and the
 *     roster bytes — so a cached plan can be stale-by-eviction but never wrong
 *   • equal questions share one fetch (the pinned/unpinned pair costs one request
 *     until a pin actually differs)
 *   • the read never fires against a roster we haven't seen
 *   • failures degrade to a reason, never to a throw or an endless spinner
 *   • a key change holds the previous answer rather than blanking the studio
 *   • a coded refusal ({detail:{code,message}}) is carried with the service's
 *     own words, not collapsed into a status — told apart by SHAPE, because the
 *     proxy's own 4xx wear a different envelope
 *   • a question the printer did not ANSWER is never stored as its answer: the
 *     last real answer stays on screen, flagged, and the question is asked again
 */
import type { FilamentPlanRequestV1 } from '@eink/print-dialog'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NOT_ANSWERING_RECHECK_MS } from '@/lib/abacus/print/not-answering'
import { api } from '@/lib/queryClient'
import { abacusPrintKeys } from '@/lib/queryKeys'
import { useFilamentPlan } from '../useFilamentPlan'

vi.mock('@/lib/queryClient', () => ({ api: vi.fn() }))
const mockApi = vi.mocked(api)

const request = (colorHex: string): FilamentPlanRequestV1 => ({
  schemaVersion: 1,
  palette: [{ id: 'frame', colorHex, roleSignals: ['model'] }],
})

const planBody = (slotId: string) => ({
  contractVersion: 'filament-plan/v1',
  plannerVersion: '1.0.0',
  printerId: 'p1',
  rosterFingerprint: 'rf-1',
  status: 'satisfied',
  assignments: [
    {
      paletteId: 'frame',
      status: 'matched',
      filament: {
        slotId,
        external: false,
        family: 'PLA',
        supportKind: null,
        colorHex: '#101010',
        brand: null,
        product: null,
        profileKey: null,
        remainingPct: null,
      },
      deltaE00: 0,
      reasons: [],
      relaxations: [],
    },
  ],
  warnings: [],
})

function ok(body: unknown): Response {
  return { ok: true, status: 200, json: async () => body } as unknown as Response
}
function err(status: number): Response {
  return { ok: false, status, json: async () => ({}) } as unknown as Response
}
/** A THH-minted refusal, relayed byte-faithfully by the proxy. */
function refusal(status: number, code: string, message: string): Response {
  return { ok: false, status, json: async () => ({ detail: { code, message } }) } as unknown as Response
}

let queryClient: QueryClient
beforeEach(() => {
  mockApi.mockReset()
  mockApi.mockResolvedValue(ok(planBody('0.1')))
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
})

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
}

const base = { printerId: 'p1', request: request('#123456'), rosterSignature: 'roster-a' }

describe('useFilamentPlan — the read', () => {
  it('POSTs the request to the printer-scoped proxy route and returns the plan', async () => {
    const { result } = renderHook(() => useFilamentPlan(base), { wrapper })
    await waitFor(() => expect(result.current.plan).not.toBeNull())
    expect(result.current.plan?.assignments[0].filament?.slotId).toBe('0.1')
    const [path, init] = mockApi.mock.calls[0]
    expect(path).toBe('abacus/print/printers/p1/filament-plan')
    expect(init?.method).toBe('POST')
    expect(JSON.parse(String(init?.body))).toEqual(base.request)
  })

  it('passes the connection through as a query param when one is selected', async () => {
    const { result } = renderHook(
      () => useFilamentPlan({ ...base, connectionId: 'c 1' }),
      { wrapper }
    )
    await waitFor(() => expect(result.current.plan).not.toBeNull())
    expect(mockApi.mock.calls[0][0]).toBe('abacus/print/printers/p1/filament-plan?connectionId=c%201')
  })
})

describe('useFilamentPlan — when it refuses to ask', () => {
  const silent = async (over: Parameters<typeof useFilamentPlan>[0]) => {
    const { result } = renderHook(() => useFilamentPlan(over), { wrapper })
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    expect(mockApi).not.toHaveBeenCalled()
    expect(result.current.plan).toBeNull()
  }

  it('does not ask before a printer is discovered', () => silent({ ...base, printerId: null }))

  it('does not ask when there is nothing to plan', () => silent({ ...base, request: null }))

  it('does not ask against a roster it has not seen', () =>
    // An empty signature is "the roster read hasn't landed", which the key cannot
    // distinguish from "a roster with nothing loaded" — so the plan would be cached
    // under a key that means two different things.
    silent({ ...base, rosterSignature: '' }))

  it('does not ask when the caller has the print path disabled', () =>
    silent({ ...base, enabled: false }))
})

describe('useFilamentPlan — keying', () => {
  it('names both the request and the roster, so neither can change unnoticed', () => {
    const { result } = renderHook(() => useFilamentPlan(base), { wrapper })
    expect(result.current).toBeDefined()
    const key = queryClient.getQueryCache().getAll()[0].queryKey as readonly unknown[]
    expect(key).toEqual(
      abacusPrintKeys.filamentPlan('p1', JSON.stringify(base.request), 'roster-a', undefined)
    )
    // and it sits under the print prefix, so a connection switch or a manual
    // refresh busting `abacusPrintKeys.all` reaches it
    expect(key.slice(0, abacusPrintKeys.all.length)).toEqual([...abacusPrintKeys.all])
  })

  it('re-asks when the DESIGN changes', async () => {
    const { result, rerender } = renderHook((props: { colorHex: string }) =>
      useFilamentPlan({ ...base, request: request(props.colorHex) }), {
      wrapper,
      initialProps: { colorHex: '#123456' },
    })
    await waitFor(() => expect(result.current.plan).not.toBeNull())
    expect(mockApi).toHaveBeenCalledTimes(1)
    rerender({ colorHex: '#abcdef' })
    await waitFor(() => expect(mockApi).toHaveBeenCalledTimes(2))
  })

  it('re-asks when the ROSTER changes, without anyone invalidating anything', async () => {
    // The invalidation story: nothing busts this query on a spool change. The
    // roster read refetches, its raw rows produce a new signature, and the plan
    // moves to a different key on its own.
    const { result, rerender } = renderHook((props: { sig: string }) =>
      useFilamentPlan({ ...base, rosterSignature: props.sig }), {
      wrapper,
      initialProps: { sig: 'roster-a' },
    })
    await waitFor(() => expect(result.current.plan).not.toBeNull())
    rerender({ sig: 'roster-b' })
    await waitFor(() => expect(mockApi).toHaveBeenCalledTimes(2))
  })

  it('does NOT re-ask for a question it has already answered', async () => {
    const { result, rerender } = renderHook((props: { sig: string }) =>
      useFilamentPlan({ ...base, rosterSignature: props.sig }), {
      wrapper,
      initialProps: { sig: 'roster-a' },
    })
    await waitFor(() => expect(result.current.plan).not.toBeNull())
    rerender({ sig: 'roster-b' })
    await waitFor(() => expect(mockApi).toHaveBeenCalledTimes(2))
    rerender({ sig: 'roster-a' })
    await waitFor(() => expect(result.current.plan).not.toBeNull())
    // back to a key already in cache: no third request, and staleTime is Infinity
    // so nothing refetches behind it either
    expect(mockApi).toHaveBeenCalledTimes(2)
  })

  it('two identical questions share ONE fetch', async () => {
    // The studio asks twice — "with my pins" and "what would you pick" — and with
    // nothing pinned those are byte-equal requests. Equal keys are what make the
    // second query free rather than a duplicate round trip.
    const { result } = renderHook(
      () => [useFilamentPlan(base), useFilamentPlan(base)] as const,
      { wrapper }
    )
    await waitFor(() => expect(result.current[0].plan).not.toBeNull())
    expect(result.current[1].plan).not.toBeNull()
    expect(mockApi).toHaveBeenCalledTimes(1)
  })
})

describe('useFilamentPlan — holding the previous answer', () => {
  it('keeps the last plan on screen while a new key resolves', async () => {
    const { result, rerender } = renderHook((props: { sig: string }) =>
      useFilamentPlan({ ...base, rosterSignature: props.sig }), {
      wrapper,
      initialProps: { sig: 'roster-a' },
    })
    await waitFor(() => expect(result.current.plan).not.toBeNull())
    expect(result.current.isPlaceholder).toBe(false)

    // second answer differs, and resolves only when we let it
    let release: (() => void) | undefined
    mockApi.mockImplementation(
      () => new Promise<Response>((r) => { release = () => r(ok(planBody('0.2'))) })
    )
    rerender({ sig: 'roster-b' })

    // the studio does not blank: the old assignment is still there, flagged as held
    await waitFor(() => expect(result.current.isPlaceholder).toBe(true))
    expect(result.current.plan?.assignments[0].filament?.slotId).toBe('0.1')

    release?.()
    await waitFor(() => expect(result.current.plan?.assignments[0].filament?.slotId).toBe('0.2'))
    expect(result.current.isPlaceholder).toBe(false)
  })
})

describe('useFilamentPlan — awaitingAnswer: an earlier plan, with a newer one on its way', () => {
  // The studio lets a part the plan never mentions read "waits for the printer"
  // only while this is true — so it must be true exactly when something IS being
  // asked, and never merely because an old plan is still on screen.
  type Props = { colorHex: string | null }
  const renderPlan = () =>
    renderHook(
      (props: Props) =>
        useFilamentPlan({ ...base, request: props.colorHex ? request(props.colorHex) : null }),
      { wrapper, initialProps: { colorHex: '#123456' } as Props }
    )

  it('false once the printer has answered the design in hand', async () => {
    const { result } = renderPlan()
    await waitFor(() => expect(result.current.plan).not.toBeNull())
    expect(result.current.awaitingAnswer).toBe(false)
  })

  it('true while a changed design is being checked, false again when it is answered', async () => {
    const { result, rerender } = renderPlan()
    await waitFor(() => expect(result.current.plan).not.toBeNull())
    let release: (() => void) | undefined
    mockApi.mockImplementation(
      () =>
        new Promise<Response>((r) => {
          release = () => r(ok(planBody('0.2')))
        })
    )
    rerender({ colorHex: '#abcdef' })
    await waitFor(() => expect(result.current.awaitingAnswer).toBe(true))
    expect(result.current.isPlaceholder).toBe(true)
    release?.()
    await waitFor(() => expect(result.current.plan?.assignments[0].filament?.slotId).toBe('0.2'))
    expect(result.current.awaitingAnswer).toBe(false)
  })

  it('true while the printer is not answering and its last plan is held', async () => {
    const { result, rerender } = renderPlan()
    await waitFor(() => expect(result.current.plan).not.toBeNull())
    mockApi.mockResolvedValue(err(502))
    rerender({ colorHex: '#abcdef' })
    await waitFor(() => expect(result.current.notAnswering).toBe(true))
    expect(result.current.awaitingAnswer).toBe(true)
  })

  it('false when the printer is not answering and there is nothing to hold', async () => {
    mockApi.mockResolvedValue(err(502))
    const { result } = renderPlan()
    await waitFor(() => expect(result.current.unavailable).toBe('unreachable'))
    expect(result.current.plan).toBeNull()
    expect(result.current.awaitingAnswer).toBe(false)
  })

  it('false when the read is switched off, though the previous plan is still shown', async () => {
    // No request to send (the filament list is gone): the previous plan stays on
    // screen as a placeholder, and nothing is being asked that could replace it.
    const { result, rerender } = renderPlan()
    await waitFor(() => expect(result.current.plan).not.toBeNull())
    const asked = mockApi.mock.calls.length
    rerender({ colorHex: null })
    await waitFor(() => expect(result.current.isPlaceholder).toBe(true))
    expect(result.current.plan).not.toBeNull()
    expect(result.current.awaitingAnswer).toBe(false)
    expect(mockApi.mock.calls.length).toBe(asked)
  })

  it('never true without the plan being a placeholder or held — in any of those states', async () => {
    // What `planReadings` relies on to keep the submit held while a part waits.
    const seen: Array<ReturnType<typeof useFilamentPlan>> = []
    const { result, rerender } = renderHook(
      (props: Props) => {
        const r = useFilamentPlan({
          ...base,
          request: props.colorHex ? request(props.colorHex) : null,
        })
        seen.push(r)
        return r
      },
      { wrapper, initialProps: { colorHex: '#123456' } as Props }
    )
    await waitFor(() => expect(result.current.plan).not.toBeNull())
    mockApi.mockResolvedValue(err(502))
    rerender({ colorHex: '#abcdef' })
    await waitFor(() => expect(result.current.notAnswering).toBe(true))
    mockApi.mockResolvedValue(ok(planBody('0.3')))
    rerender({ colorHex: '#fedcba' })
    await waitFor(() => expect(result.current.plan?.assignments[0].filament?.slotId).toBe('0.3'))
    rerender({ colorHex: null })
    await waitFor(() => expect(result.current.isPlaceholder).toBe(true))
    expect(seen.length).toBeGreaterThan(4)
    for (const r of seen) {
      if (r.awaitingAnswer) expect(r.isPlaceholder || r.notAnswering).toBe(true)
    }
  })
})

describe('useFilamentPlan — degrading', () => {
  it.each([
    [404, 'not-configured'],
    [502, 'unreachable'],
    [401, 'unauthorized'],
    [403, 'unauthorized'],
    [400, 'error'], // an UNSTRUCTURED 400 — no {detail} envelope, so no refusal
    [500, 'error'],
  ])('turns HTTP %i into the %s reason, never a throw', async (status, reason) => {
    mockApi.mockResolvedValue(err(status as number))
    const { result } = renderHook(() => useFilamentPlan(base), { wrapper })
    await waitFor(() => expect(result.current.unavailable).toBe(reason))
    expect(result.current.plan).toBeNull()
    // and it settles — never a spinner with no way out
    expect(result.current.isLoading).toBe(false)
  })

  it('degrades a body that is not a plan rather than consuming it as assignments', async () => {
    // A proxy error page or a stray HTML body must not reach `materialize` as an
    // assignment list. `readFilamentPlanResponse` is the boundary guard.
    mockApi.mockResolvedValue(ok({ hello: 'world' }))
    const { result } = renderHook(() => useFilamentPlan(base), { wrapper })
    await waitFor(() => expect(result.current.unavailable).toBe('error'))
    expect(result.current.plan).toBeNull()
  })

  it('degrades a transport failure', async () => {
    mockApi.mockRejectedValue(new Error('offline'))
    const { result } = renderHook(() => useFilamentPlan(base), { wrapper })
    await waitFor(() => expect(result.current.unavailable).toBe('error'))
  })

  it('a degraded PLAN is not a failure — it is a 200 the studio renders as warnings', async () => {
    mockApi.mockResolvedValue(ok({ ...planBody('0.1'), status: 'degraded' }))
    const { result } = renderHook(() => useFilamentPlan(base), { wrapper })
    await waitFor(() => expect(result.current.plan).not.toBeNull())
    expect(result.current.plan?.status).toBe('degraded')
    expect(result.current.unavailable).toBeNull()
  })
})

describe('useFilamentPlan — a refusal is not a failure', () => {
  it("a coded 4xx becomes 'refused' and carries the service's words", async () => {
    mockApi.mockResolvedValue(
      refusal(400, 'palette_too_large', 'palette supports at most 8 entries')
    )
    const { result } = renderHook(() => useFilamentPlan(base), { wrapper })
    await waitFor(() => expect(result.current.unavailable).toBe('refused'))
    expect(result.current.unavailableDetail).toBe('palette supports at most 8 entries')
    expect(result.current.plan).toBeNull()
    expect(result.current.isLoading).toBe(false)
  })

  it("a 400 the PROXY emitted (ambiguous connection) stays 'error'", async () => {
    // Shape, not status: the proxy's own failures are {error: string}, and an
    // ambiguous connection needs the Settings remediation, not refusal copy.
    mockApi.mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => ({ error: 'Multiple connections — pass ?connectionId=' }),
    } as unknown as Response)
    const { result } = renderHook(() => useFilamentPlan(base), { wrapper })
    await waitFor(() => expect(result.current.unavailable).toBe('error'))
    expect(result.current.unavailableDetail).toBeNull()
  })

  it("a coded 401 is still 'unauthorized' — an expired token is not a refusal", async () => {
    // THH relays its auth failures in the SAME {detail:{code,message}} envelope.
    // Classifying by shape alone would eat the re-pair remediation.
    mockApi.mockResolvedValue(refusal(401, 'unauthorized', 'token expired'))
    const { result } = renderHook(() => useFilamentPlan(base), { wrapper })
    await waitFor(() => expect(result.current.unavailable).toBe('unauthorized'))
    expect(result.current.unavailableDetail).toBeNull()
  })

  it('a non-JSON error body still degrades by status', async () => {
    // A 502 whose body is an HTML error page must stay 'unreachable' — the body
    // read is guarded on its own, not left to the outer catch.
    mockApi.mockResolvedValue({
      ok: false,
      status: 502,
      json: async () => {
        throw new SyntaxError('Unexpected token <')
      },
    } as unknown as Response)
    const { result } = renderHook(() => useFilamentPlan(base), { wrapper })
    await waitFor(() => expect(result.current.unavailable).toBe('unreachable'))
  })

  it('a refusal clears when a new question is answered', async () => {
    mockApi.mockResolvedValue(
      refusal(400, 'palette_too_large', 'palette supports at most 8 entries')
    )
    const { result, rerender } = renderHook((props: { sig: string }) =>
      useFilamentPlan({ ...base, rosterSignature: props.sig }), {
      wrapper,
      initialProps: { sig: 'roster-a' },
    })
    await waitFor(() => expect(result.current.unavailable).toBe('refused'))

    mockApi.mockResolvedValue(ok(planBody('0.1')))
    rerender({ sig: 'roster-b' })
    await waitFor(() => expect(result.current.plan).not.toBeNull())
    // reason and detail come off the same query.data, so both clear together —
    // no stale sentence can survive a success
    expect(result.current.unavailable).toBeNull()
    expect(result.current.unavailableDetail).toBeNull()
  })
})

/**
 * The key's staleTime is Infinity, so whatever is stored under it IS the plan for
 * that design until the design changes. A timeout used to be stored there like
 * any other result: one slow answer left "unreachable" as the design's plan, and
 * wiped the mapping the printer had given a moment earlier.
 */
describe('useFilamentPlan — the printer stops answering', () => {
  type Props = { colorHex: string; sig?: string; loadout?: string; printerId?: string }
  const renderPlan = (initialProps: Props = { colorHex: '#123456' }) =>
    renderHook(
      (props: Props) =>
        useFilamentPlan({
          printerId: props.printerId ?? 'p1',
          request: request(props.colorHex),
          rosterSignature: props.sig ?? 'roster-a',
          loadoutSignature: props.loadout,
        }),
      { wrapper, initialProps }
    )
  /** Start a re-ask that stays in flight until released. */
  const reaskInFlight = async (result: { current: ReturnType<typeof useFilamentPlan> }) => {
    let release: ((r: Response) => void) | undefined
    mockApi.mockImplementation(
      () =>
        new Promise<Response>((r) => {
          release = r
        })
    )
    act(() => {
      void queryClient.invalidateQueries({ queryKey: abacusPrintKeys.all })
    })
    await waitFor(() => expect(result.current.isFetching).toBe(true))
    return async (response: Response) => {
      await act(async () => {
        release?.(response)
      })
      await waitFor(() => expect(result.current.isFetching).toBe(false))
    }
  }
  const slot = (result: { current: ReturnType<typeof useFilamentPlan> }) =>
    result.current.plan?.assignments[0].filament?.slotId
  /** What "Try again" and the doorbell do: ask every print-service read again. */
  const askAgain = () =>
    act(async () => {
      await queryClient.invalidateQueries({ queryKey: abacusPrintKeys.all })
    })
  /** A mapping on screen, then a changed design the printer does not answer. */
  const heldAfterChange = async (failure: Response | 'offline' = err(502)) => {
    const hook = renderPlan()
    await waitFor(() => expect(hook.result.current.plan).not.toBeNull())
    if (failure === 'offline') mockApi.mockRejectedValue(new Error('offline'))
    else mockApi.mockResolvedValue(failure)
    hook.rerender({ colorHex: '#abcdef' })
    await waitFor(() => expect(hook.result.current.notAnswering).toBe(true))
    return hook
  }

  afterEach(() => {
    vi.useRealTimers()
  })

  it('never stores an unanswered question as that design\'s plan', async () => {
    mockApi.mockResolvedValue(err(502))
    const { result, rerender } = renderPlan()
    await waitFor(() => expect(result.current.unavailable).toBe('unreachable'))
    expect(
      queryClient.getQueryData(
        abacusPrintKeys.filamentPlan('p1', JSON.stringify(request('#123456')), 'roster-a', undefined)
      )
    ).toBeUndefined()

    // away to another design and back — the path that used to serve the stored
    // failure forever, because nothing about the key had changed
    mockApi.mockResolvedValue(ok(planBody('0.1')))
    rerender({ colorHex: '#abcdef' })
    await waitFor(() => expect(result.current.plan).not.toBeNull())
    const asked = mockApi.mock.calls.length
    rerender({ colorHex: '#123456' })
    await waitFor(() => expect(mockApi.mock.calls.length).toBe(asked + 1))
    await waitFor(() => expect(result.current.isPlaceholder).toBe(false))
    expect(result.current.plan).not.toBeNull()
    expect(result.current.unavailable).toBeNull()
  })

  it('an ANSWER of no is still stored — a refusal is not re-asked', async () => {
    mockApi.mockResolvedValue(refusal(400, 'palette_too_large', 'too many colors'))
    const { result, rerender } = renderPlan()
    await waitFor(() => expect(result.current.unavailable).toBe('refused'))
    mockApi.mockResolvedValue(ok(planBody('0.1')))
    rerender({ colorHex: '#abcdef' })
    await waitFor(() => expect(result.current.plan).not.toBeNull())
    const asked = mockApi.mock.calls.length
    rerender({ colorHex: '#123456' })
    await waitFor(() => expect(result.current.unavailable).toBe('refused'))
    expect(mockApi.mock.calls.length).toBe(asked)
  })

  it.each([
    ['the proxy could not reach it (502)', err(502)],
    ['the service faulted (500)', err(500)],
    ['the request never left the browser', 'offline'],
  ] as const)('keeps the last mapping on screen when %s', async (_label, failure) => {
    const { result } = await heldAfterChange(failure)
    // the printer's last answer, not a blank and not a local guess
    expect(slot(result)).toBe('0.1')
    // nothing is told the plan is unavailable — the mapping is on screen
    expect(result.current.unavailable).toBeNull()
    expect(result.current.unavailableDetail).toBeNull()
    // and it has settled: this is not "asking your printer…"
    expect(result.current.isLoading).toBe(false)
    expect(result.current.isPlaceholder).toBe(false)
  })

  it('keeps it when the roster read moved but the SAME spools are loaded', async () => {
    // The common order during a stall: the filament list comes back with a new
    // reading (filament left, the slice-temperature window going unknown), which
    // moves the plan's key — and the plan for it times out. Same spools in the
    // same slots, so the printer's last answer still describes them.
    const { result, rerender } = renderPlan({ colorHex: '#123456', loadout: 'spools-1' })
    await waitFor(() => expect(result.current.plan).not.toBeNull())
    mockApi.mockResolvedValue(err(502))
    rerender({ colorHex: '#123456', sig: 'roster-b', loadout: 'spools-1' })
    await waitFor(() => expect(result.current.notAnswering).toBe(true))
    expect(slot(result)).toBe('0.1')
    expect(result.current.unavailable).toBeNull()
  })

  it('does NOT hold a mapping once a different spool is loaded', async () => {
    // A held slot would now be a different spool, or none — and `materialize`
    // would say "no loaded filament can serve this" about a roster the planner
    // never saw. Nothing can be said about the new loadout without the printer.
    const { result, rerender } = renderPlan({ colorHex: '#123456', loadout: 'spools-1' })
    await waitFor(() => expect(result.current.plan).not.toBeNull())
    mockApi.mockResolvedValue(err(502))
    rerender({ colorHex: '#123456', sig: 'roster-b', loadout: 'spools-2' })
    await waitFor(() => expect(result.current.unavailable).toBe('unreachable'))
    expect(result.current.plan).toBeNull()
    expect(result.current.notAnswering).toBe(false)

    // …and it is held again if the loadout comes back (an AMS wake blip)
    rerender({ colorHex: '#123456', sig: 'roster-a2', loadout: 'spools-1' })
    await waitFor(() => expect(result.current.notAnswering).toBe(true))
    expect(slot(result)).toBe('0.1')
  })

  it('with no loadout given, any change to the roster drops the held mapping', async () => {
    const { result, rerender } = renderPlan()
    await waitFor(() => expect(result.current.plan).not.toBeNull())
    mockApi.mockResolvedValue(err(502))
    rerender({ colorHex: '#123456', sig: 'roster-b' })
    await waitFor(() => expect(result.current.unavailable).toBe('unreachable'))
    expect(result.current.plan).toBeNull()
  })

  it('does NOT carry one printer\'s mapping over to another', async () => {
    const { result, rerender } = renderPlan()
    await waitFor(() => expect(result.current.plan).not.toBeNull())
    mockApi.mockResolvedValue(err(502))
    rerender({ colorHex: '#123456', printerId: 'p2' })
    await waitFor(() => expect(result.current.unavailable).toBe('unreachable'))
    expect(result.current.plan).toBeNull()
    expect(result.current.notAnswering).toBe(false)

    // …including for the length of every re-ask, when the query is back in
    // flight and `keepPreviousData` would hand the other printer's plan back
    const settle = await reaskInFlight(result)
    expect(result.current.plan).toBeNull()
    expect(result.current.unavailable).toBe('unreachable')
    expect(result.current.isPlaceholder).toBe(false)
    await settle(err(502))
    expect(result.current.plan).toBeNull()
    expect(result.current.unavailable).toBe('unreachable')
  })

  it('a refusal replaces what is held — an older plan does not come back after it', async () => {
    const { result, rerender } = renderPlan()
    await waitFor(() => expect(result.current.plan).not.toBeNull())
    mockApi.mockResolvedValue(refusal(400, 'palette_too_large', 'too many colors'))
    rerender({ colorHex: '#abcdef' })
    await waitFor(() => expect(result.current.unavailable).toBe('refused'))
    mockApi.mockResolvedValue(err(502))
    rerender({ colorHex: '#fedcba' })
    await waitFor(() => expect(result.current.unavailable).toBe('unreachable'))
    expect(result.current.plan).toBeNull()
    expect(result.current.notAnswering).toBe(false)

    // and the old refusal, with its sentence, does not come back during a re-ask
    const settle = await reaskInFlight(result)
    expect(result.current.unavailable).toBe('unreachable')
    expect(result.current.unavailableDetail).toBeNull()
    await settle(err(502))
    expect(result.current.unavailable).toBe('unreachable')
  })

  it('stays flagged, with the mapping up, for the whole of each re-ask', async () => {
    // Each re-ask puts the query back in flight. The note must not blink off for
    // the length of every attempt, and the mapping must not blank under it.
    const { result } = await heldAfterChange()
    const settle = await reaskInFlight(result)
    expect(result.current.notAnswering).toBe(true)
    expect(slot(result)).toBe('0.1')
    expect(result.current.unavailable).toBeNull()
    // one steady state: not "asking your printer…" every half minute
    expect(result.current.isLoading).toBe(false)
    expect(result.current.isPlaceholder).toBe(false)

    // unanswered again: still flagged, still up
    await settle(err(502))
    expect(result.current.notAnswering).toBe(true)
    expect(slot(result)).toBe('0.1')
  })

  it('with nothing to hold, a re-ask does not flip the panel back to "asking"', async () => {
    mockApi.mockResolvedValue(err(502))
    const { result } = renderPlan()
    await waitFor(() => expect(result.current.unavailable).toBe('unreachable'))
    const settle = await reaskInFlight(result)
    expect(result.current.unavailable).toBe('unreachable')
    expect(result.current.isLoading).toBe(false)
    await settle(ok(planBody('0.1')))
    expect(slot(result)).toBe('0.1')
    expect(result.current.unavailable).toBeNull()
  })

  it('a failed refetch over an ANSWERED design leaves it answered', async () => {
    // "Try again" (and the doorbell) refetch every print query, answered plans
    // included. The key names every input, so the stored answer is still right:
    // this is not "the printer has not checked this version of the design".
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { result } = renderPlan()
    await waitFor(() => expect(result.current.plan).not.toBeNull())
    mockApi.mockResolvedValue(err(502))
    await askAgain()
    expect(slot(result)).toBe('0.1')
    expect(result.current.notAnswering).toBe(false)
    expect(result.current.unavailable).toBeNull()
    expect(result.current.isPlaceholder).toBe(false)

    // and an answered question is not put on the recheck — it is settled
    const asked = mockApi.mock.calls.length
    await act(async () => {
      await vi.advanceTimersByTimeAsync(NOT_ANSWERING_RECHECK_MS * 2)
    })
    expect(mockApi.mock.calls.length).toBe(asked)
    expect(result.current.notAnswering).toBe(false)
  })

  it('holds through the retry the app makes before giving up', async () => {
    // Production retries a thrown read once. Until that retry has failed too the
    // question is still in flight (the previous answer shows as a placeholder);
    // only then is it "not answering".
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, retryDelay: 1 } } })
    const { result, rerender } = renderPlan()
    await waitFor(() => expect(result.current.plan).not.toBeNull())
    mockApi.mockResolvedValue(err(502))
    const asked = mockApi.mock.calls.length
    rerender({ colorHex: '#abcdef' })
    await waitFor(() => expect(result.current.notAnswering).toBe(true))
    expect(mockApi.mock.calls.length).toBe(asked + 2)
    expect(slot(result)).toBe('0.1')
    expect(result.current.unavailable).toBeNull()
  })

  it('picks back up with the printer\'s answer for the design as it now stands', async () => {
    const { result } = await heldAfterChange()
    mockApi.mockResolvedValue(ok(planBody('0.2')))
    await askAgain()
    await waitFor(() => expect(result.current.notAnswering).toBe(false))
    expect(slot(result)).toBe('0.2')
    expect(result.current.unavailable).toBeNull()
    expect(JSON.parse(String(mockApi.mock.calls.at(-1)?.[1]?.body))).toEqual(request('#abcdef'))
  })

  it('going back to a design the printer already answered is not "not answering"', async () => {
    const { result, rerender } = await heldAfterChange()
    const asked = mockApi.mock.calls.length
    rerender({ colorHex: '#123456' })
    await waitFor(() => expect(result.current.notAnswering).toBe(false))
    expect(slot(result)).toBe('0.1')
    expect(mockApi.mock.calls.length).toBe(asked)
  })

  it('asks again on its own while unanswered, and not once it is answered', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { result } = await heldAfterChange()
    mockApi.mockResolvedValue(ok(planBody('0.2')))
    const asked = mockApi.mock.calls.length
    await act(async () => {
      await vi.advanceTimersByTimeAsync(NOT_ANSWERING_RECHECK_MS - 1_000)
    })
    expect(mockApi.mock.calls.length).toBe(asked)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000)
    })
    await waitFor(() => expect(slot(result)).toBe('0.2'))
    expect(result.current.notAnswering).toBe(false)
    expect(mockApi.mock.calls.length).toBe(asked + 1)

    // answered: the question is settled and is never asked again
    await act(async () => {
      await vi.advanceTimersByTimeAsync(NOT_ANSWERING_RECHECK_MS * 2)
    })
    expect(mockApi.mock.calls.length).toBe(asked + 1)
  })

  it('with nothing to hold, it still asks again on its own and recovers', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    mockApi.mockResolvedValue(err(502))
    const { result } = renderPlan()
    await waitFor(() => expect(result.current.unavailable).toBe('unreachable'))
    expect(result.current.notAnswering).toBe(false)

    mockApi.mockResolvedValue(ok(planBody('0.1')))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(NOT_ANSWERING_RECHECK_MS + 1_000)
    })
    await waitFor(() => expect(result.current.plan).not.toBeNull())
    expect(result.current.unavailable).toBeNull()
  })
})
