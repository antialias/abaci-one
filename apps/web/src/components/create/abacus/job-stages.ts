/**
 * The stages a print job goes through, from submit to the printer running, as the
 * print service publishes them on every job (things-haunt-house, "print job
 * stages"). Pure: the wire projection, the elapsed arithmetic and the wording
 * the job row shows. The row itself lives in `JobProgress.tsx`.
 *
 * Two clocks are in play and must never be mixed. A stage's `startedAt` is on
 * the SERVICE's clock; the service also says what its clock read when it
 * answered (`asOf`). How long the active stage has run is therefore
 * `(asOf - startedAt)` plus however long ago, on the BROWSER's clock, that
 * answer arrived. Subtracting `startedAt` from the browser's own clock would
 * add whatever skew the two machines have.
 */

/** `done | active | pending | skipped | failed | canceled`, or a state a later
 *  service adds — kept verbatim so it still renders. */
export type StageState = string

export type JobStage = {
  /** The service's machine name. Never shown; the row renders `label`. */
  key: string
  label: string
  state: StageState
  /** Epoch seconds on the service's clock, or null. */
  startedAt: number | null
  endedAt: number | null
  /** Who or what the stage waits on, in words. */
  waitingOn: string | null
  /** The live line of an active stage, or how a finished one came out. */
  detail: string | null
  /** How long this stage usually takes on this printer, or null until known. */
  typicalS: number | null
}

/** What a cancel does to the job right now (see the contract). Unknown words a
 *  later service sends are kept, and treated as "send it at once". */
export type CancelMode = 'deferred' | 'immediate' | 'wait' | 'stop' | (string & {})

export type JobControl = {
  cancel: CancelMode | null
  /** How long a deferred cancel may be held behind an Undo. */
  undoS: number
}

/** The phases a job never leaves. */
export const OVER_PHASES = ['completed', 'failed', 'canceled'] as const

const DEFAULT_UNDO_S = 8

function str(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/** The service's `stages` list. An entry without a label is dropped (there is
 *  nothing to show for it); everything else is kept in the service's order. */
export function normalizeStages(value: unknown): JobStage[] {
  if (!Array.isArray(value)) return []
  const out: JobStage[] = []
  for (const item of value) {
    if (typeof item !== 'object' || item === null) continue
    const rec = item as Record<string, unknown>
    const label = str(rec.label)
    if (!label) continue
    out.push({
      key: str(rec.key) ?? label,
      label,
      state: str(rec.state) ?? 'pending',
      startedAt: num(rec.startedAt),
      endedAt: num(rec.endedAt),
      waitingOn: str(rec.waitingOn),
      detail: str(rec.detail),
      typicalS: num(rec.typicalS),
    })
  }
  return out
}

/** The service's `control`, or null when it sent none (a service from before
 *  the stages contract). */
export function normalizeControl(value: unknown): JobControl | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const rec = value as Record<string, unknown>
  const undoS = num(rec.undoS)
  return {
    cancel: str(rec.cancel),
    undoS: undoS !== null && undoS >= 0 ? undoS : DEFAULT_UNDO_S,
  }
}

/** The job is over: nothing more will happen to it. */
export function isOverPhase(phase: string): boolean {
  return (OVER_PHASES as readonly string[]).includes(phase)
}

/** Whether the row should keep asking the service about this job: it is not
 *  over, or it is over but the printer is still settling after it. */
export function needsFollowing(job: { phase: string; settling?: boolean }): boolean {
  return !isOverPhase(job.phase) || job.settling === true
}

/**
 * What a cancel does to this job right now. The service says so in
 * `control.cancel`; a job from before the stages contract has no `control`, and
 * then the phase decides it the way the service would.
 */
export function cancelModeOf(job: {
  phase: string
  control?: JobControl | null
}): CancelMode | null {
  if (job.control) return job.control.cancel
  if (isOverPhase(job.phase)) return null
  if (job.phase === 'printing') return 'stop'
  if (job.phase === 'ready' || job.phase === 'needs_attention' || job.phase === 'preflight') {
    return 'deferred'
  }
  return 'immediate'
}

