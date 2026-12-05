'use client'

/**
 * Counting by's item view (A39; the owner's sketches 7 and 8 in
 * `docs/practice-kinds/design/counting-by/`). One stretch is one trail: the
 * start, a hop per addition, and the answer box at its end, which takes
 * digits from the start. A typed number is the stretch's try when it is
 * the end's value, or off the trail; a number on the trail before its end
 * is a check-in on the way, which is not a try (D2). After a wrong try the
 * finished trail stays, with the right number's picture and the tick, until
 * the kid has set it (D3). No words a kid must read: one grey line for a
 * grown-up at the top (D8). The screen checks at once for display; the
 * verdict stored is the server's (the shell's submit).
 *
 * The frame is the other kinds': the problem card, the slide to the next
 * item, the note slot; the answer pad's binding (A40).
 *
 * The held stretch (D3) needs no change to the shell: the shell moves on to
 * the next item after its usual pause, and this view opens that item on
 * its `fix` stage, drawn from the try it sent, in place (no slide), until the
 * tick. A reload, which has no such try in hand, opens the next stretch on
 * its trail with the start's picture.
 */

import { animated, useSpring } from '@react-spring/web'
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { DebugOverlay } from '@/components/practice/DebugOverlay'
import {
  AnswerPadSlot,
  abacusColumnsOf,
  typedAbacus,
  useAnswerPad,
} from '@/components/practice/input/answerPadBinding'
import { isTypingTarget } from '@/components/practice/input/isTypingTarget'
import type { ItemViewProps } from '@/components/practice/session/sessionKind'
import { useTheme } from '@/contexts/ThemeContext'
import type { GeneratedProblem, SessionPlan } from '@/db/schema/session-plans'
import { MAX_RESPONSE_TIME_CAP_MS } from '@/lib/curriculum/timing/constants'
import { css } from '../../../../../../styled-system/css'
import { expectedOf, landingOf, nextInRun, placeOnChain, valueAt } from '../chain'
import {
  type ChainRun,
  COUNTING_KIND,
  COUNTING_PRESENTATION,
  type CountingContent,
  type CountingItem,
  countingContentOf,
  runOf,
} from '../content'
import {
  columnsOf,
  pipsOf,
  previousInRunOf,
  previousItemOf,
  rightOf,
  shiftedOf,
  trailOf,
} from './stretch'
import { CountingPicture, Trail, type TrailState } from './Trail'
import type { CountingAttempt, CountingOutgoing, CountingTryItem, StretchStage } from './types'
import { grownLineWords, heldLineWords } from './words'
import { FocusLightLayers } from '@/components/practice/focus-light/FocusLightLayers'

/** The widest value any level reaches (5,050), with room */
const MAX_DIGITS = 5
/** The most check-ins on the way a stretch records (the server keeps as many) */
export const MAX_ON_THE_WAY = 12
/** `atMs`'s ceiling on the wire (the server drops a longer one, CB5.4) */
const MAX_AT_MS = 3_600_000

export type CountingItemViewProps = ItemViewProps<
  CountingTryItem,
  CountingAttempt,
  CountingOutgoing,
  never,
  number
>

/** A try this screen sent: the server's verdict once settled, the number typed, and where its stretch started */
export interface SentTry {
  isCorrect: boolean
  answer: number
  /** The chain index the stretch started at on screen, when not its planned start */
  from?: number
}

/**
 * Whether a stretch shows the start's picture (CB3, CB8, amended CB1 and
 * A39): a run's first item (the kid sets the run's start), and an item
 * whose previous item's first try in this part was wrong, skipped or timed
 * out. Read from the plan's results, so a reload shows it again; a try the
 * screen sent and the plan does not hold yet (an optimistic advance, the
 * outbox) counts by the verdict the screen holds for it (`sent`, the
 * server's once settled).
 */
