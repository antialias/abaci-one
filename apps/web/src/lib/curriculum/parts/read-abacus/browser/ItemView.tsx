'use client'

/**
 * Read the abacus's item view (practice-kinds §5.2): the number on the
 * abacus, drawn read-only, the digits the kid types under it on the shared
 * keypad, and the feedback. At the levels that hide (5 to 9) the abacus is
 * always there and only its beads flash (A38.1): they wait for the slide to
 * the item to end, hide after their time, and an Again button beside the
 * answer shows them once more (A38); the count goes out with the answer. The
 * screen checks at once for display; the verdict stored is the server's (the
 * shell's submit).
 *
 * The frame is arithmetic's: the problem card, the slide to the next item,
 * the retry badge, the feedback line, the note slot, the keypad.
 */

import { animated, useSpring } from '@react-spring/web'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { calculateAutoPauseInfo } from '@/components/practice/autoPauseCalculator'
import { DebugOverlay } from '@/components/practice/DebugOverlay'
import { NumericKeypad } from '@/components/practice/input/NumericKeypad'
import { useHasPhysicalKeyboard } from '@/components/practice/input/useDeviceDetection'
import { PracticeFeedback, SlideOffFeedback } from '@/components/practice/session/PracticeFeedback'
import type { ItemViewProps } from '@/components/practice/session/sessionKind'
import { getActivePhase, type TryResult } from '@/components/practice/session/useTryLifecycle'
import { useTheme } from '@/contexts/ThemeContext'
import type { GeneratedProblem } from '@/db/schema/session-plans'
import { css } from '../../../../../../styled-system/css'
import { formatReadValue, READ_ABACUS_KIND, readAbacusContentOf } from '../content'
import { readAbacusLevel } from '../levels'
import { ReadAbacusPicture } from './Picture'
import type { ReadAttempt, ReadOutgoing, ReadTryItem } from './types'
import { usePictureClock } from './usePictureClock'

/** The widest number any level shows */
const MAX_DIGITS = 4

export type ReadAbacusItemViewProps = ItemViewProps<
  ReadTryItem,
  ReadAttempt,
  ReadOutgoing,
  never,
  number
>