/** The stages running now. Usually one; never assumed to be. */
export function activeStages(stages: readonly JobStage[]): JobStage[] {
  return stages.filter((s) => s.state === 'active')
}

/**
 * Seconds the stage has been running, counted on the service's clock and
 * carried forward by however long ago its answer arrived. Null when the
 * service did not say when it started or what its clock read.
 */
export function activeElapsedS(
  stage: Pick<JobStage, 'startedAt'>,
  asOf: number | null,
  receivedAtMs: number | null,
  nowMs: number
): number | null {
  if (stage.startedAt === null || asOf === null) return null
  const sinceAnswer = receivedAtMs === null ? 0 : Math.max(0, (nowMs - receivedAtMs) / 1000)
  return Math.max(0, asOf - stage.startedAt + sinceAnswer)
}

/** How long a finished stage took, or null when either end is unknown. */
export function stageTookS(stage: Pick<JobStage, 'startedAt' | 'endedAt'>): number | null {
  if (stage.startedAt === null || stage.endedAt === null) return null
  return Math.max(0, stage.endedAt - stage.startedAt)
}

/** "8 s", "2 min 5 s", "1 h 4 min" — elapsed time, precise enough to watch tick. */
export function formatElapsed(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  if (s < 60) return `${s} s`
  if (s < 3600) {
    const m = Math.floor(s / 60)
    const rest = s % 60
    return rest === 0 ? `${m} min` : `${m} min ${rest} s`
  }
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  return m === 0 ? `${h} h` : `${h} h ${m} min`
}

/**
 * "about 18 s", "about 5½ min", "about 12 min": a typical duration, rounded as
 * the print service's own card rounds it (THH `ui/lib/print/jobStages.ts`), so
 * the two screens agree: whole seconds under a minute, half-minutes under ten
 * minutes, whole minutes above. Null when there is no number to show.
 */
export function formatAbout(seconds: number | null | undefined): string | null {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) return null
  return `about ${roundedTypical(seconds)}`
}

function roundedTypical(s: number): string {
  const secs = Math.max(1, Math.round(s))
  if (secs < 60) return `${secs} s`
  if (s < 600) {
    const halves = Math.max(2, Math.round(s / 30))
    const whole = Math.floor(halves / 2)
    if (whole >= 10) return '10 min'
    return halves % 2 === 0 ? `${whole} min` : `${whole}½ min`
  }
  const mins = Math.round(s / 60)
  if (mins < 60) return `${mins} min`
  const h = Math.floor(mins / 60)
  const m = mins % 60
  return m === 0 ? `${h} h` : `${h} h ${m} min`
}

/** What a stage row shows, worked out once so the component only lays it out. */
export type StageLine = {
  label: string
  state: StageState
  /** Short marker drawn before the label. */
  marker: string
  /** After the label: the ticking time, how long it took, "skipped", or for a
   *  stage still ahead its usual time. */
  timing: string | null
  /** The service's own line for the stage. */
  detail: string | null
  /** "waiting on …" and "usually about …", for a stage that is running. */
  note: string | null
}

const MARKERS: Record<string, string> = {
  done: '✓',
  active: '●',
  pending: '○',
  skipped: '–',
  failed: '✕',
  canceled: '✕',
}

