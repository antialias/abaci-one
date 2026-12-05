'use client'

/**
 * Times tables' item view (multiply-divide §7.1): the line large and centred
 * in the card, `3 × 4 = ▢`, the box taking the digits typed, and at levels 6
 * and 7 the clock, a bar under the line that empties. Digits (at most two),
 * Backspace, and Enter or ✓ to submit, on the answer pad (A40) or a physical keyboard;
 * keys count only while the item is showing and listening. Time up is a try
 * with no answer (`channel.timeout`). The screen checks at once for display;
 * the verdict stored is the server's (the shell's submit).
 *
 * The frame is the other kinds': the problem card, the slide to the next
 * item, the retry badge, the feedback line, the note slot.
 */

import { animated, useSpring } from '@react-spring/web'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { calculateAutoPauseInfo } from '@/components/practice/autoPauseCalculator'
import { DebugOverlay } from '@/components/practice/DebugOverlay'
import {
  abacusColumnsOf,
  typedAbacus,
  useAnswerPad,
} from '@/components/practice/input/answerPadBinding'
import { isTypingTarget } from '@/components/practice/input/isTypingTarget'
import { PracticeFeedback, SlideOffFeedback } from '@/components/practice/session/PracticeFeedback'
import type { ItemViewProps, TryRecordParts } from '@/components/practice/session/sessionKind'
import { useItemClock } from '@/components/practice/session/useItemClock'
import { useTheme } from '@/contexts/ThemeContext'
import type { GeneratedProblem } from '@/db/schema/session-plans'
import { css } from '../../../../../../styled-system/css'
import {
  TIMES_TABLES_KIND,
  TIMES_TABLES_PRESENTATION,
  timesTablesAnswerOf,
  timesTablesContentOf,
} from '../content'
import { timesTablesLevel } from '../levels'
import { TimesTablesLine } from './Line'
import type { TimesTablesAttempt, TimesTablesOutgoing, TimesTablesTryItem } from './types'
import { FocusLightLayers } from '@/components/practice/focus-light/FocusLightLayers'

/** TT4 (= C56) */
export const TIME_UP = "Time's up."

/** The most digits an answer has (9 × 9 = 81) */
const MAX_DIGITS = 2

export type TimesTablesItemViewProps = ItemViewProps<
  TimesTablesTryItem,
  TimesTablesAttempt,
  TimesTablesOutgoing,
  never,
  number
>

