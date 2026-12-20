// Abacus Studio — a print job's row, stage by stage (JobLive / JobStageList).
//
// Each story is one moment of a job from submit to printing, as the print
// service's job view describes it (things-haunt-house print-stages contract).
// The fixtures are raw job views run through the real `normalizeJobs`, so what
// renders is what the panel renders. Stage times are anchored to when the story
// mounts, and the story "answers" again every 3 s as the panel's follow read
// would, so the running stage ticks on from where the story says it is and the
// not-answering line appears only in the story that asks for it.
//
// No network: the print proxy's cancel is stubbed with a request that never
// answers, so a pressed Cancel stays in its "Cancelling…" state instead of
// failing against a server that isn't there. The React Query client comes from
// .storybook/preview.tsx.
//
// The row's header (the job name and the word beside it) is drawn by
// PrintPanel, not by JobLive; `Row` below repeats it so the story shows the
// whole row as it sits in the panel.

import type { Meta, StoryObj } from '@storybook/react'
import { type ComponentProps, type ReactNode, useEffect, useRef, useState } from 'react'
import { CARD, STUDIO } from '@/components/studio/theme'
import { JobLive } from './JobProgress'
import { jobHeadlineWord } from './job-stages'
import { type JobRow, normalizeJobs } from './print-jobs'

/** Any request to the print proxy hangs: nothing in Storybook answers it. */
function stubPrintProxy() {
  const w = globalThis as typeof globalThis & { __printProxyStubbed?: boolean }
  if (w.__printProxyStubbed || typeof w.fetch !== 'function') return
  w.__printProxyStubbed = true
  const real = w.fetch.bind(w)
  w.fetch = (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url.includes('/api/abacus/print/')) return new Promise<Response>(() => {})
    return real(input, init)
  }
}

const meta: Meta<typeof JobLive> = {
  title: 'AbacusStudio/JobProgress',
  component: JobLive,
  tags: ['autodocs'],
  decorators: [
    (Story) => {
      stubPrintProxy()
      return (
        // The studio's right rail at 1280 px wide (28 % of the shell), with the
        // fabrication rail's 16 px padding, on the rail's own colour.
        <div
          style={{
            width: 358,
            padding: 16,
            boxSizing: 'border-box',
            background: STUDIO.color.rail,
            color: STUDIO.color.text2,
            fontFamily: 'ui-sans-serif, system-ui, sans-serif',
            fontSize: 12,
          }}
        >
          <Story />
        </div>
      )
    },
  ],
}
export default meta

type Story = StoryObj<typeof JobLive>

// ---- fixtures ---------------------------------------------------------------

type RawStage = {
  key: string
  label: string
  state: string
  /** Seconds before "now" on the service's clock. */
  startedAgo?: number
  /** Seconds before "now" it ended. */
  endedAgo?: number
  waitingOn?: string | null
  detail?: string | null
  typicalS?: number | null
}

const WAITING_ON: Record<string, string | null> = {
  bed_check: 'the camera and the vision model',
  slicing: 'the slicer',
  sending: 'the printer taking the file',
  starting: 'the printer accepting the start',
  warming: 'the printer heating and levelling',
  printing: null,
}
const LABEL: Record<string, string> = {
  bed_check: 'Checking the bed',
  slicing: 'Slicing',
  sending: 'Sending to the printer',
  starting: 'Starting',
  warming: 'Printer getting ready',
  printing: 'Printing',
}
const TYPICAL: Record<string, number | null> = {
  bed_check: 331.5,
  slicing: 18.2,
  sending: 6.4,
  starting: 9.1,
  warming: 214,
  printing: null,
}
const ORDER = ['bed_check', 'slicing', 'sending', 'starting', 'warming', 'printing']

function stage(key: string, over: Partial<RawStage> = {}): RawStage {
  return {
    key,
    label: LABEL[key],
    state: 'pending',
    waitingOn: WAITING_ON[key],
    detail: null,
    typicalS: TYPICAL[key],
    ...over,
  }
}

/** Every stage pending except the ones given. */
function stages(given: Record<string, Partial<RawStage>>, upTo = ORDER.length): RawStage[] {
  return ORDER.slice(0, upTo).map((key) => stage(key, given[key]))
}

/** When the story's clock starts (epoch s); stage times hang off this. */
type Clock = { anchorS: number; answerS: number }

/**
 * A job view as THH answers it at `clock.answerS`, run through the real
 * projection. Stage times are seconds before `clock.anchorS`.
 */
