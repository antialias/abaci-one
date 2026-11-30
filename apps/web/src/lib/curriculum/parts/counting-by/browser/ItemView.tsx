'use client'

/**
 * Counting by's item view (counting by CB3, CB5, CB8; the six accepted
 * screens in `docs/practice-kinds/design/counting-by/`). One stretch: the
 * set gate when the kid must set a value first (a run's first item, or the
 * item after a wrong or skipped check-in), the running prompt with its one
 * button, the answer box after the cue, and the check-in timer's card. The
 * screen checks at once for display; the verdict stored is the server's
 * (the shell's submit), and the slip shown follows it.
 *
 * The frame is the other kinds': the problem card, the slide to the next
 * item, the note slot, the keypad.
 */

import { animated, useSpring } from '@react-spring/web'
import {
  forwardRef,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { flushSync } from 'react-dom'
import { DebugOverlay } from '@/components/practice/DebugOverlay'
import { NumericKeypad } from '@/components/practice/input/NumericKeypad'
import { useHasPhysicalKeyboard } from '@/components/practice/input/useDeviceDetection'
import type { ItemViewProps } from '@/components/practice/session/sessionKind'
import type { TryResult } from '@/components/practice/session/useTryLifecycle'
import { useTheme } from '@/contexts/ThemeContext'
import type { GeneratedProblem, SessionPlan } from '@/db/schema/session-plans'
import { MAX_RESPONSE_TIME_CAP_MS } from '@/lib/curriculum/timing/constants'
import { css } from '../../../../../../styled-system/css'
import { diagnose, expectedOf, nearest, placeOnChain, valueAt } from '../chain'
import {
  type ChainRun,
  COUNTING_KIND,
  COUNTING_PRESENTATION,
  type CountingItem,
  countingContentOf,
  runOf,
} from '../content'
import type { CountingAttempt, CountingOutgoing, CountingTryItem, StretchStage } from './types'
import { useStretchClock } from './useStretchClock'
import {
  cueButtonWords,
  cueWords,
  carryOnWords,
  ITS_SET,
  ON_TRACK,
  setGateWords,
  slipWords,
  TYPE_WHAT_IT_SHOWS,
  timedOffWords,
  timedOnWords,
  WHAT_DOES_IT_SHOW,
  WHERE_ARE_YOU,
  youreOnWords,
} from './words'

/** The widest value any level reaches (5,050), with room */
const MAX_DIGITS = 5
/** How long "On track" shows after a timed check-in on the way (CB5.3) */
export const TIMED_ON_MS = 1500
/** `atMs`'s ceiling on the wire (the server drops a longer one, CB5.4) */
const MAX_AT_MS = 3_600_000

export type CountingItemViewProps = ItemViewProps<
  CountingTryItem,
  CountingAttempt,
  CountingOutgoing,
  never,
  number
>

/** A key sent to something that takes typing: a field, a list or editable text */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (
    target.isContentEditable ||
    target.closest('[contenteditable]:not([contenteditable="false"])')
  )
    return true
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
}

/** Whether the page is visible: a hidden tab stops the timer, which re-arms in full (CB5.1) */
function useDocumentVisible(): boolean {
  const [visible, setVisible] = useState(
    () => typeof document === 'undefined' || document.visibilityState !== 'hidden'
  )
  useEffect(() => {
    const onChange = () => setVisible(document.visibilityState !== 'hidden')
    document.addEventListener('visibilitychange', onChange)
    return () => document.removeEventListener('visibilitychange', onChange)
  }, [])
  return visible
}

/**
 * Whether a stretch opens on the set gate (CB3, CB8, amended CB1): a run's
 * first item (the kid sets the run's start), and an item whose previous
 * item's first try in this part was wrong, skipped or timed out. Read from
 * the plan's results, so a reload shows it again; a try the screen sent and
 * the plan does not hold yet (an optimistic advance, the outbox) counts by
 * the verdict the screen holds for it (`sent`, the server's once settled).
 */
