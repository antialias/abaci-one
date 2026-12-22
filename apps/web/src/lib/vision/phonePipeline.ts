/**
 * The phone's look at one frame (Gitea #62, #68, #70), as one pipeline with no DOM: the frame
 * finder and its hold, the column counter and its count hold, the cut and the JPEG. The camera
 * page grabs a frame, looks, and applies what comes back (the grid, the state, the frame to send,
 * the trial-log lines). The same pipeline runs in the page or in a worker.
 *
 * - The finder runs one at a time, on the frame it started on; its result goes through the hold
 *   (frameFinderHold.ts), stamped when it arrives. The held corners are what the phone cuts at.
 * - At a held quad the counter runs when due (columnCountHold.ts), one at a time. A held count is
 *   what the grid is drawn at and the frame is straightened at (the slot canvas, slotCut.ts); a
 *   soroban, and a Studio abacus whose rods are off the standard layout, is cut on the virtual
 *   quad through its rods (sorobanCut.ts). Without a count the frame goes as the plain 300 × 400
 *   cut and the laptop's setting stands.
 * - Without a hold the count is dropped and the whole desk goes, scaled to 640 wide.
 * - At most one frame goes every FRAME_EVERY_MS.
 * - Each look says when the next one needs a frame (`nextInMs`), and `wake` says when a run or a
 *   load ends, so the caller grabs only frames a look will use: the finder is free, or a frame, a
 *   count, a model's retry or the hold's end is due. No timer: the caller checks on its own frames.
 *
 * Both models load the first time they are wanted; their loaders remember a missing or failed
 * model for a while and load again when asked after that (retryingLoader.ts).
 */

import type { FrameCutBy } from '@/hooks/useRemoteCameraDesktop'
import type { QuadCorners } from '@/types/vision'
import type { CountedReading } from './columnCounter'
import { RETRY_AFTER_FAILURE_MS } from './activeModel'
import {
  COUNT_GAP_MS,
  type CountHold,
  type Counted,
  NO_COUNT,
  RECOUNT_MS,
  startCount,
  stepCount,
  wantCount,
} from './columnCountHold'
import type { LoadedColumnCounter } from './columnCounterNets'
import { type Pixels, rgbaPixels } from './cvPort'
import type { FoundFrame, RgbaImage } from './frameFinder'
import {
  expireHold,
  HOLD_FOR_MS,
  type HoldState,
  type HoldStep,
  NO_HOLD,
  stepHold,
} from './frameFinderHold'
import type { LoadedFrameFinder } from './frameFinderNets'
import type { FrameColumnsBy } from './frameColumns'
import { cutQuad, cutSlotCanvas, type RgbaPicture } from './phoneCut'
import { studioCutQuad, virtualQuad } from './sorobanCut'

/** At most one frame goes out this often (10 a second) */
export const FRAME_EVERY_MS = 100
/** JPEG quality of every frame sent */
export const JPEG_QUALITY = 0.8
/** The whole desk goes this wide */
export const RAW_WIDTH = 640

/** A frame ready for the socket: the JPEG (base64, no prefix) and what the laptop needs with it */
export type PhoneFrame =
  | {
      mode: 'cropped'
      imageData: string
      cutBy: FrameCutBy
      /** With a counted cut: the slot canvas's column count */
      columns?: number
      columnsBy?: FrameColumnsBy
    }
  | {
      mode: 'raw'
      imageData: string
      /** The JPEG's dimensions, not the frame's */
      videoDimensions: { width: number; height: number }
    }

/** One frame-finder run, for its `finder` line (finderRunLine), on the frame of look `look` */
export interface FinderRunReport {
  look: number
  model: string
  ms: number
  w: number
  h: number
  found: FoundFrame
  step: HoldStep
}

/** What the trial log gets, in the order it happened */
export type PipelineLogEntry =
  | { kind: 'line'; line: Record<string, unknown> }
  | { kind: 'finder'; run: FinderRunReport }

