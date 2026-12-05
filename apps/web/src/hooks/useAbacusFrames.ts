'use client'

/**
 * The abacus frames a screen reads, from wherever its camera is: the phone over the socket
 * (useRemoteCameraDesktop) or this computer's own camera (useLocalAbacusFrames). Both give frames
 * of one shape, so the kid's screen and the setup screen read both through one path.
 *
 * Both hooks always run (the rules of hooks); the one not chosen sits idle: the socket hook
 * subscribes only when asked, and the local hook makes no pipeline without a stream.
 */

import type { PipelineChoice } from '@/lib/vision/phonePipelineClient'
import type { TrialLog } from '@/lib/vision/trialLog'
import { type FoundOutline, useLocalAbacusFrames } from './useLocalAbacusFrames'
import {
  type RemoteCameraFrame,
  type UseRemoteCameraDesktopReturn,
  useRemoteCameraDesktop,
} from './useRemoteCameraDesktop'

/** Where the camera is: the phone, or this computer's own camera with its open stream */
export type AbacusFrameSource = { kind: 'phone' } | { kind: 'desk'; stream: MediaStream | null }

export interface AbacusFrames {
  /** Which camera the frames come from (observers get it with each frame) */
  source: 'phone' | 'desk'
  /** The camera is there: the phone joined, or the computer's camera is live */
  connected: boolean
  /** The newest frame (the phone's may be the whole desk) */
  latestFrame: RemoteCameraFrame | null
  /** The newest frame of the abacus itself, the one numbers are read from, or null */
  latestAbacusFrame: RemoteCameraFrame | null
  /** Where this computer's pipeline runs (the desk camera only; the phone's is its own) */
  pipeline: PipelineChoice | null
  /** The trial log's id for the reads: the phone's session, or the desk camera's own */
  trial: string | null
  /**
   * Where the abacus was found in this computer's camera's whole picture (the phone keeps its
   * own), or null
   */
  found: FoundOutline | null
  /** This computer's camera's trial log, for the reads to be written into (null: the phone's) */
  trialLog: TrialLog | null
  /** The socket hook, for what only the phone has (pairing, torch, frame rate) */
  remote: UseRemoteCameraDesktopReturn
}

export function useAbacusFrames(source: AbacusFrameSource): AbacusFrames {
  const remote = useRemoteCameraDesktop()
  const local = useLocalAbacusFrames(source.kind === 'desk' ? source.stream : null)
  if (source.kind === 'desk') {
    return {
      source: 'desk',
      connected: local.connected,
      latestFrame: local.latestFrame,
      latestAbacusFrame: local.latestAbacusFrame,
      pipeline: local.pipeline,
      trial: local.trial,
      found: local.found,
      trialLog: local.trialLog,
      remote,
    }
  }
  return {
    source: 'phone',
    connected: remote.isPhoneConnected,
    latestFrame: remote.latestFrame,
    latestAbacusFrame: remote.latestAbacusFrame,
    pipeline: null,
    trial: remote.currentSessionId,
    found: null,
    trialLog: null,
    remote,
  }
}
