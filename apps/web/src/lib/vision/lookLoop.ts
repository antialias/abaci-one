/**
 * The look loop: on each animation frame, grab the camera's picture only when a look will use it,
 * hand it to the pipeline client (phonePipelineClient.ts), and give the answer to the caller.
 * Pure: no React, no socket. The phone's camera page drives it today; a screen with its own camera
 * can drive it the same way.
 *
 * Pacing: the pipeline says when it next wants a frame (`nextInMs`; null: not until its wake). A
 * frame is grabbed when the loop is woken or that time is due, and never while a look is out: the
 * next frame is grabbed once the last look has answered. There is no timer: the due time is
 * checked on the loop's animation frames.
 *
 * Wakes: the client's `onWake` (a run or a load ended) and `onFallback` (the worker failed, and
 * its wakes went with it) both call `wake()`; createPipelineLoop wires both. A look that fails
 * wakes the loop too, so it looks again on the next frame. A look that fails after `stop()` (the
 * pipeline closed as its page left) is no failure, and is not reported.
 *
 * Nothing the caller gives can stop the loop by throwing: a frame source, `send` or `paused` that
 * throws, an answer that fails to apply, even `onLookFailed` itself, is reported (or logged) and
 * the loop goes on to the next frame.
 *
 * One handle per client, made once: its pacing and the look still out outlive the runs, so a run
 * started while the last run's look is out waits for that look to answer.
 */

import type { RgbaPicture } from './phoneCut'
import type { LookResult, SendWanted } from './phonePipeline'
import type { PhonePipelineClient, PipelineChoice } from './phonePipelineClient'

/** What the loop needs of the pipeline client */
export type LookClient = Pick<PhonePipelineClient, 'look'>

/** Where the frames come from */
export interface FrameSource {
  /** The camera's current picture, or null when there is none yet (looked for on the next frame) */
  grab(): RgbaPicture | null
}

/**
 * A video element's current picture, drawn into `canvas`: the canvas keeps the picture looked
 * at until the next grab (the trial log reads it)
 */
export function videoFrameSource(video: HTMLVideoElement, canvas: HTMLCanvasElement): FrameSource {
  return {
    grab() {
      if (video.readyState < 2) return null
      canvas.width = video.videoWidth
      canvas.height = video.videoHeight
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      if (!ctx || canvas.width === 0 || canvas.height === 0) return null
      ctx.drawImage(video, 0, 0)
      return ctx.getImageData(0, 0, canvas.width, canvas.height)
    },
  }
}

/** One run of the loop: what it looks at, what it sends, and where the answers go */
export interface LookRun {
  source: FrameSource
  /** What the look should send, asked on each frame grabbed */
  send: () => SendWanted
  /** While true, the loop grabs and looks at nothing (it still ticks) */
  paused?: () => boolean
  /**
   * Every answer to this run's looks, even one that comes after the run stopped (the trial log),
   * before `apply`; `grabMs` is how long the grab took
   */
  record?: (result: LookResult, grabMs: number) => void
  /** An answer to this run's look, while this run is on */
  apply: (result: LookResult) => void
}

export interface LookLoopOptions {
  client: LookClient
  /** A look that failed, or an answer that failed to apply, while its run was on */
  onLookFailed?: (error: unknown) => void
  /** The loop's clock, in ms (default performance.now) */
  now?: () => number
  /** The loop's frames (default requestAnimationFrame / cancelAnimationFrame) */
  requestFrame?: (callback: () => void) => number
  cancelFrame?: (id: number) => void
}

export interface LookLoop {
  /**
   * Start a run, which looks at once (after the look still out, if any). A run on is replaced:
   * a new camera stream, or a change in what to send.
   */
  start(run: LookRun): void
  /** Stop the run on: no frame is grabbed after this, and its look still out is only recorded */
  stop(): void
  /** The next frame is worth grabbing (the client's onWake and onFallback) */
  wake(): void
}

