'use client'

/**
 * `GET /api/curriculum/[playerId]/offers` (practice-kinds A28.5): the kid's
 * plan, every part with the kid's standing on it, and at most one offer. The
 * start screen draws from this alone (plus the preferences for the length,
 * games and arithmetic's shared settings). Read fresh each time the dialog
 * opens.
 */

import { useQuery } from '@tanstack/react-query'
import type { OffersResponse } from '@/lib/curriculum/plan/offers'
import { api } from '@/lib/queryClient'

export const practiceOffersKeys = {
  all: ['practice-offers'] as const,
  detail: (playerId: string) => [...practiceOffersKeys.all, playerId] as const,
}

async function fetchOffers(playerId: string): Promise<OffersResponse> {
  const res = await api(`curriculum/${playerId}/offers`)
  if (!res.ok) throw new Error('Failed to fetch practice offers')
  return (await res.json()) as OffersResponse
}

export function usePracticeOffers(playerId: string) {
  return useQuery({
    queryKey: practiceOffersKeys.detail(playerId),
    queryFn: () => fetchOffers(playerId),
    staleTime: 0,
    retry: false,
  })
}
