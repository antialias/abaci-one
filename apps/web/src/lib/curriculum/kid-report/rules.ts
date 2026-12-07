/**
 * Every number the per-kid report's rules use, with the rule in plain words
 * beside it. The owner decided these; they are not tuning knobs. The reading
 * (`reading.ts`) and the words (`words.ts`) take every number from here.
 */

/** Rule 1, one window: the kid's last this-many finished sessions with at least one answer */
export const WINDOW_SESSIONS = 20

/** "Newer ten / older ten": the window's newest this-many sessions, and the ones before them (at most this many) */
export const HALF_SESSIONS = 10

/** Rule 2, one minimum: a line speaks on this many answers or more; under that it says "not enough yet" */
export const MIN_ANSWERS = 20

/** Rule 3, one bar: a share of this or more is "yes" */
export const BAR_YES = 0.8
/** Rule 3, one bar: a share of this or more (and under `BAR_YES`) is "getting there"; under it "not yet" */
export const BAR_GETTING_THERE = 0.6

/** Rule 4: something "stands out" when it is more than this below what it is compared with */
export const STANDS_OUT_GAP = 0.2

/** Rule 5, hold: a share's mark moves only when its number is this far past the bar it crosses */
export const HOLD_SHARE = 0.03
/** Rule 5, hold: a seconds mark moves only when its number is this share of the bar past the bar it crosses */
export const HOLD_SECONDS_SHARE_OF_BAR = 0.05
/** Rule 5, hold: a move that stands out keeps standing out until its gap is under this (or it is no longer judged) */
export const KEEPS_STANDING_OUT_GAP = 0.15

/** Knows the moves: a move is judged when the sums with it and the sums without it each number this many or more */
export const MOVE_MIN_PER_GROUP = 20
/** Knows the moves: the line speaks when this many moves or more are judged */
export const MOVES_MIN_JUDGED = 5

/** Steady day to day: a session is judged when it has this many sums or more */
export const STEADY_MIN_SUMS_PER_SESSION = 10
/** Steady day to day: the line speaks when this many sessions or more are judged */
export const STEADY_MIN_JUDGED_SESSIONS = 10
/** Steady day to day: an off day is a session whose share right is more than this below the kid's usual */
export const OFF_DAY_GAP = STANDS_OUT_GAP

/** Quick: a median of this many seconds a number or less is "yes" */
export const QUICK_YES_SECONDS = 4
/** Quick: a median of this many seconds a number or less (and over `QUICK_YES_SECONDS`) is "getting there"; more is "not yet" */
export const QUICK_GETTING_THERE_SECONDS = 8
/** Quick: a try under this many seconds is ignored */
export const QUICK_MIN_TRY_SECONDS = 1
/** Quick: a try over this many seconds is ignored */
export const QUICK_MAX_TRY_SECONDS = 300

/**
 * Holds numbers in the head: Flash's first setting, the one every kid starts
 * on. While a kid has only ever answered Flash at this setting the line has no
 * mark. A try is at the first setting when it showed at most `numbers` numbers
 * and showed each for at least `perTermMs` (the old ladder's level 1 is 2
 * numbers at 1.5 s; the dials' easiest, A47, is 2 numbers at 2 s).
 */
export const FLASH_FIRST_SETTING = { numbers: 2, perTermMs: 1500 } as const

/**
 * Holds numbers in the head: THE PLACE THE BAR WILL BE SET. Null = no bar yet,
 * so the line never carries a mark, even past Flash's first setting. When the
 * owner sets one, put its two shares here; the line then speaks on
 * `MIN_ANSWERS` Flash answers and holds like the other share lines (rule 5).
 */
export const HOLDS_NUMBERS_BAR: { yes: number; gettingThere: number } | null = null

/** The presentations whose answers are sums */
export const SUM_PRESENTATIONS = ['abacus', 'visualization', 'linear'] as const
/** The sums the moves are read from */
export const MOVE_PRESENTATIONS = ['abacus', 'visualization'] as const
/** The sums Quick is read from */
export const QUICK_PRESENTATION = 'abacus'
/** The presentation whose answers are always clean to read (its pad never refuses a digit) */
export const ALWAYS_CLEAN_PRESENTATION = 'linear'
/** The presentation Holds numbers in the head is read from */
export const HOLDS_PRESENTATION = 'flash_anzan'

/** Float slack for comparing a computed share with a bar (0.8 - 0.6 is 0.20000000000000007) */
export const EPSILON = 1e-9
