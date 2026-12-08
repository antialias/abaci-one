/**
 * A session start uses the "Make it the focus" request up (A57 §5), so the
 * kid's report and the preferences are read again after it (A58): a report
 * card mounted, or a start screen opened, later does not show the request as
 * still waiting.
 */

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { kidReportKeys, sessionPreferencesKeys } from '@/lib/queryKeys'
import { useStartSessionPlan } from '../useSessionPlan'

vi.mock('@/lib/queryClient', () => ({
  api: async () =>
    new Response(JSON.stringify({ plan: { id: 'plan-1', status: 'in_progress' } }), {
      status: 200,
    }),
}))

describe('starting a session', () => {
  it('marks the kid report and the preferences stale', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    client.setQueryData(kidReportKeys.detail('kid'), { focusRequest: { id: 'req-1' } })
    client.setQueryData(sessionPreferencesKeys.detail('kid'), { nextSessionFocus: { id: 'req-1' } })
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    )
    const { result } = renderHook(() => useStartSessionPlan(), { wrapper })
    await act(async () => {
      await result.current.mutateAsync({ playerId: 'kid', planId: 'plan-1' })
    })
    expect(client.getQueryState(kidReportKeys.detail('kid'))?.isInvalidated).toBe(true)
    expect(client.getQueryState(sessionPreferencesKeys.detail('kid'))?.isInvalidated).toBe(true)
  })
})
