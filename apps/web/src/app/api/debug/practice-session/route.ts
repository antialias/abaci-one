import { and, eq } from 'drizzle-orm'
import { type NextRequest, NextResponse } from 'next/server'
import { db, schema } from '@/db'
import { generateFamilyCode, parentChild } from '@/db/schema'
import {
  DEFAULT_SESSION_PREFERENCES,
  type PracticePlan,
  playerSessionPreferences,
} from '@/db/schema/player-session-preferences'
import type { GameBreakSettings, GeneratedProblem } from '@/db/schema/session-plans'
import { subscriptions } from '@/db/schema/subscriptions'
import { PRACTICE_APPROVED_GAMES } from '@/lib/arcade/practice-approved-game-list'
import { withAuth } from '@/lib/auth/withAuth'
import {
  approveSessionPlan,
  generateSessionPlan,
  getSessionPlan,
  initializeStudent,
  startSessionPlan,
} from '@/lib/curriculum'
import { buildSizedParts, SIZE_STEPS } from '@/lib/curriculum/parts/arithmetic/planner'
import {
  boundsOf,
  everydayRunOf,
  type FlashDials,
  legacyLevelOf,
  parseFlashDials,
} from '@/lib/curriculum/parts/arithmetic/presentations/flash-anzan/dials'
import { FLASH_STEPS } from '@/lib/curriculum/parts/arithmetic/presentations/flash-anzan/levels'
import {
  LISTENING_STEPS,
  listeningLevel,
} from '@/lib/curriculum/parts/arithmetic/presentations/listening/levels'
import { buildListeningPart } from '@/lib/curriculum/parts/arithmetic/presentations/listening/planner'
import { buildCountingPart, COUNTING_STEPS } from '@/lib/curriculum/parts/counting-by/planner'
import {
  buildMultiplyPart,
  MULTIPLY_STEPS,
  tooFewRodsOf,
} from '@/lib/curriculum/parts/multiply/planner'
import { buildDividePart, DIVIDE_STEPS } from '@/lib/curriculum/parts/divide/planner'
import type { KidFacts } from '@/lib/curriculum/parts/kind'
import { loadPlanners } from '@/lib/curriculum/parts/planner-registry'
import { partKinds } from '@/lib/curriculum/parts/registry'
import {
  buildTimesTablesPart,
  TIMES_TABLES_STEPS,
} from '@/lib/curriculum/parts/times-tables/planner'
import { weightsFromPlan } from '@/lib/curriculum/plan/practice-plan'
import { setPracticingSkills } from '@/lib/curriculum/progress-manager'
import { setPlanFields } from '@/lib/curriculum/row-cas'
import { getUserId } from '@/lib/viewer'

/**
 * A part a preset asks for, named by `(kind, presentation)` (practice-kinds
 * §4 K4). The session is built from a practice plan of these parts, equal
 * shares, a game after each (A28.2). K6a-1 plans arithmetic only, so a preset
 * names arithmetic's presentations.
 */
type PresetPart = (
  | {
      kind: 'arithmetic'
      presentation: 'abacus' | 'visualization' | 'linear' | 'flash_anzan' | 'listening'
    }
  | { kind: 'read_abacus'; presentation: 'static' }
  | { kind: 'friends'; presentation: 'quickfire' }
  | { kind: 'counting_by'; presentation: 'chain' }
) & {
  /** A game after the part (default true) */
  gameAfter?: boolean
  /** The kind's own settings for the part (a level nudge) */
  settings?: unknown
}

interface Preset {
  durationMinutes: number
  parts: readonly PresetPart[]
  overrideProblemsPerPart: number
  gameBreakSettings: GameBreakSettings
  /**
   * Skills a new debug kid practises beside basic +1, +2 and +3 (K9: Friends
   * of 5 and 10 opens only with a complement skill in practice)
   */
  extraSkills?: readonly string[]
  /**
   * The last part is replaced by a Listening part at this level, built
   * directly from the kid's practising skills (K10): no standing, no flag,
   * so a new debug kid can hear one. The dev route only.
   */
  listeningAt?: number
  /**
   * The last part is replaced by a Counting by part at this level, built
   * directly from the kid's practising skills and rods (counting by CB9): no
   * standing, no flag, so a new debug kid can count one. `countingItems` is
   * its stretches. The dev route only; the body's `countingAt` overrides it.
   */
  countingAt?: number
  countingItems?: number
  /**
   * The last part is replaced by a Times tables part at this level, built
   * directly (multiply-divide §12.2): no standing, no flag. The body's
   * `level` (1 to 7) and `items` (1 to 64) override it for this preset.
   */
  timesTablesAt?: number
  /**
   * The preset's Abacus, Visualize and Linear parts are built again at this
   * number size level (N9.3), through arithmetic's own build, with the kid
   * planted ready: their skills in practice taken as solid, no length rule.
   * No flag, no history, so a new debug kid gets wider problems. `sizeShare`
   * is the stretch share (the flag's `stretchShare`). The dev route only;
   * the body's `sizeLevel` overrides it.
   */
  sizeAt?: number
  sizeShare?: number
  /**
   * The last part is replaced by a Multiply part at this level on
   * `multiplyRods` rods (default the kid's), `multiplyItems` problems, built
   * directly from the kid's skills (multiply-divide §12.2): no standing, no
   * flag. The dev route only; the body's `multiplyAt` and `multiplyRods`
   * override them.
   */
  multiplyAt?: number
  multiplyRods?: number
  multiplyItems?: number
}

/**
 * The skills a debug kid needs for Multiply through level 8: the three
 * addition skills it opens on, and a ten-complement for the carries past
 * level 4 (amendment 11)
 */
const MULTIPLY_SKILLS = [
  'basic.directAddition',
  'basic.heavenBead',
  'basic.simpleCombinations',
  'tenComplements.9=10-1',
] as const

/**
 * The moves a level-1 Counting by chain reaches (by 2s and by 5s past 10 and
 * on, A39), so its stretches stay inside a debug kid's skills
 */
const COUNTING_SKILLS = [
  'basic.directAddition',
  'basic.heavenBead',
  'basic.simpleCombinations',
  'fiveComplements.1=5-4',
  'fiveComplements.2=5-3',
  'tenComplements.1=10-9',
  'tenComplements.2=10-8',
  'tenComplements.5=10-5',
] as const