export function stageLine(
  stage: JobStage,
  clock: { asOf: number | null; receivedAtMs: number | null; nowMs: number }
): StageLine {
  const marker = MARKERS[stage.state] ?? '·'
  let timing: string | null = null
  let note: string | null = null
  let detail: string | null = stage.detail
  switch (stage.state) {
    case 'active': {
      const elapsed = activeElapsedS(stage, clock.asOf, clock.receivedAtMs, clock.nowMs)
      timing = elapsed === null ? null : formatElapsed(elapsed)
      const parts: string[] = []
      if (stage.waitingOn) parts.push(`waiting on ${stage.waitingOn}`)
      const about = formatAbout(stage.typicalS)
      if (about) parts.push(`usually ${about}`)
      note = parts.length > 0 ? parts.join(' · ') : null
      break
    }
    case 'done': {
      const took = stageTookS(stage)
      timing = took === null ? null : `took ${formatElapsed(took)}`
      break
    }
    case 'failed':
    case 'canceled': {
      const took = stageTookS(stage)
      timing = took === null ? null : `after ${formatElapsed(took)}`
      break
    }
    case 'skipped':
      timing = 'skipped'
      break
    case 'pending': {
      // Nothing has happened yet: only what is ahead, and for how long.
      detail = null
      const about = formatAbout(stage.typicalS)
      timing = about ? `usually ${about}` : null
      break
    }
    default:
      break
  }
  return { label: stage.label, state: stage.state, marker, timing, detail, note }
}

/**
 * The "how old is this" line for a job the row is following, or null while the
 * service is answering. Shown when the last ask failed, or when the last answer
 * is old enough that the asks must be hanging.
 */
export const NOT_ANSWERING_AFTER_MS = 12_000

export function notAnsweringLine(
  receivedAtMs: number | null,
  nowMs: number,
  lastAskFailed: boolean,
  /** The job is not being asked about, or its last ask was refused for a reason
   *  that is not the printer service (gone, or this site's own sign-in): its
   *  age says nothing about the service. */
  quiet = false
): string | null {
  if (receivedAtMs === null || quiet) return null
  const ageMs = Math.max(0, nowMs - receivedAtMs)
  if (!lastAskFailed && ageMs < NOT_ANSWERING_AFTER_MS) return null
  return `Printer service not answering. Last heard ${formatElapsed(ageMs / 1000)} ago.`
}

/** The roster's job id the way `normalizeJobs` keys rows: `jobId`, then `id`. */
function rawJobId(job: unknown): string | null {
  if (typeof job !== 'object' || job === null) return null
  const rec = job as Record<string, unknown>
  return str(rec.jobId) ?? str(rec.id)
}

/** The browser-side key recording when a job's answer arrived (epoch ms). It
 *  rides the cached raw row so each row knows its own age. */
export const RECEIVED_AT_KEY = '__receivedAtMs'

/** Stamp every row of a roster payload (a bare list or `{jobs: […]}`) with the
 *  moment it arrived. */
export function stampRosterReceived(body: unknown, nowMs: number): unknown {
  const stamp = (job: unknown) =>
    typeof job === 'object' && job !== null ? { ...job, [RECEIVED_AT_KEY]: nowMs } : job
  if (Array.isArray(body)) return body.map(stamp)
  if (typeof body === 'object' && body !== null) {
    const rec = body as Record<string, unknown>
    if (Array.isArray(rec.jobs)) return { ...rec, jobs: rec.jobs.map(stamp) }
  }
  return body
}

/**
 * Put one job's fresh answer into a cached roster payload, in place of its old
 * row, keeping the payload's shape. A job the roster does not hold is left out:
 * the roster read decides which jobs are listed.
 */
export function mergeJobIntoRoster(roster: unknown, job: unknown, nowMs: number): unknown {
  const id = rawJobId(job)
  if (id === null || typeof job !== 'object' || job === null) return roster
  const fresh = { ...job, [RECEIVED_AT_KEY]: nowMs }
  const replace = (rows: unknown[]) =>
    rows.map((row) => (rawJobId(row) === id && !isOlderAnswer(fresh, row) ? fresh : row))
  if (Array.isArray(roster)) return replace(roster)
  if (typeof roster === 'object' && roster !== null) {
    const rec = roster as Record<string, unknown>
    if (Array.isArray(rec.jobs)) return { ...rec, jobs: replace(rec.jobs) }
  }
  return roster
}

