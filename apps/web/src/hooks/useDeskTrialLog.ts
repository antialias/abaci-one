/**
 * The computer's part of the camera trial log (see lib/vision/trialLog.ts):
 * one line per reading of a phone frame (which reader, each column's digit and
 * confidence, the number) and one per change of the settled number, plus the
 * straightened picture that was read whenever the digits change and about
 * once a second, so a wrong number can be traced to its picture.
 *
 * Written into the same trial folder as the phone's log (the remote camera
 * session id). For this computer's own camera the trial's desk log is the
 * camera's (useLocalAbacusFrames: it writes the start, the looks and the stop),
 * and the reads go into that one: one writer per trial log. A no-op unless the
 * trial log is on.
 */

import { useCallback, useEffect, useRef } from 'react'
import { getLoadedModelId } from '@/lib/vision/columnClassifier'
import { openTrialLog, TRIAL_LOG_ENABLED, type TrialLog } from '@/lib/vision/trialLog'

const FRAME_EVERY_MS = 1000
const FRAME_ON_CHANGE_MIN_MS = 300

export interface DeskTrialRead {
  /** Which view read it, and how: the trained model or the bead-pixel check */
  view: 'docked' | 'setup'
  reader: 'model' | 'beads'
  /** The phone frame that was read */
  frame: { imageData: string; timestamp: number }
  columns: number
  digits: number[]
  confidences: number[]
}

/**
 * @param trial The trial to log into (the phone's session), opened here
 * @param shared A trial log already open for it (this computer's camera's), written into instead
 */
export function useDeskTrialLog(trial: string | null | undefined, shared?: TrialLog | null) {
  const logRef = useRef<TrialLog | null>(null)
  const lastDigitsRef = useRef('')
  const lastFrameAtRef = useRef(0)

  useEffect(() => {
    if (shared) {
      logRef.current = shared
      return () => {
        logRef.current = null
      }
    }
    if (!TRIAL_LOG_ENABLED || !trial) return
    const log = openTrialLog(trial, 'desk')
    log.line({ ev: 'start', ua: navigator.userAgent })
    logRef.current = log
    return () => {
      logRef.current = null
      log.line({ ev: 'stop' })
      log.close()
    }
  }, [trial, shared])

  const read = useCallback((r: DeskTrialRead) => {
    const log = logRef.current
    if (!log) return
    const t = Date.now()
    const digits = r.digits.join('')
    const changed = digits !== lastDigitsRef.current
    lastDigitsRef.current = digits
    const since = t - lastFrameAtRef.current
    let frame: string | undefined
    if (since >= FRAME_EVERY_MS || (changed && since >= FRAME_ON_CHANGE_MIN_MS)) {
      lastFrameAtRef.current = t
      frame = `d-${r.frame.timestamp}`
      log.frame(frame, r.frame.imageData)
    }
    log.line({
      ev: 'read',
      t,
      view: r.view,
      reader: r.reader,
      model: r.reader === 'model' ? getLoadedModelId() : undefined,
      phoneT: r.frame.timestamp,
      columns: r.columns,
      digits: r.digits,
      conf: r.confidences.map((c) => Math.round(c * 1000) / 1000),
      ...(frame ? { frame } : {}),
    })
  }, [])

  const stable = useCallback((view: DeskTrialRead['view'], value: number | null) => {
    logRef.current?.line({ ev: 'stable', view, value })
  }, [])

  return { read, stable }
}
