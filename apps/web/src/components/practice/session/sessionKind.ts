/**
 * What the session shell needs of a kind's browser half (practice-kinds plan
 * §1.3, §4 K5a-3b): its try items, its views and its wire. A kind registers
 * one in `parts/browser-registry.ts`; the shell reads it by the part on
 * screen and never names a kind. Types only.
 *
 * The plan's sketch (§1.3) is the target; this is what the shell needs today,
 * behaviour-identical to `ActiveSession` (A22): the record and broadcast
 * bodies are still each kind's own wire (K5b moves observers to
 * `KindBroadcast`), and the kind's item view still lays out the screen.
 */

import type { ComponentType, MutableRefObject, ReactNode, Ref } from 'react'
import type { SessionPlan, SlotResult, SlotResultSubmission } from '@/db/schema/session-plans'
import type { ReceivedAbacusControl } from '@/hooks/useSessionBroadcast'
import type { BrowserKind, DisplayVerdict } from '@/lib/curriculum/parts/browser-kind'
import type { ResponseTimeGuardResult } from '@/lib/curriculum/timing/response-time-guard'
import type {
  ActiveRedo,
  BroadcastItem,
  BroadcastState,
  PauseInfo,
  RecordRedoParams,
  StudentInfo,
} from './types'
import type {
  EntryPhase,
  LifecyclePhase,
  TryClock,
  TryItemKind,
  TryPhaseState,
  UseTryLifecycleReturn,
} from './useTryLifecycle'

/** Where an item stands: its part, its id and its round (0 = first). */
export interface ItemPosition {
  partIndex: number
  itemId: string
  round: number
}

/** An item a plan shows (the kind's `expectedItem`, through the registry), at its position. */
export interface ShownItem extends ItemPosition {
  /** The kind's item; only the kind reads it */
  item: unknown
}

/**
 * The reply to a recorded try (A11, A23.5): the plan after it, and the try as
 * the server stored it (its verdict is the one the screen settles on; null
 * only from a server before K5a-3c R1, which settles nothing).
 */
export interface RecordReply {
  plan: SessionPlan
  try: { tryId: string; isCorrect: boolean; outcome: string } | null
}

/** The try as the kind records it, sent through `onAnswer`. */
export type TryRecord = SlotResultSubmission & { partIndex: number; tryId: string }

/** A submitted try's record, as the do-over write also carries it. */
export type SubmittedTryRecord = Omit<SlotResult, 'timestamp' | 'partNumber'> & {
  tryId: string
  partIndex: number
}

/** The kind-blind parts of a try's record, which the shell computes. */
export interface TryRecordParts {
  /** The response time through the capture-time guard (#156) */
  timing: ResponseTimeGuardResult
  /** Hidden-tab time folded out of the response time, if any (audit) */
  hiddenTimeExcludedMs: number | undefined
}

/** A submit from the kind's view: the answer, the timing cap, and how to write the record. */
export interface SubmitRequest<Answer> {
  answer: Answer
  /** The response-time cap (the kind's auto-pause threshold) */
  capMs: number
  /** Told the verdict on screen as soon as it is decided, before the write */
  onVerdict(isCorrect: boolean): void
  /**
   * Told the server's verdict once the reply is in (A23.5); `null` when there
   * is none to tell (the write was dropped, or an old server's reply named no
   * verdict). What is held for the verdict (vision training columns) is sent
   * on a settled correct and discarded otherwise.
   */
  onSettled?(isCorrect: boolean | null): void
  resultOf(parts: TryRecordParts & { isCorrect: boolean }): SubmittedTryRecord
}

/** A skip from the kind's view: it shows the answer; the record says skipped. */
export interface SkipRequest {
  capMs: number
  /** Show the answer on the item (before the submit phase starts) */
  reveal(): void
  resultOf(parts: TryRecordParts): TryRecord
}

/**
 * Time ran out on the item, by a kind's own clock (K9): a try with no answer,
 * recorded with outcome `timeout`, which the server judges wrong. The shell
 * shows and paces it as a wrong try's; the kind's view says what happened.
 */
export interface TimeoutRequest {
  capMs: number
  /** As a submit's: the server's verdict once the reply is in */
  onSettled?(isCorrect: boolean | null): void
  /** The record; the shell stamps `outcome: 'timeout'` on it */
  resultOf(parts: TryRecordParts): SubmittedTryRecord
}