/**
 * Read the abacus alone at a level whose picture hides, five pictures (A38):
 * how a grown-up sees the picture wait for the slide, hide after its time and
 * come back with Again, on a debug kid whose tries count for no one. The
 * part is planned only with `practice_kinds.read_abacus` on (it is, in
 * production); with it off the session has no part and the start fails.
 */
const readAbacusFlash = (level: 7 | 9) =>
  ({
    durationMinutes: 4,
    parts: [
      {
        kind: 'read_abacus',
        presentation: 'static',
        settings: { level: { level, at: '2000-01-01T00:00:00.000Z' } },
      },
    ],
    overrideProblemsPerPart: 5,
    gameBreakSettings: {
      enabled: false,
      maxDurationMinutes: 0,
      selectionMode: 'kid-chooses' as const,
      selectedGame: null,
      skipSetupPhase: true,
      useAdaptiveSelection: false,
    } satisfies GameBreakSettings,
  }) as const

/**
 * Debug presets for quick session creation
 */
const PRESETS = {
  /** 2 parts (abacus + visualization), 1 problem each, auto-start matching game break */
  'game-break': {
    durationMinutes: 2,
    parts: [
      { kind: 'arithmetic', presentation: 'abacus' },
      { kind: 'arithmetic', presentation: 'visualization' },
    ],
    overrideProblemsPerPart: 1,
    gameBreakSettings: {
      enabled: true,
      maxDurationMinutes: 2,
      selectionMode: 'auto-start' as const,
      selectedGame: 'matching',
      skipSetupPhase: true,
      useAdaptiveSelection: false,
    } satisfies GameBreakSettings,
  },
  /**
   * Abacus then Read the abacus (K7), two items each, a game break between
   * them. The read part is planned only with `practice_kinds.read_abacus` on.
   */
  'read-abacus': {
    durationMinutes: 4,
    parts: [
      { kind: 'arithmetic', presentation: 'abacus' },
      { kind: 'read_abacus', presentation: 'static' },
    ],
    overrideProblemsPerPart: 2,
    gameBreakSettings: {
      enabled: true,
      maxDurationMinutes: 2,
      selectionMode: 'auto-start' as const,
      selectedGame: 'matching',
      skipSetupPhase: true,
      useAdaptiveSelection: false,
    } satisfies GameBreakSettings,
  },
  /**
   * Abacus, Read the abacus, Visualize (K7): two items each, the order every
   * real plan has them in, for the dots' numbering across kinds.
   */
  'read-abacus-three': {
    durationMinutes: 6,
    parts: [
      { kind: 'arithmetic', presentation: 'abacus' },
      { kind: 'read_abacus', presentation: 'static' },
      { kind: 'arithmetic', presentation: 'visualization' },
    ],
    overrideProblemsPerPart: 2,
    gameBreakSettings: {
      enabled: true,
      maxDurationMinutes: 2,
      selectionMode: 'auto-start' as const,
      selectedGame: 'matching',
      skipSetupPhase: true,
      useAdaptiveSelection: false,
    } satisfies GameBreakSettings,
  },
  /**
   * Abacus straight into Read the abacus at level 5 (K7): no game between
   * them, so the part transition covers the first read item, whose picture
   * hides 3 s after the kid can see it.
   */
  'read-abacus-level5': {
    durationMinutes: 4,
    parts: [
      { kind: 'arithmetic', presentation: 'abacus', gameAfter: false },
      {
        kind: 'read_abacus',
        presentation: 'static',
        settings: { level: { level: 5, at: '2000-01-01T00:00:00.000Z' } },
      },
    ],
    overrideProblemsPerPart: 2,
    gameBreakSettings: {
      enabled: true,
      maxDurationMinutes: 2,
      selectionMode: 'auto-start' as const,
      selectedGame: 'matching',
      skipSetupPhase: true,
      useAdaptiveSelection: false,
    } satisfies GameBreakSettings,
  },
  /** Read the abacus alone, hidden after 2 seconds (level 7; the route's test holds the time) */
  'read-abacus-2s': readAbacusFlash(7),
  /** Read the abacus alone, hidden after 1 second (level 9) */
  'read-abacus-1s': readAbacusFlash(9),
  /**
   * Abacus, a game, then Flash at level 3 (K8): two items each. Flash is
   * planned only with `practice_kinds.flash_anzan` on and for a kid with
   * linear-ready skills (`playerId`: a seeded one).
   */
  flash: {
    durationMinutes: 4,
    parts: [
      { kind: 'arithmetic', presentation: 'abacus' },
      {
        kind: 'arithmetic',
        presentation: 'flash_anzan',
        settings: { level: { level: 3, at: '2000-01-01T00:00:00.000Z' } },
      },
    ],
    overrideProblemsPerPart: 2,
    gameBreakSettings: {
      enabled: true,
      maxDurationMinutes: 2,
      selectionMode: 'auto-start' as const,
      selectedGame: 'matching',
      skipSetupPhase: true,
      useAdaptiveSelection: false,
    } satisfies GameBreakSettings,
  },
  /**
   * Abacus straight into Flash at level 3 (K8): no game between them, so the
   * part transition covers the first flash, which starts only once the kid
   * can see it.
   */
  'flash-no-game': {
    durationMinutes: 4,
    parts: [
      { kind: 'arithmetic', presentation: 'abacus', gameAfter: false },
      {
        kind: 'arithmetic',
        presentation: 'flash_anzan',
        settings: { level: { level: 3, at: '2000-01-01T00:00:00.000Z' } },
      },
    ],
    overrideProblemsPerPart: 2,
    gameBreakSettings: {
      enabled: true,
      maxDurationMinutes: 2,
      selectionMode: 'auto-start' as const,
      selectedGame: 'matching',
      skipSetupPhase: true,
      useAdaptiveSelection: false,
    } satisfies GameBreakSettings,
  },
  /**
   * Abacus, a game, then Friends of 5 and 10 at level 2 (K9): three items
   * each. Friends is planned only with `practice_kinds.friends` on; a new
   * debug kid practises a friends-of-5 skill for it.
   */
  friends: {
    durationMinutes: 4,
    parts: [
      { kind: 'arithmetic', presentation: 'abacus' },
      {
        kind: 'friends',
        presentation: 'quickfire',
        settings: { level: { level: 2, at: '2000-01-01T00:00:00.000Z' } },
      },
    ],
    overrideProblemsPerPart: 3,
    gameBreakSettings: {
      enabled: true,
      maxDurationMinutes: 2,
      selectionMode: 'auto-start' as const,
      selectedGame: 'matching',
      skipSetupPhase: true,
      useAdaptiveSelection: false,
    } satisfies GameBreakSettings,
    extraSkills: ['fiveComplements.4=5-1'],
  },
  /**
   * Abacus, Friends at level 2, Visualize (K9): two items each, for the
   * numbering across kinds.
   */
  'friends-three': {
    durationMinutes: 6,
    parts: [
      { kind: 'arithmetic', presentation: 'abacus' },
      {
        kind: 'friends',
        presentation: 'quickfire',
        settings: { level: { level: 2, at: '2000-01-01T00:00:00.000Z' } },
      },
      { kind: 'arithmetic', presentation: 'visualization' },
    ],
    overrideProblemsPerPart: 2,
    gameBreakSettings: {
      enabled: true,
      maxDurationMinutes: 2,
      selectionMode: 'auto-start' as const,
      selectedGame: 'matching',
      skipSetupPhase: true,
      useAdaptiveSelection: false,
    } satisfies GameBreakSettings,
    extraSkills: ['fiveComplements.4=5-1'],
  },
  /**
   * Friends alone at level 2, 24 items, both targets (K9): a long part, for
   * the progress marks and the summary on a phone.
   */
  'friends-long': {
    durationMinutes: 2,
    parts: [
      {
        kind: 'friends',
        presentation: 'quickfire',
        gameAfter: false,
        settings: { level: { level: 2, at: '2000-01-01T00:00:00.000Z' } },
      },
    ],
    overrideProblemsPerPart: 24,
    gameBreakSettings: {
      enabled: true,
      maxDurationMinutes: 2,
      selectionMode: 'auto-start' as const,
      selectedGame: 'matching',
      skipSetupPhase: true,
      useAdaptiveSelection: false,
    } satisfies GameBreakSettings,
    extraSkills: ['fiveComplements.4=5-1', 'tenComplements.9=10-1'],
  },
  /**
   * Abacus, a game, then Listening at level 3 (K10): two items each. The
   * Listening part is built directly (`listeningAt`), whatever the kid's
   * standing; the visualization part only holds its place in the plan.
   */
  listening: {
    durationMinutes: 4,
    parts: [
      { kind: 'arithmetic', presentation: 'abacus' },
      { kind: 'arithmetic', presentation: 'visualization' },
    ],
    overrideProblemsPerPart: 2,
    listeningAt: 3,
    gameBreakSettings: {
      enabled: true,
      maxDurationMinutes: 2,
      selectionMode: 'auto-start' as const,
      selectedGame: 'matching',
      skipSetupPhase: true,
      useAdaptiveSelection: false,
    } satisfies GameBreakSettings,
  },
  /**
   * Abacus (two problems), a game, then Counting by at level 1, three
   * stretches (counting by CB9). The Counting by part is built directly
   * (`countingAt`), whatever the flag and the kid's standing; the
   * visualization part only holds its place in the plan. The debug kid
   * practises the moves a level-1 chain of three stretches reaches.
   */
  'counting-by': {
    durationMinutes: 6,
    parts: [
      { kind: 'arithmetic', presentation: 'abacus' },
      { kind: 'arithmetic', presentation: 'visualization' },
    ],
    overrideProblemsPerPart: 2,
    countingAt: 1,
    countingItems: 3,
    gameBreakSettings: {
      enabled: true,
      maxDurationMinutes: 2,
      selectionMode: 'auto-start' as const,
      selectedGame: 'matching',
      skipSetupPhase: true,
      useAdaptiveSelection: false,
    } satisfies GameBreakSettings,
    extraSkills: COUNTING_SKILLS,
  },
  /**
   * Multiply alone at level 5 on 4 rods, four problems, no game
   * (multiply-divide §12.2): built directly in the place the abacus part
   * holds, whatever the flag and the kid's standing.
   */
  multiply: {
    durationMinutes: 4,
    parts: [{ kind: 'arithmetic', presentation: 'abacus', gameAfter: false }],
    overrideProblemsPerPart: 1,
    multiplyAt: 5,
    multiplyRods: 4,
    multiplyItems: 4,
    gameBreakSettings: {
      enabled: false,
      maxDurationMinutes: 2,
      selectionMode: 'auto-start' as const,
      selectedGame: 'matching',
      skipSetupPhase: true,
      useAdaptiveSelection: false,
    } satisfies GameBreakSettings,
    extraSkills: MULTIPLY_SKILLS,
  },
  /**
   * Counting by alone at level 1, eight stretches, ten minutes (CB9): a
   * long part, built directly in the place the abacus part holds.
   */
  'counting-by-long': {
    durationMinutes: 10,
    parts: [{ kind: 'arithmetic', presentation: 'abacus', gameAfter: false }],
    overrideProblemsPerPart: 1,
    countingAt: 1,
    countingItems: 8,
    gameBreakSettings: {
      enabled: true,
      maxDurationMinutes: 2,
      selectionMode: 'auto-start' as const,
      selectedGame: 'matching',
      skipSetupPhase: true,
      useAdaptiveSelection: false,
    } satisfies GameBreakSettings,
    extraSkills: COUNTING_SKILLS,
  },
  /**
   * Abacus, a 1-minute game, then Visualize: four problems each. The retry
   * and do-over browser checks (`e2e/retry-redo-attribution.spec.ts`) play
   * with slots 0 to 2 of the first part; the fourth keeps a problem after
   * them, so "the rest of the part" is never empty and the 503 check's
   * queued answer is not the one that ends the part.
   */
  'retry-attribution': {
    durationMinutes: 2,
    parts: [
      { kind: 'arithmetic', presentation: 'abacus' },
      { kind: 'arithmetic', presentation: 'visualization' },
    ],
    overrideProblemsPerPart: 4,
    gameBreakSettings: {
      enabled: true,
      maxDurationMinutes: 1,
      selectionMode: 'auto-start' as const,
      selectedGame: 'matching',
      skipSetupPhase: true,
      useAdaptiveSelection: false,
    } satisfies GameBreakSettings,
  },
  /**
   * Times tables alone at level 1, two minutes, no game break
   * (multiply-divide §12.2): built directly in the place the abacus part
   * holds, whatever the flag and the standing. Its lines come from the kid's
   * own history (shaky lines three times a pass); the body's `level` and
   * `items` set the level and the count.
   */
  'times-tables': {
    durationMinutes: 2,
    parts: [{ kind: 'arithmetic', presentation: 'abacus', gameAfter: false }],
    overrideProblemsPerPart: 1,
    timesTablesAt: 1,
    gameBreakSettings: {
      enabled: false,
      maxDurationMinutes: 0,
      selectionMode: 'kid-chooses' as const,
      selectedGame: null,
      skipSetupPhase: true,
      useAdaptiveSelection: false,
    } satisfies GameBreakSettings,
  },
  /**
   * Abacus alone at number size level 1, four problems, two of them stretch
   * problems into 3-digit numbers (N9.3; the 2nd and the 4th, purposes
   * unshuffled), the part's `size` written; no game break. Built through
   * arithmetic's own build (`sizeAt`), whatever the flag.
   */
  'number-size': {
    durationMinutes: 2,
    parts: [{ kind: 'arithmetic', presentation: 'abacus', gameAfter: false }],
    overrideProblemsPerPart: 4,
    sizeAt: 1,
    sizeShare: 0.5,
    gameBreakSettings: {
      enabled: false,
      maxDurationMinutes: 0,
      selectionMode: 'kid-chooses' as const,
      selectedGame: null,
      skipSetupPhase: true,
      useAdaptiveSelection: false,
    } satisfies GameBreakSettings,
  },
  /**
   * Abacus, Visualize and Linear at number size (N9.3), one problem each, no
   * game break: Visualize and Linear go wider only behind Abacus, as in
   * production, so `sizeLevel: 2` here builds all three 3-digit. Linear runs
   * only for a kid it is ready for.
   */
  'number-size-trio': {
    durationMinutes: 3,
    parts: [
      { kind: 'arithmetic', presentation: 'abacus', gameAfter: false },
      { kind: 'arithmetic', presentation: 'visualization', gameAfter: false },
      { kind: 'arithmetic', presentation: 'linear', gameAfter: false },
    ],
    overrideProblemsPerPart: 1,
    sizeAt: 1,
    sizeShare: 0.5,
    gameBreakSettings: {
      enabled: false,
      maxDurationMinutes: 0,
      selectionMode: 'kid-chooses' as const,
      selectedGame: null,
      skipSetupPhase: true,
      useAdaptiveSelection: false,
    } satisfies GameBreakSettings,
  },
  /**
   * Divide alone, 2 minutes, no game break (multiply-divide §12.2), built
   * directly in the place the abacus part holds. Body options: `level`
   * (1 … 10), `rods` (1 … 21), `facts` (`{ learned?, practising? }`).
   */
  divide: {
    durationMinutes: 2,
    parts: [{ kind: 'arithmetic', presentation: 'abacus', gameAfter: false }],
    overrideProblemsPerPart: 1,
    gameBreakSettings: {
      enabled: false,
      maxDurationMinutes: 0,
      selectionMode: 'kid-chooses' as const,
      selectedGame: null,
      skipSetupPhase: true,
      useAdaptiveSelection: false,
    } satisfies GameBreakSettings,
  },
  /** 1 part (abacus only), 1 problem, no game break */
  minimal: {
    durationMinutes: 1,
    parts: [{ kind: 'arithmetic', presentation: 'abacus' }],
    overrideProblemsPerPart: 1,
    gameBreakSettings: {
      enabled: false,
      maxDurationMinutes: 0,
      selectionMode: 'kid-chooses' as const,
      selectedGame: null,
      skipSetupPhase: true,
      useAdaptiveSelection: false,
    } satisfies GameBreakSettings,
  },
} as const satisfies Record<string, Preset>

