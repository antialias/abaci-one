/**
 * useThhFilamentCatalog (Gitea #19) — the live roster read, pinned at the wire→signal
 * seam. The proxy read is mocked (no service), so this locks exactly what #382's new
 * fields become for the panel: an external row folds into an `external` spool; a
 * null-family external DROPS from the catalog yet still raises `externalUnprintable`
 * (the signal survives the drop); `amsPresent` is a tri-state (true / false / undefined
 * against a pre-#382 service); and AMS rows are unchanged. Two sequential queries fire
 * (printers → filaments), so the mock dispatches on the request path.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ThhFilamentRow, ThhPrinterRow } from '@/lib/abacus/print/filament-wire'
import { NOT_ANSWERING_RECHECK_MS } from '@/lib/abacus/print/not-answering'
import { api } from '@/lib/queryClient'
import { abacusPrintKeys } from '@/lib/queryKeys'
import { useThhFilamentCatalog } from '../useThhFilamentCatalog'

vi.mock('@/lib/queryClient', () => ({ api: vi.fn() }))
const mockApi = vi.mocked(api)

function ok(body: unknown): Response {
  return { ok: true, status: 200, json: async () => body } as unknown as Response
}

/** Wire the two reads: a single printer, then the given filaments payload. */
function mockRoster(opts: {
  multiMaterial?: boolean
  filaments: ThhFilamentRow[]
  amsPresent?: boolean
  printer?: Partial<ThhPrinterRow>
}) {
  const filamentsBody: Record<string, unknown> = { filaments: opts.filaments }
  if (opts.amsPresent !== undefined) filamentsBody.amsPresent = opts.amsPresent
  mockApi.mockImplementation((path: string) => {
    if (path.includes('/filaments')) return Promise.resolve(ok(filamentsBody))
    return Promise.resolve(
      ok({
        printers: [{ id: 'p1', multiMaterial: opts.multiMaterial ?? false, ...opts.printer }],
      })
    )
  })
}

let queryClient: QueryClient
beforeEach(() => {
  mockApi.mockReset()
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
})

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
}

describe('useThhFilamentCatalog — external (no-AMS) spool', () => {
  it('folds a resolved external row into an external spool; amsPresent false, not unprintable', async () => {
    mockRoster({
      multiMaterial: false,
      amsPresent: false,
      filaments: [
        {
          external: true,
          slotId: null,
          family: 'PLA',
          colorHex: '112233FF',
          brand: 'Sunlu',
          product: 'PLA+',
        },
      ],
    })
    const { result } = renderHook(() => useThhFilamentCatalog({ enabled: true }), { wrapper })

    await waitFor(() => expect(result.current.catalog?.source).toBe('thh-ams'))
    expect(result.current.catalog?.spools).toEqual([
      {
        id: 'external-0',
        name: 'Sunlu PLA+',
        hex: '#112233',
        material: 'PLA',
        // kept as fields so a pin can name this spool by identity (Gitea #37)
        brand: 'Sunlu',
        product: 'PLA+',
        external: true,
      },
    ])
    expect(result.current.amsPresent).toBe(false)
    expect(result.current.externalUnprintable).toBe(false)
    expect(result.current.rosterEmpty).toBe(false)
    expect(result.current.unavailable).toBeNull()
  })

  it('DROPS a null-family external from the catalog but still raises externalUnprintable', async () => {
    mockRoster({
      amsPresent: false,
      filaments: [{ external: true, slotId: null, family: null, colorHex: '112233FF' }],
    })
    const { result } = renderHook(() => useThhFilamentCatalog({ enabled: true }), { wrapper })

    await waitFor(() => expect(result.current.externalUnprintable).toBe(true))
    // the row is dropped (no PLA default), yet the catalog stays thh-ams with 0 spools…
    expect(result.current.catalog?.source).toBe('thh-ams')
    expect(result.current.catalog?.spools).toHaveLength(0)
    // …and rosterEmpty is FALSE — a row DOES exist, distinguishing state E from state C.
    expect(result.current.rosterEmpty).toBe(false)
    expect(result.current.amsPresent).toBe(false)
  })
})