/** How a kind's view answers through the shell (the plan's `AnswerChannel`). */
export interface AnswerChannel<A, Answer> {
  submit(attempt: A, request: SubmitRequest<Answer>): Promise<void>
  skip(attempt: A, request: SkipRequest): Promise<void>
  /** The item's time is up (K9): a wrong try with no answer */
  timeout(attempt: A, request: TimeoutRequest): Promise<void>
  /** The kind's own pause (arithmetic's auto-pause after a long idle) */
  pause(info: PauseInfo): void
}

/**
 * A try's feedback as the shell decided it at submit: the verdict shown and
 * whether the answer is shown with it. The one place a try's feedback is
 * decided (`SessionShell`); the kind's view draws it.
 */
export interface TryFeedback {
  verdict: DisplayVerdict
  showAnswer: boolean
  /** The try it is about */
  tryId?: string
  /**
   * The server's verdict once the reply is in (A23.5): `agreed` when it is the
   * one shown, else `verdict` and `showAnswer` above are already the stored
   * one's and `ref` names the glitch. Null before the reply.
   */
  settled?: { verdict: DisplayVerdict; agreed: boolean; ref?: string } | null
}

/** What the shell calls on the kind's view, synchronously with its own step. */
export interface ItemViewHandle {
  /** The session resumed (the kid or the teacher): before the lifecycle resumes */
  onResumed(): void
}

export interface ItemViewProps<I, A extends TryClock, O, X extends EntryPhase<A>, Answer> {
  plan: SessionPlan
  student: StudentInfo
  /** Results from prior sessions (the kind's help thresholds) */
  historicalResults?: SlotResult[]
  /** The phase state the lifecycle and the kind's entry hook share */
  state: TryPhaseState<LifecyclePhase<A, O, X>>
  lifecycle: UseTryLifecycleReturn<I, A, O, X>
  channel: AnswerChannel<A, Answer>
  /** The last try's feedback (null before the first submit) */
  feedback: TryFeedback | null
  /** The do-over on screen, if any */
  redo: ActiveRedo | null
  /** Key of the item the lifecycle follows (changes when the plan or a do-over names another) */
  itemKey: string | undefined
  /** The item the plan shows (the shell's one derivation of it); null when it shows none */
  shown: ShownItem | null
  /** Set by the shell just before a slide to the next item */
  slidePending: MutableRefObject<boolean>
  handle: MutableRefObject<ItemViewHandle | null>
  /** Loading or browsing: the view stays mounted (its hooks run) and draws nothing */
  hidden: boolean
  /**
   * Whether the kid can see the item now: one is on screen and nothing
   * covers it (no part transition, no round interlude, no pause). A kind
   * that times what the kid sees counts only while this is true.
   */
  showing: boolean
  /** The shell's do-over banner, drawn at the top of the item */
  banner: ReactNode
  /** The shell's overlays (the pause modal, the round interlude), drawn last */
  overlays: ReactNode
  /**
   * The shell's line under the problem (a glitch note, A23.1, or the hold
   * line, G4): drawn in its own slot under the item's feedback, never in
   * its place (A25 (2)). Null when there is none.
   */
  note: ReactNode
  /**
   * The focus light's stall cue shows for the item on screen (A45 §5: at most
   * once per problem); a view may answer it too (A48)
   */
  stalled?: boolean
  teacherControl?: ReceivedAbacusControl | null
  onTeacherControlHandled?: () => void
  debug: boolean
}

export interface ObserverViewProps {
  state: BroadcastState
  /** The presentation of the part being watched */
  presentation: string
  isDark: boolean
  /**
   * Drawn beside the item (K5b): the watcher's abacus mirror or the kid's
   * camera, which the observer page owns
   */
  aside?: ReactNode
  /** The item's box, which the observer page measures to size `aside` */
  itemRef?: Ref<HTMLDivElement>
  /** Drawn under the item's feedback: the kid's glitch note or hold line (A23.10 Q3) */
  note?: ReactNode
}

export interface InterludeProps {
  isVisible: boolean
  /** The round starting (1 = the first retry round) */
  round: number
  /** Items in the round */
  itemCount: number
  student: { name: string; emoji: string }
  onComplete: () => void
}

/**
 * One item as a result grid or browse shows it (K7): the item and, when it
 * was answered, the try the cell shows. Each kind draws its own; the host
 * lays the cells out in part order and never reads an item.
 */
