import { render } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PlayingPhase } from '../PlayingPhase'

const keyboard = { hasPhysicalKeyboard: false }
const showVirtualKeyboard = { value: false }

vi.mock('../../hooks/useKeyboardInput', () => ({
  useKeyboardInput: () => keyboard,
}))
vi.mock('../../hooks/useTypingTTS', () => ({
  useTypingTTS: () => ({
    speakGameStart: vi.fn(),
    announceWord: vi.fn(),
    speakWordComplete: vi.fn(),
    speakDifficultyUp: vi.fn(),
    speakTimerWarning: vi.fn(),
    toggleMute: vi.fn(),
    isMuted: false,
  }),
}))
vi.mock('../AbacusScoreCounter', () => ({ AbacusScoreCounter: () => null }))
vi.mock('../../Provider', () => ({
  useTypeRacerJr: () => ({
    state: {
      gamePhase: 'playing',
      gameMode: 'free-play',
      currentDifficulty: 'level3',
      completedWords: [],
      wordQueue: [{ word: 'zebra', emoji: '🦓' }],
      totalStars: 0,
      consecutiveCleanWords: 0,
      bestStreak: 0,
      showVirtualKeyboard: showVirtualKeyboard.value,
      keyboardLayout: 'qwerty',
    },
    localState: {
      currentLetterIndex: 0,
      currentWordMistakes: 0,
      typedLetters: [],
      showCelebration: false,
      celebrationStars: 0,
    },
    currentWord: { word: 'zebra', emoji: '🦓' },
    typeLetter: vi.fn(),
    endGame: vi.fn(),
    dismissCelebration: vi.fn(),
  }),
}))

// Gitea #54: a phone held sideways puts the word beside the on-screen
// keyboard; that layout is asked for only while the keyboard is drawn
describe('PlayingPhase: the keyboard-beside layout', () => {
  beforeEach(() => {
    keyboard.hasPhysicalKeyboard = false
    showVirtualKeyboard.value = false
  })

  const phase = (container: HTMLElement) =>
    container.querySelector('[data-component="PlayingPhase"]')!

  it('with the on-screen keyboard drawn, asks for it beside the word', () => {
    const { container } = render(<PlayingPhase />)
    expect(container.querySelector('[data-component="OnScreenKeyboard"]')).not.toBeNull()
    expect(phase(container)).toHaveAttribute('data-keyboard', 'beside')
  })

  it('with a physical keyboard and no on-screen one, keeps the one column', () => {
    keyboard.hasPhysicalKeyboard = true
    const { container } = render(<PlayingPhase />)
    expect(container.querySelector('[data-component="OnScreenKeyboard"]')).toBeNull()
    expect(phase(container)).not.toHaveAttribute('data-keyboard')
  })

  it('a forced on-screen keyboard is beside the word even with a physical one', () => {
    keyboard.hasPhysicalKeyboard = true
    showVirtualKeyboard.value = true
    const { container } = render(<PlayingPhase />)
    expect(phase(container)).toHaveAttribute('data-keyboard', 'beside')
  })
})
