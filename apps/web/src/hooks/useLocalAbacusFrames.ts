'use client'

/**
 * The computer's own camera, read as the phone reads its camera: a look loop (lookLoop.ts) on
 * the phone pipeline (phonePipelineClient.ts: the frame finder, the column counter and the slot
 * cut, in a worker when the browser can), on this hook's own video element. Each cut it makes is
 * a frame of the same shape the phone sends over the socket (RemoteCameraFrame), so the kid's
 * screen and the setup screen read both through one path.
 *
 * Only cuts are made here (`send: 'cut'`): before the abacus is held there is no frame, and the
 * caller shows the camera's own video to aim it.
 *
 * The camera is opened by the caller; this hook takes its stream. A stream whose video track
 * ends (a USB camera unplugged, the lid closed) is no longer `connected`, and nothing is looked at.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  createPipelineLoop,
  type FrameSource,
  type PipelineLoop,
  videoFrameSource,
} from '@/lib/vision/lookLoop'
import {
  createPhonePipelineClient,
  type PhonePipelineClient,
  type PhonePipelineClientOptions,
  type PipelineChoice,
} from '@/lib/vision/phonePipelineClient'
import { cameraSettings, createLookTrialLog } from '@/lib/vision/phoneTrialLog'
import { openTrialLog, TRIAL_LOG_ENABLED, type TrialLog } from '@/lib/vision/trialLog'
import type { QuadCorners } from '@/types/vision'
import type { RemoteCameraFrame } from './useRemoteCameraDesktop'

export interface LocalAbacusFrames {
  /** The camera's picture is live: a stream whose video track has not ended and is not muted */
  connected: boolean
  /** The newest frame; with only cuts made here, the same as latestAbacusFrame */
  latestFrame: RemoteCameraFrame | null
  /** The newest frame cut at the held abacus, or null while nothing is held */
  latestAbacusFrame: RemoteCameraFrame | null
  /** Where the pipeline runs, once chosen (null: no camera yet) */
  pipeline: PipelineChoice | null
  /** This stream's trial-log id (`desk-<time>`), for the reads' log too; null without a stream */
  trial: string | null
  /** Where the abacus was found in the camera's whole picture, or null while it is not */
  found: FoundOutline | null
  /**
   * This stream's trial log, once started (local servers only): the one writer of the trial's
   * desk log, so the reads are written into it (useDeskTrialLog), not into a second one
   */
  trialLog: TrialLog | null
}

/** The found abacus's corners, in the pixels of the camera's whole picture (width by height) */
export interface FoundOutline {
  corners: QuadCorners
  width: number
  height: number
}

function sameOutline(a: FoundOutline | null, b: FoundOutline | null): boolean {
  if (a === null || b === null) return a === b
  if (a.width !== b.width || a.height !== b.height) return false
  const keys = ['topLeft', 'topRight', 'bottomRight', 'bottomLeft'] as const
  return keys.every((k) => a.corners[k].x === b.corners[k].x && a.corners[k].y === b.corners[k].y)
}

/**
 * Only a picture not grabbed before: while the video's time has not moved on (paused or stalled)
 * there is no frame, so a still picture is not looked at again and again as if it were new
 */
function newFramesOnly(video: HTMLVideoElement, source: FrameSource): FrameSource {
  let lastTime: number | null = null
  return {
    grab() {
      if (video.currentTime === lastTime) return null
      const picture = source.grab()
      if (picture) lastTime = video.currentTime
      return picture
    },
  }
}

export interface UseLocalAbacusFramesOptions {
  /** Make the pipeline client (tests give a fake) */
  createClient?: (options: PhonePipelineClientOptions) => PhonePipelineClient
}

