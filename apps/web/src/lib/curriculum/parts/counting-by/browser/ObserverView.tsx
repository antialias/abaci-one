'use client'

/**
 * Counting by's observer view (counting by CB7): the stretch as the kid
 * sees it now (the set gate, the prompt, the answer box, the timed card),
 * the value typed, and the verdict. The broadcast is the shared
 * `BroadcastState`: the stretch's start and terms as `currentProblem.terms`
 * (`itemFacts`' operands), the expected value as its `answer`; the live
 * phase rides in `presentationState`, which an older watcher ignores.
 */

import type { ObserverViewProps } from '@/components/practice/session/sessionKind'
import type { BroadcastState } from '@/components/practice/session/types'
import { css } from '../../../../../../styled-system/css'
import { diagnose } from '../chain'
import type { ChainRun, CountingItem, Cue } from '../content'
import type { CountingLiveState, StretchStage } from './types'
import {
  cueWords,
  ON_TRACK,
  setGateWords,
  slipWords,
  WHAT_DOES_IT_SHOW,
  WHERE_ARE_YOU,
  youreOnWords,
} from './words'

const STAGES = new Set<StretchStage>(['gate', 'prompt', 'entry', 'timed', 'timed-on', 'timed-off'])

/** The live state a broadcast carries, checked; null when it holds none */
export function countingLiveOf(value: unknown): CountingLiveState | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  const cue = v.cue as Partial<Cue> | null | undefined
  const cueOk =
    !!cue &&
    ((cue.cue === 'pass' && typeof (cue as { target?: unknown }).target === 'number') ||
      (cue.cue === 'count' && typeof (cue as { n?: unknown }).n === 'number'))
  if (!cueOk || typeof v.startValue !== 'number') return null
  const last = v.lastTimed as { value?: unknown; on?: unknown } | undefined
  return {
    cue: cue as Cue,
    startValue: v.startValue,
    timed: typeof v.timed === 'number' ? v.timed : 0,
    ...(last && typeof last.value === 'number' && typeof last.on === 'boolean'
      ? { lastTimed: { value: last.value, on: last.on } }
      : {}),
    ...(STAGES.has(v.stage as StretchStage) ? { stage: v.stage as StretchStage } : {}),
  }
}

/**
 * The stretch a broadcast names, rebuilt from its terms and cue: the run
 * from the stretch's start (a same-step chain is the same from any start;
 * the running sum's numbers are told by the cue's count), and the item
 */
export function observedStretchOf(
  state: Pick<BroadcastState, 'currentProblem' | 'presentationState'>
): { run: ChainRun; item: CountingItem; live: CountingLiveState } | null {
  const live = countingLiveOf(state.presentationState)
  const terms = state.currentProblem.terms.slice(1)
  if (!live || terms.length === 0 || terms.some((t) => !Number.isInteger(t) || t === 0)) return null
  const direction = terms[0] < 0 ? 'down' : 'up'
  const sign = direction === 'down' ? -1 : 1
  if (live.cue.cue === 'count') {
    const count = live.cue.n
    const from = count - terms.length
    if (from < 0) return null
    return {
      run: {
        chain: { shape: 'running' },
        direction,
        start: live.startValue - (sign * from * (from + 1)) / 2,
      },
      item: { itemId: '', run: 0, from, count, cue: live.cue },
      live,
    }
  }
  return {
    run: { chain: { shape: 'same', step: Math.abs(terms[0]) }, direction, start: live.startValue },
    item: { itemId: '', run: 0, from: 0, count: terms.length, cue: live.cue },
    live,
  }
}

const line = (isDark: boolean, size: string, bold: boolean) =>
  css({
    fontSize: size,
    fontWeight: bold ? 'bold' : 'normal',
    textAlign: 'center',
    color: bold ? (isDark ? 'gray.100' : 'gray.900') : isDark ? 'gray.400' : 'gray.600',
  })