export function needsGate(
  plan: Pick<SessionPlan, 'parts' | 'results'>,
  partIndex: number,
  item: Pick<CountingItem, 'itemId' | 'from'>,
  sent?: ReadonlyMap<string, Pick<SentTry, 'isCorrect'>>
): boolean {
  if (item.from === 0) return true
  const part = plan.parts[partIndex]
  if (!part) return true
  const previous = previousItemOf(countingContentOf(part), item)
  if (!previous) return true
  const first = plan.results.find(
    (r) =>
      r.partNumber === part.partNumber &&
      r.slotId === previous.itemId &&
      (r.kind ?? 'first') === 'first' &&
      !r.voided
  )
  if (first) return !first.isCorrect || (first.outcome ?? 'answered') !== 'answered'
  return sent?.get(`${partIndex}:${previous.itemId}`)?.isCorrect === false
}

/**
 * Where a stretch starts for the kid (A39 as amended): a hop or few past
 * its planned start when the stretch before it in its run was right past
 * its end (her abacus is there, and the trail goes on from there); else
 * its planned start. Read from the plan's results, so a reload and the
 * watcher show the same; a try the plan does not hold yet counts by what
 * the screen holds for it (`sent`).
 */
export function startAtOf(
  plan: Pick<SessionPlan, 'parts' | 'results'>,
  partIndex: number,
  item: CountingItem,
  sent?: ReadonlyMap<string, SentTry>
): number {
  const part = plan.parts[partIndex]
  if (!part) return item.from
  const content = countingContentOf(part)
  const previous = previousInRunOf(content, item)
  const run = runOf(content, item)
  if (!previous || !run) return item.from
  const first = plan.results.find(
    (r) =>
      r.partNumber === part.partNumber &&
      r.slotId === previous.itemId &&
      (r.kind ?? 'first') === 'first' &&
      !r.voided
  )
  let answer: number | undefined
  if (first) {
    const answered = (first.outcome ?? 'answered') === 'answered'
    if (first.isCorrect && answered && typeof first.studentAnswer === 'number') {
      answer = first.studentAnswer
    }
  } else {
    const mine = sent?.get(`${partIndex}:${previous.itemId}`)
    if (mine?.isCorrect) answer = mine.answer
  }
  if (answer === undefined) return item.from
  const past = landingOf(run, previous, item, answer)
  return past !== null && past > 0 ? previous.count + past : item.from
}

/**
 * What a typed number does on a stretch's trail (A39 D2, amended): the
 * stretch's try when it finishes the stretch (`right`: the end's value, or
 * `past` hops beyond it, `landingOf`) or is off the trail (`wrong`); a
 * check-in on the way when it lies on the trail before its end, at chain
 * index `index` (`from` … `count − 1`).
 */
export function placeTyped(
  run: ChainRun,
  item: CountingItem,
  next: Pick<CountingItem, 'count'> | undefined,
  value: number
): { kind: 'right'; past: number } | { kind: 'on-the-way'; index: number } | { kind: 'wrong' } {
  const past = landingOf(run, item, next, value)
  if (past !== null) return { kind: 'right', past }
  const placed = placeOnChain(run, item, value)
  if (placed.on && placed.index >= item.from && placed.index < item.count) {
    return { kind: 'on-the-way', index: placed.index }
  }
  return { kind: 'wrong' }
}

/** What the screen draws for an item: its trail's input, its pictures' rods, its run's pips */
function drawnOf(content: CountingContent, item: CountingItem) {
  const run = runOf(content, item)
  if (!run) return null
  return {
    run,
    ...trailOf(run, item),
    pips: pipsOf(content, item),
    columns: columnsOf(content, item),
  }
}

/** The grown-up's one line at the top of the card (D8) */
function GrownLine({ text, isDark }: { text: string; isDark: boolean }) {
  return (
    <div
      data-element="counting-grown-line"
      className={css({
        flexShrink: 0,
        width: '100%',
        textAlign: 'center',
        fontSize: '12.5px',
        lineHeight: '1.3',
        color: isDark ? 'gray.500' : 'gray.400',
      })}
    >
      {text}
    </div>
  )
}