export function needsGate(
  plan: Pick<SessionPlan, 'parts' | 'results'>,
  partIndex: number,
  item: Pick<CountingItem, 'itemId' | 'from'>,
  sent?: ReadonlyMap<string, boolean>
): boolean {
  if (item.from === 0) return true
  const part = plan.parts[partIndex]
  if (!part) return true
  const items = countingContentOf(part).items
  const index = items.findIndex((i) => i.itemId === item.itemId)
  const previous = index > 0 ? items[index - 1] : undefined
  if (!previous) return true
  const first = plan.results.find(
    (r) =>
      r.partNumber === part.partNumber &&
      r.slotId === previous.itemId &&
      (r.kind ?? 'first') === 'first' &&
      !r.voided
  )
  if (first) return !first.isCorrect || (first.outcome ?? 'answered') !== 'answered'
  return sent?.get(`${partIndex}:${previous.itemId}`) === false
}

/** The digits typed, as the answer box shows them (Read the abacus's box) */
const AnswerBox = forwardRef<
  HTMLOutputElement,
  {
    text: string
    verdict: TryResult | undefined
    focused: boolean
    isDark: boolean
    /** Its accessible name: the question it answers */
    label: string
  }
>(function AnswerBox({ text, verdict, focused, isDark, label }, ref) {
  const border =
    verdict === 'correct'
      ? isDark
        ? 'green.400'
        : 'green.500'
      : verdict === 'incorrect'
        ? isDark
          ? 'red.400'
          : 'red.500'
        : focused
          ? 'blue.400'
          : isDark
            ? 'gray.600'
            : 'gray.300'
  return (
    <output
      ref={ref}
      data-element="counting-answer"
      data-verdict={verdict ?? 'none'}
      aria-label={label}
      tabIndex={-1}
      className={css({
        display: 'block',
        minWidth: '6ch',
        minHeight: '3.25rem',
        padding: '0.25rem 1rem',
        borderRadius: '12px',
        border: '3px solid',
        borderColor: border,
        backgroundColor:
          verdict === 'correct'
            ? isDark
              ? 'green.900'
              : 'green.50'
            : verdict === 'incorrect'
              ? isDark
                ? 'red.900'
                : 'red.50'
              : isDark
                ? 'gray.900'
                : 'gray.50',
        color: isDark ? 'gray.100' : 'gray.900',
        fontFamily: 'monospace',
        fontSize: { base: '2rem', md: '2.25rem' },
        fontWeight: 'bold',
        textAlign: 'center',
        lineHeight: '2.5rem',
      })}
    >
      {text || ' '}
    </output>
  )
})

/** A card of words under the answer box: a slip (red) or "on track" (green) */
function WordsCard({
  tone,
  title,
  line,
  way,
  isDark,
  element,
}: {
  tone: 'red' | 'green'
  title: string
  line?: string
  way?: string
  isDark: boolean
  element: string
}) {
  return (
    <div
      data-element={element}
      className={css({
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: '0.375rem',
        maxWidth: '22rem',
        padding: '1rem 1.5rem',
        borderRadius: '12px',
        textAlign: 'center',
        backgroundColor: isDark ? `${tone}.900` : `${tone}.100`,
      })}
    >
      <div
        data-element="card-title"
        className={css({
          fontSize: '1.5rem',
          fontWeight: 'bold',
          lineHeight: '1.2',
          color: isDark ? `${tone}.200` : `${tone}.700`,
        })}
      >
        {title}
      </div>
      {line && (
        <div
          data-element="card-line"
          className={css({
            fontSize: '1.125rem',
            color: isDark ? `${tone}.200` : `${tone}.700`,
          })}
        >
          {line}
        </div>
      )}
      {way && (
        <div
          data-element="card-way"
          className={css({
            fontSize: '1.25rem',
            fontWeight: 'bold',
            color: isDark ? 'gray.100' : 'gray.900',
          })}
        >
          {way}
        </div>
      )}
    </div>
  )
}

/** The screens' one big button */
const BigButton = forwardRef<
  HTMLButtonElement,
  { action: string; onClick: () => void; disabled: boolean; children: ReactNode }
>(function BigButton({ action, onClick, disabled, children }, ref) {
  return (
    <button
      ref={ref}
      type="button"
      data-action={action}
      onClick={onClick}
      disabled={disabled}
      className={css({
        minWidth: '8rem',
        padding: '0.75rem 2rem',
        fontSize: '1.5rem',
        fontWeight: 'bold',
        borderRadius: '12px',
        border: 'none',
        cursor: 'pointer',
        backgroundColor: 'blue.500',
        color: 'white',
        _hover: { backgroundColor: 'blue.600' },
        _disabled: { cursor: 'not-allowed', opacity: 0.6 },
      })}
    >
      {children}
    </button>
  )
})