/** Whether the page is visible: a hidden tab stops the clock as a pause does */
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
 * The clock's bar: full until the clock runs, then it empties over the
 * limit by an animation (the compositor's, not a tick). Each run starts it
 * again in full; it holds where it is when the clock stops.
 */
function ClockBar({
  limitMs,
  run,
  running,
  isDark,
}: {
  limitMs: number
  run: number
  running: boolean
  isDark: boolean
}) {
  const fill = useRef<HTMLDivElement>(null)
  const animation = useRef<Animation | null>(null)
  useLayoutEffect(() => {
    const el = fill.current
    if (!el || run === 0 || typeof el.animate !== 'function') return
    const a = el.animate([{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }], {
      duration: limitMs,
      easing: 'linear',
      fill: 'forwards',
    })
    animation.current = a
    return () => {
      a.cancel()
      if (animation.current === a) animation.current = null
    }
  }, [run, limitMs])
  useLayoutEffect(() => {
    if (!running) animation.current?.pause()
  }, [running])
  return (
    <div
      data-element="times-tables-clock"
      // Nothing to read: the time-up is announced when it comes
      aria-hidden="true"
      data-run={run}
      data-running={running}
      className={css({
        width: 'min(100%, 22rem)',
        height: '10px',
        borderRadius: '999px',
        overflow: 'hidden',
        backgroundColor: isDark ? 'gray.700' : 'gray.200',
      })}
    >
      <div
        ref={fill}
        className={css({
          width: '100%',
          height: '100%',
          borderRadius: '999px',
          transformOrigin: 'left center',
          backgroundColor: isDark ? 'blue.400' : 'blue.500',
        })}
      />
    </div>
  )
}

export function TimesTablesItemView({
  plan,
  historicalResults,
  state,
  lifecycle,
  channel,
  feedback,
  redo,
  slidePending,
  handle,
  hidden,
  showing,
  banner,
  overlays,
  note,
  debug,
}: TimesTablesItemViewProps) {
  const [phase, setPhase] = state
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'
  const {
    attempt,
    outgoingAttempt,
    canAcceptInput,
    showFeedback,
    isPaused,
    isSubmitting,
    completeTransition,
  } = lifecycle

  // The part on screen: a do-over's own part, else the plan's
  const partIndex = attempt?.partIndex ?? plan.currentPartIndex
  const part = plan.parts[partIndex]
  const level = part ? timesTablesContentOf(part).level : 1
  const { limitMs } = timesTablesLevel(level)

  // The shell's timing guard caps by the kid's auto-pause threshold
  const capMs = calculateAutoPauseInfo(historicalResults ?? []).threshold

  // Showing and listening: the only time keys count and the clock runs
  const visible = useDocumentVisible()
  const listening =
    showing && visible && canAcceptInput && !isSubmitting && phase.phase === 'inputting'
  const listeningRef = useRef(listening)
  listeningRef.current = listening

  // One answer a try: the submit, or time up, whichever comes first
  const answeredTry = useRef<string | null>(null)

  const recordOf = useCallback(
    (
      at: TimesTablesAttempt,
      studentAnswer: number,
      isCorrect: boolean,
      { timing, hiddenTimeExcludedMs }: TryRecordParts,
      replays: number
    ) => ({
      tryId: at.tryId,
      partIndex: at.partIndex,
      slotId: at.itemId,
      slotIndex: at.itemIndex,
      // The round tells the server a resubmit from the next try of the same item
      epochNumber: at.round,
      // No arithmetic problem: the server builds this try's snapshot (`snapshotOf`)
      problem: undefined as unknown as GeneratedProblem,
      studentAnswer,
      // The screen's own check, for display; never sent (K4, A15)
      isCorrect,
      ...timing,
      hiddenTimeExcludedMs,
      skillsExercised: [],
      usedOnScreenAbacus: false,
      incorrectAttempts: 0,
      hadHelp: false,
      // What the screen saw; the server keeps the line, level and clock of the part
      payload: { kind: TIMES_TABLES_KIND, presentation: TIMES_TABLES_PRESENTATION, replays },
    }),
    []
  )

  // Time up (levels 6 and 7): a try with no answer
  const replaysRef = useRef(0)
  const onTimeUp = useCallback(
    (tryId: string) => {
      if (answeredTry.current === tryId) return
      if (phase.phase !== 'inputting' || phase.attempt.tryId !== tryId) return
      answeredTry.current = tryId
      const at: TimesTablesAttempt = { ...phase.attempt, userAnswer: '', timedOut: true }
      flushSync(() => setPhase({ phase: 'inputting', attempt: at }))
      const replays = replaysRef.current
      void channel.timeout(at, {
        capMs,
        resultOf: (parts) => recordOf(at, 0, false, parts, replays),
      })
    },
    [phase, setPhase, channel, capMs, recordOf]
  )

  const tryId = attempt?.tryId
  const clock = useItemClock({ runKey: tryId, limitMs, running: listening, onTimeUp })
  replaysRef.current = clock.replays

  // The phase as last set: keys pressed faster than a render read it, not a stale closure
  const phaseRef = useRef(phase)
  phaseRef.current = phase

  /** The box's digits, as typed so far (only while this try is unanswered) */
  const retype = useCallback(
    (next: (typed: string) => string) => {
      const now = phaseRef.current
      if (!listeningRef.current || now.phase !== 'inputting') return
      if (answeredTry.current === now.attempt.tryId) return
      const typed = next(now.attempt.userAnswer)
      if (typed === now.attempt.userAnswer) return
      const updated = {
        phase: 'inputting' as const,
        attempt: { ...now.attempt, userAnswer: typed },
      }
      phaseRef.current = updated
      flushSync(() => setPhase(updated))
    },
    [setPhase]
  )

  // A digit joins the box (at most two); Backspace takes the last one off
  const typeDigit = useCallback(
    (digit: string) => {
      if (!/^[0-9]$/.test(digit)) return
      retype((typed) => (typed.length >= MAX_DIGITS ? typed : typed + digit))
    },
    [retype]
  )
  const backspace = useCallback(() => retype((typed) => typed.slice(0, -1)), [retype])

  // Enter or ✓: the digits typed are the answer, once a try; an empty box sends nothing
  const submitWith = useCallback(
    (typed: string) => {
      const now = phaseRef.current
      if (!/^[0-9]{1,2}$/.test(typed) || !listeningRef.current) return
      if (now.phase !== 'inputting') return
      const at: TimesTablesAttempt = { ...now.attempt, userAnswer: typed }
      if (answeredTry.current === at.tryId) return
      answeredTry.current = at.tryId
      flushSync(() => setPhase({ phase: 'inputting', attempt: at }))
      const answer = Number(typed)
      const replays = replaysRef.current
      void channel.submit(at, {
        answer,
        capMs,
        onVerdict: () => {},
        resultOf: ({ isCorrect, ...parts }) => recordOf(at, answer, isCorrect, parts, replays),
      })
    },
    [setPhase, channel, capMs, recordOf]
  )

  const submit = useCallback(() => {
    const now = phaseRef.current
    if (now.phase === 'inputting') submitWith(now.attempt.userAnswer)
  }, [submitWith])

  // The answer pad (A40), and its abacus face (A44): the beads are the box's digits
  const setTyped = useCallback((typed: string) => retype(() => typed), [retype])
  useAnswerPad(
    hidden
      ? null
      : {
          keys: 'full',
          enabled: listening,
          onDigit: typeDigit,
          onBackspace: backspace,
          onSubmit: submit,
          ...(attempt
            ? {
                abacus: typedAbacus(
                  attempt.userAnswer,
                  setTyped,
                  abacusColumnsOf(timesTablesAnswerOf(attempt.item))
                ),
              }
            : {}),
        }
  )

  // A physical keyboard: digits, Backspace and Enter, whenever the item listens
  useEffect(() => {
    if (!listening) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return
      // A digit typed into a field (a teacher's note, the debug panel) is not an answer
      if (isTypingTarget(e.target)) return
      if (/^[0-9]$/.test(e.key)) typeDigit(e.key)
      else if (e.key === 'Backspace') backspace()
      else if (e.key === 'Enter') submit()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [listening, typeDigit, backspace, submit])

  // No auto-pause (`autoPause` false): levels 6 and 7 run the item's own clock
  handle.current = { onResumed: () => {} }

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

  if (hidden || !part || !attempt) return null

  const settled = phase.phase === 'showingFeedback' ? phase.result : undefined
  const showAnswer = feedback?.showAnswer ?? true
  const inRetry = attempt.round > 0 && !redo?.isActive
  const answer = timesTablesAnswerOf(attempt.item)

  return (
    <div
      data-component="active-session"
      data-kind={TIMES_TABLES_KIND}
      data-status={isPaused ? 'paused' : 'active'}
      data-phase={phase.phase}
      data-level={level}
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
          // The corner badge's box, and the size container the item's type
          // is sized from (input step 3: cqw/cqh are this card's room)
          position: 'relative',
          containerType: 'size',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          // Centred in the card; content taller than the card (a short
          // screen) scrolls from its top rather than being cut off (safe).
          // The corner badge is out of the flow, so no first-child margins
          justifyContent: 'safe center',
          gap: { base: '0.75rem', md: '1rem' },
          flex: '1 1 100%',
          minHeight: 0,
          minWidth: 0,
          padding: { base: '1rem', md: '1.5rem 2rem' },
          backgroundColor: isDark ? 'gray.800' : 'white',
          borderRadius: '16px',
          boxShadow: 'md',
          overflowX: 'hidden',
          overflowY: 'auto',
        })}
      >
        {/* The shell's do-over banner */}
        {banner}

        {inRetry && (
          <div
            data-element="retry-indicator"
            data-round={attempt.round}
            className={css({
              // In the card's top-left corner (input step 3), beside the item
              position: 'absolute',
              top: '0.375rem',
              left: '0.375rem',
              padding: '0.125rem 0.5rem',
              borderRadius: '20px',
              fontSize: { base: '0.625rem', md: '0.75rem' },
              fontWeight: 'bold',
              textTransform: 'uppercase',
              backgroundColor: isDark ? 'red.900' : 'red.100',
              color: isDark ? 'red.200' : 'red.700',
              border: '1px solid',
              borderColor: isDark ? 'red.700' : 'red.300',
            })}
          >
            Retry {attempt.round}/2
          </div>
        )}

        <div
          data-element="problem-with-help"
          className={css({
            display: 'flex',
            justifyContent: 'center',
            width: '100%',
            minHeight: 0,
            flexShrink: 0,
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
            {outgoingAttempt && (
              <animated.div
                ref={outgoingRef}
                data-element="outgoing-problem"
                style={{
                  opacity: track.outgoingOpacity,
                  marginRight: '2rem',
                  position: 'relative' as const,
                }}
                className={css({
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '1rem',
                })}
              >
                <TimesTablesLine
                  fact={outgoingAttempt.attempt.item}
                  answer={outgoingAttempt.attempt.userAnswer}
                  verdict={outgoingAttempt.result}
                  isDark={isDark}
                  size="item"
                />
                {/* The feedback stays with the outgoing item: its settled verdict (G12) */}
                <SlideOffFeedback
                  result={outgoingAttempt.result}
                  correctAnswer={timesTablesAnswerOf(outgoingAttempt.attempt.item)}
                  showAnswer={showAnswer}
                  missText={outgoingAttempt.attempt.timedOut ? TIME_UP : undefined}
                  className={css({
                    position: 'absolute',
                    top: '100%',
                    left: '50%',
                    transform: 'translateX(-50%)',
                    marginTop: '0.5rem',
                    whiteSpace: 'nowrap',
                  })}
                />
              </animated.div>
            )}

            <animated.div
              data-element="problem-container"
              data-item-id={attempt.itemId}
              data-correct-answer={answer}
              data-timed-out={attempt.timedOut === true}
              style={{ opacity: track.activeOpacity }}
              className={css({
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: { base: '1.75rem', md: '2rem' },
              })}
            >
              <FocusLightLayers />
              <TimesTablesLine
                fact={attempt.item}
                answer={attempt.userAnswer}
                verdict={settled}
                focused={listening}
                isDark={isDark}
                size="item"
              />
              {/* What a screen reader hears when a try settles: the verdict, or the time-up
                (in the item, so the card's last child is in its flow and the card centres it) */}
              <output
                data-element="times-tables-announce"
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
                {settled === 'correct'
                  ? 'Right.'
                  : settled === 'incorrect'
                    ? `${attempt.timedOut ? TIME_UP : 'Not quite.'}${showAnswer ? ` The answer was ${answer}.` : ''}`
                    : ''}
              </output>
              {limitMs !== undefined && (
                <ClockBar
                  limitMs={limitMs}
                  run={clock.run}
                  running={clock.running}
                  isDark={isDark}
                />
              )}
            </animated.div>
          </animated.div>
        </div>

        {/* The feedback, as the other kinds': only for a wrong answer or time up */}
        {showFeedback && settled === 'incorrect' && (
          <PracticeFeedback
            isCorrect={false}
            correctAnswer={answer}
            showCorrectAnswer={showAnswer}
            missText={attempt.timedOut ? TIME_UP : undefined}
          />
        )}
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

      {debug && (
        <DebugOverlay
          correctAnswer={answer}
          partIndex={attempt.partIndex}
          slotIndex={attempt.itemIndex}
          partType={TIMES_TABLES_KIND}
          purpose="focus"
          onSubmitCorrect={() => submitWith(String(answer))}
          onSubmitWrong={() => submitWith(String(answer + 1))}
        />
      )}

      {/* The shell's overlays: the pause modal, the round interlude */}
      {overlays}
    </div>
  )
}
