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
 * item, the note slot, the keypad.
 *
 * The held stretch (D3) needs no change to the shell: the shell moves on to
 * the next item after its usual pause, and this view opens that item on
 * its `fix` stage, drawn from the try it sent, in place (no slide), until the
 * tick. A reload, which has no such try in hand, opens the next stretch on
 * its trail with the start's picture.
 */

import { animated, useSpring } from '@react-spring/web'
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef } from 'react'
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
import { expectedOf, placeOnChain } from '../chain'
import {
  COUNTING_KIND,
  COUNTING_PRESENTATION,
  type CountingContent,
  type CountingItem,
  countingContentOf,
  runOf,
} from '../content'
import { columnsOf, pipsOf, previousItemOf, trailOf } from './stretch'
import { Trail, type TrailState } from './Trail'
import type { CountingAttempt, CountingOutgoing, CountingTryItem, StretchStage } from './types'
import { grownLineWords, heldLineWords, SUBMIT } from './words'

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

/** A try this screen sent: the server's verdict once settled, and the number typed */
export interface SentTry {
  isCorrect: boolean
  answer: number
}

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
 * What a typed number does on a stretch's trail (A39 D2): the stretch's
 * try when it is the end's value (`right`) or off the trail (`wrong`); a
 * check-in on the way when it lies on the trail before its end, at chain
 * index `index` (`from` … `count − 1`).
 */
