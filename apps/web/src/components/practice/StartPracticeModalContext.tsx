'use client'

import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import type { PlayerSessionPreferencesConfig } from '@/db/schema/player-session-preferences'
import { DEFAULT_GAME_BREAK_SETTINGS } from '@/db/schema/session-plan-helpers'
import type {
  GameBreakSelectionMode,
  PracticeBreakGameConfig,
  SessionPlan,
  SkippedPart,
} from '@/db/schema/session-plans'
import type { PreferencesSave } from '@/hooks/usePlayerSessionPreferences'
import {
  ActiveSessionExistsClientError,
  NoSkillsEnabledClientError,
  SessionLimitReachedError,
  sessionPlanKeys,
  useAbandonSession,
  useApproveSessionPlan,
  useGenerateSessionPlan,
  useStartSessionPlan,
} from '@/hooks/useSessionPlan'
import type { PracticeBreakConfig } from '@/lib/arcade/manifest-schema'
import { getPracticeApprovedGames } from '@/lib/arcade/practice-approved-games'
import { computeTermCountRange } from '@/lib/curriculum/parts/arithmetic/config/term-count-scaling'
import type { KindOffer, Offer, OffersResponse } from '@/lib/curriculum/plan/offers'
import type { SessionMode } from '@/lib/curriculum/session-mode'
import {
  getSkillTutorialConfig,
  type SkillTutorialConfig,
} from '@/lib/curriculum/skill-tutorial-config'
import {
  convertSecondsPerProblemToSpt,
  estimateSessionProblemCount,
  TIME_ESTIMATION_DEFAULTS,
} from '@/lib/curriculum/time-estimation'
import type { PaceAssessment } from '@/lib/curriculum/timing/pace-estimation'
import {
  builtFromPlan,
  fallbackOffers,
  madeWithFocus,
  type PlanView,
  planViewOf,
} from './start-screen/plan-view'
import { type PlanDraft, usePlanDraft, visibleOffer } from './start-screen/usePlanDraft'

// Problem length preference type and comfort adjustments
export type ProblemLengthPreference = 'shorter' | 'recommended' | 'longer'

export const COMFORT_ADJUSTMENTS: Record<ProblemLengthPreference, number> = {
  shorter: -0.3,
  recommended: 0,
  longer: 0.2,
}

/** Today's three arithmetic presentations: the ones today's per-mode estimate knows */
const ARITHMETIC_TYPES = ['abacus', 'visualization', 'linear'] as const
type ArithmeticType = (typeof ARITHMETIC_TYPES)[number]
const isArithmeticType = (id: string): id is ArithmeticType =>
  (ARITHMETIC_TYPES as readonly string[]).includes(id)

// Purpose types configuration
export const PURPOSE_TYPES = [
  { type: 'focus' as const, emoji: '🎯', label: 'Focus', defaultWeight: 3 },
  { type: 'reinforce' as const, emoji: '💪', label: 'Reinforce', defaultWeight: 1 },
  { type: 'review' as const, emoji: '🔄', label: 'Review', defaultWeight: 1 },
  { type: 'challenge' as const, emoji: '⭐', label: 'Challenge', defaultWeight: 1 },
] as const

export type PurposeWeightType = 'focus' | 'reinforce' | 'review' | 'challenge'
export type PurposeWeights = Record<PurposeWeightType, number>

// Game info interface for the context (used for both real games and mock overrides)
export interface GameInfo {
  manifest: {
    name: string
    displayName: string
    shortName?: string
    icon: string
    /** Practice break configuration (presets, locked fields, etc.) */
    practiceBreakConfig?: PracticeBreakConfig
  }
}

/** Difficulty preset type for game break configuration */
export type GameBreakDifficultyPreset = 'easy' | 'medium' | 'hard' | null

interface StartPracticeModalContextValue {
  // Read-only props from parent
  studentId: string
  studentName: string
  focusDescription: string
  sessionMode: SessionMode
  existingPlan: SessionPlan | null

  // Session config (state + setters)
  durationMinutes: number
  setDurationMinutes: (min: number) => void
  /** What `/offers` answered (practice-kinds A28.5); the saved plan alone when it could not be read */
  offers: OffersResponse
  /** False when `/offers` could not be read: nothing can be added */
  offersRead: boolean
  /** The plan on screen and its edits (A28.11); Start sends `draft` */
  plan: PlanDraft
  /** Each part of the draft with its minutes or why it sits out */
  planView: PlanView
  /** The one offer card to show, if any (A28.11 `OfferCard`) */
  offer: { offer: Offer; kind: KindOffer } | null
  /** Close the modal (flushing pending preferences) */
  closeModal: () => void
  /** The strip's card open at first (Storybook) */
  initialPlanOpen?: string
  /** The arithmetic presentations in the plan that run (what the problem-length readout lists) */
  arithmeticRunning: Record<ArithmeticType, boolean>
  problemLengthPreference: ProblemLengthPreference
  setProblemLengthPreference: (pref: ProblemLengthPreference) => void
  /** Comfort level from the session mode API (0-1) */
  comfortLevel: number
  /** Per-mode comfort levels (e.g. { abacus: 0.72, visualization: 0.45, linear: 0.68 }) */
  comfortByMode: Record<string, number>