/** The service's clock on a raw row, when it carries one. */
function rawAsOf(row: unknown): number | null {
  if (typeof row !== 'object' || row === null) return null
  const v = (row as Record<string, unknown>).asOf
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

/**
 * Whether `next` is an older answer than `prev` about the same job: both carry
 * the service's `asOf` and `next`'s is earlier. Rows without it (an older
 * service) are never called older; they are taken as they come.
 */
export function isOlderAnswer(next: unknown, prev: unknown): boolean {
  const a = rawAsOf(next)
  const b = rawAsOf(prev)
  return a !== null && b !== null && a < b
}

/**
 * A whole roster read landing over the cached one: each row the cache already
 * holds a newer answer for (a single-job read that came back while the list
 * was in flight) keeps that newer answer. The new read decides which jobs are
 * listed and in what order.
 */
export function reconcileRoster(prev: unknown, next: unknown): unknown {
  const prevRows = rosterRows(prev)
  if (prevRows === null) return next
  const byId = new Map<string, unknown>()
  for (const row of prevRows) {
    const id = rawJobId(row)
    if (id !== null) byId.set(id, row)
  }
  const keepNewer = (rows: unknown[]) =>
    rows.map((row) => {
      const id = rawJobId(row)
      const held = id === null ? undefined : byId.get(id)
      return held !== undefined && isOlderAnswer(row, held) ? held : row
    })
  if (Array.isArray(next)) return keepNewer(next)
  if (typeof next === 'object' && next !== null) {
    const rec = next as Record<string, unknown>
    if (Array.isArray(rec.jobs)) return { ...rec, jobs: keepNewer(rec.jobs) }
  }
  return next
}

function rosterRows(roster: unknown): unknown[] | null {
  if (Array.isArray(roster)) return roster
  if (typeof roster === 'object' && roster !== null) {
    const jobs = (roster as Record<string, unknown>).jobs
    if (Array.isArray(jobs)) return jobs
  }
  return null
}

/** How long a row's `settling: true` is trusted after its answer arrived. Past
 *  it, only the printers read's `bedCheckActive` holds the Print button. */
export const SETTLING_TRUST_MS = 15_000

/** The job says the bed is still settling, and said so recently. */
export function settlingNow(
  job: { settling?: boolean; receivedAtMs?: number | null },
  nowMs: number
): boolean {
  if (job.settling !== true) return false
  if (typeof job.receivedAtMs !== 'number') return false
  return nowMs - job.receivedAtMs <= SETTLING_TRUST_MS
}

/**
 * Whether the Print button waits on a bed check, and why, in plain words; null
 * when it does not. It waits while one of this person's cancelled jobs said
 * recently that its bed is settling, or while the printers read says a bed
 * check is running. Only this person's own settling job earns "about a
 * minute"; a bed check for someone else's print can take over five.
 */
export function bedHeldCopy(facts: {
  /** One of this person's jobs said `settling` within {@link SETTLING_TRUST_MS}. */
  ownSettlingRecent: boolean
  /** One of this person's live jobs is in its bed check. */
  ownBedCheck: boolean
  /** The printers read says a bed check is running on the chosen printer. */
  printerBedCheckActive: boolean
}): string | null {
  if (facts.ownSettlingRecent)
    return 'The printer is finishing a bed check; ready in about a minute.'
  if (!facts.printerBedCheckActive) return null
  if (facts.ownBedCheck) return 'The printer is checking the bed for the job below.'
  return 'The printer is checking the bed for another print. Print opens when it finishes.'
}

const OUTCOME_WORDS: Record<string, string> = {
  completed: 'Finished',
  failed: 'Failed',
  canceled: 'Cancelled',
  printing: 'Printing',
}

/**
 * The word beside a job's name. A job with stages says only how it ended (or
 * that it is printing): the stage list says the rest, in plain words. A job
 * from before the stages contract keeps the service's phase, as it always did.
 */
export function jobHeadlineWord(job: {
  phase: string
  stages?: readonly JobStage[]
}): string | null {
  if ((job.stages ?? []).length === 0) return job.phase
  return OUTCOME_WORDS[job.phase] ?? null
}