export function CountingObserverView({ state, isDark, aside, itemRef, note }: ObserverViewProps) {
  const stretch = observedStretchOf(state)
  const verdict = state.isCorrect === null ? undefined : state.isCorrect ? 'correct' : 'incorrect'
  const judged = state.phase === 'feedback' && verdict !== undefined
  const stage = stretch?.live.stage ?? 'prompt'
  const typed = state.studentAnswer
  const showBox = judged || stage === 'entry' || stage === 'timed'
  const slip =
    judged && verdict === 'incorrect' && stretch && typed !== ''
      ? slipWords(
          stretch.run,
          stretch.item,
          Number(typed),
          diagnose(stretch.run, stretch.item, Number(typed))
        )
      : null
  return (
    <div
      data-component="counting-observer-view"
      data-phase={state.phase}
      data-stage={stage}
      className={css({
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: { base: '8px', md: '16px' },
        width: '100%',
      })}
    >
      <div
        data-element="problem-with-dock"
        className={css({
          display: 'flex',
          flexDirection: { base: 'column', sm: 'row' },
          alignItems: 'center',
          justifyContent: 'center',
          gap: { base: '12px', sm: '24px' },
          width: '100%',
        })}
      >
        <div
          ref={itemRef}
          data-element="counting-watch"
          className={css({
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '0.5rem',
            flexShrink: 0,
            padding: '12px',
            maxWidth: '24rem',
          })}
        >
          {stretch && stage === 'gate' && !judged && (
            <div className={line(isDark, '1.5rem', true)}>
              {setGateWords(stretch.live.startValue)}
            </div>
          )}
          {stretch && stage !== 'gate' && (
            <>
              <div data-element="counting-on" className={line(isDark, '1rem', false)}>
                {youreOnWords(stretch.live.startValue)}
              </div>
              <div data-element="counting-cue" className={line(isDark, '1.25rem', true)}>
                {cueWords(stretch.run, stretch.item)}
              </div>
            </>
          )}
          {stretch && !judged && stage === 'entry' && (
            <div className={line(isDark, '1rem', false)}>{WHAT_DOES_IT_SHOW}</div>
          )}
          {stretch && !judged && stage === 'timed' && (
            <div className={line(isDark, '1rem', false)}>{WHERE_ARE_YOU}</div>
          )}
          {showBox && (
            <div
              data-element="counting-watch-answer"
              data-verdict={judged ? verdict : 'none'}
              className={css({
                minWidth: '5ch',
                padding: '0.125rem 0.75rem',
                borderRadius: '10px',
                border: '3px solid',
                borderColor: !judged ? 'blue.400' : verdict === 'correct' ? 'green.500' : 'red.500',
                fontFamily: 'monospace',
                fontSize: '1.75rem',
                fontWeight: 'bold',
                textAlign: 'center',
                color: isDark ? 'gray.100' : 'gray.900',
              })}
            >
              {typed || ' '}
            </div>
          )}
          {stretch && stretch.live.timed > 0 && (
            <div
              data-element="counting-watch-timed"
              data-off={stretch.live.lastTimed?.on === false}
              className={css({
                fontSize: '0.875rem',
                color:
                  stretch.live.lastTimed?.on === false
                    ? isDark
                      ? 'red.300'
                      : 'red.700'
                    : isDark
                      ? 'gray.400'
                      : 'gray.600',
              })}
            >
              ⏱ {stretch.live.lastTimed?.value ?? ''}
            </div>
          )}
        </div>
        {aside}
      </div>

      {judged && verdict === 'correct' && (
        <div
          data-element="practice-feedback"
          className={css({
            padding: '0.75rem 1.5rem',
            borderRadius: '8px',
            fontSize: '1.25rem',
            fontWeight: 'bold',
            backgroundColor: isDark ? 'green.900' : 'green.100',
            color: isDark ? 'green.200' : 'green.700',
          })}
        >
          {ON_TRACK}
        </div>
      )}
      {slip && (
        <div
          data-element="practice-feedback"
          className={css({
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '0.25rem',
            padding: '0.75rem 1.5rem',
            borderRadius: '8px',
            textAlign: 'center',
            backgroundColor: isDark ? 'red.900' : 'red.100',
            color: isDark ? 'red.200' : 'red.700',
          })}
        >
          <strong>{slip.title}</strong>
          <span>{slip.line}</span>
          <strong className={css({ color: isDark ? 'gray.100' : 'gray.900' })}>{slip.way}</strong>
        </div>
      )}

      {note}
    </div>
  )
}