/** What to send from this look, if anything */
export type SendWanted =
  /** Nothing (not streaming) */
  | 'none'
  /** Only a cut (the frame mode is still raw: the send loop sends the whole desk) */
  | 'cut'
  /** A cut, or the whole desk without a hold */
  | 'any'

export interface LookResult {
  /** This look's number; a `finder` entry names the look its run started on */
  look: number
  /** The finder's held corners, or null (no hold: the whole desk) */
  held: QuadCorners | null
  /** Where the grid is drawn and the frame is cut, while held */
  cut: { corners: QuadCorners; columns: number | null; counted: boolean } | null
  /** The count hold's column count, or null */
  count: number | null
  /** The frame to send, or null (not wanted, not due, or not encoded) */
  frame: PhoneFrame | null
  /** A finder is loaded (the trial log's picture pacing) */
  finderOn: boolean
  /** A finder run started on this frame */
  finderStarted: boolean
  /** Trial-log entries since the last look */
  log: PipelineLogEntry[]
  /**
   * In how many ms the next look needs a frame (0: now), at the same `send`; null: not until
   * `wake` (a finder run or a load is out, and nothing else is due)
   */
  nextInMs: number | null
}

/** A picture to JPEG (base64, no prefix), scaled to `size` when given; null when it can't */
export type EncodeJpeg = (
  picture: RgbaPicture,
  quality: number,
  size?: { width: number; height: number }
) => string | null | Promise<string | null>

export interface PhonePipelineDeps {
  loadFrameFinder: () => Promise<LoadedFrameFinder | null>
  runFrameFinder: (
    frame: RgbaImage
  ) => Promise<{ found: FoundFrame; finder: LoadedFrameFinder } | null>
  loadColumnCounter: () => Promise<LoadedColumnCounter | null>
  runColumnCounter: (
    counter: LoadedColumnCounter,
    picture: Pixels,
    corners: QuadCorners
  ) => Promise<CountedReading>
  encodeJpeg: EncodeJpeg
  /** The clock every hold and rate runs on (ms) */
  now: () => number
  /** Told when a finder or counter run ends, or a model loads: the next look may want a frame */
  wake?: () => void
}

export interface PhonePipeline {
  /** Look at one frame (RGBA). One look at a time: the caller waits for the last to answer. */
  look(pixels: RgbaPicture, send: SendWanted): Promise<LookResult>
}