/** The timed check-in's clock (picture 5): a plain face, drawn */
function ClockFace({ isDark }: { isDark: boolean }) {
  return (
    <svg
      data-element="timed-clock"
      viewBox="0 0 48 48"
      aria-hidden="true"
      className={css({
        width: '3rem',
        height: '3rem',
        color: isDark ? 'gray.300' : 'gray.700',
      })}
    >
      <circle cx="24" cy="24" r="21" fill="none" stroke="currentColor" strokeWidth="3" />
      <path
        d="M24 11 V25 L31 31"
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

const bigLine = (isDark: boolean) =>
  css({
    fontSize: '1.75rem',
    fontWeight: 'bold',
    lineHeight: '1.25',
    textAlign: 'center',
    maxWidth: '18ch',
    color: isDark ? 'gray.100' : 'gray.900',
  })

const askLine = (isDark: boolean) =>
  css({
    fontSize: '1.5rem',
    fontWeight: 'bold',
    textAlign: 'center',
    color: isDark ? 'gray.100' : 'gray.900',
  })

const greyLine = (isDark: boolean, size: string) =>
  css({
    fontSize: size,
    textAlign: 'center',
    color: isDark ? 'gray.400' : 'gray.600',
  })

/** A stretch answered: its value in the box and the card that says what it was (CB3) */
/**
 * What a stretch's answered card says: the slip as the chain reads it. When
 * the stored verdict is not the screen's own (the shell's glitch note under
 * the item explains it), no line built from the screen's reading: only the
 * way on (C73) to the expected value. Null for a right one.
 */
export function answeredWordsOf(
  run: ChainRun,
  item: CountingItem,
  typed: string,
  result: TryResult
): { title: string; line?: string; way?: string } | null {
  if (result !== 'incorrect') return null
  const value = Number(typed)
  const read = diagnose(run, item, value)
  if (read.slip === 'right') return { title: carryOnWords(expectedOf(run, item)) }
  return slipWords(run, item, value, read)
}

function AnsweredFace({
  run,
  item,
  typed,
  result,
  isDark,
}: {
  run: ChainRun
  item: CountingItem
  typed: string
  result: TryResult
  isDark: boolean
}) {
  const words = answeredWordsOf(run, item, typed, result)
  return (
    <>
      <AnswerBox
        text={typed}
        verdict={result}
        focused={false}
        isDark={isDark}
        label={WHAT_DOES_IT_SHOW}
      />
      {words ? (
        <WordsCard
          tone="red"
          element="counting-slip"
          title={words.title}
          line={words.line}
          way={words.way}
          isDark={isDark}
        />
      ) : (
        <WordsCard tone="green" element="counting-on-track" title={ON_TRACK} isDark={isDark} />
      )}
    </>
  )
}

export function CountingItemView({
  plan,
  state,
  lifecycle,
  channel,
  slidePending,
  handle,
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
  const {
    attempt,
    outgoingAttempt,
    canAcceptInput,
    showInputArea,
    isPaused,
    isSubmitting,
    completeTransition,
  } = lifecycle

  // The part on screen: a do-over's own part, else the plan's
  const partIndex = attempt?.partIndex ?? plan.currentPartIndex
  const part = plan.parts[partIndex]
  const content = part ? countingContentOf(part) : null
  const run = attempt && content ? runOf(content, attempt.item) : undefined
  const expected = run && attempt ? expectedOf(run, attempt.item) : undefined

  // The verdicts of the tries this screen sent, by part and item: the
  // server's once settled (the gate reads them until the plan holds the try)
  const sent = useRef(new Map<string, boolean>())

  const stage: StretchStage =
    attempt?.stage ??
    (attempt && needsGate(plan, attempt.partIndex, attempt.item, sent.current) ? 'gate' : 'prompt')

  // The first stage is decided once, on the attempt (the watcher reads it there)
  const inputting = phase.phase === 'inputting' ? phase.attempt : null
  useLayoutEffect(() => {
    if (!inputting || inputting.stage !== undefined || expected === undefined) return
    setPhase((prev) =>
      prev.phase === 'inputting' &&
      prev.attempt.tryId === inputting.tryId &&
      prev.attempt.stage === undefined
        ? { phase: 'inputting', attempt: { ...prev.attempt, stage, expected } }
        : prev
    )
  }, [inputting, stage, expected, setPhase])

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

  const visible = useDocumentVisible()
  const listening =
    showing && visible && canAcceptInput && !isSubmitting && phase.phase === 'inputting'
  const typing = listening && (stage === 'entry' || stage === 'timed')

  // The set gate's tap: the prompt shows, and the stretch's clock starts now
  const onSet = useCallback(() => {
    if (!inputting || !listening) return
    update(inputting.tryId, (at) => ({
      ...at,
      stage: 'prompt',
      startTime: Date.now(),
      accumulatedPauseMs: 0,
      accumulatedHiddenMs: 0,
    }))
  }, [inputting, listening, update])

  // "I passed it": the answer box opens
  const onCue = useCallback(() => {
    if (!inputting || !listening) return
    update(inputting.tryId, (at) => ({ ...at, stage: 'entry', userAnswer: '' }))
  }, [inputting, listening, update])

  // After C79, "It's set": the prompt again
  const onSetAfterTimed = useCallback(() => {
    if (!inputting || !listening) return
    update(inputting.tryId, (at) => ({ ...at, stage: 'prompt', userAnswer: '' }))
  }, [inputting, listening, update])

  const setTyped = useCallback(
    (next: (current: string) => string) => {
      if (!inputting) return
      update(inputting.tryId, (at) =>
        at.stage === 'entry' || at.stage === 'timed'
          ? { ...at, userAnswer: next(at.userAnswer) }
          : at
      )
    },
    [inputting, update]
  )
  const handleDigit = useCallback(
    (digit: string) => {
      if (!typing) return
      setTyped((a) => (a.length >= MAX_DIGITS ? a : a === '0' ? digit : a + digit))
    },
    [typing, setTyped]
  )
  const handleBackspace = useCallback(() => {
    if (!typing) return
    setTyped((a) => a.slice(0, -1))
  }, [typing, setTyped])

  // The stretch's check-in: the one try, with its timed check-ins on it
  const submitCheckIn = useCallback(
    (at: CountingAttempt) => {
      if (at.userAnswer.length === 0 || expected === undefined) return
      const answer = Number(at.userAnswer)
      const key = `${at.partIndex}:${at.itemId}`
      const timed = at.timed
      const sentAt: CountingAttempt = { ...at, expected }
      void channel.submit(sentAt, {
        answer,
        // Self-paced (`autoPause` false): its own timer finds a lost kid, so
        // the cap is the server's ceiling, not the arithmetic idle threshold
        capMs: MAX_RESPONSE_TIME_CAP_MS,
        onVerdict: (isCorrect) => {
          sent.current.set(key, isCorrect)
        },
        onSettled: (isCorrect) => {
          if (isCorrect !== null) sent.current.set(key, isCorrect)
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
          // What the screen saw; the server re-judges every timed check-in
          payload: {
            kind: COUNTING_KIND,
            presentation: COUNTING_PRESENTATION,
            ...(timed.length > 0 ? { timed } : {}),
          },
        }),
      })
    },
    [channel, expected]
  )

  // A timed check-in: placed on the chain at once (display), kept for the
  // check-in. On the chain at or past the target it is the stretch's own
  // check-in, sent as its answer (CB5.3, amended 2026-11-30)
  const submitTimed = useCallback(
    (at: CountingAttempt) => {
      if (at.userAnswer.length === 0 || !run) return
      const value = Number(at.userAnswer)
      const placed = placeOnChain(run, at.item, value)
      if (placed.on && placed.index >= at.item.count) {
        submitCheckIn(at)
        return
      }
      const atMs = Math.min(MAX_AT_MS, Math.max(0, Math.round(Date.now() - at.startTime)))
      update(at.tryId, (prev) => {
        const timed = [...prev.timed, { atMs, value }]
        if (placed.on) {
          return {
            ...prev,
            stage: 'timed-on',
            userAnswer: '',
            timed,
            lastIndex: placed.index,
            lastTimed: { value, on: true },
          }
        }
        const near = nearest(run, prev.item, value)
        return {
          ...prev,
          stage: 'timed-off',
          userAnswer: '',
          timed,
          lastIndex: near.index,
          lastTimed: { value, on: false, nearest: near.value },
        }
      })
    },
    [run, update, submitCheckIn]
  )

  const handleSubmit = useCallback(() => {
    if (!typing || !inputting) return
    if (inputting.stage === 'entry') submitCheckIn(inputting)
    else if (inputting.stage === 'timed') submitTimed(inputting)
  }, [typing, inputting, submitCheckIn, submitTimed])

  // Debug: check in with a value straight away, for automated tests (`?debug=1`)
  const debugSubmit = useCallback(
    (value: number) => {
      if (!inputting) return
      const at: CountingAttempt = { ...inputting, stage: 'entry', userAnswer: String(value) }
      flushSync(() => setPhase({ phase: 'inputting', attempt: at }))
      submitCheckIn(at)
    },
    [inputting, setPhase, submitCheckIn]
  )

  // "On track" after a timed check-in on the way shows for a moment, then the prompt
  const timedOnTry = inputting?.stage === 'timed-on' ? inputting.tryId : null
  const timedCount = inputting?.timed.length ?? 0
  useEffect(() => {
    if (!timedOnTry) return
    const timer = setTimeout(
      () =>
        update(timedOnTry, (at) =>
          at.stage === 'timed-on' && at.timed.length === timedCount
            ? { ...at, stage: 'prompt' }
            : at
        ),
      TIMED_ON_MS
    )
    return () => clearTimeout(timer)
  }, [timedOnTry, timedCount, update])

  // The check-in timer (CB5) and the kind's own idle pause
  const [resumes, setResumes] = useState(0)
  handle.current = { onResumed: () => setResumes((n) => n + 1) }
  const tryId = attempt?.tryId
  useStretchClock({
    runKey: tryId,
    running: listening && stage === 'prompt',
    secondsPerAddition: content?.secondsPerAddition ?? 6,
    remainingAdditions: attempt ? attempt.item.count - attempt.lastIndex : 0,
    timedSoFar: attempt?.timed.length ?? 0,
    onDue: (due) => update(due, (at) => (at.stage === 'prompt' ? { ...at, stage: 'timed' } : at)),
    idle: showing && visible && !isPaused && phase.phase === 'inputting' && stage === 'timed',
    idleKey: `${tryId}:${attempt?.userAnswer ?? ''}:${resumes}`,
    onIdle: () => channel.pause({ pausedAt: new Date(), reason: 'auto-timeout' }),
  })

  const hasPhysicalKeyboard = useHasPhysicalKeyboard()
  // Once the keypad was shown it stays (as the other kinds')
  const keypadWasShownRef = useRef(false)
  if (hasPhysicalKeyboard === false) keypadWasShownRef.current = true
  const showOnScreenKeypad = hasPhysicalKeyboard === false || keypadWasShownRef.current

  // A physical keyboard: digits, Backspace, Enter, while the answer box is
  // open. Listened for until the device is known to have none (K7's rule)
  useEffect(() => {
    if (hasPhysicalKeyboard === false || !typing) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return
      // A key typed into a field (a teacher's note, the debug panel) is not an answer
      if (isTypingTarget(e.target)) return
      if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault()
        handleBackspace()
      } else if (e.key === 'Enter') {
        e.preventDefault()
        handleSubmit()
      } else if (/^[0-9]$/.test(e.key)) {
        handleDigit(e.key)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [hasPhysicalKeyboard, typing, handleBackspace, handleSubmit, handleDigit])

  // Each stage's main control takes the focus as the stage opens, so a
  // keyboard user is never left on the page body: its button, or the answer
  // box when the keys are a physical keyboard's
  const mainButton = useRef<HTMLButtonElement>(null)
  const answerBox = useRef<HTMLOutputElement>(null)
  const focusStage = phase.phase === 'inputting' ? stage : null
  useEffect(() => {
    if (!focusStage || !listening) return
    const typed = focusStage === 'entry' || focusStage === 'timed'
    const target = typed
      ? hasPhysicalKeyboard === false
        ? null
        : answerBox.current
      : focusStage === 'timed-on'
        ? null
        : mainButton.current
    target?.focus({ preventScroll: true })
  }, [focusStage, tryId, listening, hasPhysicalKeyboard])

  // The slide to the next item, as the other kinds': the shell sets
  // `slidePending` when it starts a transition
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
    if (width === 0) {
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
  }, [outgoingAttempt, trackApi, completeTransition, slidePending])

  if (hidden || !part || !content || !attempt || !run || expected === undefined) return null

  const settled = phase.phase === 'showingFeedback' ? phase.result : undefined
  const outgoing = outgoingAttempt
  const outgoingRun = outgoing ? runOf(content, outgoing.attempt.item) : undefined
  const startValue = valueAt(run, attempt.item.from)
  const column = css({
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: '1.25rem',
  })

  // Where the kid is now: the stretch's start, or after a timed check-in the
  // value it placed (on the way) or the one it told them to set (C79)
  const onValue = attempt.timed.length > 0 ? valueAt(run, attempt.lastIndex) : startValue
  const typingBox = !settled && (stage === 'entry' || stage === 'timed')

  // What the polite live region reads: the card that answers a check-in, and
  // the timer's cards (which come from a timer, not a key the kid pressed)
  let liveWords = ''
  if (settled) {
    const words = answeredWordsOf(run, attempt.item, attempt.userAnswer, settled)
    liveWords = words ? [words.title, words.line, words.way].filter(Boolean).join(' ') : ON_TRACK
  } else if (stage === 'timed') {
    liveWords = `${WHERE_ARE_YOU} ${TYPE_WHAT_IT_SHOWS}`
  } else if (stage === 'timed-on') {
    liveWords = timedOnWords(run, attempt.item)
  } else if (stage === 'timed-off') {
    const off = timedOffWords(
      attempt.lastTimed?.value ?? 0,
      attempt.lastTimed?.nearest ?? startValue
    )
    liveWords = `${off.title} ${off.line} ${off.way}`
  }

  let face: ReactNode
  if (settled) {
    face = (
      <AnsweredFace
        run={run}
        item={attempt.item}
        typed={attempt.userAnswer}
        result={settled}
        isDark={isDark}
      />
    )
  } else if (stage === 'gate') {
    face = (
      <>
        <div aria-hidden="true" className={css({ fontSize: '4rem', lineHeight: '1' })}>
          🪜
        </div>
        <div data-element="counting-gate" className={bigLine(isDark)}>
          {setGateWords(startValue)}
        </div>
        <BigButton ref={mainButton} action="counting-set" onClick={onSet} disabled={!listening}>
          {ITS_SET}
        </BigButton>
      </>
    )
  } else if (stage === 'prompt') {
    face = (
      <>
        <div data-element="counting-on" className={greyLine(isDark, '1.25rem')}>
          {youreOnWords(onValue)}
        </div>
        <div data-element="counting-cue" className={bigLine(isDark)}>
          {cueWords(run, attempt.item)}
        </div>
        <BigButton ref={mainButton} action="counting-cue" onClick={onCue} disabled={!listening}>
          {cueButtonWords(run, attempt.item)}
        </BigButton>
      </>
    )
  } else if (stage === 'entry') {
    face = (
      <>
        <div data-element="counting-cue" className={greyLine(isDark, '1rem')}>
          {cueWords(run, attempt.item)}
        </div>
        <div data-element="counting-ask" className={askLine(isDark)}>
          {WHAT_DOES_IT_SHOW}
        </div>
        <AnswerBox
          ref={answerBox}
          text={attempt.userAnswer}
          verdict={undefined}
          focused={typing}
          isDark={isDark}
          label={WHAT_DOES_IT_SHOW}
        />
      </>
    )
  } else if (stage === 'timed') {
    face = (
      <>
        <ClockFace isDark={isDark} />
        <div data-element="counting-timed" className={bigLine(isDark)}>
          {WHERE_ARE_YOU}
        </div>
        <div className={greyLine(isDark, '1.25rem')}>{TYPE_WHAT_IT_SHOWS}</div>
        <AnswerBox
          ref={answerBox}
          text={attempt.userAnswer}
          verdict={undefined}
          focused={typing}
          isDark={isDark}
          label={WHERE_ARE_YOU}
        />
      </>
    )
  } else if (stage === 'timed-on') {
    face = (
      <>
        <AnswerBox
          text={String(attempt.lastTimed?.value ?? '')}
          verdict="correct"
          focused={false}
          isDark={isDark}
          label={WHERE_ARE_YOU}
        />
        <WordsCard
          tone="green"
          element="counting-timed-on"
          title={timedOnWords(run, attempt.item)}
          isDark={isDark}
        />
      </>
    )
  } else {
    const off = timedOffWords(
      attempt.lastTimed?.value ?? 0,
      attempt.lastTimed?.nearest ?? startValue
    )
    face = (
      <>
        <AnswerBox
          text={String(attempt.lastTimed?.value ?? '')}
          verdict="incorrect"
          focused={false}
          isDark={isDark}
          label={WHERE_ARE_YOU}
        />
        <WordsCard
          tone="red"
          element="counting-timed-off"
          title={off.title}
          line={off.line}
          way={off.way}
          isDark={isDark}
        />
        <BigButton
          ref={mainButton}
          action="counting-set"
          onClick={onSetAfterTimed}
          disabled={!listening}
        >
          {ITS_SET}
        </BigButton>
      </>
    )
  }

  const keypadShown =
    showInputArea &&
    !isPaused &&
    showOnScreenKeypad &&
    (stage === 'entry' || stage === 'timed') &&
    !settled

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
        maxWidth: '600px',
        margin: '0 auto',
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
          justifyContent: 'center',
          gap: { base: '0.75rem', md: '1rem' },
          flex: '1 1 100%',
          minHeight: 0,
          minWidth: 0,
          padding: { base: '1rem', md: '1.5rem 2rem' },
          backgroundColor: isDark ? 'gray.800' : 'white',
          borderRadius: '16px',
          boxShadow: 'md',
          overflow: 'hidden',
        })}
      >
        {/* The shell's do-over banner */}
        {banner}

        <div
          data-element="problem-with-help"
          className={css({
            display: 'flex',
            justifyContent: 'center',
            width: '100%',
            minHeight: 0,
          })}
        >
          <animated.div
            data-element="problem-track"
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              transform: track.x.to((x) => `translateX(${x}px)`),
            }}
          >
            {outgoing && outgoingRun && (
              <animated.div
                ref={outgoingRef}
                data-element="outgoing-problem"
                style={{
                  opacity: track.outgoingOpacity,
                  marginRight: '2rem',
                  position: 'relative' as const,
                }}
                className={column}
              >
                {/* The feedback stays with the outgoing item: its settled verdict (G12) */}
                <AnsweredFace
                  run={outgoingRun}
                  item={outgoing.attempt.item}
                  typed={outgoing.attempt.userAnswer}
                  result={outgoing.result}
                  isDark={isDark}
                />
              </animated.div>
            )}

            <animated.div
              data-element="problem-container"
              data-item-id={attempt.itemId}
              data-correct-answer={expected}
              data-start-value={startValue}
              style={{ opacity: track.activeOpacity }}
              className={column}
            >
              {face}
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

      {/* Read aloud: the card that answers the kid, and the timer's card */}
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
        {liveWords}
      </div>

      {/* No keypad on screen: a Submit button says how to send it (as Read the abacus) */}
      {showInputArea && !isPaused && typingBox && !showOnScreenKeypad && (
        <div
          data-section="input-area"
          className={css({
            display: 'flex',
            justifyContent: 'center',
            flexShrink: 0,
            marginBottom: '0.75rem',
            minHeight: '48px',
          })}
        >
          <button
            type="button"
            data-action="submit"
            onClick={handleSubmit}
            disabled={!typing || attempt.userAnswer.length === 0}
            className={css({
              padding: '0.75rem 2rem',
              fontSize: '1.125rem',
              fontWeight: 'bold',
              borderRadius: '8px',
              border: 'none',
              cursor: 'pointer',
              backgroundColor: 'blue.500',
              color: 'white',
              _hover: { backgroundColor: 'blue.600' },
              _disabled: {
                cursor: 'not-allowed',
                backgroundColor: isDark ? 'gray.700' : 'gray.300',
                color: isDark ? 'gray.400' : 'gray.500',
              },
            })}
          >
            Submit
          </button>
        </div>
      )}

      {keypadShown && (
        <div data-section="input-area" className={css({ flexShrink: 0 })}>
          <NumericKeypad
            onDigit={handleDigit}
            onBackspace={handleBackspace}
            onSubmit={handleSubmit}
            disabled={!typing}
            currentValue={attempt.userAnswer}
            showSubmitButton
          />
        </div>
      )}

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