  // Purpose weight config
  purposeWeights: PurposeWeights
  /** Tap on segment: 0→1, 1↔2 (no-op if sole active) */
  cyclePurposeWeight: (purposeType: PurposeWeightType) => void
  /** Explicit disable via × button (blocked if last active) */
  disablePurpose: (purposeType: PurposeWeightType) => void
  /** Normalized 0-1 weights for API call */
  purposeTimeWeights: Record<PurposeWeightType, number>
  /** Whether to shuffle purposes within each part (true = interleaved, false = grouped in order) */
  shufflePurposes: boolean
  setShufflePurposes: (shuffle: boolean) => void

  // Game break config (state + setters)
  gameBreakEnabled: boolean
  setGameBreakEnabled: (enabled: boolean) => void
  gameBreakMinutes: number
  setGameBreakMinutes: (mins: number) => void
  gameBreakSelectionMode: GameBreakSelectionMode
  setGameBreakSelectionMode: (mode: GameBreakSelectionMode) => void
  gameBreakSelectedGame: string | 'random' | null
  setGameBreakSelectedGame: (game: string | 'random' | null) => void
  // Per-game config (state + setters)
  gameBreakDifficultyPreset: GameBreakDifficultyPreset
  setGameBreakDifficultyPreset: (preset: GameBreakDifficultyPreset) => void
  gameBreakCustomConfig: Record<string, unknown>
  setGameBreakCustomConfig: (config: Record<string, unknown>) => void
  gameBreakShowCustomize: boolean
  setGameBreakShowCustomize: (show: boolean) => void
  /** The selected game's practice break config (null if random or no game selected) */
  selectedGamePracticeConfig: PracticeBreakConfig | null
  /** Resolved game config based on preset or custom settings */
  resolvedGameConfig: Record<string, unknown>

  // Derived values
  secondsPerTerm: number
  avgTermsPerProblem: number
  estimatedProblems: number
  /** The estimate at another length (the duration buttons' `~N`) */
  estimateProblemsAt: (durationMinutes: number) => number
  /**
   * What the estimated problem count would become if every flagged timing were
   * repaired (from `paceAssessment.secondsPerProblemExcludingFlagged`). Null when
   * there is nothing to preview. Drives the `TimingDataNotice` "~M instead of ~N".
   */
  estimatedProblemsIfRepaired: number | null
  /**
   * Outlier-aware pace assessment for the current student (#157). Null when not
   * provided (e.g. Storybook). Powers the timing-data notice at this decision point.
   */
  paceAssessment: PaceAssessment | null
  /** Games can follow a part: two or more parts run */
  showGameBreakSettings: boolean
  practiceApprovedGames: GameInfo[]
  /** Games enabled for this player (filtered from practiceApprovedGames by per-player allowlist) */
  playerEnabledGames: GameInfo[]
  /** True when only one game is available for practice breaks */
  hasSingleGame: boolean
  /** The single game info when hasSingleGame is true, null otherwise */
  singleGame: GameInfo | null

  // Tutorial/remediation derived values
  tutorialConfig: SkillTutorialConfig | null
  showTutorialGate: boolean
  showRemediationCta: boolean
  nextSkill: { skillId: string; displayName: string } | null
  /**
   * Whether the student can skip the tutorial.
   * False when user has no other skills to practice (first skill).
   * When false, tutorial is mandatory.
   */
  canSkipTutorial: boolean
  /**
   * Whether to include tutorial in the session.
   * Default: true when tutorialRequired.
   * User can uncheck if canSkipTutorial is true.
   */
  includeTutorial: boolean
  setIncludeTutorial: (include: boolean) => void

  // UI state
  isExpanded: boolean
  setIsExpanded: (expanded: boolean) => void

  // Mutation state
  isStarting: boolean
  displayError: Error | null
  isNoSkillsError: boolean
  isSessionLimitError: boolean
  /** Progress percentage (0-100) during plan generation */
  generationProgress: number
  /** Human-readable progress message during plan generation */
  generationProgressMessage: string | null
  /** Requested parts the planner's readiness gates dropped (from `plan_structure_ready`) */
  generationSkippedParts: SkippedPart[]

  // Skill selector (for "no skills" error remediation)
  showSkillSelector: boolean
  setShowSkillSelector: (show: boolean) => void

  // Actions
  handleStart: () => Promise<void>
  resetMutations: () => void
}

const StartPracticeModalContext = createContext<StartPracticeModalContextValue | null>(null)

export function useStartPracticeModal() {
  const context = useContext(StartPracticeModalContext)
  if (!context) {
    throw new Error('useStartPracticeModal must be used within StartPracticeModalProvider')
  }
  return context
}