export function placeTyped(
  run: Parameters<typeof placeOnChain>[0],
  item: CountingItem,
  value: number
): { kind: 'right' } | { kind: 'on-the-way'; index: number } | { kind: 'wrong' } {
  if (value === expectedOf(run, item)) return { kind: 'right' }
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

/** The round ✓ that sends the box's number, with no keypad on screen */
function SubmitTick({ onClick, disabled }: { onClick: () => void; disabled: boolean }) {
  return (
    <button
      type="button"
      data-action="submit"
      aria-label={SUBMIT}
      onClick={onClick}
      disabled={disabled}
      className={css({
        width: '54px',
        height: '54px',
        borderRadius: '50%',
        border: 'none',
        display: 'grid',
        placeItems: 'center',
        cursor: 'pointer',
        backgroundColor: 'blue.600',
        color: 'white',
        _hover: { backgroundColor: 'blue.700' },
        _disabled: { cursor: 'not-allowed', opacity: 0.4 },
      })}
    >
      <svg viewBox="0 0 54 54" width="54" height="54" aria-hidden="true">
        <path
          d="M 16 28 l 8 8 l 15 -17"
          fill="none"
          stroke="currentColor"
          strokeWidth={5}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  )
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

  // The tries this screen sent, by part and item: the server's verdict once
  // settled (the picture reads them until the plan holds the try), and the
  // number typed; and the last one sent (only the stretch right after it
  // can be held on it)
  const sent = useRef(new Map<string, SentTry>())
  const lastSent = useRef<string | null>(null)

  /** The wrong try the stretch before this one was held on, sent from this screen just now */
  const heldBefore = (at: CountingTryItem): number | undefined => {
    if (!content) return undefined
    const previous = previousItemOf(content, at.item)
    if (!previous) return undefined
    const key = `${at.partIndex}:${previous.itemId}`
    const s = sent.current.get(key)
    return lastSent.current === key && s && !s.isCorrect ? s.answer : undefined
  }

  // Where the stretch opens, decided once, on the attempt (the watcher reads it there)
  const derivedHeld = attempt && attempt.stage === undefined ? heldBefore(attempt) : undefined
  const stage: StretchStage = attempt?.stage ?? (derivedHeld !== undefined ? 'fix' : 'trail')
  const heldTyped = attempt?.stage === undefined ? derivedHeld : attempt.heldTyped
  const picture =
    attempt?.picture ??
    (attempt ? needsGate(plan, attempt.partIndex, attempt.item, sent.current) : false)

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
              ...(heldTyped !== undefined ? { heldTyped } : {}),
            },
          }
        : prev
    )
  }, [inputting, stage, picture, heldTyped, expected, setPhase])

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

  // The tick after a wrong stretch: this stretch's trail, and its clock starts now
  const onTick = useCallback(() => {
    if (!inputting || !fixing) return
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
      setTyped((a) => (a.length >= MAX_DIGITS ? a : a === '0' ? digit : a + digit))
    },
    [typing, setTyped]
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
      const sentAt: CountingAttempt = { ...at, expected }
      lastSent.current = key
      void channel.submit(sentAt, {
        answer,
        // Self-paced (`autoPause` false): the cap is the server's ceiling,
        // not the arithmetic idle threshold
        capMs: MAX_RESPONSE_TIME_CAP_MS,
        onVerdict: (isCorrect) => {
          sent.current.set(key, { isCorrect, answer })
        },
        onSettled: (isCorrect) => {
          if (isCorrect !== null) sent.current.set(key, { isCorrect, answer })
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
    [channel, expected]
  )

  // A typed number (D2): the try, or a check-in on the way kept for it
  const handleSubmit = useCallback(() => {
    if (!inputting || !run) return
    if (fixing) {
      onTick()
      return
    }
    if (!typing || inputting.userAnswer.length === 0) return
    const value = Number(inputting.userAnswer)
    const placed = placeTyped(run, inputting.item, value)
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
  }, [inputting, run, fixing, typing, onTick, submitTry, update])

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

  const hasPhysicalKeyboard = useHasPhysicalKeyboard()
  // Once the keypad was shown it stays (as the other kinds')
  const keypadWasShownRef = useRef(false)
  if (hasPhysicalKeyboard === false) keypadWasShownRef.current = true
  const showOnScreenKeypad = hasPhysicalKeyboard === false || keypadWasShownRef.current

  // A physical keyboard: digits, Backspace, Enter on the trail; Enter for the
  // tick. Listened for until the device is known to have none (K7's rule)
  useEffect(() => {
    if (hasPhysicalKeyboard === false || !(typing || fixing)) return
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
  }, [hasPhysicalKeyboard, typing, fixing, handleBackspace, handleSubmit, handleDigit])

  // The stage's control takes the focus as it opens, so a keyboard user is
  // never left on the page body: the tick, or the answer box when the keys
  // are a physical keyboard's
  const tick = useRef<HTMLButtonElement>(null)
  const answerBox = useRef<SVGGElement>(null)
  const tryId = attempt?.tryId
  const focusStage = phase.phase === 'inputting' ? stage : null
  useEffect(() => {
    if (!focusStage || !listening) return
    const target =
      focusStage === 'fix' ? tick.current : hasPhysicalKeyboard === false ? null : answerBox.current
    target?.focus({ preventScroll: true })
  }, [focusStage, tryId, listening, hasPhysicalKeyboard])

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
    if (width === 0 || outgoingAttempt?.result === 'incorrect') {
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
  const drawn = drawnOf(content, attempt.item)
  if (!drawn) return null

  const settled = phase.phase === 'showingFeedback' ? phase.result : undefined
  const outgoing = outgoingAttempt
  const outgoingDrawn = outgoing ? drawnOf(content, outgoing.attempt.item) : null

  // The stretch held on (D3): this one after a wrong try (feedback), or the
  // one before it while this one waits on the tick
  const previous = stage === 'fix' ? previousItemOf(content, attempt.item) : undefined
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
        isDark={isDark}
        onTick={onTick}
        tickDisabled={!fixing}
        tickRef={tick}
      />
    )
  } else {
    const t: TrailState =
      settled === 'correct'
        ? { state: 'right' }
        : settled === 'incorrect'
          ? { state: 'held', typed: Number(attempt.userAnswer) }
          : { state: 'typing', typed: attempt.userAnswer, here: offsetOf(attempt) }
    grown =
      settled === 'incorrect' ? heldLineWords(run, attempt.item) : grownLineWords(run, attempt.item)
    trailEl = (
      <Trail
        ref={answerBox}
        {...drawn}
        trail={t}
        picture={settled === 'incorrect' ? 'held' : !settled && picture ? 'start' : null}
        isDark={isDark}
      />
    )
  }

  const keypadShown = showInputArea && !isPaused && showOnScreenKeypad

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
          gap: '0.5rem',
          flex: '1 1 100%',
          minHeight: 0,
          minWidth: 0,
          padding: { base: '0.625rem 0.5rem', md: '1rem 1.5rem' },
          // Room under the trail for the floating abacus button, so a card
          // that scrolls brings the held picture clear of it (D13)
          paddingBottom: { base: '80px', md: '96px' },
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
            // Centred while it fits; from the top once it does not
            marginY: 'auto',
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
                  trail={outgoingTrailOf(outgoing.result, outgoing.attempt)}
                  picture={outgoing.result === 'incorrect' ? 'held' : null}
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

      {/* No keypad on screen: a round ✓ sends the box's number (the tick does in `fix`) */}
      {showInputArea && !isPaused && !showOnScreenKeypad && (
        <div
          data-section="input-area"
          className={css({
            display: 'flex',
            justifyContent: 'center',
            flexShrink: 0,
            marginBottom: '0.75rem',
            minHeight: '54px',
          })}
        >
          {stage === 'trail' && !settled && (
            <SubmitTick
              onClick={handleSubmit}
              disabled={!typing || attempt.userAnswer.length === 0}
            />
          )}
        </div>
      )}

      {keypadShown && (
        <div data-section="input-area" className={css({ flexShrink: 0 })}>
          <NumericKeypad
            onDigit={handleDigit}
            onBackspace={handleBackspace}
            onSubmit={handleSubmit}
            disabled={!(typing || fixing)}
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

/** The marker's offset on the trail: where the last check-in on the way put the kid */
function offsetOf(at: CountingAttempt): number | undefined {
  return at.here === undefined ? undefined : at.here - at.item.from
}

function outgoingTrailOf(result: TryResult, at: CountingAttempt): TrailState {
  return result === 'correct' ? { state: 'right' } : { state: 'held', typed: Number(at.userAnswer) }
}