export interface ItemCardProps {
  part: SessionPlan['parts'][number]
  /** The item's position in its part's `items()` */
  index: number
  itemId: string
  /** The try the cell shows (its verdict's); null when unanswered */
  shown: SlotResult | null
  /** The cell's verdict colour; undefined = none */
  isCorrect?: boolean
  isDark: boolean
  /** `compact` in a grid; `large` alone in browse */
  size: 'compact' | 'large'
}

/** The kid a summary card is about */
export interface SummaryKid {
  name?: string
}

/** A kind's browser half for the session shell. */
export interface SessionKind<I, A extends TryClock, O, X extends EntryPhase<A>, Answer, Checked>
  extends BrowserKind<Checked, Answer> {
  /** The optimistic check (A11); the shell needs one to pace feedback today (K5a-3c reconciles) */
  check(item: Checked, answer: Answer): boolean
  /**
   * The retry rounds a part has: a wrong try in round `roundsOf(part)` or
   * later shows the answer (0: every wrong try does). The server's cursor
   * reads the same fact (A50)
   */
  roundsOf(part: SessionPlan['parts'][number]): number
  tryItems: TryItemKind<I, A, O>
  /** The try item of an item a plan shows; null when it cannot be shown */
  tryItemOf(shown: ShownItem, opts: { doOver: boolean }): I | null
  /** The item an attempt answers: its own part, item and round, never the plan's current ones */
  positionOf(parts: SessionPlan['parts'], attempt: A): ItemPosition
  /** The observer phase of an entry phase of the kind's own (arithmetic's help mode: 'tutorial') */
  broadcastPhaseOf(phase: string): BroadcastState['phase'] | null
  /** The do-over write for the redone item; null when the part has no such item */
  doOverWriteOf(args: {
    playerId: string
    planId: string
    plan: SessionPlan
    redo: Pick<ActiveRedo, 'partIndex' | 'itemId'>
    result: SubmittedTryRecord
    originalWasCorrect: boolean
  }): RecordRedoParams | null
  /** Items in the round now running in part `partIndex` (the interlude's count) */
  roundSizeOf(plan: SessionPlan, partIndex: number): number
  /** The observer wire for the attempt on screen, around the shell's phase, verdict and item */
  broadcastOf(
    parts: SessionPlan['parts'],
    attempt: A,
    skeleton: Pick<BroadcastState, 'phase' | 'isCorrect' | 'startedAt' | 'item'>
  ): BroadcastState
  /** The observer wire for an attempt sliding off, given what was last broadcast as on screen */
  outgoingBroadcastOf(
    parts: SessionPlan['parts'],
    outgoing: O,
    last: { item: BroadcastItem; attempt: A } | null,
    skeleton: { doOver: boolean; startedAt: number }
  ): BroadcastState
  /**
   * The kind's body of a broadcast as an observer received it (K5b: the
   * `KindBroadcast`'s `display`, or an older kid screen's top-level fields),
   * checked; null when it is not one the kind can draw.
   */
  observedStateOf(display: unknown): BroadcastState | null
  /** Columns of the watcher's abacus mirror for the item being watched (K5b) */
  mirrorColumnsOf(state: BroadcastState): number
  /**
   * A right first try the kind still saw a slip in on the way (Counting by's
   * timed check-in off the chain, CB4/CB8): the summary lists it greyed, not
   * as a miss, in these words. Null for a clean try; absent = never.
   */
  slipOnTheWayOf?(result: SlotResult): string | null
  /**
   * Whether a stored try is the kid giving up (A48), by the kind's own
   * reading of its row: the grown-up's pages say "Gave up" for it, not "Used
   * help" (A50 §2). Absent = the kind has no give-up.
   */
  gaveUpOf?(result: SlotResult): boolean
  /**
   * The kind's own cards on the session summary, drawn above the list of all
   * problems: what one of its parts found or did, in the kind's words. One per
   * part that has something to say; none = no card. `kid.name` fills the
   * words (none = "your child").
   */
  summaryCards?(plan: SessionPlan, kid: SummaryKid): ReactNode[]
  ItemView: ComponentType<ItemViewProps<I, A, O, X, Answer>>
  ObserverView: ComponentType<ObserverViewProps>
  TryCard: ComponentType<{ result: SlotResult; presentation: string; isDark: boolean }>
  ItemCard: ComponentType<ItemCardProps>
  Interlude: ComponentType<InterludeProps>
}

/** Any kind's session half, as the registry holds it (the shell never reads its types). */
export type AnySessionKind = SessionKind<any, any, any, any, any, any>