describe('useThhFilamentCatalog — AMS + back-compat', () => {
  it('an AMS roster reports amsPresent:true and no external-unprintable', async () => {
    const wipeTower = {
      version: 1 as const,
      profile: 'orca-rectangle-60-v1',
      maxFilaments: 6,
      envelopeMm: { minX: -4, minY: -4, maxX: 66, maxY: 56 },
      process: {
        prime_tower_width: 60,
        prime_tower_brim_width: 3,
        wipe_tower_wall_type: 'rectangle',
      },
    }
    mockRoster({
      multiMaterial: true,
      amsPresent: true,
      printer: { bed: { sizeMm: { x: 256, y: 256, z: 250 } }, wipeTower },
      filaments: [{ slotId: '0.1', family: 'PLA', colorHex: 'A0A0A0FF', brand: 'Bambu Lab' }],
    })
    const { result } = renderHook(() => useThhFilamentCatalog({ enabled: true }), { wrapper })

    await waitFor(() => expect(result.current.catalog?.spools).toHaveLength(1))
    expect(result.current.catalog?.spools[0]).toMatchObject({ id: '0.1', material: 'PLA' })
    expect(result.current.catalog?.spools[0].external).toBeUndefined()
    expect(result.current.amsPresent).toBe(true)
    expect(result.current.externalUnprintable).toBe(false)
    expect(result.current.printerBed?.sizeMm).toEqual({ x: 256, y: 256, z: 250 })
    expect(result.current.wipeTower).toBe(wipeTower)
  })

  it('a pre-#382 response (no amsPresent field) yields amsPresent: undefined', async () => {
    mockRoster({
      multiMaterial: true,
      // amsPresent omitted → the service predates #382
      filaments: [{ slotId: '0.1', family: 'PLA', colorHex: 'A0A0A0FF' }],
    })
    const { result } = renderHook(() => useThhFilamentCatalog({ enabled: true }), { wrapper })

    await waitFor(() => expect(result.current.catalog?.spools).toHaveLength(1))
    expect(result.current.amsPresent).toBeUndefined()
    // the static capability is still available for the panel's `?? printerMultiMaterial` fallback
    expect(result.current.printerMultiMaterial).toBe(true)
  })

  it('an empty roster reports rosterEmpty with no external-unprintable', async () => {
    mockRoster({ multiMaterial: false, amsPresent: false, filaments: [] })
    const { result } = renderHook(() => useThhFilamentCatalog({ enabled: true }), { wrapper })

    await waitFor(() => expect(result.current.rosterEmpty).toBe(true))
    expect(result.current.externalUnprintable).toBe(false)
    expect(result.current.amsPresent).toBe(false)
  })
})

/**
 * The print service runs on a machine that stalls for minutes at a time, and the
 * proxy gives up on it after 5 s. One refresh that timed out used to REPLACE a
 * working roster with a failure, so the studio fell back to the designed colors
 * mid-session. A read that goes unanswered now keeps the roster last read from
 * the AMS and says so; an ANSWER of "no" (bad token, unpaired) still replaces it.
 */
