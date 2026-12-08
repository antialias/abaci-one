'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type {
  NextSessionFocus,
  PlayerSessionPreferencesConfig,
} from '@/db/schema/player-session-preferences'
import type { FocusRequestView, LastLean } from '@/lib/curriculum/kid-report/load'
import type { KidReport } from '@/lib/curriculum/kid-report/reading'
import { api } from '@/lib/queryClient'
import { kidReportKeys, sessionPreferencesKeys } from '@/lib/queryKeys'

/** The report route's answer (A58) */
export interface KidReportResponse {
  report: KidReport
  focusRequest: FocusRequestView | null
  lastLean: LastLean | null
  timeZone: string
  canStart: boolean
}

/** This browser's time zone, or UTC */
function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

async function fetchKidReport(playerId: string): Promise<KidReportResponse> {
  const tz = encodeURIComponent(browserTimeZone())
  const res = await api(`curriculum/${playerId}/report?tz=${tz}`)
  if (!res.ok) throw new Error("Failed to read the kid's report")
  return res.json()
}

/**
 * The kid's report, as of when it was read. Read again on every mount: a
 * session may have used the request up, or another tab changed it, since the
 * cache was filled.
 */
export function useKidReport(playerId: string) {
  return useQuery({
    queryKey: kidReportKeys.detail(playerId),
    queryFn: () => fetchKidReport(playerId),
    refetchOnMount: 'always',
  })
}

/** A Take it off or Undo for a request that is no longer the stored one (409) */
export class FocusChangedError extends Error {
  constructor() {
    super('The stored request changed')
    this.name = 'FocusChangedError'
  }
}

/** Read the report and the preferences again (after a write, or a 409) */
function useRefetchFocus(playerId: string) {
  const queryClient = useQueryClient()
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: kidReportKeys.detail(playerId) }),
      queryClient.invalidateQueries({ queryKey: sessionPreferencesKeys.detail(playerId) }),
    ])
}

/**
 * The kid's stored request changed: the report and the preferences the start
 * screen reads both follow, so a draft made with the old request is not
 * reused (A57 §6)
 */
function useFocusChanged(playerId: string) {
  const queryClient = useQueryClient()
  const refetch = useRefetchFocus(playerId)
  return (focus: NextSessionFocus | null) => {
    queryClient.setQueryData<PlayerSessionPreferencesConfig | null>(
      sessionPreferencesKeys.detail(playerId),
      (stored) => {
        if (!stored) return stored
        if (focus) return { ...stored, nextSessionFocus: focus }
        const { nextSessionFocus: _taken, ...rest } = stored
        return rest as PlayerSessionPreferencesConfig
      }
    )
    // Returned, so the mutation stays pending (its button disabled) until
    // the report and the preferences have been read again
    return refetch()
  }
}

/** "Make it the focus": PUT the move as the next session's request */
export function useSetNextSessionFocus(playerId: string) {
  const changed = useFocusChanged(playerId)
  return useMutation({
    mutationFn: async (skillId: string): Promise<NextSessionFocus> => {
      const res = await api(`curriculum/${playerId}/next-session-focus`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ skillId }),
      })
      if (!res.ok) throw new Error('Failed to make it the focus')
      return (await res.json()).focus
    },
    onSuccess: (focus) => changed(focus),
  })
}

/**
 * Undo / Take it off: DELETE the request on screen, by its id. Another
 * request stored since (409) clears nothing: both reads are made again and
 * the error is a `FocusChangedError`, for the screen to say so.
 */
export function useClearNextSessionFocus(playerId: string) {
  const changed = useFocusChanged(playerId)
  const refetch = useRefetchFocus(playerId)
  return useMutation({
    mutationFn: async (id: string): Promise<boolean> => {
      const res = await api(
        `curriculum/${playerId}/next-session-focus?id=${encodeURIComponent(id)}`,
        { method: 'DELETE' }
      )
      if (res.status === 409) throw new FocusChangedError()
      if (!res.ok) throw new Error('Failed to take it off')
      return (await res.json()).cleared
    },
    onSuccess: () => changed(null),
    onError: (error) => (error instanceof FocusChangedError ? refetch() : undefined),
  })
}