export function createLookLoop(options: LookLoopOptions): LookLoop {
  const {
    client,
    onLookFailed: reportFailure = (error: unknown) =>
      console.error('[lookLoop] Look failed:', error),
    now = () => performance.now(),
    requestFrame = (callback: () => void) => requestAnimationFrame(callback),
    cancelFrame = (id: number) => cancelAnimationFrame(id),
  } = options

  /** Report a failure; a report that throws is only logged, so the loop never stops on it */
  const onLookFailed = (error: unknown) => {
    try {
      reportFailure(error)
    } catch (thrown) {
      console.error('[lookLoop] Reporting a failed look failed:', thrown, error)
    }
  }

  // When the next frame is worth grabbing: woken, or at `dueAt` (this loop's clock)
  const next = { woken: true, dueAt: 0 }
  // The one look out, if any; it always settles
  let lookOut: Promise<void> | null = null
  let current: { run: LookRun; stopped: boolean; frameId: number } | null = null

  const start = (run: LookRun) => {
    stop()
    const on = { run, stopped: false, frameId: 0 }
    current = on

    const again = () => {
      on.frameId = requestFrame(tick)
    }

    /** One animation frame: grab and look, when a look will use the frame */
    const look = () => {
      if (run.paused?.()) return again()
      // Grab only a frame a look will use: the pipeline is free, or something is due
      if (!next.woken && now() < next.dueAt) return again()
      const grabStart = now()
      const pixels = run.source.grab()
      if (!pixels) return again()
      const grabMs = now() - grabStart
      const send = run.send()
      // A wake from here on is for the next look
      next.woken = false
      // A look that fails, or an answer that fails to apply, is reported and the loop goes on:
      // `looking` always settles, so a run that waits on it starts too
      const looking: Promise<void> = client
        .look(pixels, send)
        .then((result) => {
          next.dueAt = result.nextInMs === null ? Number.POSITIVE_INFINITY : now() + result.nextInMs
          // The trial log first: its finder lines come before the lines `apply` writes
          run.record?.(result, grabMs)
          if (!on.stopped) run.apply(result)
        })
        .catch((error) => {
          // Look again on the next frame: a failed look may leave no due time and no wake coming
          // (a stopped run asks for no next frame, so a closed pipeline still ends it)
          next.woken = true
          if (!on.stopped) onLookFailed(error)
        })
      lookOut = looking
      looking.then(() => {
        if (lookOut === looking) lookOut = null
        if (!on.stopped) again()
      })
    }

    const tick = () => {
      if (on.stopped) return
      try {
        look()
      } catch (error) {
        // The source, `send` or `paused` threw (or the client did, before its look began):
        // reported, and the next frame tries again
        next.woken = true
        onLookFailed(error)
        again()
      }
    }

    // A new run looks at once
    next.woken = true
    if (lookOut) lookOut.then(tick)
    else tick()
  }

  const stop = () => {
    if (!current) return
    current.stopped = true
    if (current.frameId) cancelFrame(current.frameId)
    current = null
  }

  return {
    start,
    stop,
    wake() {
      next.woken = true
    },
  }
}

/** What a pipeline loop needs of its client: looks, and a close */
export type PipelineLoopClient = LookClient & { close(): void }

export interface PipelineLoopOptions<C extends PipelineLoopClient>
  extends Omit<LookLoopOptions, 'client'> {
  /** Make the client with these hooks (createPhonePipelineClient, or a test's fake) */
  makeClient: (hooks: {
    onWake: () => void
    onFallback: (choice: PipelineChoice) => void
  }) => C
  /** Told after the loop is woken when the worker fails and the page looks from then on */
  onFallback?: (choice: PipelineChoice) => void
}

export interface PipelineLoop<C extends PipelineLoopClient> {
  loop: LookLoop
  client: C
  /** Stop the loop and close the client (its look still out fails, unreported) */
  close(): void
}

/**
 * A pipeline client and the look loop on it, wired together: the client's wakes and its
 * fallback wake the loop. The client needs its hooks when it is made and the loop needs the
 * client, so this is the one place that ties them. One per page or hook, so the pipeline's
 * holds and the loop's pacing outlive its runs.
 */
export function createPipelineLoop<C extends PipelineLoopClient>(
  options: PipelineLoopOptions<C>
): PipelineLoop<C> {
  const { makeClient, onFallback, ...loopOptions } = options
  let loop: LookLoop | null = null
  const client = makeClient({
    onWake: () => loop?.wake(),
    onFallback: (choice) => {
      // The worker's wakes are gone with it: the page's pipeline looks on the next frame
      loop?.wake()
      onFallback?.(choice)
    },
  })
  const made = createLookLoop({ ...loopOptions, client })
  loop = made
  return {
    loop: made,
    client,
    close() {
      made.stop()
      client.close()
    },
  }
}