describe('useThhFilamentCatalog — the printer stops answering', () => {
  const loaded: ThhFilamentRow[] = [
    { slotId: '0.1', family: 'PLA', colorHex: 'A0A0A0FF', brand: 'Bambu Lab' },
  ]
  const status = (code: number) =>
    ({ ok: false, status: code, json: async () => ({}) }) as unknown as Response
  /** Every print-service read fails the given way from here on. */
  const down = (how: number | 'offline') =>
    mockApi.mockImplementation(() =>
      how === 'offline' ? Promise.reject(new Error('offline')) : Promise.resolve(status(how))
    )
  /** What "Try again" and the doorbell do: ask every print-service read again. */
  const askAgain = () =>
    act(async () => {
      await queryClient.invalidateQueries({ queryKey: abacusPrintKeys.all })
    })
  const readRoster = async () => {
    mockRoster({ multiMaterial: true, amsPresent: true, filaments: loaded })
    const hook = renderHook(() => useThhFilamentCatalog({ enabled: true }), { wrapper })
    await waitFor(() => expect(hook.result.current.catalog?.spools).toHaveLength(1))
    return hook
  }

  afterEach(() => {
    vi.useRealTimers()
  })

  it.each([
    ['the proxy could not reach it (502)', 502],
    ['the service faulted (500)', 500],
    ['the request never left the browser', 'offline'],
  ] as const)('keeps the roster last read from the AMS when %s', async (_label, how) => {
    const { result } = await readRoster()
    expect(result.current.notAnswering).toBe(false)
    const before = {
      readAt: result.current.rosterReadAt,
      signature: result.current.rosterSignature,
      spools: result.current.catalog?.spools,
    }
    expect(before.readAt).not.toBeNull()

    down(how)
    await askAgain()

    await waitFor(() => expect(result.current.notAnswering).toBe(true))
    // not a failure: nothing downstream is told the service is unavailable…
    expect(result.current.unavailable).toBeNull()
    // …and everything it reads is exactly what the AMS last reported
    expect(result.current.catalog?.source).toBe('thh-ams')
    expect(result.current.catalog?.spools).toEqual(before.spools)
    expect(result.current.printerId).toBe('p1')
    expect(result.current.printerMultiMaterial).toBe(true)
    expect(result.current.amsPresent).toBe(true)
    // the plan's key does not move, so the mapping is not re-asked for nothing
    expect(result.current.rosterSignature).toBe(before.signature)
    // "last read at" is still the time of the read that answered
    expect(result.current.rosterReadAt).toBe(before.readAt)
  })

  it('keeps the roster when only the FILAMENTS read goes unanswered', async () => {
    const { result } = await readRoster()
    mockApi.mockImplementation((path: string) =>
      Promise.resolve(
        path.includes('/filaments')
          ? status(502)
          : ok({ printers: [{ id: 'p1', multiMaterial: true }] })
      )
    )
    await askAgain()
    await waitFor(() => expect(result.current.notAnswering).toBe(true))
    expect(result.current.unavailable).toBeNull()
    expect(result.current.catalog?.spools).toHaveLength(1)
  })

  it('picks back up, with the new roster, on the next read that answers', async () => {
    const { result } = await readRoster()
    down(502)
    await askAgain()
    await waitFor(() => expect(result.current.notAnswering).toBe(true))

    mockRoster({
      multiMaterial: true,
      amsPresent: true,
      filaments: [...loaded, { slotId: '0.2', family: 'PETG', colorHex: 'FF0000FF' }],
    })
    await askAgain()
    await waitFor(() => expect(result.current.notAnswering).toBe(false))
    expect(result.current.catalog?.spools.map((s) => s.id)).toEqual(['0.1', '0.2'])
    expect(result.current.unavailable).toBeNull()
  })

  it('asks again on its own while the printer is not answering', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { result } = await readRoster()
    down(502)
    await askAgain()
    await waitFor(() => expect(result.current.notAnswering).toBe(true))

    mockRoster({ multiMaterial: true, amsPresent: true, filaments: loaded })
    const asked = mockApi.mock.calls.length
    // nothing is asked before the recheck is due…
    await act(async () => {
      await vi.advanceTimersByTimeAsync(NOT_ANSWERING_RECHECK_MS - 1_000)
    })
    expect(mockApi.mock.calls.length).toBe(asked)
    // …and nobody has to press anything when it is
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000)
    })
    await waitFor(() => expect(result.current.notAnswering).toBe(false))
    expect(mockApi.mock.calls.length).toBeGreaterThan(asked)
  })

  it('does not keep asking once the printer answers', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { result } = await readRoster()
    expect(result.current.notAnswering).toBe(false)
    const asked = mockApi.mock.calls.length
    await act(async () => {
      await vi.advanceTimersByTimeAsync(NOT_ANSWERING_RECHECK_MS + 5_000)
    })
    expect(mockApi.mock.calls.length).toBe(asked)
  })

  it.each([
    [401, 'unauthorized'],
    [404, 'not-configured'],
  ] as const)('an ANSWER of no (HTTP %i) still replaces the roster', async (code, reason) => {
    const { result } = await readRoster()
    down(code)
    await askAgain()
    await waitFor(() => expect(result.current.unavailable).toBe(reason))
    expect(result.current.catalog).toBeNull()
    expect(result.current.notAnswering).toBe(false)
  })

  it('an answer of no on the FILAMENTS read alone replaces the roster too', async () => {
    // the printers read still answers, so the printer (and the roster's key) stay
    // put — this is the filaments read's own 4xx replacing its own good answer
    const { result } = await readRoster()
    mockApi.mockImplementation((path: string) =>
      Promise.resolve(
        path.includes('/filaments')
          ? status(401)
          : ok({ printers: [{ id: 'p1', multiMaterial: true }] })
      )
    )
    await askAgain()
    await waitFor(() => expect(result.current.unavailable).toBe('unauthorized'))
    expect(result.current.printerId).toBe('p1')
    expect(result.current.catalog).toBeNull()
    expect(result.current.notAnswering).toBe(false)
  })

  it('keeps the roster through the retry the app makes before giving up', async () => {
    // Production retries a thrown read once; the tests above run with none.
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, retryDelay: 1 } } })
    const { result } = await readRoster()
    down(502)
    const asked = mockApi.mock.calls.length
    await askAgain()
    await waitFor(() => expect(result.current.notAnswering).toBe(true))
    // printers and filaments, each asked and retried once
    expect(mockApi.mock.calls.length).toBe(asked + 4)
    expect(result.current.catalog?.spools).toHaveLength(1)
    expect(result.current.unavailable).toBeNull()
  })

  it.each([
    [502, 'unreachable'],
    [500, 'error'],
    ['offline', 'error'],
  ] as const)('with no roster in hand, %s is still the %s failure', async (how, reason) => {
    down(how)
    const { result } = renderHook(() => useThhFilamentCatalog({ enabled: true }), { wrapper })
    await waitFor(() => expect(result.current.unavailable).toBe(reason))
    expect(result.current.catalog).toBeNull()
    expect(result.current.rosterReadAt).toBeNull()
    // there is nothing on screen to call "last read", so this is not that state
    expect(result.current.notAnswering).toBe(false)
    // and it settles — never a loader with no way out
    expect(result.current.isLoading).toBe(false)
  })

  it('with no roster in hand, it still asks again on its own and recovers', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    down(502)
    const { result } = renderHook(() => useThhFilamentCatalog({ enabled: true }), { wrapper })
    await waitFor(() => expect(result.current.unavailable).toBe('unreachable'))

    mockRoster({ multiMaterial: true, amsPresent: true, filaments: loaded })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(NOT_ANSWERING_RECHECK_MS + 1_000)
    })
    await waitFor(() => expect(result.current.catalog?.spools).toHaveLength(1))
    expect(result.current.unavailable).toBeNull()
    expect(result.current.notAnswering).toBe(false)
  })
})