export function useLocalAbacusFrames(
  stream: MediaStream | null,
  options: UseLocalAbacusFramesOptions = {}
): LocalAbacusFrames {
  const createClientRef = useRef(options.createClient ?? createPhonePipelineClient)
  const pipelineRef = useRef<PipelineLoop<PhonePipelineClient> | null>(null)
  const logRef = useRef<TrialLog | null>(null)
  const recorderRef = useRef<ReturnType<typeof createLookTrialLog> | null>(null)

  const [frame, setFrame] = useState<RemoteCameraFrame | null>(null)
  const [found, setFound] = useState<FoundOutline | null>(null)
  // The stream whose track ended: a new stream is connected from its first render
  const [endedStream, setEndedStream] = useState<MediaStream | null>(null)
  // The stream whose track is muted (the camera gives no picture for now: the lid closed, the
  // camera taken by another app); live again on unmute
  const [mutedStream, setMutedStream] = useState<MediaStream | null>(null)
  const [trialLog, setTrialLog] = useState<TrialLog | null>(null)
  const [pipeline, setPipeline] = useState<PipelineChoice | null>(null)
  const [trial, setTrial] = useState<string | null>(null)

  /** The pipeline and its loop, made when a camera first comes (none for a phone) */
  const pipelineLoop = useCallback((): PipelineLoop<PhonePipelineClient> => {
    if (!pipelineRef.current) {
      const made = createPipelineLoop({
        makeClient: createClientRef.current,
        onFallback: (choice) => {
          // The page's pipeline numbers its looks from 1 again
          recorderRef.current?.restart()
          logRef.current?.line({ ev: 'pipeline', ...choice })
          setPipeline(choice)
        },
        onLookFailed: (err) => console.error('[useLocalAbacusFrames] Look failed:', err),
      })
      made.client.chosen.then((choice) => {
        if (pipelineRef.current === made) setPipeline((now) => now ?? choice)
      })
      pipelineRef.current = made
    }
    return pipelineRef.current
  }, [])

  // The worker (and its models) go with the hook
  useEffect(
    () => () => {
      pipelineRef.current?.close()
      pipelineRef.current = null
    },
    []
  )

  useEffect(() => {
    setFrame(null)
    setFound(null)
    if (!stream) {
      setTrial(null)
      // No camera (none yet, or the phone's instead): the worker and its models go
      pipelineRef.current?.close()
      pipelineRef.current = null
      setPipeline(null)
      return
    }
    const { loop, client } = pipelineLoop()
    const id = `desk-${Date.now()}`
    setTrial(id)

    // The picture looked at: a video element of this hook's own, and the canvas each look is
    // drawn into (the trial log saves pictures from it)
    const video = document.createElement('video')
    video.muted = true
    video.playsInline = true
    video.srcObject = stream
    const play = () => {
      try {
        video
          .play()
          ?.catch((err) => console.warn('[useLocalAbacusFrames] The video did not play:', err))
      } catch (err) {
        console.warn('[useLocalAbacusFrames] The video did not play:', err)
      }
    }
    play()
    const canvas = document.createElement('canvas')
    // A paused video gives no new frames (newFramesOnly): what was found is no longer shown, and
    // it is asked to play again: once now when the page is visible, else when it is shown again
    const onPause = () => {
      setFrame(null)
      setFound(null)
      if (document.visibilityState === 'visible') play()
    }
    video.addEventListener('pause', onPause)
    const onVisible = () => {
      if (document.visibilityState === 'visible' && video.paused) play()
    }
    document.addEventListener('visibilitychange', onVisible)

    // The trial log (local servers only) starts once the pipeline knows where it runs. This
    // run's looks are recorded by this run's recorder: a look still out when the next stream
    // starts goes into its own (closed) log, not the next one's.
    let open = true
    let started = false
    let recorder: ReturnType<typeof createLookTrialLog> | null = null
    const log = TRIAL_LOG_ENABLED ? openTrialLog(id, 'desk') : null
    if (log) {
      client.chosen.then(({ pipeline: where, reason }) => {
        if (!open) return
        started = true
        log.line({
          ev: 'start',
          source: 'desk',
          camera: cameraSettings(stream),
          screen: { w: window.innerWidth, h: window.innerHeight, dpr: window.devicePixelRatio },
          ua: navigator.userAgent,
          pipeline: where,
          pipelineReason: reason,
        })
        recorder = createLookTrialLog(log)
        logRef.current = log
        recorderRef.current = recorder
        setTrialLog(log)
      })
    }

    // While the track is muted nothing is looked at, and nothing found is shown
    let muted = false
    loop.start({
      source: newFramesOnly(video, videoFrameSource(video, canvas)),
      send: () => 'cut',
      paused: () => muted,
      record: (result, grabMs) => recorder?.record(canvas, result, grabMs),
      apply: (result) => {
        if (muted) return
        // The corners the frame is cut at (else the finder's hold), in the picture looked at
        const corners = result.cut?.corners ?? result.held
        const outline =
          corners && canvas.width > 0
            ? { corners, width: canvas.width, height: canvas.height }
            : null
        setFound((prev) => (sameOutline(prev, outline) ? prev : outline))
        if (!result.cut) setFrame(null)
        else if (result.frame?.mode === 'cropped')
          setFrame({ ...result.frame, timestamp: Date.now() })
      },
    })

    // A camera whose track ends shows nothing more: stop looking, and say it is gone
    const track = stream.getVideoTracks?.()[0] ?? null
    const onEnded = () => {
      loop.stop()
      setFrame(null)
      setFound(null)
      setEndedStream(stream)
    }
    if (track?.readyState === 'ended') onEnded()
    track?.addEventListener?.('ended', onEnded)
    const onMute = () => {
      muted = true
      setFrame(null)
      setFound(null)
      setMutedStream(stream)
    }
    const onUnmute = () => {
      muted = false
      setMutedStream((now) => (now === stream ? null : now))
    }
    if (track?.muted) onMute()
    track?.addEventListener?.('mute', onMute)
    track?.addEventListener?.('unmute', onUnmute)

    return () => {
      open = false
      loop.stop()
      track?.removeEventListener?.('ended', onEnded)
      track?.removeEventListener?.('mute', onMute)
      track?.removeEventListener?.('unmute', onUnmute)
      video.removeEventListener('pause', onPause)
      document.removeEventListener('visibilitychange', onVisible)
      video.srcObject = null
      if (logRef.current === log) logRef.current = null
      if (recorderRef.current === recorder) recorderRef.current = null
      setTrialLog((now) => (now === log ? null : now))
      if (started) log?.line({ ev: 'stop' })
      log?.close()
    }
  }, [stream, pipelineLoop])

  return {
    connected: stream !== null && endedStream !== stream && mutedStream !== stream,
    latestFrame: frame,
    latestAbacusFrame: frame,
    pipeline: stream ? pipeline : null,
    trial,
    found: stream ? found : null,
    trialLog: stream ? trialLog : null,
  }
}
