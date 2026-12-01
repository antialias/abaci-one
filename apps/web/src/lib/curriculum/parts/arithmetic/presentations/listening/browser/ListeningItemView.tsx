'use client'

/**
 * Listening's item view (A36): the paced presentations' frame
 * (`PacedItemView`). The card (`useListeningGate`) comes first in a part and
 * whenever the audio clock is not running; then a 700 ms lead-in and the
 * numbers, said by the presentation's own player (`useListeningSequence`)
 * while the ear and one dot per number show; never a number as text. After
 * the last word the answer listens and its clock starts. It runs only while
 * the item is showing and the tab is visible; a pause, a cover or a hidden
 * tab stops the sound at once and the item starts again from its first
 * number. The screen's `replays` and `spoke` ride on the try; the server
 * keeps the part's level and pacing.
 */

import { useEffect, useMemo, useState } from 'react'
import { useAudioManagerInstance } from '@/contexts/AudioManagerContext'
import { useTheme } from '@/contexts/ThemeContext'
import type { ArithmeticItemViewProps } from '../../../browser/ItemView'
import { PacedItemView } from '../../paced/browser/PacedItemView'
import { useDocumentVisible } from '../../paced/browser/useDocumentVisible'
import { LISTENING, listeningPartOf } from '../presentation'
import { clipIdsOfProblems, utterancesOf } from '../utterances'
import { browserPlayerDeps } from './browserDeps'
import { ListeningEar, ListeningGateCard } from './ListeningCard'
import { createListeningPlayer, type ListeningPlayer, type PlayItem } from './player'
import { useListeningGate } from './useListeningGate'
import { useListeningSequence } from './useListeningSequence'

export interface ListeningItemViewProps extends ArithmeticItemViewProps {
  /** The player (tests hand in one over a fake clock); else the browser's */
  player?: ListeningPlayer
}

export function ListeningItemView({ player: given, ...props }: ListeningItemViewProps) {
  const { plan, lifecycle, showing, redo } = props
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'
  const { attempt } = lifecycle
  const manager = useAudioManagerInstance()

  // One player a mount, its clock made by the first clip decoded or the first tap; closed on unmount
  const [player] = useState(() => given ?? createListeningPlayer(browserPlayerDeps(manager)))
  useEffect(() => () => player.dispose(), [player])
  // The page's sound is asked to be `playback` once the item is on screen (not under a
  // game break and its own sounds): ahead of the tap, which then has only the clock to start
  useEffect(() => {
    if (showing) player.claimPlayback()
  }, [showing, player])

  // The part on screen, as the view was chosen: the attempt's, a do-over's, else the plan's
  const partIndex = attempt?.partIndex ?? (redo?.isActive ? redo.partIndex : plan.currentPartIndex)
  const part = plan.parts[partIndex]
  const { level, pacing } = listeningPartOf(part ?? {})
  const partKey = `${plan.id}:${partIndex}`
  const clipIds = useMemo(
    () => clipIdsOfProblems((part?.slots ?? []).flatMap((s) => (s.problem ? [s.problem] : []))),
    [part]
  )
  const gate = useListeningGate(player, partKey, clipIds, showing)

  // What this item says
  const terms = attempt?.problem.terms
  const item: PlayItem = useMemo(() => {
    const utterances = utterancesOf(terms ?? [])
    return { clipIds: utterances.map((u) => u.clipIds), texts: utterances.map((u) => u.text) }
  }, [terms])

  // A failed run starts again after Try again, its replays carried on
  const [restarts, setRestarts] = useState(0)
  const visible = useDocumentVisible()
  const tryId = attempt?.tryId
  const sequence = useListeningSequence({
    runKey: tryId,
    restart: restarts,
    item,
    gapMs: pacing.gapMs,
    active: showing && visible && gate.ready,
    player,
  })
  const failed = sequence.step === 'failed'
  const { fail } = gate
  useEffect(() => {
    if (!failed) return
    fail()
    setRestarts((n) => n + 1)
  }, [failed, fail])

  const done = sequence.step === 'done'
  const { replays, spoke } = sequence
  const observed = useMemo(() => (spoke ? { spoke } : {}), [spoke])
  const count = item.texts.length

  return (
    <PacedItemView
      {...props}
      presentation={LISTENING}
      level={level}
      pacing={pacing}
      run={{
        shown: {
          term: sequence.step === 'speaking' ? sequence.index : null,
          done,
          replays,
        },
        endedAt: sequence.endedAt,
        observed,
      }}
      card={
        <ListeningEar
          count={count}
          said={sequence.said}
          speaking={sequence.step === 'speaking'}
          isDark={isDark}
        />
      }
      cover={
        !done && !gate.ready ? (
          <ListeningGateCard status={gate.status} onTap={gate.tap} isDark={isDark} />
        ) : undefined
      }
      answerElement="listening-answer"
      dataAttributes={{
        listening: gate.ready || done ? sequence.step : `card-${gate.status}`,
        said: sequence.said,
        spoke: spoke ?? undefined,
      }}
    />
  )
}