/**
 * `rosterSignature` is the plan's KEY: every byte the planner might weigh.
 * `loadoutSignature` is narrower — which spool sits where — and is what a plan
 * held through an outage must still be a description of.
 */
describe('useThhFilamentCatalog — what is loaded vs what was read', () => {
  const row = (over: Partial<ThhFilamentRow> = {}): ThhFilamentRow => ({
    slotId: '0.1',
    family: 'PLA',
    colorHex: 'A0A0A0FF',
    brand: 'Bambu Lab',
    remainingPct: 80,
    nozzleTempC: { value: 220, min: 190, max: 240 },
    ...over,
  })
  const read = async (filaments: ThhFilamentRow[]) => {
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    mockRoster({ multiMaterial: true, amsPresent: true, filaments })
    const { result, unmount } = renderHook(() => useThhFilamentCatalog({ enabled: true }), {
      wrapper,
    })
    await waitFor(() => expect(result.current.catalog).not.toBeNull())
    const signatures = {
      roster: result.current.rosterSignature,
      loadout: result.current.loadoutSignature,
    }
    unmount()
    return signatures
  }

  it.each([
    ['less filament left', { remainingPct: 79 }],
    // what the service reports whenever its slicer is slow to answer
    ['the slice-temperature window going unknown', { nozzleTempC: null }],
  ] as const)('%s moves the roster signature but not the loadout', async (_label, change) => {
    const before = await read([row()])
    const after = await read([row(change)])
    expect(after.roster).not.toBe(before.roster)
    expect(after.loadout).toBe(before.loadout)
  })

  it.each([
    ['a different color in the slot', [row({ colorHex: 'FF0000FF' })]],
    ['a different material in the slot', [row({ family: 'PETG' })]],
    ['a different product in the slot', [row({ brand: 'Sunlu' })]],
    ['the spool moved to another slot', [row({ slotId: '0.2' })]],
    ['a spool added', [row(), row({ slotId: '0.2' })]],
    ['the spool no longer loaded', [row({ livePresent: false })]],
  ] as const)('%s changes the loadout', async (_label, rows) => {
    const before = await read([row()])
    const after = await read([...rows])
    expect(after.loadout).not.toBe(before.loadout)
  })

  it('is empty until a roster has been read', () => {
    mockApi.mockImplementation(() => new Promise(() => {}))
    const { result } = renderHook(() => useThhFilamentCatalog({ enabled: true }), { wrapper })
    expect(result.current.loadoutSignature).toBe('')
  })
})