interface StartPracticeModalProviderProps {
  children: ReactNode
  studentId: string
  studentName: string
  focusDescription: string
  sessionMode: SessionMode
  /** Comfort level from the session mode API (0-1), defaults to 0.3 */
  comfortLevel?: number
  /** Per-mode comfort levels from the session mode API */
  comfortByMode?: Record<string, number>
  secondsPerTerm?: number
  avgSecondsPerProblem?: number
  /** Outlier-aware pace assessment (#157) — powers the timing-data notice. */
  paceAssessment?: PaceAssessment | null
  existingPlan?: SessionPlan | null
  /** When true, abandon existing session before generating a new one */
  startFresh?: boolean
  onStarted?: () => void
  /** Initial expanded state for settings panel (for Storybook) */
  initialExpanded?: boolean
  /** The strip's card open at first: a part's key or `add` (for Storybook) */
  initialPlanOpen?: string
  /** Override practice-approved games list (for Storybook/testing) */
  practiceApprovedGamesOverride?: GameInfo[]
  /** Previously saved session preferences for this student */
  savedPreferences?: PlayerSessionPreferencesConfig | null
  /** Callback fired when settings change (caller should debounce) */
  /** A save of what changed (the server merges it onto the stored row) */
  onSavePreferences?: (prefs: PreferencesSave) => void
  /** `/offers` (A28.5); absent or null: built from the registry and `savedPreferences` */
  offers?: OffersResponse | null
  /** See `StartPracticeModalContextValue.closeModal` */
  onClose?: () => void
}

