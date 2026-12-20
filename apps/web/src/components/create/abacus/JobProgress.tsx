// Abacus Studio — what a print job is doing, stage by stage, and how to stop it.
//
// The print service publishes each job's stages from submit to the printer
// running (bed check, slicing, sending, starting, warming up, printing). This
// draws them in order, ticks the running stage's time, says how long ago the
// service was last heard from when it stops answering, and carries the job's
// Cancel / Stop print with the hold-and-Undo the house rule asks for. Wording
// and arithmetic are in ./job-stages and ./job-cancel; this file only lays
// them out.

import { type ReactNode, useState } from 'react'
import { button, notice, STUDIO } from '@/components/studio/theme'
import { type JobCancel, useJobCancel } from '@/hooks/useJobCancel'
import { useSecondTicker } from '@/hooks/useSecondTicker'
import { cancelInHand, cancelStatusLine } from './job-cancel'
import {
  activeStages,
  cancelModeOf,
  isOverPhase,
  type JobStage,
  needsFollowing,
  notAnsweringLine,
  stageLine,
} from './job-stages'
import { ParkedJobCard } from './ParkedJobCard'
import { isParked, type JobRow } from './print-jobs'
import type { SubmitFailure } from './print-submit-failure'

const STATE_COLOR: Record<string, string> = {
  done: STUDIO.color.tone.ok.text,
  active: STUDIO.color.accentText,
  pending: STUDIO.color.muted,
  skipped: STUDIO.color.muted,
  failed: STUDIO.color.dangerInline,
  canceled: STUDIO.color.warnInline,
}

export interface JobStageListProps {
  stages: readonly JobStage[]
  asOf: number | null
  receivedAtMs: number | null
  nowMs: number
}

/** The stages in the service's order. Presentational: the clock is a prop. */
export function JobStageList({ stages, asOf, receivedAtMs, nowMs }: JobStageListProps) {
  return (
    <ol
      data-element="print-job-stages"
      style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column' }}
    >
      {stages.map((stage, i) => {
        const line = stageLine(stage, { asOf, receivedAtMs, nowMs })
        const color = STATE_COLOR[line.state] ?? STUDIO.color.text2
        const active = line.state === 'active'
        return (
          <li
            // Keys are not promised unique; the order is.
            key={`${stage.key}-${i}`}
            data-element="print-job-stage"
            data-stage-state={line.state}
            style={{ display: 'flex', gap: 6, lineHeight: 1.45, padding: '1px 0' }}
          >
            <span aria-hidden="true" style={{ color, width: 10, flex: '0 0 auto' }}>
              {line.marker}
            </span>
            <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
              <span
                style={{
                  color: line.state === 'pending' ? STUDIO.color.muted : STUDIO.color.text2,
                  fontWeight: active ? 600 : 400,
                }}
              >
                {line.label}
                {line.timing && (
                  <span
                    data-element="print-job-stage-timing"
                    style={{ color: STUDIO.color.muted, fontWeight: 400 }}
                  >
                    {' · '}
                    {line.timing}
                  </span>
                )}
              </span>
              {line.detail && (
                <span
                  data-element="print-job-stage-detail"
                  style={{
                    color:
                      line.state === 'failed' || line.state === 'canceled'
                        ? color
                        : STUDIO.color.text2,
                    overflowWrap: 'anywhere',
                  }}
                >
                  {line.detail}
                </span>
              )}
              {line.note && (
                <span
                  data-element="print-job-stage-note"
                  style={{ ...STUDIO.type.note, overflowWrap: 'anywhere' }}
                >
                  {line.note}
                </span>
              )}
            </span>
          </li>
        )
      })}
    </ol>
  )
}

export interface JobLiveProps {
  job: JobRow
  /** The latest ask about this job went unanswered. */
  unanswered: boolean
  /** The job is not being asked about (gone), or its last ask was refused by
   *  this site's own sign-in: no "not answering" line for it. */
  quiet?: boolean
  onStart: (acknowledge: string[]) => void
  startPending: boolean
  startFailure: SubmitFailure | null
}

/**
 * Everything about a job that moves: its stages, how fresh they are, the
 * paused-job card, and the cancel. Owns the job's cancel, so the paused card's
 * Cancel / Stop and the row's own go through the same hold, Undo and retries.
 */