function jobView(
  clock: Clock,
  raw: {
    phase: string
    stages?: RawStage[]
    control?: { cancel: string | null; undoS: number } | null
    settling?: boolean
    progress?: number
    attention?: unknown
  }
): JobRow {
  const asOf = clock.answerS
  const anchor = clock.anchorS
  const view: Record<string, unknown> = {
    jobId: 'printapi-1797774163949-048d9ae7',
    name: 'Abacus — 4 columns',
    phase: raw.phase,
    progress: raw.progress ?? null,
    attention: raw.attention,
    __receivedAtMs: clock.answerS * 1000,
  }
  if (raw.stages) {
    view.asOf = asOf
    view.settling = raw.settling ?? false
    view.control = raw.control ?? null
    view.stages = raw.stages.map((s) => ({
      key: s.key,
      label: s.label,
      state: s.state,
      startedAt: s.startedAgo === undefined ? null : anchor - s.startedAgo,
      endedAt: s.endedAgo === undefined ? null : anchor - s.endedAgo,
      waitingOn: s.waitingOn ?? null,
      detail: s.detail ?? null,
      typicalS: s.typicalS ?? null,
    }))
  }
  return normalizeJobs([view])[0]
}

/** The row as PrintPanel draws it: name and outcome word, then JobLive. */
function Row({ job, children }: { job: JobRow; children: ReactNode }) {
  const headline = jobHeadlineWord(job)
  return (
    <div
      style={{
        ...CARD,
        padding: '8px 10px',
        borderRadius: STUDIO.radius.button,
        display: 'flex',
        flexDirection: 'column',
        gap: 3,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {job.name}
        </span>
        {headline !== null && (
          <span style={{ color: STUDIO.color.muted, whiteSpace: 'nowrap' }}>
            {headline}
            {job.progress !== null && ` · ${Math.round(job.progress)}%`}
          </span>
        )}
      </div>
      {children}
    </div>
  )
}

/** Clicks the row's control named by `action` once, after mount: the cancel's
 *  state lives in the component's own hook, so this is how a story reaches it. */
function Pressed({ action, children }: { action: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const done = useRef(false)
  useEffect(() => {
    if (done.current) return
    const button = ref.current?.querySelector<HTMLButtonElement>(`[data-action="${action}"]`)
    if (!button) return
    done.current = true
    button.click()
  }, [action])
  return <div ref={ref}>{children}</div>
}

/** The service's answers as the panel would receive them: one at mount, then
 *  one every 3 s — or, for a silent service, one `silentForS` before mount and
 *  nothing since. */
function useAnswers(silentForS: number | null): Clock {
  const [anchorS] = useState(() => Date.now() / 1000)
  const [answerS, setAnswerS] = useState(() =>
    silentForS === null ? anchorS : anchorS - silentForS
  )
  useEffect(() => {
    if (silentForS !== null) return
    const timer = setInterval(() => setAnswerS(Date.now() / 1000), 3000)
    return () => clearInterval(timer)
  }, [silentForS])
  return { anchorS, answerS }
}

function LiveRow({
  job,
  press,
  silentForS,
  ...rest
}: Omit<ComponentProps<typeof JobLive>, 'job'> & {
  job: (clock: Clock) => JobRow
  press?: string
  silentForS: number | null
}) {
  const clock = useAnswers(silentForS)
  const row = job(clock)
  const body = <JobLive {...rest} job={row} />
  return <Row job={row}>{press ? <Pressed action={press}>{body}</Pressed> : body}</Row>
}

function live(
  job: (clock: Clock) => JobRow,
  opts: { silentForS?: number; press?: string } = {}
): Story {
  const unanswered = opts.silentForS !== undefined
  return {
    render: (args) => (
      <LiveRow
        {...args}
        job={job}
        press={opts.press}
        silentForS={opts.silentForS ?? null}
        unanswered={unanswered}
      />
    ),
    args: {
      onStart: () => {},
      startPending: false,
      startFailure: null,
      unanswered,
    },
  }
}

// ---- the moments --------------------------------------------------------------

const DEFERRED = { cancel: 'deferred', undoS: 8 }

const bedCheck = (clock: Clock, typical = true) =>
  jobView(clock, {
    phase: 'preflight',
    control: DEFERRED,
    stages: stages({
      bed_check: { state: 'active', startedAgo: 120, detail: 'photo 3 of 6' },
    }).map((s) => (typical ? s : { ...s, typicalS: null })),
  })

/** Bed check 2 minutes in, with the usual time of each stage known. */
export const BedCheck: Story = live((clock) => bedCheck(clock))

/** The first job after the deploy: no stage has a usual time yet. */
export const BedCheckNoUsualTimes: Story = live((clock) => bedCheck(clock, false))

/** The bed was clear; slicing now. A cancel goes at once. */
export const Slicing: Story = live((clock) =>
  jobView(clock, {
    phase: 'slicing',
    control: { cancel: 'immediate', undoS: 8 },
    stages: stages({
      bed_check: {
        state: 'done',
        startedAgo: 345,
        endedAgo: 12,
        detail: 'the plate is clear',
      },
      slicing: { state: 'active', startedAgo: 12, detail: 'generating supports' },
    }),
  })
)

/** As BedCheck, but the service's last answer is 40 s old and the latest ask
 *  failed. The line's age keeps counting up while the story is open. */
export const NotAnswering: Story = live((clock) => bedCheck(clock), { silentForS: 40 })

/** As BedCheck, with Cancel pressed: held behind Undo, counting down. After the
 *  hold the stubbed request never answers, so it then reads "Cancelling…". */
export const CancelHeld: Story = live((clock) => bedCheck(clock), { press: 'cancel-job' })

const startSent = (clock: Clock) =>
  jobView(clock, {
    phase: 'starting',
    control: { cancel: 'wait', undoS: 8 },
    stages: stages({
      bed_check: { state: 'done', startedAgo: 371, endedAgo: 38, detail: 'the plate is clear' },
      slicing: { state: 'done', startedAgo: 38, endedAgo: 19 },
      sending: { state: 'done', startedAgo: 19, endedAgo: 9 },
      starting: {
        state: 'active',
        startedAgo: 9,
        detail: 'start sent, waiting for the printer to answer',
      },
    }),
  })

/** The start command is out and its answer pending. */
export const StartSent: Story = live(startSent)

/** The same with Cancel pressed: the intent waits for the start to answer. */
export const StartSentCancelPressed: Story = live(startSent, { press: 'cancel-job' })

const printing = (clock: Clock) =>
  jobView(clock, {
    phase: 'printing',
    progress: 4,
    control: { cancel: 'stop', undoS: 8 },
    stages: stages({
      bed_check: { state: 'done', startedAgo: 640, endedAgo: 307, detail: 'the plate is clear' },
      slicing: { state: 'done', startedAgo: 307, endedAgo: 289 },
      sending: { state: 'done', startedAgo: 289, endedAgo: 282 },
      starting: { state: 'done', startedAgo: 282, endedAgo: 273 },
      warming: { state: 'done', startedAgo: 273, endedAgo: 61, detail: 'heating the bed' },
      printing: {
        state: 'active',
        startedAgo: 61,
        detail: 'layer 3 of 120 · 4% · 6 h 12 min left',
      },
    }),
  })

/** Paused after the bed check, waiting for the person to start it. */
const paused = (clock: Clock) =>
  jobView(clock, {
    phase: 'needs_attention',
    control: { cancel: 'deferred', undoS: 8 },
    attention: { reasons: [{ code: 'bed_not_clear', detail: 'Something is on the plate.' }] },
    stages: stages({
      bed_check: {
        state: 'done',
        startedAgo: 340,
        endedAgo: 5,
        detail: 'something is on the plate',
      },
    }),
  })

/** Cancel tapped on a paused job, and someone starts it at the printer before
 *  the hold runs out (the first answer after mount reads printing): the held
 *  cancel is dropped, never sent, and the row says so; Stop print is there. */
export const StartedBeforeCancel: Story = live(
  (clock) => (clock.answerS > clock.anchorS ? printing(clock) : paused(clock)),
  { press: 'cancel-job' }
)

/** Printing, with Stop print. */
export const Printing: Story = live(printing)

/** Printing, with the first tap on Stop print made: it asks before stopping. */
export const PrintingStopArmed: Story = live(printing, { press: 'stop-print' })

/** Cancelled during the bed check; the bed is still coming back down. */
export const CancelledSettling: Story = live((clock) =>
  jobView(clock, {
    phase: 'canceled',
    settling: true,
    control: { cancel: null, undoS: 8 },
    stages: [
      stage('bed_check', {
        state: 'canceled',
        startedAgo: 140,
        endedAgo: 20,
        detail: 'cancelled: the bed is coming back down, then the printer is free',
      }),
    ],
  })
)

/** A job from a print service older than the stages contract: no stages,
 *  so the row reads as it always did (the phase word beside the name). */
export const OlderService: Story = live((clock) => jobView(clock, { phase: 'slicing' }))