export function StartPracticeModalProvider({
  children,
  studentId,
  studentName,
  focusDescription,
  sessionMode,
  comfortLevel: comfortLevelProp = 0.3,
  comfortByMode: comfortByModeProp = {},
  secondsPerTerm: secondsPerTermProp,
  avgSecondsPerProblem,
  paceAssessment = null,
  existingPlan = null,
  startFresh = false,
  onStarted,
  initialExpanded = false,
  initialPlanOpen,
  practiceApprovedGamesOverride,
  savedPreferences,
  onSavePreferences,
  offers: offersProp,
  onClose,
}: StartPracticeModalProviderProps) {
  const router = useRouter()
  const queryClient = useQueryClient()

  // Session config state (savedPreferences takes priority, then existingPlan, then hardcoded defaults)
  const [durationMinutes, setDurationMinutes] = useState(
    savedPreferences?.durationMinutes ?? existingPlan?.targetDurationMinutes ?? 10
  )
  const [isExpanded, setIsExpanded] = useState(initialExpanded)
  const [showSkillSelector, setShowSkillSelector] = useState(false)
  // Whether to include tutorial in session (default: true if tutorial is required)
  const [includeTutorial, setIncludeTutorial] = useState(
    sessionMode.type === 'progression' && sessionMode.tutorialRequired
  )
  // The plan on screen (practice-kinds A28.11): drawn from `/offers`, edited
  // only by a grown-up's tap, saved with the preferences, sent at Start
  const [firstOffers] = useState<OffersResponse>(
    () => offersProp ?? fallbackOffers(savedPreferences)
  )
  // Every kind's standing and level follow `/offers`' latest answer (a save of
  // the plan or of the kid's rods refetches it), so a cap and its note move
  // with the rods; the plan the draft started from and the offer stay as read
  // when the dialog opened
  const offers = useMemo<OffersResponse>(
    () =>
      offersProp && offersProp !== firstOffers
        ? { ...firstOffers, kinds: offersProp.kinds }
        : firstOffers,
    [firstOffers, offersProp]
  )
  const plan = usePlanDraft({
    initialPlan: offers.plan,
    initialPutAway: savedPreferences?.offersPutAway,
    durationMinutes,
  })
  const planView = useMemo(
    () => planViewOf(plan.draft, offers.kinds, durationMinutes),
    [plan.draft, offers.kinds, durationMinutes]
  )
  // The server's offer, unless the draft answers it or it was put away in this
  // visit; hidden while the kind's live standing is not-yet (the grown-up just
  // lowered the rods, say), so the card never asks to add a locked part
  const offer = useMemo(() => {
    const shown = visibleOffer(offers.offer, plan.draft, new Set(Object.keys(plan.putAwayHere)))
    const kind = shown ? offers.kinds.find((k) => k.key === shown.key) : undefined
    return shown && kind && kind.standing.state !== 'not-yet' ? { offer: shown, kind } : null
  }, [offers, plan.draft, plan.putAwayHere])
  // The arithmetic parts that run, with their unrounded minutes (today's per-mode estimate)
  const arithmeticMinutes = useMemo(() => {
    const minutes: Partial<Record<ArithmeticType, number>> = {}
    for (const view of planView.parts) {
      if (view.part.kind !== 'arithmetic' || view.sitsOut) continue
      if (isArithmeticType(view.part.presentation)) minutes[view.part.presentation] = view.minutes
    }
    return minutes
  }, [planView])
  const arithmeticRunning = useMemo(
    () => ({
      abacus: arithmeticMinutes.abacus !== undefined,
      visualization: arithmeticMinutes.visualization !== undefined,
      linear: arithmeticMinutes.linear !== undefined,
    }),
    [arithmeticMinutes]
  )
  const [problemLengthPreference, setProblemLengthPreference] = useState<ProblemLengthPreference>(
    savedPreferences?.problemLengthPreference ?? 'recommended'
  )

  // Game break config state
  const [gameBreakEnabled, setGameBreakEnabled] = useState(
    savedPreferences?.gameBreakEnabled ?? DEFAULT_GAME_BREAK_SETTINGS.enabled
  )
  const [gameBreakMinutes, setGameBreakMinutes] = useState(
    savedPreferences?.gameBreakMinutes ?? DEFAULT_GAME_BREAK_SETTINGS.maxDurationMinutes
  )
  const [gameBreakSelectionMode, setGameBreakSelectionMode] = useState<GameBreakSelectionMode>(
    (savedPreferences?.gameBreakSelectionMode as GameBreakSelectionMode) ??
      DEFAULT_GAME_BREAK_SETTINGS.selectionMode
  )
  const [gameBreakSelectedGame, setGameBreakSelectedGameRaw] = useState<string | 'random' | null>(
    savedPreferences?.gameBreakSelectedGame ?? DEFAULT_GAME_BREAK_SETTINGS.selectedGame
  )
  // Per-game config state
  const [gameBreakDifficultyPreset, setGameBreakDifficultyPreset] =
    useState<GameBreakDifficultyPreset>(
      (savedPreferences?.gameBreakDifficultyPreset as GameBreakDifficultyPreset) ?? 'medium'
    )
  const [gameBreakCustomConfig, setGameBreakCustomConfig] = useState<Record<string, unknown>>(
    savedPreferences?.gameBreakCustomConfig ?? {}
  )
  const [gameBreakShowCustomize, setGameBreakShowCustomize] = useState(
    savedPreferences?.gameBreakShowCustomize ?? false
  )

  // Purpose weight state
  const [purposeWeights, setPurposeWeights] = useState<PurposeWeights>(
    savedPreferences?.purposeWeights ?? { focus: 3, reinforce: 1, review: 1, challenge: 1 }
  )
  const [shufflePurposes, setShufflePurposes] = useState(savedPreferences?.shufflePurposes ?? true)

  // Tap on segment: 0→1, 1↔2 (no-op if sole active)
  const cyclePurposeWeight = useCallback((purposeType: PurposeWeightType) => {
    setPurposeWeights((prev) => {
      const current = prev[purposeType]
      if (current === 0) return { ...prev, [purposeType]: 1 }
      const activeCount = Object.values(prev).filter((w) => w > 0).length
      if (activeCount === 1) return prev
      if (current === 1) return { ...prev, [purposeType]: 2 }
      return { ...prev, [purposeType]: 1 }
    })
  }, [])

  // Explicit disable via × button (blocked if last active)
  const disablePurpose = useCallback((purposeType: PurposeWeightType) => {
    setPurposeWeights((prev) => {
      const othersTotal = Object.entries(prev)
        .filter(([k]) => k !== purposeType)
        .reduce((sum, [, v]) => sum + v, 0)
      if (othersTotal === 0) return prev
      return { ...prev, [purposeType]: 0 }
    })
  }, [])

  // Normalized 0-1 weights for API call
  const purposeTimeWeights = useMemo(() => {
    const total =
      purposeWeights.focus +
      purposeWeights.reinforce +
      purposeWeights.review +
      purposeWeights.challenge
    if (total === 0) return { focus: 1, reinforce: 0, review: 0, challenge: 0 }
    return {
      focus: purposeWeights.focus / total,
      reinforce: purposeWeights.reinforce / total,
      review: purposeWeights.review / total,
      challenge: purposeWeights.challenge / total,
    }
  }, [purposeWeights])

  // Derived values
  const secondsPerTerm = useMemo(() => {
    if (secondsPerTermProp !== undefined) return secondsPerTermProp
    if (avgSecondsPerProblem !== undefined)
      return convertSecondsPerProblemToSpt(avgSecondsPerProblem)
    return TIME_ESTIMATION_DEFAULTS.secondsPerTerm
  }, [secondsPerTermProp, avgSecondsPerProblem])

  // Weighted by each running arithmetic part's minutes (today: by its weight, the same proportion)
  const avgTermsPerProblem = useMemo(() => {
    const adjustment = COMFORT_ADJUSTMENTS[problemLengthPreference]
    let totalWeight = 0
    let weightedSum = 0
    for (const type of ARITHMETIC_TYPES) {
      const minutes = arithmeticMinutes[type]
      if (minutes === undefined) continue
      const modeComfort = comfortByModeProp[type] ?? comfortLevelProp
      const adjustedComfort = Math.max(0, Math.min(1, modeComfort + adjustment))
      const range = computeTermCountRange(type, adjustedComfort)
      weightedSum += ((range.min + range.max) / 2) * minutes
      totalWeight += minutes
    }
    if (totalWeight === 0) return 3 // fallback
    return weightedSum / totalWeight
  }, [problemLengthPreference, comfortLevelProp, comfortByModeProp, arithmeticMinutes])

  const practiceApprovedGames = useMemo(
    () => practiceApprovedGamesOverride ?? getPracticeApprovedGames(),
    [practiceApprovedGamesOverride]
  )

  // Per-player enabled games: filter approved games by the player's allowlist
  const gameBreakEnabledGames = savedPreferences?.gameBreakEnabledGames ?? []
  const playerEnabledGames = useMemo(() => {
    if (gameBreakEnabledGames.length === 0) return []
    return practiceApprovedGames.filter((g) => gameBreakEnabledGames.includes(g.manifest.name))
  }, [practiceApprovedGames, gameBreakEnabledGames])

  const hasSingleGame = playerEnabledGames.length === 1
  const singleGame = hasSingleGame ? playerEnabledGames[0] : null

  // Get the selected game's practice break config
  const selectedGamePracticeConfig = useMemo<PracticeBreakConfig | null>(() => {
    if (!gameBreakSelectedGame || gameBreakSelectedGame === 'random') return null
    const game = practiceApprovedGames.find((g) => g.manifest.name === gameBreakSelectedGame)
    return game?.manifest.practiceBreakConfig ?? null
  }, [gameBreakSelectedGame, practiceApprovedGames])

  // Resolve game config based on preset or custom settings
  const resolvedGameConfig = useMemo<Record<string, unknown>>(() => {
    if (!selectedGamePracticeConfig) return {}

    // If showing customize view, use custom config
    if (gameBreakShowCustomize) {
      return {
        ...selectedGamePracticeConfig.suggestedConfig,
        ...gameBreakCustomConfig,
      }
    }

    // Otherwise, use preset (defaults to medium if no preset selected)
    const preset = gameBreakDifficultyPreset ?? 'medium'
    const presetConfig = selectedGamePracticeConfig.difficultyPresets?.[preset]
    return {
      ...selectedGamePracticeConfig.suggestedConfig,
      ...presetConfig,
    }
  }, [
    selectedGamePracticeConfig,
    gameBreakShowCustomize,
    gameBreakCustomConfig,
    gameBreakDifficultyPreset,
  ])

  // Wrapper for setGameBreakSelectedGame that resets config when game changes
  const setGameBreakSelectedGame = useCallback((game: string | 'random' | null) => {
    setGameBreakSelectedGameRaw(game)
    // Reset config state when switching games
    setGameBreakDifficultyPreset('medium')
    setGameBreakCustomConfig({})
    setGameBreakShowCustomize(false)
  }, [])

  // Auto-select single game when only one is available
  useEffect(() => {
    if (hasSingleGame && singleGame) {
      setGameBreakSelectedGameRaw(singleGame.manifest.name)
      // Force auto-start mode when there's only one game
      setGameBreakSelectionMode('auto-start')
    }
  }, [hasSingleGame, singleGame])

  // If selected game is not in enabled list, reset to null
  useEffect(() => {
    if (
      gameBreakSelectedGame &&
      gameBreakSelectedGame !== 'random' &&
      playerEnabledGames.length > 0 &&
      !playerEnabledGames.some((g) => g.manifest.name === gameBreakSelectedGame)
    ) {
      setGameBreakSelectedGameRaw(null)
    }
  }, [gameBreakSelectedGame, playerEnabledGames])

  // If no games enabled, force game breaks off
  useEffect(() => {
    if (playerEnabledGames.length === 0 && gameBreakEnabled) {
      setGameBreakEnabled(false)
    }
  }, [playerEnabledGames.length, gameBreakEnabled])

  // Fire onSavePreferences callback whenever any persisted setting changes.
  // Use a ref for the callback so the effect only re-runs when settings change,
  // not when the callback identity changes (which would cause an infinite loop).
  const onSavePreferencesRef = useRef(onSavePreferences)
  onSavePreferencesRef.current = onSavePreferences

  // Track the last-saved config as JSON so we only fire saves when values actually change.
  // This handles StrictMode double-mount (ref persists, so second mount sees same JSON → skips)
  // and object reference changes (partWeights/purposeWeights are new objects each render).
  const lastSavedConfigRef = useRef<string | null>(null)
  useEffect(() => {
    const config = {
      durationMinutes,
      problemLengthPreference,
      ...plan.savedFields,
      purposeWeights,
      shufflePurposes,
      gameBreakEnabled,
      gameBreakMinutes,
      gameBreakSelectionMode,
      gameBreakSelectedGame: gameBreakSelectedGame === 'random' ? null : gameBreakSelectedGame,
      gameBreakDifficultyPreset,
      gameBreakShowCustomize,
      gameBreakCustomConfig,
      gameBreakEnabledGames,
      kidLanguageStyle: savedPreferences?.kidLanguageStyle,
    }
    const configJson = JSON.stringify(config)

    if (lastSavedConfigRef.current === null) {
      // First run — capture initial state, don't save
      lastSavedConfigRef.current = configJson
      return
    }

    if (configJson === lastSavedConfigRef.current) return

    lastSavedConfigRef.current = configJson
    onSavePreferencesRef.current?.(config)
  }, [
    durationMinutes,
    problemLengthPreference,
    plan.savedFields,
    purposeWeights,
    shufflePurposes,
    gameBreakEnabled,
    gameBreakMinutes,
    gameBreakSelectionMode,
    gameBreakSelectedGame,
    gameBreakDifficultyPreset,
    gameBreakShowCustomize,
    gameBreakCustomConfig,
    gameBreakEnabledGames,
    savedPreferences?.kidLanguageStyle,
  ])

  // The problems a plan holds at a length: today's per-mode estimate for the
  // arithmetic parts, the kind's seconds per item for the others (A28.11 C1)
  const estimateAt = useCallback(
    (minutesTotal: number, spt: number) => {
      const view =
        minutesTotal === durationMinutes
          ? planView
          : planViewOf(plan.draft, offers.kinds, minutesTotal)
      let total = 0
      for (const part of view.parts) {
        if (part.sitsOut) continue
        const presentation = part.part.presentation
        if (part.part.kind === 'arithmetic' && isArithmeticType(presentation)) {
          total += estimateSessionProblemCount(part.minutes, avgTermsPerProblem, spt, presentation)
        } else if (part.offer?.secondsPerItem) {
          total += Math.floor((part.minutes * 60) / part.offer.secondsPerItem)
        }
      }
      return total
    },
    [durationMinutes, planView, plan.draft, offers.kinds, avgTermsPerProblem]
  )

  const estimatedProblems = useMemo(
    () => estimateAt(durationMinutes, secondsPerTerm),
    [estimateAt, durationMinutes, secondsPerTerm]
  )
  const estimateProblemsAt = useCallback(
    (minutesTotal: number) => estimateAt(minutesTotal, secondsPerTerm),
    [estimateAt, secondsPerTerm]
  )

  // "If repaired" seconds-per-term: the estimate the modal would show once every
  // flagged timing is resolved. Derived from the same per-problem quantity the
  // current estimate uses (`secondsPerProblemExcludingFlagged`) via the shared
  // conversion, so ~N and ~M sit on the same footing and stay comparable.
  const secondsPerTermIfRepaired = useMemo(() => {
    const spp = paceAssessment?.secondsPerProblemExcludingFlagged
    if (spp == null) return null
    return convertSecondsPerProblemToSpt(spp)
  }, [paceAssessment?.secondsPerProblemExcludingFlagged])

  const estimatedProblemsIfRepaired = useMemo(() => {
    if (secondsPerTermIfRepaired == null) return null
    return estimateAt(durationMinutes, secondsPerTermIfRepaired)
  }, [secondsPerTermIfRepaired, estimateAt, durationMinutes])

  // Games can follow a part once two or more run
  const showGameBreakSettings = planView.runningCount >= 2

  // Tutorial/remediation derived values
  const tutorialConfig = useMemo(() => {
    if (sessionMode.type !== 'progression' || !sessionMode.tutorialRequired) return null
    return getSkillTutorialConfig(sessionMode.nextSkill.skillId)
  }, [sessionMode])

  const nextSkill = sessionMode.type === 'progression' ? sessionMode.nextSkill : null

  const showTutorialGate = !!tutorialConfig
  const showRemediationCta = sessionMode.type === 'remediation' && sessionMode.weakSkills.length > 0

  // Check if student can skip the tutorial (has other skills to practice)
  const canSkipTutorial = sessionMode.type === 'progression' ? sessionMode.canSkipTutorial : true

  // Mutations
  const generatePlan = useGenerateSessionPlan()
  const approvePlan = useApproveSessionPlan()
  const startPlan = useStartSessionPlan()
  const abandonSession = useAbandonSession()

  // Track whether we're in the start flow (waiting for generation → approve → start)
  const [isStartFlow, setIsStartFlow] = useState(false)

  const isStarting =
    isStartFlow ||
    generatePlan.isPending ||
    generatePlan.isGenerating ||
    approvePlan.isPending ||
    startPlan.isPending

  const displayError = useMemo(() => {
    if (generatePlan.error && !(generatePlan.error instanceof ActiveSessionExistsClientError)) {
      return generatePlan.error
    }
    // Show task-level errors (e.g., NoSkillsEnabled thrown inside the task)
    if (generatePlan.taskError) {
      return new Error(generatePlan.taskError)
    }
    if (approvePlan.error) return approvePlan.error
    if (startPlan.error) return startPlan.error
    return null
  }, [generatePlan.error, generatePlan.taskError, approvePlan.error, startPlan.error])

  // The planner reports which requested parts its readiness gates dropped in the
  // `plan_structure_ready` event; surface them so "I picked linear" never fails silently.
  const generationSkippedParts = useMemo<SkippedPart[]>(() => {
    const events = generatePlan.taskState?.events ?? []
    for (let i = events.length - 1; i >= 0; i--) {
      const event = events[i]
      if (event.eventType !== 'plan_structure_ready') continue
      const payload = event.payload as {
        skippedParts?: SkippedPart[]
        satOut?: SkippedPart[]
      } | null
      // `satOut` carries every sit-out; a server from before it sends `skippedParts` only
      return payload?.satOut ?? payload?.skippedParts ?? []
    }
    return []
  }, [generatePlan.taskState?.events])

  const isNoSkillsError =
    displayError instanceof NoSkillsEnabledClientError ||
    (displayError?.message?.includes('no skills are enabled') ?? false)

  const isSessionLimitError = displayError instanceof SessionLimitReachedError

  // Refs to stable mutation functions (avoids re-triggering effects)
  const onStartedRef = useRef(onStarted)
  onStartedRef.current = onStarted
  const approvePlanRef = useRef(approvePlan)
  approvePlanRef.current = approvePlan
  const startPlanRef = useRef(startPlan)
  startPlanRef.current = startPlan
  // Guard against re-entry (effect dependencies like plan object identity can re-trigger)
  const isCompletingFlowRef = useRef(false)

  const resetMutations = useCallback(() => {
    generatePlan.reset()
    approvePlan.reset()
    startPlan.reset()
    setIsStartFlow(false)
    isCompletingFlowRef.current = false
  }, [generatePlan, approvePlan, startPlan])

  // When the background task completes with a plan, continue the start flow
  // (approve → start → navigate)
  useEffect(() => {
    if (!isStartFlow) return
    if (!generatePlan.plan) return
    if (isCompletingFlowRef.current) return
    isCompletingFlowRef.current = true

    // Plan is ready — continue with approve and start
    const plan = generatePlan.plan
    ;(async () => {
      try {
        await approvePlanRef.current.mutateAsync({ playerId: studentId, planId: plan.id })
        await startPlanRef.current.mutateAsync({ playerId: studentId, planId: plan.id })
        onStartedRef.current?.()
        router.push(`/practice/${studentId}`, { scroll: false })
      } catch {
        // Error will show in UI
      } finally {
        setIsStartFlow(false)
        isCompletingFlowRef.current = false
      }
    })()
  }, [isStartFlow, generatePlan.plan, studentId, router])

  // If the task fails, stop the start flow
  useEffect(() => {
    if (isStartFlow && generatePlan.taskError) {
      setIsStartFlow(false)
    }
  }, [isStartFlow, generatePlan.taskError])

  const generatePlanParams = useCallback(() => {
    const comfortAdj = COMFORT_ADJUSTMENTS[problemLengthPreference]
    return {
      playerId: studentId,
      durationMinutes,
      comfortAdjustment: comfortAdj !== 0 ? comfortAdj : undefined,
      plan: plan.draft,
      purposeTimeWeights,
      shufflePurposes,
      problemGenerationMode: 'adaptive-bkt' as const,
      sessionMode,
      gameBreakSettings: {
        enabled: gameBreakEnabled,
        maxDurationMinutes: gameBreakMinutes,
        selectionMode: gameBreakSelectionMode,
        selectedGame: gameBreakEnabled ? gameBreakSelectedGame : null,
        gameConfig:
          gameBreakEnabled &&
          gameBreakSelectedGame &&
          gameBreakSelectedGame !== 'random' &&
          Object.keys(resolvedGameConfig).length > 0
            ? ({
                [gameBreakSelectedGame]: resolvedGameConfig,
              } as PracticeBreakGameConfig)
            : undefined,
        enabledGames: playerEnabledGames.map((g) => g.manifest.name),
        skipSetupPhase: true,
      },
    }
  }, [
    studentId,
    durationMinutes,
    problemLengthPreference,
    plan.draft,
    purposeTimeWeights,
    shufflePurposes,
    sessionMode,
    gameBreakEnabled,
    gameBreakMinutes,
    gameBreakSelectionMode,
    gameBreakSelectedGame,
    resolvedGameConfig,
    playerEnabledGames,
  ])

  /** The "Make it the focus" request the screen read (A57), or null */
  const focusId = savedPreferences?.nextSessionFocus?.id ?? null

  const handleStart = useCallback(async () => {
    resetMutations()

    try {
      // Reuse the session nobody started only when it was built from the plan
      // on screen at this length (review D), with the focus request the
      // screen read (A57)
      const reusable =
        !startFresh &&
        existingPlan &&
        builtFromPlan(existingPlan, plan.draft, durationMinutes, focusId)
      if (existingPlan && reusable) {
        setIsStartFlow(true)
        await approvePlan.mutateAsync({ playerId: studentId, planId: existingPlan.id })
        await startPlan.mutateAsync({ playerId: studentId, planId: existingPlan.id })
        onStarted?.()
        router.push(`/practice/${studentId}`, { scroll: false })
        setIsStartFlow(false)
        return
      }

      // Starting fresh, or the plan on screen differs: abandon the existing session first
      if (existingPlan) {
        await abandonSession.mutateAsync({ playerId: studentId, planId: existingPlan.id })
      }

      try {
        setIsStartFlow(true)
        await generatePlan.mutateAsync(generatePlanParams())
        // Don't set isStartFlow to false — the effect will handle the rest
      } catch (err) {
        if (err instanceof ActiveSessionExistsClientError) {
          // An unstarted plan made without the focus request on screen (A57)
          // is built anew, as a fresh start is
          const unstartedWithoutFocus =
            (err.existingPlan.status === 'draft' || err.existingPlan.status === 'approved') &&
            !madeWithFocus(err.existingPlan, focusId)
          if (startFresh || unstartedWithoutFocus) {
            // Abandon and retry — shouldn't normally happen since we abandoned above,
            // but handles race conditions
            const plan = err.existingPlan
            await abandonSession.mutateAsync({ playerId: studentId, planId: plan.id })
            await generatePlan.mutateAsync(generatePlanParams())
          } else {
            const plan = err.existingPlan
            queryClient.setQueryData(sessionPlanKeys.active(studentId), plan)
            await approvePlan.mutateAsync({ playerId: studentId, planId: plan.id })
            await startPlan.mutateAsync({ playerId: studentId, planId: plan.id })
            onStarted?.()
            router.push(`/practice/${studentId}`, { scroll: false })
            setIsStartFlow(false)
          }
        } else {
          setIsStartFlow(false)
          throw err
        }
      }
    } catch {
      // Error will show in UI
      setIsStartFlow(false)
    }
  }, [
    studentId,
    durationMinutes,
    startFresh,
    existingPlan,
    plan.draft,
    focusId,
    generatePlanParams,
    generatePlan,
    approvePlan,
    startPlan,
    abandonSession,
    queryClient,
    router,
    onStarted,
    resetMutations,
  ])

  const closeModal = useCallback(() => {
    onClose?.()
  }, [onClose])

  const value: StartPracticeModalContextValue = {
    // Read-only props
    studentId,
    studentName,
    focusDescription,
    sessionMode,
    existingPlan,

    // Session config
    durationMinutes,
    setDurationMinutes,
    offers,
    offersRead: offersProp != null,
    plan,
    planView,
    offer,
    closeModal,
    initialPlanOpen,
    arithmeticRunning,
    problemLengthPreference,
    setProblemLengthPreference,
    comfortLevel: comfortLevelProp,
    comfortByMode: comfortByModeProp,

    // Purpose weight config
    purposeWeights,
    cyclePurposeWeight,
    disablePurpose,
    purposeTimeWeights,
    shufflePurposes,
    setShufflePurposes,

    // Game break config
    gameBreakEnabled,
    setGameBreakEnabled,
    gameBreakMinutes,
    setGameBreakMinutes,
    gameBreakSelectionMode,
    setGameBreakSelectionMode,
    gameBreakSelectedGame,
    setGameBreakSelectedGame,
    // Per-game config
    gameBreakDifficultyPreset,
    setGameBreakDifficultyPreset,
    gameBreakCustomConfig,
    setGameBreakCustomConfig,
    gameBreakShowCustomize,
    setGameBreakShowCustomize,
    selectedGamePracticeConfig,
    resolvedGameConfig,

    // Derived values
    secondsPerTerm,
    avgTermsPerProblem,
    estimatedProblems,
    estimateProblemsAt,
    estimatedProblemsIfRepaired,
    paceAssessment,
    showGameBreakSettings,
    practiceApprovedGames,
    playerEnabledGames,
    hasSingleGame,
    singleGame,

    // Tutorial/remediation
    tutorialConfig,
    showTutorialGate,
    showRemediationCta,
    nextSkill,
    canSkipTutorial,
    includeTutorial,
    setIncludeTutorial,

    // UI state
    isExpanded,
    setIsExpanded,

    // Mutation state
    isStarting,
    displayError,
    isNoSkillsError,
    isSessionLimitError,
    generationProgress: generatePlan.progress,
    generationProgressMessage: generatePlan.progressMessage,
    generationSkippedParts,

    // Skill selector
    showSkillSelector,
    setShowSkillSelector,

    // Actions
    handleStart,
    resetMutations,
  }

  return (
    <StartPracticeModalContext.Provider value={value}>
      {children}
    </StartPracticeModalContext.Provider>
  )
}
