'use client'

import { css } from '../../../styled-system/css'

/**
 * What the docked camera is doing, as a kid sees it. The kids can't read, so each state is
 * carried by a picture; the caption under it is for grown-ups.
 *
 * - waiting: no phone yet (or the phone is there but has sent no picture)
 * - asleep: the phone was there and has gone (its screen slept, or it lost the connection)
 * - no-model: there is no reader to read the beads with
 * - looking: pictures arrive, but the abacus or its columns are not found yet
 * - reading: the beads are being read
 * - tap: the desk camera waits for a tap before it asks for the camera
 */
export type DockKidState = 'waiting' | 'asleep' | 'no-model' | 'looking' | 'reading' | 'tap'

/** The phone path's state. A phone frame is read only once its columns are counted. */
export function phoneDockState(input: {
  phoneConnected: boolean
  hasPicture: boolean
  modelLoaded: boolean
  hasAbacusFrame: boolean
  counted: boolean
}): DockKidState {
  if (!input.phoneConnected) return 'asleep'
  if (!input.hasPicture) return 'waiting'
  if (!input.modelLoaded) return 'no-model'
  if (!input.hasAbacusFrame || !input.counted) return 'looking'
  return 'reading'
}

/** The desk camera's state. */
export function deskDockState(input: {
  needsTap: boolean
  modelLoaded: boolean
  calibrated: boolean
}): DockKidState {
  if (input.needsTap) return 'tap'
  if (!input.modelLoaded) return 'no-model'
  if (!input.calibrated) return 'looking'
  return 'reading'
}

const PICTURES: Record<DockKidState, { icon: string; caption: string }> = {
  waiting: { icon: '📱', caption: 'Waiting for the phone' },
  asleep: { icon: '📱💤', caption: 'Phone asleep: wake it' },
  'no-model': { icon: '🧮🚫', caption: 'No reader' },
  looking: { icon: '🔍🧮', caption: 'Looking for the abacus' },
  reading: { icon: '👀', caption: 'Reading' },
  tap: { icon: '📷', caption: 'Tap to start the camera' },
}

/** The picture for a state, big (over the feed) or small (in the status bar). */
export function DockKidPicture({
  state,
  size = 'big',
  caption = true,
}: {
  state: DockKidState
  size?: 'big' | 'small'
  caption?: boolean
}) {
  const picture = PICTURES[state]
  return (
    <span
      data-element="kid-state"
      data-kid-state={state}
      role="img"
      aria-label={picture.caption}
      title={picture.caption}
      className={css({
        display: 'inline-flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 0.5,
        pointerEvents: 'none',
      })}
    >
      <span
        aria-hidden="true"
        className={css({
          fontSize: size === 'big' ? '3xl' : 'md',
          lineHeight: 1,
          animation: state === 'waiting' || state === 'looking' ? 'pulse' : undefined,
        })}
      >
        {picture.icon}
      </span>
      {caption && size === 'big' && (
        <span aria-hidden="true" className={css({ fontSize: '10px', color: 'gray.400' })}>
          {picture.caption}
        </span>
      )}
    </span>
  )
}
