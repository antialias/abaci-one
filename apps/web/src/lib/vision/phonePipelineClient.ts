/**
 * The camera page's one handle on the phone pipeline (phonePipeline.ts): in a worker
 * (phonePipeline.worker.ts) when the browser can run it there, else in the page.
 *
 * The worker is chosen when Worker and OffscreenCanvas exist and the worker answers `ready`. On
 * `unsupported`, an error from the worker (one that throws as it starts included) or a message it
 * can't send, the page looks itself for the rest of the page: the worker is never tried again,
 * and a look it was running fails (the page's loop goes on to the next frame). Looks wait for
 * that choice; there is no timer. Every hold runs on the pipeline's own clock, wherever it runs:
 * a worker's performance.now() is not the page's.
 *
 * Into the worker a frame's pixels are transferred, not copied: the caller lets go of them.
 */

import { loadColumnCounter, runColumnCounter } from './columnCounterNets'
import { loadFrameFinder, runFrameFinder } from './frameFinderNets'
import type { RgbaPicture } from './phoneCut'
import { createCanvasJpegEncoder } from './phoneJpeg'
import {
  createPhonePipeline,
  type LookResult,
  type PhonePipeline,
  type SendWanted,
} from './phonePipeline'
import { decodeWorkerMessage, encodeLook } from './phonePipelineProtocol'

/** Where the pipeline runs, and why (for the trial log) */
export interface PipelineChoice {
  pipeline: 'worker' | 'page'
  reason: string
}

export interface PhonePipelineClient {
  /** Where the pipeline runs, once chosen (the trial log's `start` line) */
  readonly chosen: Promise<PipelineChoice>
  /** Look at one frame; one look at a time. The pixels go to the worker when it runs there. */
  look(pixels: RgbaPicture, send: SendWanted): Promise<LookResult>
  /** Stop the worker; a look still running, or asked for after this, fails */
  close(): void
}

export interface PhonePipelineClientOptions {
  /** Told when the worker, once chosen, fails and the page looks itself from then on */
  onFallback?: (choice: PipelineChoice) => void
  /** Told when a run or a load ends, wherever the pipeline runs: the next look may want a frame */
  onWake?: () => void
  /** Start the worker (tests give a fake) */
  createWorker?: () => Worker
  /** The pipeline in the page (tests give a fake) */
  createPagePipeline?: (wake: () => void) => PhonePipeline
}

/** The pipeline in the page: the served models on this thread, the JPEG from a canvas */
export function createPagePhonePipeline(wake?: () => void): PhonePipeline {
  return createPhonePipeline({
    loadFrameFinder,
    runFrameFinder,
    loadColumnCounter,
    runColumnCounter,
    encodeJpeg: createCanvasJpegEncoder(),
    now: () => performance.now(),
    wake,
  })
}

function startWorker(): Worker {
  return new Worker(new URL('./phonePipeline.worker.ts', import.meta.url))
}

export function createPhonePipelineClient(
  options: PhonePipelineClientOptions = {}
): PhonePipelineClient {
  const {
    onFallback,
    onWake,
    createWorker = startWorker,
    createPagePipeline = createPagePhonePipeline,
  } = options
  const wake = () => onWake?.()

  let choice: PipelineChoice | null = null
  let worker: Worker | null = null
  let page: PhonePipeline | null = null
  let closed = false
  let nextId = 0
  const pending = new Map<
    number,
    { resolve: (result: LookResult) => void; reject: (error: Error) => void }
  >()
  let settle: (choice: PipelineChoice) => void = () => {}
  const chosen = new Promise<PipelineChoice>((resolve) => {
    settle = resolve
  })
  // Looks wait for the choice, or for close()
  let release: () => void = () => {}
  const choosing = new Promise<void>((resolve) => {
    release = resolve
  })

  const failPending = (why: string) => {
    for (const look of pending.values()) look.reject(new Error(why))
    pending.clear()
  }

  const choose = (next: PipelineChoice) => {
    // The page is for good; a worker is chosen once
    if (closed || choice?.pipeline === 'page' || (choice && next.pipeline === 'worker')) return
    const fellBack = choice !== null
    choice = next
    if (next.pipeline === 'page' && worker) {
      worker.terminate()
      worker = null
      failPending(`the worker stopped: ${next.reason}`)
    }
    if (fellBack) onFallback?.(next)
    settle(next)
    release()
  }

  if (typeof Worker === 'undefined') {
    choose({ pipeline: 'page', reason: 'no Worker' })
  } else if (typeof OffscreenCanvas === 'undefined') {
    choose({ pipeline: 'page', reason: 'no OffscreenCanvas' })
  } else {
    try {
      const started = createWorker()
      worker = started
      started.onmessage = (event: MessageEvent) => {
        const message = decodeWorkerMessage(event.data)
        if (!message) return
        switch (message.type) {
          case 'ready':
            choose({ pipeline: 'worker', reason: 'ready' })
            return
          case 'wake':
            if (choice?.pipeline === 'worker') wake()
            return
          case 'unsupported':
            choose({ pipeline: 'page', reason: message.reason })
            return
          case 'result': {
            const look = pending.get(message.id)
            pending.delete(message.id)
            look?.resolve(message.result)
            return
          }
          case 'failed': {
            const look = pending.get(message.id)
            pending.delete(message.id)
            look?.reject(new Error(message.error))
            return
          }
        }
      }
      started.onerror = (event: ErrorEvent) => {
        event.preventDefault?.()
        choose({ pipeline: 'page', reason: `worker error: ${event.message || 'unknown'}` })
      }
      started.onmessageerror = () => {
        choose({ pipeline: 'page', reason: 'worker message error' })
      }
    } catch (err) {
      worker = null
      const why = err instanceof Error ? err.message : String(err)
      choose({ pipeline: 'page', reason: `worker did not start: ${why}` })
    }
  }

  return {
    chosen,
    async look(pixels, send) {
      await choosing
      if (closed) throw new Error('closed')
      const running = worker
      if (choice?.pipeline === 'worker' && running) {
        const id = ++nextId
        const { message, transfer } = encodeLook(id, pixels, send)
        return new Promise<LookResult>((resolve, reject) => {
          pending.set(id, { resolve, reject })
          running.postMessage(message, transfer)
        })
      }
      page ??= createPagePipeline(wake)
      return page.look(pixels, send)
    },
    close() {
      closed = true
      worker?.terminate()
      worker = null
      failPending('closed')
      release()
    },
  }
}
