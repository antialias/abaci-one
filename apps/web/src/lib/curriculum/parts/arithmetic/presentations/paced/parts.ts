/**
 * Arithmetic's paced presentations (Flash K8, Listening K10): parts of
 * ready-skill problems at a level, whose screen paces each item itself and
 * whose tries are recorded, not counted. Pure, client-safe.
 */

import { isFlashPart } from '../flash-anzan/presentation'
import { isListeningPart } from '../listening/presentation'

/** Whether a stored part (or a part-like value) is Flash's or Listening's */
export function isPacedPart(part: { presentation?: unknown } | null | undefined): boolean {
  return isFlashPart(part) || isListeningPart(part)
}