/** The digits typed, as the answer box shows them */
function AnswerBox({
  text,
  verdict,
  focused,
  isDark,
}: {
  text: string
  verdict: TryResult | undefined
  focused: boolean
  isDark: boolean
}) {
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
    <div
      data-element="read-abacus-answer"
      data-verdict={verdict ?? 'none'}
      className={css({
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
      {text ? formatReadValue(Number(text)) : ' '}
    </div>
  )
}

export function ReadAbacusItemView({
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
}: ReadAbacusItemViewProps) {
  const [phase, setPhase] = state
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'
  const {
    attempt,
    outgoingAttempt,
    canAcceptInput,
    showInputArea,
    showFeedback,
    isPaused,
    isSubmitting,
    completeTransition,
  } = lifecycle

  // The part on screen: a do-over's own part, else the plan's
  const partIndex = attempt?.partIndex ?? plan.currentPartIndex
  const part = plan.parts[partIndex]
  const level = part ? readAbacusContentOf(part).level : 1
  const { hideAfterMs } = readAbacusLevel(level)

  // The auto-pause threshold from the kid's history, as the shell's timing guard caps by it
  const capMs = calculateAutoPauseInfo(historicalResults ?? []).threshold

  // The picture hides once the kid has seen it `hideAfterMs` (levels 5 to
  // 9). The slide to the item is the lifecycle's `transitioning` phase (the
  // one `outgoingAttempt` is drawn from), which `completeTransition` ends
  // when the slide comes to rest: until then the picture waits
  const tryId = attempt?.tryId
  const sliding = getActivePhase(phase).phase === 'transitioning'
  // The item sliding out, at its own part's level
  const outgoingPart = outgoingAttempt ? plan.parts[outgoingAttempt.attempt.partIndex] : undefined
  const outgoingHides =
    outgoingPart !== undefined &&
    readAbacusLevel(readAbacusContentOf(outgoingPart).level).hideAfterMs !== undefined
  const { picture, again, lookAgain } = usePictureClock(tryId, hideAfterMs, showing, sliding)

  // Digit entry, over the phase the shell's lifecycle holds
  const setAnswer = useCallback(
    (next: (current: string) => string) => {
      setPhase((prev) =>
        prev.phase === 'inputting'
          ? {
              phase: 'inputting',
              attempt: { ...prev.attempt, userAnswer: next(prev.attempt.userAnswer) },
            }
          : prev
      )
    },
    [setPhase]
  )
  const handleDigit = useCallback(
    (digit: string) => setAnswer((a) => (a.length >= MAX_DIGITS ? a : a + digit)),
    [setAnswer]
  )
  const handleBackspace = useCallback(() => setAnswer((a) => a.slice(0, -1)), [setAnswer])

  const submitAttempt = useCallback(
    async (at: ReadAttempt) => {
      if (at.userAnswer.length === 0) return
      const answer = Number(at.userAnswer)
      await channel.submit(at, {
        answer,
        capMs,
        onVerdict: () => {},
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
          // The looks again (A38), only when there were any: the server keeps the rest
          ...(again > 0 ? { payload: { kind: READ_ABACUS_KIND, again } } : {}),
        }),
      })
    },
    [channel, capMs, again]
  )

  const handleSubmit = useCallback(() => {
    if (phase.phase !== 'inputting') return
    void submitAttempt(phase.attempt)
  }, [phase, submitAttempt])

  // Debug: type a value and submit it, for automated tests (`?debug=1`)
  const debugSubmit = useCallback(
    (value: number) => {
      if (phase.phase !== 'inputting') return
      const at = { ...phase.attempt, userAnswer: String(value) }
      flushSync(() => setPhase({ phase: 'inputting', attempt: at }))
      void submitAttempt(at)
    },
    [phase, setPhase, submitAttempt]
  )

  const hasPhysicalKeyboard = useHasPhysicalKeyboard()
  // Once the keypad was shown it stays (as arithmetic's)
  const keypadWasShownRef = useRef(false)
  if (hasPhysicalKeyboard === false) keypadWasShownRef.current = true
  const showOnScreenKeypad = hasPhysicalKeyboard === false || keypadWasShownRef.current

  // A physical keyboard: digits, Backspace, Enter. Listened for until the
  // device is known to have none: a key pressed is a keyboard, so the first
  // digit typed while detection runs (this view mounts at the part's start)
  // is kept, not lost
  useEffect(() => {
    if (hasPhysicalKeyboard === false || !canAcceptInput) return
    const onKeyDown = (e: KeyboardEvent) => {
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
  }, [hasPhysicalKeyboard, canAcceptInput, handleBackspace, handleSubmit, handleDigit])

  // Auto-pause (the presentation's `autoPause`): no key for the threshold
  // pauses the session, as arithmetic's does; a key, a look again or a resume
  // starts it again
  const [idleEpoch, setIdleEpoch] = useState(0)
  handle.current = { onResumed: () => setIdleEpoch((n) => n + 1) }
  const typed = attempt?.userAnswer
  useEffect(() => {
    if (!tryId || !canAcceptInput || isPaused) return
    const { threshold, stats } = calculateAutoPauseInfo(historicalResults ?? [])
    const timer = setTimeout(() => {
      channel.pause({ pausedAt: new Date(), reason: 'auto-timeout', autoPauseStats: stats })
    }, threshold)
    return () => clearTimeout(timer)
  }, [tryId, typed, again, canAcceptInput, isPaused, idleEpoch, historicalResults, channel])

  // The slide to the next item, as arithmetic's: the shell sets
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
  const pictureHeight = 'min(38vh, 340px)'

  return (
    <div
      data-component="active-session"
      data-kind="read_abacus"
      data-status={isPaused ? 'paused' : 'active'}
      data-phase={phase.phase}
      data-level={level}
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

        {inRetry && (
          <div
            data-element="retry-indicator"
            data-round={attempt.round}
            className={css({
              padding: '0.25rem 0.75rem',
              borderRadius: '20px',
              fontSize: '0.75rem',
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
                  gap: '0.75rem',
                })}
              >
                {/* At a level that hides its beads none is seen moving: the abacus
                    leaving shows none, or its number would be read as the next */}
                <div
                  data-element="outgoing-picture"
                  data-picture={outgoingHides ? 'hidden' : 'shown'}
                  style={{ width: '100%' }}
                >
                  <ReadAbacusPicture
                    value={outgoingAttempt.attempt.item.value}
                    columns={outgoingAttempt.attempt.item.columns}
                    maxHeight={pictureHeight}
                    beads={outgoingHides ? 'hidden' : 'shown'}
                    onDark={isDark}
                  />
                </div>
                <AnswerBox
                  text={outgoingAttempt.attempt.userAnswer}
                  verdict={outgoingAttempt.result}
                  focused={false}
                  isDark={isDark}
                />
                {/* The feedback stays with the outgoing item: its settled verdict (G12) */}
                <SlideOffFeedback
                  result={outgoingAttempt.result}
                  correctAnswer={outgoingAttempt.attempt.item.value}
                  showAnswer={showAnswer}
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
              data-correct-answer={attempt.item.value}
              data-columns={attempt.item.columns}
              style={{ opacity: track.activeOpacity }}
              className={css({
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '0.75rem',
              })}
            >
              {/* The abacus is always there (A38.1): waiting or hidden, only its
                  beads are unseen, so the kid knows where the number will be */}
              <div
                data-element="read-abacus-frame"
                data-picture={picture}
                data-again={again}
                className={css({
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  maxHeight: pictureHeight,
                })}
              >
                <div>
                  <ReadAbacusPicture
                    value={attempt.item.value}
                    columns={attempt.item.columns}
                    maxHeight={pictureHeight}
                    beads={picture === 'shown' ? 'shown' : 'hidden'}
                    onDark={isDark}
                  />
                </div>
              </div>
              <div
                data-element="read-abacus-answer-row"
                className={css({ position: 'relative', display: 'flex', justifyContent: 'center' })}
              >
                <AnswerBox
                  text={attempt.userAnswer}
                  verdict={settled}
                  focused={canAcceptInput}
                  isDark={isDark}
                />
                {/* Again (C63), beside the answer: off the abacus, so the hand that
                    taps it is not over the beads when they show, and out of the
                    row's flow, so nothing moves when it comes and goes. On the
                    answer's left: the floating abacus button keeps the card's
                    bottom right corner and would lie over it on a small phone */}
                {picture === 'hidden' && canAcceptInput && (
                  <button
                    type="button"
                    data-action="read-abacus-again"
                    onClick={lookAgain}
                    className={css({
                      position: 'absolute',
                      right: '100%',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      marginRight: '0.5rem',
                      minWidth: '44px',
                      minHeight: '48px',
                      padding: '0.5rem 1rem',
                      fontSize: '1.125rem',
                      fontWeight: 'bold',
                      whiteSpace: 'nowrap',
                      borderRadius: '12px',
                      border: '2px solid',
                      borderColor: isDark ? 'blue.400' : 'blue.500',
                      backgroundColor: isDark ? 'blue.900' : 'blue.50',
                      color: isDark ? 'blue.100' : 'blue.700',
                      cursor: 'pointer',
                      _hover: { backgroundColor: isDark ? 'blue.800' : 'blue.100' },
                    })}
                  >
                    Again
                  </button>
                )}
              </div>
            </animated.div>
          </animated.div>
        </div>

        {/* The feedback, as arithmetic's: only for a wrong answer */}
        {showFeedback && settled === 'incorrect' && (
          <PracticeFeedback
            isCorrect={false}
            correctAnswer={attempt.item.value}
            showCorrectAnswer={showAnswer}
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

      {showInputArea && !isPaused && (
        <div data-section="input-area" className={css({ flexShrink: 0 })}>
          {!showOnScreenKeypad && (
            <div
              className={css({
                display: 'flex',
                justifyContent: 'center',
                marginBottom: '0.75rem',
                minHeight: '48px',
              })}
            >
              <button
                type="button"
                data-action="submit"
                onClick={handleSubmit}
                disabled={!canAcceptInput || isSubmitting || attempt.userAnswer.length === 0}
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
          {showOnScreenKeypad && (
            <NumericKeypad
              onDigit={handleDigit}
              onBackspace={handleBackspace}
              onSubmit={handleSubmit}
              disabled={isSubmitting}
              currentValue={attempt.userAnswer}
              showSubmitButton
            />
          )}
        </div>
      )}

      {debug && (
        <DebugOverlay
          correctAnswer={attempt.item.value}
          partIndex={attempt.partIndex}
          slotIndex={attempt.itemIndex}
          partType="read_abacus"
          purpose="focus"
          onSubmitCorrect={() => debugSubmit(attempt.item.value)}
          onSubmitWrong={() => debugSubmit(attempt.item.value + 1)}
        />
      )}

      {/* The shell's overlays: the pause modal, the round interlude */}
      {overlays}
    </div>
  )
}
