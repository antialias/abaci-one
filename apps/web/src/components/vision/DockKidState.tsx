'use client'

import { css } from '../../../styled-system/css'

/**
 * What the docked camera is doing, as a kid sees it. The kids can't read, so each state is
 * carried by a picture; the caption under it is for grown-ups.
 *
 * - waiting: no phone yet (or the phone is there but has sent no picture)
 * - asleep: the phone was there and has gone (its screen slept, or it lost the connection), or
 *   this computer's camera stopped (unplugged, the lid closed)
 * - loading: the reader is still loading (a neutral wait, shown on every page load)
 * - no-model: there is no reader to read the beads with (it is known to be none or unavailable)
 * - looking: pictures arrive, but the abacus or its columns are not found yet
 * - reading: the beads are being read
 * - tap: the desk camera waits for a tap before it asks for the camera
 * - no-camera: this computer's camera would not open
 */
export type DockKidState =
  | 'waiting'
  | 'asleep'
  | 'loading'
  | 'no-model'
  | 'looking'
  | 'reading'
  | 'tap'
  | 'no-camera'

/**
 * Where the reader (the bead classifier) stands: loaded; known to be none or unavailable (the
 * last ask failed); or neither yet, still loading or not asked.
 */
export type ReaderState = 'loaded' | 'none' | 'loading'

export function readerState(classifier: {
  isModelLoaded: boolean
  isModelUnavailable?: boolean
}): ReaderState {
  if (classifier.isModelLoaded) return 'loaded'
  return classifier.isModelUnavailable ? 'none' : 'loading'
}

/**
 * The docked camera's state, for the phone and this computer's own camera alike: both send the
 * same frames, read only once their columns are counted.
 */
export function dockKidState(input: {
  /** The desk camera waits for a tap before it asks for the camera */
  needsTap?: boolean
  /** The desk camera would not open */
  cameraFailed?: boolean
  /** The camera is there: the phone joined, or the computer's camera is live */
  connected: boolean
  hasPicture: boolean
  reader: ReaderState
  hasAbacusFrame: boolean
  counted: boolean
}): DockKidState {
  if (input.needsTap) return 'tap'
  if (input.cameraFailed) return 'no-camera'
  if (!input.connected) return 'asleep'
  if (!input.hasPicture) return 'waiting'
  if (input.reader === 'none') return 'no-model'
  if (input.reader === 'loading') return 'loading'
  if (!input.hasAbacusFrame || !input.counted) return 'looking'
  return 'reading'
}

const PICTURES: Record<DockKidState, { icon: string; caption: string }> = {
  waiting: { icon: '📱', caption: 'Waiting for the phone' },
  asleep: { icon: '📱💤', caption: 'Phone asleep: wake it' },
  loading: { icon: '⏳', caption: 'Getting ready' },
  'no-model': { icon: '🧮🚫', caption: 'No reader' },
  looking: { icon: '🔍🧮', caption: 'Looking for the abacus' },
  reading: { icon: '👀', caption: 'Reading' },
  tap: { icon: '📷', caption: 'Tap to start the camera' },
  'no-camera': { icon: '📷🚫', caption: "The camera won't open" },
}

/** This computer's camera in place of the phone, where the picture shows which camera */
const DESK_PICTURES: Partial<Record<DockKidState, { icon: string; caption: string }>> = {
  waiting: { icon: '📷', caption: 'Starting the camera' },
  asleep: { icon: '📷💤', caption: 'Camera stopped: plug it in or open the lid' },
}

/** The picture for a state, big (over the feed) or small (in the status bar). */
export function DockKidPicture({
  state,
  size = 'big',
  caption = true,
  camera = 'phone',
}: {
  state: DockKidState
  size?: 'big' | 'small'
  caption?: boolean
  /** Which camera: the phone's pictures show a phone, the desk camera's a camera */
  camera?: 'phone' | 'desk'
}) {
  const picture = (camera === 'desk' && DESK_PICTURES[state]) || PICTURES[state]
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
          animation:
            state === 'waiting' || state === 'looking' || state === 'loading' ? 'pulse' : undefined,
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