export function CountingItemView({
  plan,
  state,
  lifecycle,
  channel,
  slidePending,
  hidden,
  showing,
  banner,
  overlays,
  note,
  debug,
}: CountingItemViewProps) {
  const [phase, setPhase] = state
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'
  const { attempt, outgoingAttempt, canAcceptInput, isPaused, isSubmitting, completeTransition } =
    lifecycle

  // The part on screen: a do-over's own part, else the plan's
  const partIndex = attempt?.partIndex ?? plan.currentPartIndex
  const part = plan.parts[partIndex]
  const content = part ? countingContentOf(part) : null
  const run = attempt && content ? runOf(content, attempt.item) : undefined
  const expected = run && attempt ? expectedOf(run, attempt.item) : undefined
  // The run's next stretch: a try past the end counts only short of its end,
  // and a wrong try is held (set the right number, carry on) only before it
  const next = attempt && content ? nextInRun(content.items, attempt.item) : undefined

  // The tries this screen sent, by part and item: the server's verdict once
  // settled (the picture reads them until the plan holds the try), and the
  // number typed; and the last one sent (only the stretch right after it
  // can be held on it)
  const sent = useRef(new Map<string, SentTry>())
  const lastSent = useRef<string | null>(null)

  /**
   * The wrong try the stretch before this one in its run was held on, sent
   * from this screen just now; none at a run's first stretch (a new run
   * starts from its own start: nothing to set back, F1)
   */
  const heldBefore = (at: CountingTryItem): SentTry | undefined => {
    if (!content) return undefined
    const previous = previousInRunOf(content, at.item)
    if (!previous) return undefined
    const key = `${at.partIndex}:${previous.itemId}`
    const s = sent.current.get(key)
    return lastSent.current === key && s && !s.isCorrect ? s : undefined
  }

  // Where the stretch opens, decided once, on the attempt (the watcher reads it there)
  const decided = attempt?.stage !== undefined
  const derivedHeld = attempt && !decided ? heldBefore(attempt) : undefined
  const stage: StretchStage = attempt?.stage ?? (derivedHeld !== undefined ? 'fix' : 'trail')
  const heldTyped = decided ? attempt?.heldTyped : derivedHeld?.answer
  const heldFrom = decided ? attempt?.heldFrom : derivedHeld?.from
  const startAt = decided
    ? attempt?.startAt
    : attempt
      ? startAtOf(plan, attempt.partIndex, attempt.item, sent.current)
      : undefined
  const picture =
    attempt?.picture ??
    (attempt
      ? startAt === attempt.item.from &&
        needsGate(plan, attempt.partIndex, attempt.item, sent.current)
      : false)
  // The stretch as she counts it: from where her abacus is
  const counted = attempt ? shiftedOf(attempt.item, startAt) : undefined

  const inputting = phase.phase === 'inputting' ? phase.attempt : null
  useLayoutEffect(() => {
    if (!inputting || inputting.stage !== undefined || expected === undefined) return
    setPhase((prev) =>
      prev.phase === 'inputting' &&
      prev.attempt.tryId === inputting.tryId &&
      prev.attempt.stage === undefined
        ? {
            phase: 'inputting',
            attempt: {
              ...prev.attempt,
              stage,
              picture,
              expected,
              ...(startAt !== undefined && startAt !== prev.attempt.item.from ? { startAt } : {}),
              ...(heldTyped !== undefined ? { heldTyped } : {}),
              ...(heldFrom !== undefined ? { heldFrom } : {}),
            },
          }
        : prev
    )
  }, [inputting, stage, picture, heldTyped, heldFrom, startAt, expected, setPhase])

  /** Moves the attempt on screen on, while it is the one inputting */
  const update = useCallback(
    (tryId: string, next: (at: CountingAttempt) => CountingAttempt) => {
      setPhase((prev) =>
        prev.phase === 'inputting' && prev.attempt.tryId === tryId
          ? { phase: 'inputting', attempt: next(prev.attempt) }
          : prev
      )
    },
    [setPhase]
  )

  const listening = showing && canAcceptInput && !isSubmitting && phase.phase === 'inputting'
  const typing = listening && stage === 'trail'
  const fixing = listening && stage === 'fix'

  // The picture in the answer pad's keys' place (A46): the start's until the
  // kid's ✓ (or a digit typed) says it is set; after a wrong try the right
  // number's, its ✓ the tick. A ticked stretch's start is that same number,
  // so it does not ask again
  const [startSeenOf, setStartSeenOf] = useState<string | null>(null)
  const settledNow = phase.phase === 'showingFeedback' ? phase.result : undefined
  const startShown =
    !!attempt && stage === 'trail' && !settledNow && picture && startSeenOf !== attempt.tryId
  const padPicture =
    attempt && content && expected !== undefined
      ? padPictureOf({
          content,
          attempt,
          stage,
          counted: shiftedOf(attempt.item, startAt),
          heldFrom,
          heldTyped,
          settled: settledNow,
          holds: next !== undefined,
          startShown,
        })
      : null

  // The tick after a wrong stretch: this stretch's trail, and its clock starts now
  const onTick = useCallback(() => {
    if (!inputting || !fixing) return
    setStartSeenOf(inputting.tryId)
    update(inputting.tryId, (at) => ({
      ...at,
      stage: 'trail',
      userAnswer: '',
      startTime: Date.now(),
      accumulatedPauseMs: 0,
      accumulatedHiddenMs: 0,
    }))
  }, [inputting, fixing, update])

  const setTyped = useCallback(
    (next: (current: string) => string) => {
      if (!inputting) return
      update(inputting.tryId, (at) =>
        at.stage === 'trail' ? { ...at, userAnswer: next(at.userAnswer) } : at
      )
    },
    [inputting, update]
  )
  const handleDigit = useCallback(
    (digit: string) => {
      if (!typing) return
      if (inputting) setStartSeenOf(inputting.tryId)
      setTyped((a) => (a.length >= MAX_DIGITS ? a : a === '0' ? digit : a + digit))
    },
    [typing, inputting, setTyped]
  )
  const handleBackspace = useCallback(() => {
    if (!typing) return
    setTyped((a) => a.slice(0, -1))
  }, [typing, setTyped])

  // The stretch's try, with its check-ins on the way on it
  const submitTry = useCallback(
    (at: CountingAttempt) => {
      if (at.userAnswer.length === 0 || expected === undefined) return
      const answer = Number(at.userAnswer)
      const key = `${at.partIndex}:${at.itemId}`
      const onTheWay = at.onTheWay
      const from = at.startAt
      // The screen's check reads the chain's rule (`landingOf`) from these
      const sentAt: CountingAttempt = run
        ? { ...at, expected, judgeBy: { run, ...(next ? { next } : {}) } }
        : { ...at, expected }
      lastSent.current = key
      void channel.submit(sentAt, {
        answer,
        // Self-paced (`autoPause` false): the cap is the server's ceiling,
        // not the arithmetic idle threshold
        capMs: MAX_RESPONSE_TIME_CAP_MS,
        onVerdict: (isCorrect) => {
          sent.current.set(key, { isCorrect, answer, ...(from !== undefined ? { from } : {}) })
        },
        onSettled: (isCorrect) => {
          if (isCorrect !== null) {
            sent.current.set(key, { isCorrect, answer, ...(from !== undefined ? { from } : {}) })
          }
        },
        resultOf: ({ isCorrect, timing, hiddenTimeExcludedMs }) => ({
          tryId: at.tryId,
          partIndex: at.partIndex,
          slotId: at.itemId,
          slotIndex: at.itemIndex,
          // The round tells the server a resubmit from the next try of the same item
          epochNumber: at.round,
          // No arithmetic problem: the server builds this try's snapshot (`snapshotOf`)
          problem: undefined as unknown as GeneratedProblem,
          studentAnswer: answer,
          // The screen's own check, for display; never sent (K4, A15)
          isCorrect,
          ...timing,
          hiddenTimeExcludedMs,
          skillsExercised: [],
          usedOnScreenAbacus: false,
          incorrectAttempts: 0,
          hadHelp: false,
          // What the screen saw; the server places every check-in on the
          // way. Their key stays `timed`, its name from when a timer asked
          // for them (A39)
          payload: {
            kind: COUNTING_KIND,
            presentation: COUNTING_PRESENTATION,
            ...(onTheWay.length > 0 ? { timed: onTheWay } : {}),
          },
        }),
      })
    },
    [channel, expected, run, next]
  )

  // A typed number (D2): the try, or a check-in on the way kept for it
  const handleSubmit = useCallback(() => {
    if (!inputting || !run) return
    if (fixing) {
      onTick()
      return
    }
    // ✓ beside the start's picture: it is set; the keys come
    if (typing && startShown) {
      setStartSeenOf(inputting.tryId)
      return
    }
    if (!typing || inputting.userAnswer.length === 0) return
    const value = Number(inputting.userAnswer)
    const placed = placeTyped(run, shiftedOf(inputting.item, inputting.startAt), next, value)
    if (placed.kind !== 'on-the-way') {
      submitTry(inputting)
      return
    }
    const atMs = Math.min(MAX_AT_MS, Math.max(0, Math.round(Date.now() - inputting.startTime)))
    update(inputting.tryId, (at) => ({
      ...at,
      userAnswer: '',
      here: placed.index,
      onTheWay:
        at.onTheWay.length < MAX_ON_THE_WAY ? [...at.onTheWay, { atMs, value }] : at.onTheWay,
    }))
  }, [inputting, run, next, fixing, typing, startShown, onTick, submitTry, update])

  // Debug: send a value as the try straight away, for automated tests (`?debug=1`)
  const debugSubmit = useCallback(
    (value: number) => {
      if (!inputting) return
      const at: CountingAttempt = { ...inputting, stage: 'trail', userAnswer: String(value) }
      flushSync(() => setPhase({ phase: 'inputting', attempt: at }))
      submitTry(at)
    },
    [inputting, setPhase, submitTry]
  )

  // The answer pad (A40): the trail types on its digits and ✓; in the fix
  // stage only ✓ is live, and it is the tick. Its abacus face (A44): the
  // beads are the trail's number, rods for the wider of the start and the
  // landing; with nothing typed they hold where the kid is (the last
  // check-in on the way, else the stretch's start), so a check-in does not
  // send them back to 0 and a count down starts from its start
  const setTypedTo = useCallback((typed: string) => setTyped(() => typed), [setTyped])
  useAnswerPad(
    hidden
      ? null
      : {
          keys: fixing ? 'tick' : 'full',
          enabled: typing || fixing,
          onDigit: handleDigit,
          onBackspace: handleBackspace,
          onSubmit: handleSubmit,
          ...(padPicture ? { slot: { kind: 'picture' as const } } : {}),
          ...(run && attempt && expected !== undefined
            ? {
                abacus: typedAbacus(
                  attempt.userAnswer,
                  setTypedTo,
                  abacusColumnsOf(valueAt(run, attempt.item.from), expected),
                  valueAt(run, attempt.here ?? (counted ?? attempt.item).from)
                ),
              }
            : {}),
        }
  )

  // A physical keyboard: digits, Backspace, Enter on the trail; Enter for the tick
  useEffect(() => {
    if (!(typing || fixing)) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return
      // A key typed into a field (a teacher's note, the debug panel) is not an answer
      if (isTypingTarget(e.target)) return
      if (e.key === 'Enter') {
        // A focused button takes its own Enter
        if (e.target instanceof HTMLButtonElement) return
        e.preventDefault()
        handleSubmit()
      } else if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault()
        handleBackspace()
      } else if (/^[0-9]$/.test(e.key)) {
        handleDigit(e.key)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [typing, fixing, handleBackspace, handleSubmit, handleDigit])

  // The trail's answer box takes the focus as it opens, so a keyboard user
  // is never left on the page body (an SVG group: its focus opens no
  // on-screen keyboard). The tick is the answer pad's ✓ (A46), and Enter
  const answerBox = useRef<SVGGElement>(null)
  const tryId = attempt?.tryId
  const focusStage = phase.phase === 'inputting' ? stage : null
  useEffect(() => {
    if (!focusStage || !listening) return
    const target = focusStage === 'fix' ? null : answerBox.current
    target?.focus({ preventScroll: true })
  }, [focusStage, tryId, listening])

  // The slide to the next item, as the other kinds': the shell sets
  // `slidePending` when it starts a transition. After a wrong try the next
  // item opens held on it (its `fix` stage) in place: no slide
  const outgoingRef = useRef<HTMLDivElement>(null)
  const [track, trackApi] = useSpring(() => ({
    x: 0,
    outgoingOpacity: 1,
    activeOpacity: 1,
    config: { tension: 200, friction: 26 },
  }))
  useLayoutEffect(() => {
    if (!slidePending.current) return
    slidePending.current = false
    const width = outgoingRef.current?.offsetWidth ?? 0
    // A wrong try the next stretch is held on opens it in place (no slide)
    const held =
      outgoingAttempt?.result === 'incorrect' &&
      content !== null &&
      nextInRun(content.items, outgoingAttempt.attempt.item) !== undefined
    if (width === 0 || held) {
      completeTransition()
      return
    }
    const offset = (width + 32) / 2
    trackApi.set({ x: offset, outgoingOpacity: 1, activeOpacity: 0 })
    trackApi.start({ activeOpacity: 1 })
    const timer = setTimeout(() => {
      trackApi.start({
        x: -offset,
        outgoingOpacity: 0,
        config: { tension: 170, friction: 22 },
        onRest: () => {
          flushSync(() => completeTransition())
          trackApi.set({ x: 0, outgoingOpacity: 1, activeOpacity: 1 })
        },
      })
    }, 150)
    return () => clearTimeout(timer)
  }, [outgoingAttempt, content, trackApi, completeTransition, slidePending])

  if (hidden || !part || !content || !attempt || !counted || !run || expected === undefined) {
    return null
  }
  const drawn = drawnOf(content, counted)
  if (!drawn) return null

  const settled = phase.phase === 'showingFeedback' ? phase.result : undefined
  const outgoing = outgoingAttempt
  const outgoingItem = outgoing ? shiftedOf(outgoing.attempt.item, outgoing.attempt.startAt) : null
  const outgoingDrawn = outgoingItem ? drawnOf(content, outgoingItem) : null
  const outgoingHolds = !!outgoing && nextInRun(content.items, outgoing.attempt.item) !== undefined
  // A wrong try here is held (set the right number and carry on) only when
  // the run carries on from it (F1)
  const holds = next !== undefined

  // The stretch held on (D3): this one after a wrong try (feedback), or the
  // one before it in its run while this one waits on the tick
  const before = stage === 'fix' ? previousInRunOf(content, attempt.item) : undefined
  const previous = before ? shiftedOf(before, heldFrom) : undefined
  const previousDrawn = previous ? drawnOf(content, previous) : null
  const holding = stage === 'fix' && previous && previousDrawn && heldTyped !== undefined

  let grown: string
  let trailEl: ReactNode
  if (holding) {
    grown = heldLineWords(previousDrawn.run, previous)
    trailEl = (
      <Trail
        {...previousDrawn}
        trail={{ state: 'held', typed: heldTyped }}
        picture="held"
        pictureInPad
        isDark={isDark}
      />
    )
  } else {
    const t: TrailState =
      settled === 'correct'
        ? rightOf(run, counted, next, attempt.userAnswer)
        : settled === 'incorrect'
          ? { state: 'held', typed: Number(attempt.userAnswer) }
          : { state: 'typing', typed: attempt.userAnswer, here: offsetOf(attempt) }
    grown =
      settled === 'incorrect' ? heldLineWords(run, counted, holds) : grownLineWords(run, counted)
    trailEl = (
      <Trail
        ref={answerBox}
        {...drawn}
        trail={t}
        picture={settled === 'incorrect' ? (holds ? 'held' : null) : startShown ? 'start' : null}
        pictureInPad
        isDark={isDark}
      />
    )
  }

  return (
    <div
      data-component="active-session"
      data-kind={COUNTING_KIND}
      data-status={isPaused ? 'paused' : 'active'}
      data-phase={phase.phase}
      data-stage={stage}
      data-level={content.level}
      data-listening={listening}
      className={css({
        display: 'flex',
        flexDirection: 'column',
        gap: { base: '0.75rem', md: '1rem' },
        padding: { base: '0.5rem', md: '1rem' },
        // The whole box the answer pad leaves (input step 3)
        height: '100%',
        overflow: 'hidden',
      })}
    >
      <div
        data-section="problem-area"
        className={css({
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '0.5rem',
          flex: '1 1 100%',
          minHeight: 0,
          minWidth: 0,
          padding: { base: '0.625rem 0.5rem', md: '1rem 1.5rem' },
          backgroundColor: isDark ? 'gray.800' : 'white',
          borderRadius: '16px',
          boxShadow: 'md',
          // A short screen scrolls the card from its true top (D13)
          overflowY: 'auto',
          overflowX: 'hidden',
        })}
      >
        <GrownLine text={grown} isDark={isDark} />

        {/* The shell's do-over banner */}
        {banner}

        <div
          data-element="problem-with-help"
          className={css({
            display: 'flex',
            justifyContent: 'center',
            width: '100%',
            // At one place under the grown-up's line whatever hangs below
            // the trail (a picture, the hops past its end), so the trail
            // never moves within a stretch (F4)
            marginTop: 'min(5dvh, 48px)',
            marginBottom: 'auto',
          })}
        >
          <animated.div
            data-element="problem-track"
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              width: '100%',
              transform: track.x.to((x) => `translateX(${x}px)`),
            }}
          >
            {outgoing && outgoingDrawn && (
              <animated.div
                ref={outgoingRef}
                data-element="outgoing-problem"
                style={{
                  opacity: track.outgoingOpacity,
                  marginRight: '2rem',
                  position: 'relative' as const,
                  flex: '0 0 100%',
                  display: 'flex',
                  justifyContent: 'center',
                }}
              >
                {/* The feedback stays with the outgoing item: its settled verdict (G12) */}
                <Trail
                  {...outgoingDrawn}
                  trail={
                    outgoing.result === 'correct' && outgoingItem
                      ? rightOf(
                          outgoingDrawn.run,
                          outgoingItem,
                          nextInRun(content.items, outgoing.attempt.item),
                          outgoing.attempt.userAnswer
                        )
                      : { state: 'held', typed: Number(outgoing.attempt.userAnswer) }
                  }
                  picture={outgoing.result === 'incorrect' && outgoingHolds ? 'held' : null}
                  pictureInPad
                  isDark={isDark}
                />
              </animated.div>
            )}

            <animated.div
              data-element="problem-container"
              data-item-id={attempt.itemId}
              data-correct-answer={expected}
              data-start-value={drawn.values[0]}
              data-picture={picture}
              style={{
                opacity: track.activeOpacity,
                flex: '0 0 100%',
                display: 'flex',
                justifyContent: 'center',
              }}
            >
              <FocusLightLayers />
              {trailEl}
            </animated.div>
          </animated.div>
        </div>

        {note && (
          <div
            data-element="session-note-slot"
            className={css({
              display: 'flex',
              justifyContent: 'center',
              maxWidth: '100%',
              marginTop: '8px',
            })}
          >
            {note}
          </div>
        )}
      </div>

      {/* The picture in the answer pad's keys' place, ✓ beside it (A46) */}
      {padPicture && (
        <AnswerPadSlot>
          <div
            data-element="counting-picture"
            data-picture={padPicture.kind}
            data-value={padPicture.value}
            className={css({
              padding: '8px',
              borderRadius: '12px',
              border: '2.5px solid',
              backgroundColor: isDark ? 'gray.900' : 'white',
            })}
            style={{ borderColor: padPicture.kind === 'held' ? '#fcd34d' : '#93c5fd' }}
          >
            <CountingPicture
              value={padPicture.value}
              columns={padPicture.columns}
              isDark={isDark}
            />
          </div>
        </AnswerPadSlot>
      )}

      {/* Read aloud: the held stretch's line */}
      <div
        data-element="counting-live"
        aria-live="polite"
        className={css({
          position: 'absolute',
          width: '1px',
          height: '1px',
          overflow: 'hidden',
          clip: 'rect(0 0 0 0)',
          whiteSpace: 'nowrap',
        })}
      >
        {holding || settled === 'incorrect' ? grown : ''}
      </div>

      {debug && (
        <DebugOverlay
          correctAnswer={expected}
          partIndex={attempt.partIndex}
          slotIndex={attempt.itemIndex}
          partType={COUNTING_KIND}
          purpose="focus"
          onSubmitCorrect={() => debugSubmit(expected)}
          onSubmitWrong={() => debugSubmit(expected + 1)}
        />
      )}

      {/* The shell's overlays: the pause modal */}
      {overlays}
    </div>
  )
}

