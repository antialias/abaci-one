'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { practiceOffersKeys } from '@/components/practice/start-screen/usePracticeOffers'
import type { AbacusIdentity } from '@/lib/abacus/identity'
import { api } from '@/lib/queryClient'
import { playerAbacusIdentityKeys } from '@/lib/queryKeys'

interface AbacusIdentityResponse {
  identity: AbacusIdentity
}

/** A read or save of the identity the server refused, with its HTTP status (403: not allowed) */
export class AbacusIdentityRequestError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message)
  }
}

async function fetchAbacusIdentity(playerId: string): Promise<AbacusIdentity> {
  const res = await api(`players/${playerId}/abacus-identity`)
  if (!res.ok) throw new AbacusIdentityRequestError('Failed to fetch abacus identity', res.status)
  const data: AbacusIdentityResponse = await res.json()
  return data.identity
}

async function saveAbacusIdentity(
  playerId: string,
  identity: AbacusIdentity
): Promise<AbacusIdentity> {
  const res = await api(`players/${playerId}/abacus-identity`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identity }),
  })
  if (!res.ok) throw new AbacusIdentityRequestError('Failed to save abacus identity', res.status)
  const data: AbacusIdentityResponse = await res.json()
  return data.identity
}

/**
 * Hook: Fetch a player's "my abacus" identity (server answers the stock
 * defaults when the player has no saved row)
 */
export function usePlayerAbacusIdentity(playerId: string | null) {
  return useQuery({
    queryKey: playerAbacusIdentityKeys.detail(playerId ?? 'anonymous'),
    queryFn: () => fetchAbacusIdentity(playerId as string),
    enabled: Boolean(playerId),
    // Identity changes only via an explicit save — keep stale longer
    staleTime: 1000 * 60 * 30,
  })
}

/**
 * Hook: Save a player's abacus identity with optimistic update
 */
export function useSavePlayerAbacusIdentity(playerId: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (identity: AbacusIdentity) => saveAbacusIdentity(playerId, identity),
    onMutate: async (identity) => {
      await queryClient.cancelQueries({
        queryKey: playerAbacusIdentityKeys.detail(playerId),
      })

      const previous = queryClient.getQueryData<AbacusIdentity>(
        playerAbacusIdentityKeys.detail(playerId)
      )

      queryClient.setQueryData(playerAbacusIdentityKeys.detail(playerId), identity)

      return { previous }
    },
    onError: (_err, _identity, context) => {
      if (context?.previous !== undefined) {
        queryClient.setQueryData(playerAbacusIdentityKeys.detail(playerId), context.previous)
      }
    },
    onSettled: (savedIdentity) => {
      if (savedIdentity) {
        queryClient.setQueryData(playerAbacusIdentityKeys.detail(playerId), savedIdentity)
      }
    },
  })
}

/**
 * Hook: set only the rods (`columns`) of a player's "my abacus", as the start
 * screen's rods line does. Reads the identity fresh from the server at the
 * save, so the colours another screen saved are kept, PUTs it with only
 * `columns` changed, then refetches `/offers`: every level, cap and note the
 * rods decide is worked out again. Nothing changes on screen before the
 * server answers, so a failed save leaves the screen as it was.
 */
export function useSetPlayerAbacusColumns(playerId: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (columns: number) => {
      const current = await fetchAbacusIdentity(playerId)
      return saveAbacusIdentity(playerId, { ...current, columns })
    },
    onSuccess: (saved) => {
      queryClient.setQueryData(playerAbacusIdentityKeys.detail(playerId), saved)
      return queryClient.invalidateQueries({ queryKey: practiceOffersKeys.detail(playerId) })
    },
  })
}
