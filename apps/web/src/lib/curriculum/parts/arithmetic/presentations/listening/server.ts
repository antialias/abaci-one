/**
 * The server's half of a Listening try (A36): the payload it stores, built
 * from the part (its level and pacing, never the client's), and of the
 * screen's own observations only `replays` (an integer 0 to 999) and
 * `spoke` (`clips` or `browser`), kept when well formed. Pure.
 */

import type { TryPayload } from '@/db/schema/session-plans'
import { replaysOf } from '../paced/settings'
import { LISTENING, type ListeningPayload, listeningPartOf, type Spoke } from './presentation'

function spokeOf(value: unknown): Spoke | undefined {
  return value === 'clips' || value === 'browser' ? value : undefined
}

/** A Listening try's stored payload */
export function listeningPayloadOf(part: object, sent: TryPayload): ListeningPayload {
  const { level, pacing } = listeningPartOf(part)
  const replays = replaysOf(sent.replays)
  const spoke = spokeOf(sent.spoke)
  return {
    kind: 'arithmetic',
    presentation: LISTENING,
    level,
    pacing,
    ...(replays !== undefined ? { replays } : {}),
    ...(spoke !== undefined ? { spoke } : {}),
  }
}