export function createPhonePipeline(deps: PhonePipelineDeps): PhonePipeline {
  const { now } = deps
  const wake = () => deps.wake?.()

  let finder: LoadedFrameFinder | null = null
  let finderLoading = false
  let finderBusy = false
  // A load that gave nothing is asked again after this (the loader remembers it till then)
  let finderRetryAt = Number.NEGATIVE_INFINITY
  let hold: HoldState = NO_HOLD

  let counter: LoadedColumnCounter | null = null
  let counterLoading = false
  let counterBusy = false
  let counterRetryAt = Number.NEGATIVE_INFINITY
  let countHold: CountHold = NO_COUNT
  // Bumped when the count is dropped, so a run started before that is ignored
  let countEpoch = 0

  let lookCount = 0
  let lastFrameAt = Number.NEGATIVE_INFINITY
  let log: PipelineLogEntry[] = []
  const line = (l: Record<string, unknown>) => log.push({ kind: 'line', line: l })

  const dropCount = () => {
    if (countHold === NO_COUNT) return
    countHold = NO_COUNT
    countEpoch++
  }

  /**
   * Count the columns at this quad in this frame when a run is due, and say what to cut at: the
   * held count's column count and the corners to straighten it from (the virtual quad through the
   * rods of a soroban or an off-layout Studio abacus, else the quad itself), or nothing (the plain
   * cut, at the laptop's setting).
   */
  const countAt = (
    quad: QuadCorners,
    pixels: RgbaPicture
  ): { columns: number; corners: QuadCorners } | undefined => {
    // A load that gave nothing is asked again only once its retry is due (its loader remembers
    // the failure till then): asking on every frame before that would change nothing
    if (!counter && !counterLoading && now() >= counterRetryAt) {
      counterLoading = true
      deps
        .loadColumnCounter()
        .then((loaded) => {
          counter = loaded
          if (!loaded) counterRetryAt = now() + RETRY_AFTER_FAILURE_MS
        })
        .catch((err) => {
          console.error('[PHONE] Column counter load failed:', err)
          counterRetryAt = now() + RETRY_AFTER_FAILURE_MS
        })
        .finally(() => {
          counterLoading = false
          // Loaded or not: the next look uses the model, or learns when to ask for it again
          wake()
        })
    }
    const running = counter
    const startedAt = now()
    if (running && !counterBusy && wantCount(countHold, quad, startedAt)) {
      counterBusy = true
      countHold = startCount(countHold, startedAt)
      const epoch = countEpoch
      deps
        .runColumnCounter(running, rgbaPixels(pixels), quad)
        .then((reading) => {
          if (epoch !== countEpoch) return
          // A soroban is counted only when the served reader says how to cut one
          const counted: Counted | null =
            reading.count !== null &&
            reading.kind !== null &&
            (reading.kind === 'studio' || (running.depth !== null && reading.row !== null))
              ? { kind: reading.kind, count: reading.count, row: reading.row }
              : null
          countHold = stepCount(countHold, counted, quad)
          line({
            ev: 'count',
            model: running.id,
            ms: Math.round(now() - startedAt),
            count: reading.count,
            kind: reading.kind,
            top: reading.top,
            topKind: reading.topKind,
            p: Number(reading.p.toFixed(4)),
            peaks: reading.peaks,
            row: reading.row && [
              Number(reading.row.a.toFixed(4)),
              Number(reading.row.b.toFixed(4)),
            ],
            held: countHold.count?.count ?? null,
            heldKind: countHold.count?.kind ?? null,
          })
        })
        .catch((err) => console.error('[PHONE] Column counter run failed:', err))
        .finally(() => {
          counterBusy = false
          wake()
        })
    }
    const held = countHold.count
    if (held === null) return undefined
    if (held.kind === 'studio') {
      const corners = studioCutQuad(quad, held.row, held.count, countHold.at)
      return { columns: held.count, corners }
    }
    const depth = counter?.depth
    if (!depth || !held.row) return undefined
    return { columns: held.count, corners: virtualQuad(quad, held.row, held.count, depth) }
  }

  /** Whether a frame may go now; marks it sent when so */
  const frameDue = (): boolean => {
    const t = now()
    if (t - lastFrameAt < FRAME_EVERY_MS) return false
    lastFrameAt = t
    return true
  }

  const encodeFrame = async (
    pixels: RgbaPicture,
    held: QuadCorners | null,
    cut: { columns: number; corners: QuadCorners } | undefined
  ): Promise<PhoneFrame | null> => {
    if (held && cut) {
      const imageData = await deps.encodeJpeg(
        cutSlotCanvas(rgbaPixels(pixels), cut.corners, cut.columns),
        JPEG_QUALITY
      )
      if (!imageData) return null
      return {
        mode: 'cropped',
        imageData,
        cutBy: 'finder',
        columns: cut.columns,
        columnsBy: 'counted',
      }
    }
    if (held) {
      const imageData = await deps.encodeJpeg(cutQuad(rgbaPixels(pixels), held), JPEG_QUALITY)
      if (!imageData) return null
      return { mode: 'cropped', imageData, cutBy: 'finder' }
    }
    const size = {
      width: RAW_WIDTH,
      height: Math.round(pixels.height * (RAW_WIDTH / pixels.width)),
    }
    const imageData = await deps.encodeJpeg(pixels, JPEG_QUALITY, size)
    if (!imageData) return null
    return { mode: 'raw', imageData, videoDimensions: size }
  }

  /**
   * When the next look needs a frame, from now: what a look would start or decide, at the times
   * the holds and the rate decide it (the same checks a look makes); null when only a wake will
   */
  const nextInMs = (send: SendWanted): number | null => {
    const t = now()
    const due: number[] = []
    // A free finder runs on the next frame; a missing one is asked again when its loader will
    if (finder ? !finderBusy : !finderLoading) due.push(finder ? t : finderRetryAt)
    const held = hold.held
    if (held) {
      // expireHold drops the hold once more than HOLD_FOR_MS have gone without support
      due.push(hold.supportedAt + HOLD_FOR_MS + 1)
      if (counter && !counterBusy) {
        const ranAt = countHold.ranAt
        due.push(
          wantCount(countHold, held, t) || ranAt === null
            ? t
            : wantCount(countHold, held, ranAt + COUNT_GAP_MS)
              ? ranAt + COUNT_GAP_MS
              : ranAt + RECOUNT_MS
        )
      } else if (!counter && !counterLoading) {
        due.push(counterRetryAt)
      }
    }
    if (held ? send !== 'none' : send === 'any') due.push(lastFrameAt + FRAME_EVERY_MS)
    return due.length > 0 ? Math.max(0, Math.min(...due) - t) : null
  }

  const look = async (pixels: RgbaPicture, send: SendWanted): Promise<LookResult> => {
    const id = ++lookCount

    // A load that gave nothing is asked again only once its retry is due (its loader remembers
    // the failure till then): asking on every frame before that would change nothing
    if (!finder && !finderLoading && now() >= finderRetryAt) {
      finderLoading = true
      deps
        .loadFrameFinder()
        .then((loaded) => {
          finder = loaded
          if (!loaded) finderRetryAt = now() + RETRY_AFTER_FAILURE_MS
        })
        .catch((err) => {
          console.error('[PHONE] Frame finder load failed:', err)
          finderRetryAt = now() + RETRY_AFTER_FAILURE_MS
        })
        .finally(() => {
          finderLoading = false
          // Loaded or not: the next look uses the model, or learns when to ask for it again
          wake()
        })
    }
    const finderOn = finder !== null
    const finderStarted = finder !== null && !finderBusy

    // A finder run on this frame: the run finishes later, on these pixels
    if (finderStarted) {
      finderBusy = true
      const takenAt = now()
      deps
        .runFrameFinder(pixels)
        .then((run) => {
          if (!run) return
          // Stamped when the result arrives, the clock the hold expires on, so a slow phone's
          // back-to-back runs keep a hold alive
          const step = stepHold(
            hold,
            { corners: run.found.corners, here: run.found.here, t: now() },
            run.finder.threshold
          )
          hold = step.state
          log.push({
            kind: 'finder',
            run: {
              look: id,
              model: run.finder.id,
              ms: now() - takenAt,
              w: pixels.width,
              h: pixels.height,
              found: run.found,
              step,
            },
          })
        })
        .catch((err) => console.error('[PHONE] Frame finder run failed:', err))
        .finally(() => {
          finderBusy = false
          wake()
        })
    }

    // Cut at the finder's hold while it lasts: it follows the abacus and lets go after a while
    // without it (frameFinderHold.ts). Without a hold the whole desk goes.
    const expired = expireHold(hold, now())
    if (expired.dropped) {
      hold = expired.state
      line({ ev: 'finder-drop' })
    }
    const held = hold.held
    const cut = held ? countAt(held, pixels) : undefined
    if (!held) dropCount()

    const wanted = held ? send !== 'none' : send === 'any'
    const frame = wanted && frameDue() ? await encodeFrame(pixels, held, cut) : null

    const entries = log
    log = []
    return {
      look: id,
      held,
      cut: held
        ? {
            corners: cut?.corners ?? held,
            columns: cut?.columns ?? null,
            counted: cut !== undefined,
          }
        : null,
      count: countHold.count?.count ?? null,
      frame,
      finderOn,
      finderStarted,
      log: entries,
      nextInMs: nextInMs(send),
    }
  }

  return { look }
}