type PresetName = keyof typeof PRESETS

/** A practice plan of parts, equal shares, a game after each unless the part says not. */
function planOf(
  parts: readonly { kind: string; presentation: string; gameAfter?: boolean; settings?: unknown }[]
): PracticePlan {
  return {
    parts: parts.map((part) => ({
      kind: part.kind,
      presentation: part.presentation,
      share: 1,
      gameAfter: part.gameAfter ?? true,
      ...(part.settings !== undefined ? { settings: part.settings } : {}),
    })),
  }
}

/** A paced presentation's session the dev route can seed (K10: start-screen photos) */
interface SeededSession {
  presentation: 'flash_anzan' | 'listening'
  level: number
  /**
   * Flash only (A47): a session on the dials, its part's run everyday at
   * these dials with the level found when it completed (the start screen's
   * "Found on"); `level` is then the old level nearest them
   */
  dials?: FlashDials
}

/** Each seedable ladder's steps: a level outside its ladder is refused */
const SEEDABLE_STEPS: Record<SeededSession['presentation'], number> = {
  flash_anzan: FLASH_STEPS,
  listening: LISTENING_STEPS,
}

/** The sessions asked for, or why they cannot be (a 400) */
function seededSessionsOf(value: unknown): { sessions: SeededSession[] } | { error: string } {
  if (value === undefined) return { sessions: [] }
  if (!Array.isArray(value)) return { error: 'seedPacedHistory must be a list' }
  const sessions: SeededSession[] = []
  for (const v of value) {
    const presentation = (v as { presentation?: unknown })?.presentation
    const sentDials = (v as { dials?: unknown })?.dials
    if (presentation !== 'flash_anzan' && presentation !== 'listening') {
      return { error: `seedPacedHistory: no ladder to seed for ${JSON.stringify(presentation)}` }
    }
    if (sentDials !== undefined) {
      const dials = presentation === 'flash_anzan' ? parseFlashDials(sentDials) : null
      if (!dials) {
        return {
          error: `seedPacedHistory: no dials ${JSON.stringify(sentDials)} for ${presentation}`,
        }
      }
      sessions.push({ presentation, level: legacyLevelOf(dials), dials })
      continue
    }
    const level = (v as { level?: unknown })?.level
    const steps = SEEDABLE_STEPS[presentation]
    if (typeof level !== 'number' || !Number.isInteger(level) || level < 1 || level > steps) {
      return {
        error: `seedPacedHistory: ${presentation} has levels 1 to ${steps}, not ${JSON.stringify(level)}`,
      }
    }
    sessions.push({ presentation, level })
  }
  return { sessions }
}