/**
 * The picture the answer pad shows in its keys' place (A46), or none: while
 * a stretch waits on the tick, the right number of the one held; a wrong
 * try held on (its feedback), its right number; else the start's while it
 * shows. The same number and rods the trail's picture had.
 */
function padPictureOf({
  content,
  attempt,
  stage,
  counted,
  heldFrom,
  heldTyped,
  settled,
  holds,
  startShown,
}: {
  content: CountingContent
  attempt: CountingTryItem
  stage: StretchStage
  counted: CountingItem
  heldFrom: number | undefined
  heldTyped: number | undefined
  settled: 'correct' | 'incorrect' | undefined
  holds: boolean
  startShown: boolean
}): { kind: 'start' | 'held'; value: number; columns: number } | null {
  if (stage === 'fix') {
    const before = previousInRunOf(content, attempt.item)
    const previous = before ? shiftedOf(before, heldFrom) : undefined
    const drawn = previous ? drawnOf(content, previous) : null
    if (!drawn || heldTyped === undefined) return null
    return { kind: 'held', value: drawn.values[drawn.values.length - 1], columns: drawn.columns }
  }
  const drawn = drawnOf(content, counted)
  if (!drawn) return null
  if (settled === 'incorrect') {
    return holds
      ? { kind: 'held', value: drawn.values[drawn.values.length - 1], columns: drawn.columns }
      : null
  }
  return startShown ? { kind: 'start', value: drawn.values[0], columns: drawn.columns } : null
}

/** The marker's offset on the trail: where the last check-in on the way put the kid */
function offsetOf(at: CountingAttempt): number | undefined {
  return at.here === undefined ? undefined : at.here - (at.startAt ?? at.item.from)
}
