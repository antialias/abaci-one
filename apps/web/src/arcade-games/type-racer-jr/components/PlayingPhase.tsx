'use client'

import { useCallback, useEffect, useRef } from 'react'
import { css } from '../../../../styled-system/css'
import { useTypeRacerJr } from '../Provider'
import { useKeyboardInput } from '../hooks/useKeyboardInput'
import { useTypingTTS } from '../hooks/useTypingTTS'
import { LetterDisplay } from './LetterDisplay'
import { WordProgress } from './WordProgress'
import { TimerBar } from './TimerBar'
import { CelebrationBurst } from './CelebrationBurst'
import { OnScreenKeyboard } from './OnScreenKeyboard'
import { AbacusScoreCounter } from './AbacusScoreCounter'
import { StreakEffect } from './StreakEffect'

export function PlayingPhase() {
  const { state, localState, currentWord, typeLetter, endGame, dismissCelebration } =
    useTypeRacerJr()

  const tts = useTypingTTS()

  // Track previous values for transition detection
  const prevGamePhaseRef = useRef(state.gamePhase)
  const prevWordRef = useRef<string | null>(null)
  const prevCelebrationRef = useRef(false)
  const prevDifficultyRef = useRef(state.currentDifficulty)

  // TTS: speak on game start
  useEffect(() => {
    if (state.gamePhase === 'playing' && prevGamePhaseRef.current !== 'playing') {
      tts.speakGameStart()
    }
    prevGamePhaseRef.current = state.gamePhase
  }, [state.gamePhase, tts])

  // TTS: announce the word when it appears (say it, then spell for first few)
  // Only update prevWordRef when we actually speak — otherwise celebration
  // blocking causes us to "see" the word without speaking it, and then
  // when celebration clears the word is already marked as spoken.
  useEffect(() => {
    const wordText = currentWord?.word ?? null
    if (wordText && wordText !== prevWordRef.current && !localState.showCelebration) {
      tts.announceWord(wordText)
      prevWordRef.current = wordText
    }
  }, [currentWord?.word, localState.showCelebration, tts])

  // TTS: encourage on word completion
  useEffect(() => {
    if (localState.showCelebration && !prevCelebrationRef.current) {
      tts.speakWordComplete()
    }
    prevCelebrationRef.current = localState.showCelebration
  }, [localState.showCelebration, tts])

  // TTS: speak on difficulty advance
  useEffect(() => {
    if (state.currentDifficulty !== prevDifficultyRef.current) {
      tts.speakDifficultyAdvance()
    }
    prevDifficultyRef.current = state.currentDifficulty
  }, [state.currentDifficulty, tts])

  // Physical keyboard input
  const { hasPhysicalKeyboard } = useKeyboardInput({
    enabled: state.gamePhase === 'playing' && !localState.showCelebration,
    onKeyPress: typeLetter,
  })

  const handleTimerUp = useCallback(() => {
    endGame('timer-expired')
  }, [endGame])

  const handleTimerWarning = useCallback(() => {
    tts.speakTimerWarning()
  }, [tts])

  if (!currentWord && !localState.showCelebration) {
    return null
  }

  const wordNumber = state.completedWords.length + 1
  const totalWords = state.wordQueue.length
  // On-screen keyboard: on touch devices, or when the player forces it on
  const showKeyboard =
    (state.showVirtualKeyboard || !hasPhysicalKeyboard) &&
    !localState.showCelebration &&
    !!currentWord

  return (
    <div
      data-component="PlayingPhase"
      data-keyboard={showKeyboard ? 'beside' : undefined}
      className={css({
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: '4',
        p: '4',
        flex: 1,
        position: 'relative',
        // A phone held sideways (Gitea #54): the word on the left, the
        // keyboard beside it, so both are on screen; with no keyboard drawn,
        // the one centred column
        '@media (orientation: landscape) and (max-height: 500px)': {
          '& [data-element="word-emoji"]': { fontSize: '48px' },
          '&[data-keyboard="beside"]': {
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 2fr) minmax(0, 3fr)',
            alignContent: 'center',
            justifyItems: 'center',
            gap: '2',
            p: '2',
            '& > [data-component="OnScreenKeyboard"]': { gridColumn: '2', gridRow: '1 / span 5' },
            // The word's letters shrink to fit their column rather than wrap
            '& > [data-component="StreakEffect"]': { justifySelf: 'stretch' },
            '& [data-element="word-letters"]': { flexWrap: 'nowrap' },
            '& [data-component="LetterDisplay"]': { flexShrink: 1, minWidth: 0, fontSize: '28px' },
          },
        },
      })}
    >
      {/* Timer bar for beat-the-clock */}
      {state.gameMode === 'beat-the-clock' && state.timeLimit && state.gameStartTime && (
        <TimerBar
          totalSeconds={state.timeLimit}
          startTime={state.gameStartTime}
          onTimeUp={handleTimerUp}
          onWarning={handleTimerWarning}
        />
      )}

      {/* Score overlay */}
      <div
        className={css({
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          width: '100%',
          maxWidth: '400px',
          fontSize: 'sm',
          color: 'gray.600',
        })}
      >
        <span>
          Word {wordNumber}/{totalWords}
        </span>
        <AbacusScoreCounter
          totalStars={state.totalStars}
          celebrate={state.consecutiveCleanWords >= 3}
        />
        <div className={css({ display: 'flex', alignItems: 'center', gap: '2' })}>
          {state.bestStreak > 1 && <span>🔥 {state.bestStreak}</span>}
          <button
            data-action="toggle-mute"
            onClick={tts.toggleMute}
            className={css({
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              fontSize: 'lg',
              lineHeight: 1,
              p: '1',
              borderRadius: 'md',
              opacity: tts.isMuted ? 0.5 : 1,
              _hover: { bg: 'gray.100' },
            })}
            aria-label={tts.isMuted ? 'Unmute' : 'Mute'}
          >
            {tts.isMuted ? '🔇' : '🔊'}
          </button>
        </div>
      </div>

      {/* Streak-wrapped play area */}
      <StreakEffect streak={state.consecutiveCleanWords}>
        {/* Emoji */}
        {currentWord && (
          <div
            data-element="word-emoji"
            className={css({
              display: 'flex',
              justifyContent: 'center',
              fontSize: '80px',
              lineHeight: 1,
              animation: 'bob 2s ease-in-out infinite',
              userSelect: 'none',
            })}
          >
            {currentWord.emoji}
          </div>
        )}

        {/* Letter display */}
        {currentWord && (
          <div
            data-element="word-letters"
            className={css({
              display: 'flex',
              gap: '2',
              flexWrap: 'wrap',
              justifyContent: 'center',
              mb: '2',
              mt: '4',
            })}
          >
            {currentWord.word.split('').map((letter, i) => {
              let letterState: 'upcoming' | 'current' | 'correct' | 'wrong'
              if (i < localState.currentLetterIndex) {
                letterState = 'correct'
              } else if (i === localState.currentLetterIndex) {
                // Check if last typed letter at this position was wrong
                const lastTyped = localState.typedLetters[localState.typedLetters.length - 1]
                letterState =
                  lastTyped && !lastTyped.correct && i === localState.currentLetterIndex
                    ? 'wrong'
                    : 'current'
              } else {
                letterState = 'upcoming'
              }
              return <LetterDisplay key={i} letter={letter} state={letterState} />
            })}
          </div>
        )}
      </StreakEffect>

      {/* Word progress */}
      {currentWord && (
        <WordProgress
          totalLetters={currentWord.word.length}
          completedLetters={localState.currentLetterIndex}
        />
      )}

      {/* Difficulty badge */}
      <div
        className={css({
          fontSize: 'xs',
          color: 'gray.500',
          bg: 'gray.100',
          px: '3',
          py: '1',
          borderRadius: 'full',
        })}
      >
        {state.currentDifficulty === 'level1'
          ? 'Easy'
          : state.currentDifficulty === 'level2'
            ? 'Medium'
            : 'Hard'}
      </div>

      {/* On-screen keyboard — shown on touch devices, or when user forces it on */}
      {showKeyboard && currentWord && (
        <OnScreenKeyboard
          onKeyPress={typeLetter}
          highlightedLetter={currentWord.word[localState.currentLetterIndex]}
          layout={state.keyboardLayout}
        />
      )}

      {/* Celebration overlay */}
      {localState.showCelebration && (
        <CelebrationBurst stars={localState.celebrationStars} onDone={dismissCelebration} />
      )}
    </div>
  )
}