/**
 * Completed sessions of one paced part each (oldest first, a day apart, the
 * last yesterday), every first try of ten right at the level given, so each
 * moves that ladder one level up from it (K10: Flash's level opens
 * Listening; three at the top look mastered).
 */
async function seedPacedSessions(playerId: string, sessions: readonly SeededSession[]) {
  const day = 24 * 60 * 60 * 1000
  for (const [i, seeded] of sessions.entries()) {
    const at = new Date(Date.now() - (sessions.length - i) * day)
    const id = `debug-paced-${playerId}-${i}-${at.getTime()}`
    const slots = Array.from({ length: 10 }, (_, index) => ({
      slotId: `${id}-s${index}`,
      index,
      purpose: 'focus' as const,
      constraints: {},
      problem: { terms: [index + 1, 2], answer: index + 3, skillsRequired: ['basic.+2'] },
    }))
    const part = {
      kind: 'arithmetic',
      partNumber: 1,
      type: seeded.presentation,
      presentation: seeded.presentation,
      format: 'vertical',
      useAbacus: false,
      estimatedMinutes: 2,
      slots,
      ...(seeded.dials
        ? {
            pacing: { perTermMs: seeded.dials.perTermMs },
            flash: everydayRunOf(seeded.dials, boundsOf([]), {
              lastHarder: null,
              next: 'numbers',
              foundAt: at.toISOString(),
            }),
          }
        : { level: seeded.level }),
    }
    const results = slots.map((slot) => ({
      tryId: `${slot.slotId}-t`,
      kind: 'first',
      round: 0,
      partNumber: 1,
      slotIndex: slot.index,
      slotId: slot.slotId,
      problem: slot.problem,
      studentAnswer: slot.problem.answer,
      isCorrect: true,
      responseTimeMs: 3000,
      skillsExercised: [],
      usedOnScreenAbacus: false,
      timestamp: at,
      hadHelp: false,
      incorrectAttempts: 0,
      payload: {
        kind: 'arithmetic',
        presentation: seeded.presentation,
        ...(seeded.dials
          ? { flash: seeded.dials, pacing: { perTermMs: seeded.dials.perTermMs } }
          : { level: seeded.level }),
      },
    }))
    await db.insert(schema.sessionPlans).values({
      id,
      playerId,
      targetDurationMinutes: 2,
      estimatedProblemCount: 10,
      avgTimePerProblemSeconds: 10,
      parts: [part] as never,
      summary: { totalProblemCount: 10 } as never,
      masteredSkillIds: [],
      status: 'completed',
      currentPartIndex: 1,
      results: results as never,
      createdAt: at,
      approvedAt: at,
      startedAt: at,
      completedAt: at,
    })
  }
}

