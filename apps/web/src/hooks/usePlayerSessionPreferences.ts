'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { practiceOffersKeys } from '@/components/practice/start-screen/usePracticeOffers'
import type { PlayerSessionPreferencesConfig } from '@/db/schema/player-session-preferences'
import { api } from '@/lib/queryClient'
import { sessionPreferencesKeys } from '@/lib/queryKeys'

/**
 * What a save carries: only the fields that changed are required to be
 * there; the server merges them onto the stored row (one level deep,
 * `offersPutAway` by key).
 */
export type PreferencesSave = Partial<PlayerSessionPreferencesConfig>

interface SessionPreferencesResponse {
  preferences: PlayerSessionPreferencesConfig | null
}

async function fetchSessionPreferences(
  playerId: string
): Promise<PlayerSessionPreferencesConfig | null> {
  const res = await api(`curriculum/${playerId}/session-preferences`)
  if (!res.ok) throw new Error('Failed to fetch session preferences')
  const data: SessionPreferencesResponse = await res.json()
  return data.preferences
}

async function saveSessionPreferences(
  playerId: string,
  preferences: PreferencesSave
): Promise<PlayerSessionPreferencesConfig> {
  const res = await api(`curriculum/${playerId}/session-preferences`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ preferences }),
  })
  if (!res.ok) throw new Error('Failed to save session preferences')
  const data: SessionPreferencesResponse = await res.json()
  return data.preferences!
}

/**
 * Hook: Fetch persisted session preferences for a student. With `fresh`, a
 * mount always reads them again whatever the cache holds: the start screen
 * must see the "Make it the focus" request as it stands (A58), which another
 * tab, the report, or a session start may have changed.
 */
export function usePlayerSessionPreferences(
  playerId: string | null,
  { fresh = false }: { fresh?: boolean } = {}
) {
  return useQuery({
    queryKey: sessionPreferencesKeys.detail(playerId ?? 'anonymous'),
    queryFn: () => fetchSessionPreferences(playerId as string),
    enabled: Boolean(playerId),
    // Preferences don't change often — keep stale longer
    staleTime: 1000 * 60 * 30,
    refetchOnMount: fresh ? 'always' : true,
  })
}

/**
 * Hook: Save session preferences with optimistic update
 */
export function useSavePlayerSessionPreferences(playerId: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (preferences: PreferencesSave) => saveSessionPreferences(playerId, preferences),
    onMutate: async (preferences) => {
      await queryClient.cancelQueries({
        queryKey: sessionPreferencesKeys.detail(playerId),
      })

      const previous = queryClient.getQueryData<PlayerSessionPreferencesConfig | null>(
        sessionPreferencesKeys.detail(playerId)
      )

      // A save carries only what changed; the server merges it onto the stored
      // row (one level deep, `offersPutAway` by key), and so does the cache
      queryClient.setQueryData<PlayerSessionPreferencesConfig | null>(
        sessionPreferencesKeys.detail(playerId),
        (stored) =>
          stored
            ? {
                ...stored,
                ...preferences,
                offersPutAway: { ...stored.offersPutAway, ...preferences.offersPutAway },
              }
            : (preferences as PlayerSessionPreferencesConfig)
      )

      return { previous }
    },
    onError: (_err, _prefs, context) => {
      if (context?.previous !== undefined) {
        queryClient.setQueryData(sessionPreferencesKeys.detail(playerId), context.previous)
      }
    },
    onSettled: (savedPreferences) => {
      if (savedPreferences) {
        queryClient.setQueryData(sessionPreferencesKeys.detail(playerId), savedPreferences)
      }
      // The plan and the put-away offers live in /offers' answer too
      return queryClient.invalidateQueries({ queryKey: practiceOffersKeys.detail(playerId) })
    },
  })
}
