/**
 * Setting only the rods of a kid's "my abacus" (the start screen's rods
 * line): the identity is read fresh, PUT with only `columns` changed (the
 * colours another screen saved are kept), and `/offers` is refetched. A
 * failed save rejects and leaves `/offers` and the identity cache alone.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import type React from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { practiceOffersKeys } from '@/components/practice/start-screen/usePracticeOffers'
import { playerAbacusIdentityKeys } from '@/lib/queryKeys'
import { useSetPlayerAbacusColumns } from '../usePlayerAbacusIdentity'

let queryClient: QueryClient
const fetchMock = vi.fn()

beforeEach(() => {
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  fetchMock.mockReset()
  global.fetch = fetchMock as unknown as typeof fetch
})

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
)

const SAVED = { colorScheme: 'heaven-earth', colorPalette: 'nature', columns: 4 }
const json = (body: unknown, ok = true) =>
  Promise.resolve({ ok, json: () => Promise.resolve(body) } as Response)

describe('useSetPlayerAbacusColumns', () => {
  it('reads the identity, PUTs it with only the columns changed, and refetches /offers', async () => {
    fetchMock
      .mockReturnValueOnce(json({ identity: SAVED }))
      .mockReturnValueOnce(json({ identity: { ...SAVED, columns: 13 } }))
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries')
    const { result } = renderHook(() => useSetPlayerAbacusColumns('kid-1'), { wrapper })

    await act(() => result.current.mutateAsync(13))

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock.mock.calls[0][0]).toBe('/api/players/kid-1/abacus-identity')
    expect(fetchMock.mock.calls[0][1]?.method ?? 'GET').toBe('GET')
    const [url, init] = fetchMock.mock.calls[1]
    expect(url).toBe('/api/players/kid-1/abacus-identity')
    expect(init.method).toBe('PUT')
    expect(JSON.parse(init.body)).toEqual({ identity: { ...SAVED, columns: 13 } })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: practiceOffersKeys.detail('kid-1') })
    expect(queryClient.getQueryData(playerAbacusIdentityKeys.detail('kid-1'))).toEqual({
      ...SAVED,
      columns: 13,
    })
  })

  it('rejects on a failed save, refetching nothing', async () => {
    fetchMock
      .mockReturnValueOnce(json({ identity: SAVED }))
      .mockReturnValueOnce(json({ error: 'Not authorized' }, false))
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries')
    const { result } = renderHook(() => useSetPlayerAbacusColumns('kid-1'), { wrapper })

    await act(async () => {
      await expect(result.current.mutateAsync(13)).rejects.toThrow()
    })

    expect(invalidate).not.toHaveBeenCalled()
    expect(queryClient.getQueryData(playerAbacusIdentityKeys.detail('kid-1'))).toBeUndefined()
  })

  it('saves nothing when the identity cannot be read', async () => {
    fetchMock.mockReturnValueOnce(json({ error: 'Not authorized' }, false))
    const { result } = renderHook(() => useSetPlayerAbacusColumns('kid-1'), { wrapper })

    await act(async () => {
      await expect(result.current.mutateAsync(13)).rejects.toThrow()
    })

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
