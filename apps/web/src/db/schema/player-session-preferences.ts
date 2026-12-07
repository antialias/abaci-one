import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { players } from './players'

/**
 * The practice plan (practice-kinds A28.1): saved with the kid and used until
 * a grown-up changes it. Parts in canonical order (A28.2a), one per
 * `(kind, presentation)`, so `${kind}:${presentation}` is a part's key.
 */
export interface PracticePlan {
  parts: PlanPart[]
}

export interface PlanPart {
  /** 'arithmetic' | 'read_abacus' | … */
  kind: string
  /** 'abacus' | 'visualization' | 'linear' | … */
  presentation: string
  /** > 0; minutes = durationMinutes × (share / Σ shares), the division first (A28.3) */
  share: number
  /** A game follows this part when breaks are on; ignored on the last part (A28.4) */
  gameAfter: boolean
  /** The kind's own (A28.7); absent = the kind's defaults */
  settings?: unknown
}

/** An offer a grown-up put away (A28.6): when, and whether for good (`times: 2`). */
export interface OfferPutAway {
  /** ISO time of the last "Not yet" / "Keep" */
  at: string
  times: 1 | 2
}

/**
 * Configuration stored in the player_session_preferences JSON config column.
 * These are the settings that persist between StartPracticeModal opens.
 */
export interface PlayerSessionPreferencesConfig {
  durationMinutes: number
  problemLengthPreference: 'shorter' | 'recommended' | 'longer'
  partWeights: { abacus: number; visualization: number; linear: number }
  purposeWeights: { focus: number; reinforce: number; review: number; challenge: number }
  shufflePurposes: boolean
  gameBreakEnabled: boolean
  gameBreakMinutes: number
  gameBreakSelectionMode: string
  gameBreakSelectedGame: string | null
  gameBreakDifficultyPreset: string | null
  /** Whether the selected game should use custom break-game settings instead of a preset. */
  gameBreakShowCustomize?: boolean
  /** Custom settings for the selected break game. */
  gameBreakCustomConfig?: Record<string, unknown>
  gameBreakEnabledGames?: string[]
  /** Optional narration level for kid-facing explanations. */
  kidLanguageStyle?: KidLanguageStyle
  /** Whether celebration songs are enabled for this student. Defaults to true when feature flag is on. */
  sessionSongEnabled?: boolean
  /** Preferred genre for celebration songs. 'shuffle' picks a fresh 2-3 genre mix each song, 'any' rotates single genres. */
  sessionSongGenre?: SessionSongGenre
  /**
   * The practice plan (A28.1). Absent = derived from `partWeights` at every
   * read; written on the first change. `partWeights` is then its projection,
   * what an older tab's dialog reads.
   */
  plan?: PracticePlan
  /** Offers put away, by `${kind}:${presentation}:${'ready' | 'mastered'}` (A28.6) */
  offersPutAway?: Record<string, OfferPutAway>
  /**
   * A grown-up's "Make it the focus" (practice-kinds A57): the kid's next
   * session leans on this one move. Written only by its own route
   * (`next-session-focus`); the general preferences PUT neither sets nor
   * drops it. Cleared when a session planned for it starts.
   */
  nextSessionFocus?: NextSessionFocus
}

/** One "Make it the focus" request (A57) */
export interface NextSessionFocus {
  /** Names this request; a started plan clears the stored one only when its ids match */
  id: string
  /** A known skill id, e.g. `tenComplements.6=10-4` */
  skillId: string
  /** The user who asked */
  requestedBy: string
  /** ISO time, the server's */
  requestedAt: string
}

export type KidLanguageStyle = 'simple' | 'standard' | 'classical'

/**
 * Song genre preference — any string is valid (custom genres supported).
 * Preset IDs are convenience values shown in the UI picker.
 */
export type SessionSongGenre = string

export const SESSION_SONG_GENRES: { id: string; label: string }[] = [
  { id: 'shuffle', label: 'Surprise Mix' },
  { id: 'any', label: 'Single Genre (rotate)' },
  // Pop / Electronic
  { id: 'pop', label: 'Pop' },
  { id: 'disco', label: 'Disco' },
  { id: 'edm', label: 'EDM' },
  { id: 'chiptune', label: '8-Bit' },
  // Soul / Groove
  { id: 'funk', label: 'Funk' },
  { id: 'hip-hop', label: 'Hip-Hop' },
  { id: 'reggae', label: 'Reggae' },
  { id: 'jazz', label: 'Jazz' },
  // World / Latin
  { id: 'afrobeat', label: 'Afrobeat' },
  { id: 'salsa', label: 'Salsa' },
  { id: 'bossa-nova', label: 'Bossa Nova' },
  { id: 'bollywood', label: 'Bollywood' },
  // Rock / Acoustic
  { id: 'rock', label: 'Rock' },
  { id: 'folk', label: 'Folk' },
  { id: 'country', label: 'Country' },
  // Fun / Theatrical
  { id: 'musical-theater', label: 'Broadway' },
  { id: 'marching-band', label: 'Marching Band' },
  { id: 'electro-swing', label: 'Electro Swing' },
]

export const DEFAULT_SESSION_PREFERENCES: PlayerSessionPreferencesConfig = {
  durationMinutes: 10,
  problemLengthPreference: 'recommended',
  partWeights: { abacus: 2, visualization: 1, linear: 0 },
  purposeWeights: { focus: 3, reinforce: 1, review: 1, challenge: 1 },
  shufflePurposes: true,
  gameBreakEnabled: true,
  gameBreakMinutes: 5,
  gameBreakSelectionMode: 'kid-chooses',
  gameBreakSelectedGame: null,
  gameBreakDifficultyPreset: 'medium',
  gameBreakShowCustomize: false,
  gameBreakCustomConfig: {},
  gameBreakEnabledGames: [],
}

/**
 * Player session preferences table - persists StartPracticeModal settings per student
 *
 * One row per player. Config is a JSON blob containing all persisted settings.
 * Cascade-deletes when the player is deleted.
 */
export const playerSessionPreferences = sqliteTable('player_session_preferences', {
  /** Player ID (primary key, FK → players) */
  playerId: text('player_id')
    .primaryKey()
    .references(() => players.id, { onDelete: 'cascade' }),

  /** JSON blob containing session preferences */
  config: text('config').notNull(),

  /** Timestamp of last update (unix ms) */
  updatedAt: integer('updated_at').notNull(),
})

export type PlayerSessionPreferences = typeof playerSessionPreferences.$inferSelect
export type NewPlayerSessionPreferences = typeof playerSessionPreferences.$inferInsert