/** The rods a debug Divide part may be built with (the identity record's own range) */
const DIVIDE_DEBUG_MAX_RODS = 21

/** The `divide` preset's options: the level, the rods the part is built with, the facts' skills */
interface DivideDebugOptions {
  level: number
  rods?: number
  learned?: string[]
  practising?: string[]
}

const isIntIn = (v: unknown, lo: number, hi: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi

const isIds = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((s) => typeof s === 'string')

/**
 * The body's options for the `divide` preset (multiply-divide §12.2), or the
 * 400's message: `level` (1 … 10), `rods` (1 … 21, the value the part is
 * built with; the kid's own setting is not touched), `facts`
 * (`{ learned?, practising? }`, skill ids that drive the generator; `solid`,
 * the old name of `learned`, is still read)
 */
function divideDebugOptionsOf(body: {
  level?: unknown
  rods?: unknown
  facts?: unknown
}): DivideDebugOptions | { error: string } {
  if (body.level !== undefined && !isIntIn(body.level, 1, DIVIDE_STEPS)) {
    return { error: `level: Divide has levels 1 to ${DIVIDE_STEPS}` }
  }
  if (body.rods !== undefined && !isIntIn(body.rods, 1, DIVIDE_DEBUG_MAX_RODS)) {
    return { error: `rods: 1 to ${DIVIDE_DEBUG_MAX_RODS}` }
  }
  const facts = body.facts
  const shape = 'facts: { learned?: string[], practising?: string[] }'
  if (facts !== undefined) {
    if (typeof facts !== 'object' || facts === null || Array.isArray(facts)) return { error: shape }
    const { learned, solid, practising } = facts as Record<string, unknown>
    if (
      (learned !== undefined && !isIds(learned)) ||
      (solid !== undefined && !isIds(solid)) ||
      (practising !== undefined && !isIds(practising))
    ) {
      return { error: shape }
    }
  }
  const given = (facts ?? {}) as { learned?: string[]; solid?: string[]; practising?: string[] }
  // `solid` is `learned`'s old name: a caller written before the rename still works
  const learned = given.learned ?? given.solid
  const practising = given.practising
  return {
    level: (body.level as number | undefined) ?? 1,
    ...(body.rods !== undefined ? { rods: body.rods as number } : {}),
    ...(learned ? { learned } : {}),
    ...(practising ? { practising } : {}),
  }
}

/** The kid's facts with the `divide` preset's options laid over them */
function divideDebugFactsOf(facts: KidFacts, options: DivideDebugOptions): KidFacts {
  return {
    ...facts,
    ...(options.rods !== undefined ? { abacusRods: options.rods } : {}),
    ...(options.learned ? { learnedSkillIds: options.learned } : {}),
    ...(options.practising ? { practisingSkillIds: options.practising } : {}),
  }
}

/**
 * POST /api/debug/practice-session
 *
 * Creates a debug practice session atomically:
 * 1. Creates a debug player owned by the current viewer
 * 2. Initializes curriculum and enables basic skills
 * 3. Generates, approves, and starts a session with the specified preset
 * 4. Returns the player ID and redirect URL
 *
 * When `setupOnly: true`, skips session generation (steps 3-4) and returns
 * player info so the caller can open the StartPracticeModal instead.
 *
 * `?kind=&presentation=` replaces the preset's parts with that one part (a
 * registered `(kind, presentation)`; practice-kinds A28.10), keeping the
 * preset's length, count and breaks.
 *
 * `seedPacedHistory: [{ presentation: 'flash_anzan' | 'listening', level }]`
 * first adds completed sessions of those parts (K10: a Flash level for
 * Listening's standing, a held top level for its looks-mastered offer).
 * Only into the player this request creates: this route runs in production
 * for admins, so made-up history is never written into a real child (a
 * request naming `playerId` and asking for it is a 400), and a level
 * outside its ladder is a 400. A Flash entry may give `dials` instead of
 * `level` (`{ numbers, perTermMs, sums }`, A47): a session on the dials
 * whose level was found when it completed.
 *
 * `breaks: false` turns the preset's game breaks off for this session
 * (`true`, or leaving it out, keeps the preset's); anything but a boolean is
 * a 400.
 *
 * `countingAt: n` (1 to 9) replaces the last part with a Counting by part
 * at level n, built directly as the `counting-by` presets build theirs (no
 * flag, no standing); any other value is a 400.
 *
 * `preset: 'times-tables'` takes `level` (1 to 7) and `items` (1 to 64) for
 * its Times tables part; any other value is a 400.
 *
 * `sizeLevel: n` (1 to the size ladder's steps) builds the preset's Abacus,
 * Visualize and Linear parts at number size level n, as the `number-size`
 * preset builds its part (`buildSizedParts`, arithmetic's planner's own build; level 2: 3-digit numbers, no
 * stretch; Visualize and Linear only beside an Abacus part, as in
 * production: `number-size-trio`). With `playerId` it builds for that kid (a
 * seeded one: Linear runs only for a kid it is ready for), and that kid's
 * own ladder then counts the session: its stretch tries, once played, are
 * that kid's size history.
 *
 * `multiplyAt: n` (1 to 8) replaces the last part with a Multiply part at
 * level n, and `multiplyRods: r` (1 to 21, §12.2) builds it for r rods, as
 * the `multiply` preset builds its own (no flag, no standing; a level past
 * what the rods fit is held at the top they fit); any other value is a 400.
 * Rods too few for level 1 build no part: the last part stays, and the
 * answer's `multiplyNotBuilt` is the standing's sentence (MU7).
 */
export const POST = withAuth(
  async (req: NextRequest) => {
    try {
      const body = await req.json()
      const preset = (body.preset as PresetName) || 'game-break'
      const setupOnly = body.setupOnly === true
      const simulateFamilyTier = body.simulateFamilyTier !== false // default true
      const overrideProblemTerms = body.overrideProblemTerms as number[] | undefined

      if (!(preset in PRESETS)) {
        return NextResponse.json(
          { error: `Unknown preset: ${preset}. Available: ${Object.keys(PRESETS).join(', ')}` },
          { status: 400 }
        )
      }

      const countingAtBody = body.countingAt as unknown
      if (
        countingAtBody !== undefined &&
        (typeof countingAtBody !== 'number' ||
          !Number.isInteger(countingAtBody) ||
          countingAtBody < 1 ||
          countingAtBody > COUNTING_STEPS)
      ) {
        return NextResponse.json(
          { error: `countingAt: Counting by has levels 1 to ${COUNTING_STEPS}` },
          { status: 400 }
        )
      }

      // The times-tables preset's level and item count (multiply-divide §12.2)
      const timesTablesBody = { level: body.level as unknown, items: body.items as unknown }
      if (preset === 'times-tables') {
        const whole = (v: unknown, top: number) =>
          v === undefined || (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= top)
        if (!whole(timesTablesBody.level, TIMES_TABLES_STEPS)) {
          return NextResponse.json(
            { error: `level: Times tables has levels 1 to ${TIMES_TABLES_STEPS}` },
            { status: 400 }
          )
        }
        if (!whole(timesTablesBody.items, 64)) {
          return NextResponse.json({ error: 'items: 1 to 64' }, { status: 400 })
        }
      }

      const sizeLevelBody = body.sizeLevel as unknown
      if (
        sizeLevelBody !== undefined &&
        (typeof sizeLevelBody !== 'number' ||
          !Number.isInteger(sizeLevelBody) ||
          sizeLevelBody < 1 ||
          sizeLevelBody > SIZE_STEPS)
      ) {
        return NextResponse.json(
          { error: `sizeLevel: number size has levels 1 to ${SIZE_STEPS}` },
          { status: 400 }
        )
      }

      const multiplyAtBody = body.multiplyAt as unknown
      if (
        multiplyAtBody !== undefined &&
        (typeof multiplyAtBody !== 'number' ||
          !Number.isInteger(multiplyAtBody) ||
          multiplyAtBody < 1 ||
          multiplyAtBody > MULTIPLY_STEPS)
      ) {
        return NextResponse.json(
          { error: `multiplyAt: Multiply has levels 1 to ${MULTIPLY_STEPS}` },
          { status: 400 }
        )
      }
      const multiplyRodsBody = body.multiplyRods as unknown
      if (
        multiplyRodsBody !== undefined &&
        (typeof multiplyRodsBody !== 'number' ||
          !Number.isInteger(multiplyRodsBody) ||
          multiplyRodsBody < 1 ||
          multiplyRodsBody > 21)
      ) {
        return NextResponse.json(
          { error: 'multiplyRods: a whole number of rods, 1 to 21' },
          { status: 400 }
        )
      }

      const divideOptions = preset === 'divide' ? divideDebugOptionsOf(body) : null
      if (divideOptions && 'error' in divideOptions) {
        return NextResponse.json({ error: divideOptions.error }, { status: 400 })
      }
      if (body.breaks !== undefined && typeof body.breaks !== 'boolean') {
        return NextResponse.json({ error: 'breaks must be true or false' }, { status: 400 })
      }

      const seeded = seededSessionsOf(body.seedPacedHistory)
      if ('error' in seeded) {
        return NextResponse.json({ error: seeded.error }, { status: 400 })
      }
      if (typeof body.playerId === 'string' && seeded.sessions.length > 0) {
        return NextResponse.json(
          {
            error:
              'seedPacedHistory writes made-up sessions, so it is only for the debug player this request creates; leave out playerId to seed history',
          },
          { status: 400 }
        )
      }

      const config = PRESETS[preset]
      const gameBreakSettings: GameBreakSettings =
        body.breaks === false
          ? { ...config.gameBreakSettings, enabled: false }
          : config.gameBreakSettings
      const query = new URL(req.url).searchParams
      const onlyKind = query.get('kind')
      const onlyPresentation = query.get('presentation')
      if (onlyKind !== null || onlyPresentation !== null) {
        const registered =
          onlyKind !== null &&
          onlyPresentation !== null &&
          (partKinds.get(onlyKind)?.presentations.has(onlyPresentation) ?? false)
        if (!registered) {
          return NextResponse.json(
            { error: `Unknown part: ${onlyKind ?? '?'}:${onlyPresentation ?? '?'}` },
            { status: 400 }
          )
        }
      }
      const practicePlan = planOf(
        onlyKind && onlyPresentation
          ? [{ kind: onlyKind, presentation: onlyPresentation }]
          : config.parts
      )

      // 1. Get current viewer's database user ID
      const userId = await getUserId()

      // 2. Create debug player, or take the viewer's own (`playerId`: a
      //    seeded student, whose skills and history the session is built
      //    on as they are; K8's Flash needs a kid with linear-ready skills)
      const existingPlayerId = typeof body.playerId === 'string' ? body.playerId : null
      let player: typeof schema.players.$inferSelect
      if (existingPlayerId) {
        const [link] = await db
          .select()
          .from(parentChild)
          .where(
            and(
              eq(parentChild.parentUserId, userId),
              eq(parentChild.childPlayerId, existingPlayerId)
            )
          )
          .limit(1)
        const [own] = link
          ? await db
              .select()
              .from(schema.players)
              .where(eq(schema.players.id, existingPlayerId))
              .limit(1)
          : []
        if (!own) {
          return NextResponse.json(
            { error: `Not your player: ${existingPlayerId}` },
            { status: 404 }
          )
        }
        player = own
      } else {
        ;[player] = await db
          .insert(schema.players)
          .values({
            userId,
            name: `Debug-${Date.now()}`,
            emoji: '🐛',
            color: '#ff6b6b',
            isActive: false,
            isExpungeable: true,
            familyCode: generateFamilyCode(),
          })
          .returning()

        // 2b. Create parent-child relationship (required for access control)
        await db.insert(parentChild).values({
          parentUserId: userId,
          childPlayerId: player.id,
        })
      }

      // 2c. Ensure the user has a family subscription for debug testing
      if (simulateFamilyTier) {
        const existing = await db
          .select()
          .from(subscriptions)
          .where(eq(subscriptions.userId, userId))
          .limit(1)

        if (existing.length === 0) {
          await db.insert(subscriptions).values({
            userId,
            stripeCustomerId: `cus_debug_${Date.now()}`,
            stripeSubscriptionId: `sub_debug_${Date.now()}`,
            plan: 'family',
            status: 'active',
            currentPeriodEnd: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
          })
        } else if (existing[0].plan !== 'family' || existing[0].status !== 'active') {
          await db
            .update(subscriptions)
            .set({ plan: 'family', status: 'active' })
            .where(eq(subscriptions.userId, userId))
        }
      }

      if (!existingPlayerId) {
        // 3. Initialize curriculum
        await initializeStudent(player.id)

        // 4. Enable basic skills
        const extraSkills: readonly string[] = 'extraSkills' in config ? config.extraSkills : []
        await setPracticingSkills(player.id, ['basic.+1', 'basic.+2', 'basic.+3', ...extraSkills])
      }

      // 4b. Seeded paced history (K10): only ever the player just created (refused above otherwise)
      if (!existingPlayerId) await seedPacedSessions(player.id, seeded.sessions)

      // If setupOnly, save preset config as player session preferences
      // so the StartPracticeModal initializes with the preset's settings
      if (setupOnly) {
        // An existing kid may already have preferences: replace them (K8 review F6)
        const prefs = {
          config: JSON.stringify({
            ...DEFAULT_SESSION_PREFERENCES,
            durationMinutes: config.durationMinutes,
            // The old dialog reads the weights; the plan is what Start runs
            partWeights: weightsFromPlan(practicePlan),
            plan: practicePlan,
            gameBreakEnabled: gameBreakSettings.enabled,
            gameBreakMinutes: gameBreakSettings.maxDurationMinutes,
            gameBreakSelectionMode: gameBreakSettings.selectionMode,
            gameBreakSelectedGame: gameBreakSettings.selectedGame,
            gameBreakEnabledGames: [...PRACTICE_APPROVED_GAMES],
          }),
          updatedAt: Date.now(),
        }
        await db
          .insert(playerSessionPreferences)
          .values({ playerId: player.id, ...prefs })
          .onConflictDoUpdate({ target: playerSessionPreferences.playerId, set: prefs })

        return NextResponse.json({
          playerId: player.id,
          playerName: player.name,
          preset,
          setupOnly: true,
        })
      }

      // 5. Generate session with preset config
      const plan = await generateSessionPlan({
        playerId: player.id,
        durationMinutes: config.durationMinutes,
        plan: practicePlan,
        planSource: 'debug',
        overrideProblemsPerPart: config.overrideProblemsPerPart,
        gameBreakSettings,
      })

      // 5a. A Listening part built directly in the last part's place (K10)
      const listeningAt = 'listeningAt' in config ? config.listeningAt : undefined
      if (listeningAt !== undefined) {
        const skills = await db
          .select()
          .from(schema.playerSkillMastery)
          .where(
            and(
              eq(schema.playerSkillMastery.playerId, player.id),
              eq(schema.playerSkillMastery.isPracticing, true)
            )
          )
        await setPlanFields(plan.id, (current) => {
          const last = current.parts.length - 1
          const held = current.parts[last]
          const listening = buildListeningPart(
            {
              part: { kind: 'arithmetic', presentation: 'listening', share: 1, gameAfter: true },
              firstPartNumber: held.partNumber,
              minutes: config.durationMinutes / current.parts.length,
              fraction: 1 / current.parts.length,
              level: {
                level: listeningAt,
                of: LISTENING_STEPS,
                label: listeningLevel(listeningAt).label,
                labels: [],
              },
            },
            skills,
            undefined,
            config.overrideProblemsPerPart
          )
          return {
            parts: current.parts.map((part, i) =>
              i === last ? ({ ...held, ...listening } as typeof part) : part
            ),
          }
        })
      }

      // 5b. A Counting by part built directly in the last part's place (CB9)
      const countingAt =
        (countingAtBody as number | undefined) ??
        ('countingAt' in config ? config.countingAt : undefined)
      if (countingAt !== undefined) {
        // The kid's facts as the planner's readers load them (arithmetic's
        // standing load: skills in practice, weak skills, rods)
        const { facts } = await loadPlanners(
          player.id,
          new Date(),
          undefined,
          (kind) => kind === 'arithmetic'
        )
        await setPlanFields(plan.id, (current) => {
          const last = current.parts.length - 1
          const held = current.parts[last]
          const counting = buildCountingPart({
            level: countingAt,
            minutes: config.durationMinutes / current.parts.length,
            partNumber: held.partNumber,
            gameAfter: held.gameAfter,
            facts,
            itemCount: 'countingItems' in config ? config.countingItems : undefined,
          })
          return {
            parts: current.parts.map((part, i) =>
              i === last ? (counting as unknown as typeof part) : part
            ),
          }
        })
      }

      // 5c. A Times tables part built directly in the last part's place (multiply-divide §12.2)
      const timesTablesAt =
        'timesTablesAt' in config
          ? ((timesTablesBody.level as number | undefined) ?? config.timesTablesAt)
          : undefined
      if (timesTablesAt !== undefined) {
        // The kid's own table facts, as Times tables' planner publishes them
        const { facts } = await loadPlanners(
          player.id,
          new Date(),
          undefined,
          (kind) => kind === 'times_tables'
        )
        await setPlanFields(plan.id, (current) => {
          const last = current.parts.length - 1
          const held = current.parts[last]
          const timesTables = buildTimesTablesPart({
            level: timesTablesAt,
            minutes: config.durationMinutes / current.parts.length,
            partNumber: held.partNumber,
            gameAfter: held.gameAfter ?? false,
            shaky: facts.tableFacts?.shaky,
            itemCount: timesTablesBody.items as number | undefined,
          })
          return {
            parts: current.parts.map((part, i) =>
              i === last ? (timesTables as unknown as typeof part) : part
            ),
          }
        })
      }

      // 5d. The Abacus, Visualize and Linear parts at a number size level (N9.3)
      const sizeAt =
        (sizeLevelBody as number | undefined) ?? ('sizeAt' in config ? config.sizeAt : undefined)
      if (sizeAt !== undefined) {
        const held = (await getSessionPlan(plan.id))?.parts ?? plan.parts
        const sized = await buildSizedParts(player.id, held, {
          level: sizeAt,
          share: 'sizeShare' in config ? config.sizeShare : undefined,
          durationMinutes: config.durationMinutes,
          problemsPerPart: config.overrideProblemsPerPart,
        })
        await setPlanFields(plan.id, (current) => ({
          parts: current.parts.map((part) => sized.get(part.partNumber) ?? part),
        }))
      }

      // 5e. A Multiply part built directly in the last part's place (§12.2)
      const multiplyAt =
        (multiplyAtBody as number | undefined) ??
        ('multiplyAt' in config ? config.multiplyAt : undefined)
      let multiplyNotBuilt: string | undefined
      if (multiplyAt !== undefined) {
        const { facts } = await loadPlanners(
          player.id,
          new Date(),
          undefined,
          (kind) => kind === 'arithmetic'
        )
        const rods =
          (multiplyRodsBody as number | undefined) ??
          ('multiplyRods' in config ? config.multiplyRods : undefined) ??
          facts.abacusRods
        // Never an empty part: too few rods for level 1 leaves the last part
        multiplyNotBuilt = tooFewRodsOf({ ...facts, abacusRods: rods }, player.name)
        if (multiplyNotBuilt === undefined)
          await setPlanFields(plan.id, (current) => {
            const last = current.parts.length - 1
            const held = current.parts[last]
            const multiply = buildMultiplyPart({
              level: multiplyAt,
              minutes: config.durationMinutes / current.parts.length,
              partNumber: held.partNumber,
              gameAfter: held.gameAfter,
              facts: { ...facts, abacusRods: rods },
              itemCount: 'multiplyItems' in config ? config.multiplyItems : undefined,
            })
            return {
              parts: current.parts.map((part, i) =>
                i === last ? (multiply as unknown as typeof part) : part
              ),
            }
          })
      }

      // 5f. A Divide part built directly in the last part's place (multiply-divide §12.2)
      if (divideOptions) {
        const { facts } = await loadPlanners(
          player.id,
          new Date(),
          undefined,
          (kind) => kind === 'arithmetic'
        )
        await setPlanFields(plan.id, (current) => {
          const last = current.parts.length - 1
          const held = current.parts[last]
          const divide = buildDividePart({
            level: divideOptions.level,
            minutes: config.durationMinutes / current.parts.length,
            partNumber: held.partNumber,
            gameAfter: held.gameAfter,
            facts: divideDebugFactsOf(facts, divideOptions),
          })
          return {
            parts: current.parts.map((part, i) =>
              i === last ? (divide as unknown as typeof part) : part
            ),
          }
        })
      }

      // 5g. Override the first problem if custom terms were provided
      if (overrideProblemTerms && overrideProblemTerms.length > 0) {
        const customProblem: GeneratedProblem = {
          terms: overrideProblemTerms,
          answer: overrideProblemTerms.reduce((a, b) => a + b, 0),
          skillsRequired: [],
        }
        await setPlanFields(plan.id, (current) => ({
          parts: current.parts.map((part, i) =>
            i === 0
              ? {
                  ...part,
                  slots: part.slots.map((slot, j) =>
                    j === 0 ? { ...slot, problem: customProblem } : slot
                  ),
                }
              : part
          ),
        }))
      }

      // 6. Approve and start
      await approveSessionPlan(plan.id)
      await startSessionPlan(plan.id)

      // 7. Return redirect URL
      return NextResponse.json({
        playerId: player.id,
        sessionId: plan.id,
        preset,
        redirectUrl: `/practice/${player.id}?debug=1`,
        ...(multiplyNotBuilt !== undefined ? { multiplyNotBuilt } : {}),
      })
    } catch (error) {
      console.error('[debug/practice-session] Failed:', error)
      return NextResponse.json(
        { error: error instanceof Error ? error.message : 'Failed to create debug session' },
        { status: 500 }
      )
    }
  },
  { role: 'admin' }
)