export function JobLive({
  job,
  unanswered,
  quiet = false,
  onStart,
  startPending,
  startFailure,
}: JobLiveProps) {
  const cancel = useJobCancel(job)
  const stages = job.stages ?? []
  const following = needsFollowing(job)
  const ticking =
    activeStages(stages).length > 0 || cancel.intent.kind === 'holding' || (following && unanswered)
  const nowMs = useSecondTicker(ticking || following)
  const showParked = isParked(job.phase) || job.attention.length > 0
  const stale = following
    ? notAnsweringLine(job.receivedAtMs ?? null, nowMs, unanswered, quiet)
    : null

  return (
    <>
      {stages.length > 0 && (
        <JobStageList
          stages={stages}
          asOf={job.asOf ?? null}
          receivedAtMs={job.receivedAtMs ?? null}
          nowMs={nowMs}
        />
      )}
      {job.settling && (
        <div data-element="print-job-settling" style={{ ...STUDIO.type.note }}>
          The bed is coming back down; the printer is free in about a minute.
        </div>
      )}
      {stale && (
        <div
          data-element="print-job-not-answering"
          role="status"
          style={{ color: STUDIO.color.warnInline }}
        >
          {stale}
        </div>
      )}
      {showParked && (
        <ParkedJobCard
          job={job}
          onStart={(acknowledge) => {
            // Pressing Start is the newer choice: it withdraws a held cancel
            // first, as Undo would, so the cancel can never follow the start.
            if (cancel.intent.kind === 'holding') cancel.undo()
            onStart(acknowledge)
          }}
          onCancel={cancel.cancel}
          startPending={startPending}
          startBlockedReason={
            cancel.intent.kind === 'sending' || cancel.intent.kind === 'sent'
              ? 'This job is being cancelled.'
              : null
          }
          cancelPending={cancelInHand(cancel.intent)}
          startFailure={startFailure}
          cancelFailure={cancel.intent.kind === 'refused' ? cancel.intent.failure : null}
        />
      )}
      <JobCancelControls job={job} cancel={cancel} nowMs={nowMs} withButton={!showParked} />
    </>
  )
}

/**
 * The cancel's own line (held, waiting on the start, sending, did not reach the
 * printer) with its Undo, and — when the paused card is not carrying them — the
 * Cancel / Stop print buttons.
 */
function JobCancelControls({
  job,
  cancel,
  nowMs,
  withButton,
}: {
  job: JobRow
  cancel: JobCancel
  nowMs: number
  withButton: boolean
}) {
  // Stop is two-tap, as on the paused card: the first tap arms, the second
  // commits, leaving the button disarms. Cancel is one tap and an Undo.
  const [stopArmed, setStopArmed] = useState(false)
  const { intent } = cancel
  const status = cancelStatusLine(intent, nowMs)
  const mode = cancelModeOf(job)
  const inHand = cancelInHand(intent)
  const hasStages = (job.stages ?? []).length > 0

  let action: ReactNode = null
  if (withButton && !inHand && !isOverPhase(job.phase)) {
    if (mode === 'stop' || job.phase === 'printing') {
      action = (
        <button
          type="button"
          data-action="stop-print"
          onClick={() => {
            if (!stopArmed) {
              setStopArmed(true)
              return
            }
            setStopArmed(false)
            cancel.cancel()
          }}
          onBlur={() => setStopArmed(false)}
          style={{ ...button('danger'), alignSelf: 'flex-start' }}
        >
          {stopArmed ? 'Stop the print?' : 'Stop print'}
        </button>
      )
    } else if (hasStages && mode !== null) {
      // Only where the service says what a cancel does now; a job from before
      // the stages contract keeps the controls it always had.
      action = (
        <button
          type="button"
          data-action="cancel-job"
          onClick={cancel.cancel}
          style={{ ...button('secondary'), alignSelf: 'flex-start' }}
        >
          Cancel
        </button>
      )
    }
  }

  const undoable = intent.kind === 'holding' || intent.kind === 'awaiting-start'
  // A shown notice the person puts away with OK: the stop that did not land,
  // or a cancel the start overtook.
  const noticeTone =
    intent.kind === 'stop-unreached' ? 'danger' : intent.kind === 'overtaken' ? 'warn' : null
  if (!status && !action && intent.kind !== 'refused') return null

  return (
    <div
      data-element="print-job-cancel"
      data-cancel-state={intent.kind}
      style={{ display: 'flex', flexDirection: 'column', gap: 4 }}
    >
      {status && (
        <div
          data-element="print-job-cancel-status"
          role={intent.kind === 'stop-unreached' ? 'alert' : 'status'}
          style={
            noticeTone
              ? { ...notice(noticeTone), display: 'flex', flexDirection: 'column', gap: 4 }
              : { display: 'flex', alignItems: 'center', gap: 8, color: STUDIO.color.text2 }
          }
        >
          <span>
            {status}
            {intent.kind === 'stop-unreached' && intent.message && (
              <span style={{ display: 'block', opacity: 0.85 }}>{intent.message}</span>
            )}
          </span>
          {undoable && (
            <button
              type="button"
              data-action={intent.kind === 'holding' ? 'undo-cancel' : 'withdraw-cancel'}
              onClick={cancel.undo}
              style={button('chip')}
            >
              {intent.kind === 'holding' ? 'Undo' : 'Don’t cancel'}
            </button>
          )}
          {noticeTone && (
            <button
              type="button"
              data-action="dismiss-cancel"
              onClick={cancel.dismiss}
              style={{ ...button('chip'), alignSelf: 'flex-start' }}
            >
              OK
            </button>
          )}
        </div>
      )}
      {/* A refusal on a row without the paused card (which shows its own). */}
      {intent.kind === 'refused' && withButton && (
        <div
          data-element="print-job-cancel-error"
          data-error-code={intent.failure.code}
          role="alert"
          style={notice('danger')}
        >
          <div style={{ ...STUDIO.type.strong, color: 'inherit' }}>{intent.failure.headline}</div>
          {intent.failure.remediation && (
            <div style={{ ...STUDIO.type.note, color: 'inherit', opacity: 0.85, marginTop: 2 }}>
              {intent.failure.remediation}
            </div>
          )}
        </div>
      )}
      {action}
    </div>
  )
}
