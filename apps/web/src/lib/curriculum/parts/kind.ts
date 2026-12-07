/**
 * The part-kind contract (session architecture plan of record §1.2, D3).
 *
 * A session is `part, (break, part)*, end`. Structural code (the flow machine,
 * the try recorder, the report) knows a part only through this interface and
 * the registry (`registry.ts`); everything about what a part contains and how
 * its cursor moves lives in the kind's module (`arithmetic/` today).
 *
 * This file must stay free of any one kind's vocabulary: no problems, no
 * retry rounds, nothing a second kind would not have. A kind's module may
 * import it; it imports no kind.
 *
 * Phase 2 scope (§10 P2-1): `plan` and `reportContribution` are not on the
 * contract yet. Generation stays in `generateSessionPlan`, the report arrives
 * in Phase 4a. The recorder's half (`judge`, `evidenceOf`, `describe`,
 * `payloadOf`) is the practice-kinds plan's K1a (§1.3); the presentations,
 * the item list (`items`, `itemOf`), `roundsRemaining` and `presentationOf`
 * returning the `Presentation` are K3's, which retired `bktMode` (the mode
 * is the presentation's, `masteryModeOf`). The song's and the share card's
 * optional `storyOf` and `itemFacts` are K5b's. Planning (`PartPlanner`) is K6's.
 *
 * Client-safe: type-only.
 */

import type {
  StoredTry,
  TryEvidence,
  TryKind,
  TryOutcome,
  TryPayload,
} from '@/db/schema/session-plans'

/**
 * A stored part as structure sees it (§1.3). Absent `kind` is a part from
 * before kinds: arithmetic. `presentation` is written from K6 on; a part
 * without it has its kind's legacy field (`presentationOf` reads either).
 */
export interface StoredPart {
  kind?: string
  partNumber: number
  presentation?: string
  estimatedMinutes?: number
  /**
   * Whether a game follows this part when breaks are on (practice-kinds A28.4):
   * absent means true, as every part was before K6a-1. Ignored on the last part.
   */
  gameAfter?: boolean
}

/** One item of a part, in the order `items()` lists them (position = index; R9). */
export interface ItemRef {
  itemId: string
}

/** The try record as a kind sees it (a subset of the normalized `Try`, §2). */
export interface KindTry {
  /** The item the try answered */
  itemId: string
  kind: TryKind
  round: number
  practiceOnly: boolean
  isCorrect: boolean
}

/**
 * A recorded try as a kind reads its evidence and description from it: the
 * stored row, its outcome, and its payload completed by the kind's
 * `payloadOf` (a subset of the normalized `Try`, practice-kinds plan §1.3).
 * Worksheet and offline tries have no item in the plan, so a kind reads the
 * try, never the item (R9).
 */
export interface KindTryRecord {
  result: StoredTry
  outcome: TryOutcome
  payload: TryPayload
}

/**
 * Why a do-over is refused: the item is not the part's, it has no try yet, or
 * its answer was shown (a kind that divulges answers).
 */
export type DoOverRefusal = 'unknown_item' | 'no_try' | 'divulged'

/** Progress through one part: items done of items planned. */
export interface PartProgress {
  done: number
  total: number
}

/** The ledger's presentation axes for an attempt (§6). */
export interface AttemptPresentation {
  layer: string
  modality: string
  abacusAvailable: boolean
  input: string
}

/**
 * How a kind's items are shown and answered (practice-kinds plan §1.3, K1).
 * A kind has one or more (`PartKind.presentations`); a part names one.
 * Looked up by id across kinds in `parts/presentations.ts`. `Part` is the
 * kind's stored part, as in `PartKind`.
 */
export interface Presentation<Part extends StoredPart = StoredPart, S = unknown> {
  /** Stored on a try's evidence (`evidence.presentation`) and, from K3, on a part */
  id: string
  label: string
  emoji: string
  /** Where the part sits in a plan (A28.2a): abacus → head → sentences */
  family: Family
  /** The one sentence that says what the part is (A28.11 C20–C24) */
  sentence: string
  /** Minutes a part of it starts with when added to a plan (A28.3) */
  startingMinutes: number
  /**
   * The presentation's own settings (A28.7): what a plan part stores in
   * `settings`, and the kind's check of it. `parse` answers null for a value
   * it refuses; the server then keeps `defaults`. Absent = no settings.
   */
  settings?: PresentationSettings<S>
  /**
   * The mode this presentation's evidence counts toward, resolved at read
   * time (`masteryModeOf`), never stamped; null = its tries are not evidence
   */
  masteryMode: string | null
  /** The ledger's presentation axes (§3.4); data the adapter copies */
  axes: AttemptPresentation
  /** Whether the kid works this presentation on the physical abacus */
  needsPhysicalAbacus(part: Part): boolean
  /** false for a timed presentation: the shell never auto-pauses mid-item */
  autoPause: boolean
  /** Time-estimate multiplier; default 1 (moves here from `time-estimation.ts` in K6) */
  timeMultiplier?: number
  /**
   * Other names a screen shows the presentation by, where it is not
   * `label`/`emoji` (practice-kinds K5b, §8 A27): `compact` for the dots, the
   * plan overview and the HUD; `pause` for the pause screen. Absent: the
   * screen shows `label` and `emoji`.
   */
  styles?: Partial<Record<PresentationStyle, PresentationName>>
  /**
   * The server chooses each next item when a try is recorded (A47 Flash: its
   * kind's `afterTry` may make the next item anew), so the screen never
   * moves ahead to the item the plan held before: it holds for the try's
   * reply, as it holds for a skip. Absent = the screen may move ahead.
   */
  nextChosenAfterTry?: boolean
}

/** A presentation's settings and the check of what may be stored (A28.7). */
export interface PresentationSettings<S> {
  defaults: S
  parse(value: unknown): S | null
}

/**
 * The plan's families, in plan order (A28.2a): the parts on the abacus, the
 * parts in the head, the number sentences.
 */
export type Family = 'abacus' | 'head' | 'sentences'
export const FAMILY_ORDER: readonly Family[] = ['abacus', 'head', 'sentences']

/** Where a kid stands with one part of the plan (A28.5). */
export type Standing =
  | { state: 'ready' }
  | {
      state: 'not-yet'
      /** The locked sentence shown to a grown-up (A28.11 C40–C44) */
      reason: string
      /** Why, as a stable code the planner's trace and `skippedParts` carry */
      code: string
      progress?: { done: number; of: number }
      /**
       * The kid's rods, when they are what holds the part back (Multiply's
       * and Divide's too-few-rods): the start screen draws them with a
       * grown-up's control under the locked sentence. Additive, optional.
       */
      rods?: AbacusRods
    }
  | { state: 'looks-mastered'; detail: string }

/**
 * The rods of a kid's abacus as the server read them: how many, and whether
 * they are saved for this kid (`player_abacus_identity.columns`) or assumed
 * from the account's setting or the default 4 (`abacusRodsOf`).
 */
export interface AbacusRods {
  count: number
  saved: boolean
}

/** A kind's place on its ladder (A28.8); kinds without one have none. */
export interface LevelInfo {
  level: number
  of: number
  label: string
  /**
   * Every level's label, the first level's first (K7): the start screen names
   * a level a grown-up nudged to in this visit, before the server reads it
   */
  labels?: readonly string[]
  /**
   * The kind's whole account of how its level moves, or why it does not yet
   * (number size N6; Multiply and Divide will send theirs): the start screen's
   * `LevelPanel` draws it under the label in place of its fixed line ("Moves
   * up by itself after 9 right out of 10."), which a kind sending no note keeps.
   * It is about the level the server reported, so it is not shown beside a
   * different level a grown-up just chose in this visit; it returns with the
   * refetch after the save.
   */
  note?: string
  /**
   * The highest level a grown-up's Harder may set, when below `of` (a cap,
   * number size N6); absent means `of`. `LevelPanel` disables Harder there.
   */
  max?: number
  /**
   * The rods this ladder was worked out on, when the ladder depends on them
   * (Multiply, Divide, number size's Abacus). The start screen draws a line
   * for them with a grown-up's control to set the kid's rods, and names no
   * kind; absent draws none. Additive: an older bundle ignores it.
   */
  rods?: AbacusRods
  /**
   * A level made of several dials (A47): the start screen draws one stepper
   * row per dial in place of "Level n of m", Easier and Harder. `level`, `of`
   * and `label` stay filled for an older bundle. Additive and kind-blind.
   */
  dials?: readonly LevelDial[]
  /** The "find the level" switch and its words (A47); absent draws no switch */
  finding?: LevelFinding
}

/** One stepper row of a level made of several dials (A47). */
export interface LevelDial {
  /** The settings key the panel writes under `settings.dials` (opaque to the panel). */
  id: string
  /** The row's label, as shown: 'NUMBERS'. */
  label: string
  /** The value now (one of `options[].value`). */
  value: number
  /**
   * Every step in display order, minus side first; `offered: false` = this
   * kid's skills cannot make it, and its `why` is the grey line the panel
   * shows while that option stops a stepper ("More than 5 numbers need
   * harder sums."; review F6).
   */
  options: readonly { value: number; label: string; offered: boolean; why?: string }[]
}

/**
 * What the switch shows: a tinted box with a heading when on, one grey line
 * when off. The kid's name is the token `<Name>`, and a moment the token
 * `<Day:ISO>`, both filled by the panel (the day and month in the viewer's
 * own time zone, review F5).
 */
export interface LevelFindingText {
  on: boolean
  heading?: string
  text: string
}

export interface LevelFinding extends LevelFindingText {
  /** What to show at once, before the server answers, after a grown-up's tap in this visit. */
  after: { change: LevelFindingText; switchOn: LevelFindingText; switchOff: LevelFindingText }
}

/**
 * What one kind may tell another (A28.7), by name, here in the contract: no
 * kind imports another's folder. Arithmetic publishes the first (K7).
 */
export interface KidFacts {
  /**
   * The digits of the widest answer the kid has worked in arithmetic (its
   * recent counted tries); absent with none. Read the abacus places by it.
   */
  widestAnswerDigits?: number
  /**
   * The skill ids the kid practises in arithmetic (`practiceLevel` other
   * than `none`); absent with none. Friends of 5 and 10 takes its targets
   * from the complement skills among them (K9).
   */
  practisingSkillIds?: readonly string[]
  /**
   * The rods of the kid's abacus (number size N5): `abacusRodsOf` in
   * `lib/curriculum/abacus-rods.ts`: the kid's own "my abacus" columns
   * (`player_abacus_identity`), else the account's camera setting
   * (`abacus_settings.physical_abacus_columns`), else 4. Published by
   * arithmetic from both of its loads.
   */
  abacusRods?: number
  /**
   * Whether `abacusRods` is saved for this kid (the kid's own "my abacus"
   * row) rather than assumed from the account's setting or the default.
   * Published by arithmetic beside `abacusRods`; absent reads as not saved.
   */
  abacusRodsSaved?: boolean
  /**
   * The skill ids arithmetic counts as weak (counting by CB6.1), so a kind
   * aims at the same skills the arithmetic part does. The session load
   * publishes the weak skills the session itself targets (its
   * `sessionMode`'s when one supplies them, else `identifyWeakSkills` over
   * its BKT results); the standing load publishes
   * `identifyWeakSkills(bktResults)`. Absent where the load has none: no
   * weak skill, no BKT results, or a classic (non-adaptive) session.
   */
  weakSkillIds?: readonly string[]
  /**
   * The skill ids the kid has learned: every skill in practice with real
   * evidence that meets the entry policy's frontier requirement (mastery and
   * volume), whatever its stage (the linear-readiness explanation's
   * `learnedSkillIds`). Multiply and Divide open on their bead skills being
   * in it and draw problems from it (multiply-divide §4, §6). It is not
   * Linear's membership set (`readyBeforeVetoSkillIds`): that one also asks
   * recent accuracy over the problems holding a skill, which for a skill
   * every problem holds (`basic.directAddition`) is the kid's accuracy on
   * whole, harder problems, and answers "may it go into number sentences",
   * not "does the kid know this bead move". Published by arithmetic, whatever
   * the flags; absent when no skill is learned.
   */
  learnedSkillIds?: readonly string[]
  /**
   * The kuku facts by standing from the Times tables history, by line id
   * (`'3x4'`: 3 fours; both orders are lines): `known` = the last three
   * first tries of the line all right, `shaky` = at least one miss among
   * the line's newest three counted first tries; a line seen once or twice
   * and never missed is in neither (multiply-divide §4.1, amended
   * 2026-11-30). Absent without a history. Published by the
   * Times tables planner.
   */
  tableFacts?: { known: readonly string[]; shaky: readonly string[] }
  /**
   * Multiply's level on its ladder (`nextLevel`, no nudge); absent with no
   * Multiply history, which reads as 1 (multiply-divide §4.3). Published by
   * Multiply's planner; Divide opens on it.
   */
  multiplyLevel?: number
}

/** A presentation's name on screen. */
export interface PresentationName {
  label: string
  emoji: string
}

/**
 * Where a screen names a presentation other than by its `label` (K5b);
 * `summary` = the session summary's part headers (K7).
 */
export type PresentationStyle = 'compact' | 'pause' | 'summary'

/**
 * What a recorded try gives a story about it (the session song, practice-kinds
 * K5b), beyond its `describe` line. A kind whose items have a numeric answer
 * reports one; a kind without `storyOf` gives the song no problem moments.
 */
export interface TryStory {
  /** The answer the item asked for */
  answer: number
  /** What the kid answered, as the row stores it */
  kidAnswer: number
  /**
   * The skills the item asks for, in the kind's order (the try's own evidence
   * skills come from `evidenceOf`); may repeat, the reader dedupes
   */
  itemSkills: string[]
  /** How the item is worked, one kid-readable line per step */
  strategySteps: string[]
  /** How hard the item is, on the kind's scale; absent when unknown */
  complexity?: number
  /**
   * Help the kid used on this try that the kind tracks, by tag (arithmetic:
   * `'on-screen-abacus'`); the shared `hadHelp` is the row's
   */
  helpTags: string[]
}

/**
 * One item of a part as the share card and the observer's list state it
 * (K5b): its numbers and answer, and the plan's purpose for it.
 */
export interface ItemFacts {
  /** The numbers the item shows, in order (arithmetic: the problem's terms) */
  operands: number[]
  answer: number
  /**
   * How the operands combine; absent = `+`, a sum (every kind before
   * multiply-divide §11). `answer` is the product, or the quotient.
   */
  operator?: '×' | '÷'
  /** A division's remainder; absent = none */
  remainder?: number
  /** Why the planner chose the item (focus, review, a challenge…) */
  purpose?: string
}

/**
 * One kind of practice part.
 *
 * `Content` is what the plan stores for the part, `State` its cursor (opaque
 * to structure), `Item` what the student is shown next.
 */
export interface PartKind<Content, State, Item, Part extends StoredPart = StoredPart> {
  readonly id: string
  /** The kind's presentations by id, in offer order */
  readonly presentations: ReadonlyMap<string, Presentation<Part>>
  /** The part's content as stored in the plan */
  contentOf(part: Part): Content
  /** Whether a stored part can be played (replaces the old auto-abandon test) */
  isPlayable(content: Content): boolean
  /** The part's items in order: the dots, the planned count, per-item report rows */
  items(content: Content): ItemRef[]
  /** An item by id as the kind shows it, or null when the part has none */
  itemOf(content: Content, itemId: string): Item | null
  initialState(content: Content): State
  /** What the student is shown next; null when the part has nothing left to show */
  expectedItem(content: Content, state: State): Item | null
  /**
   * Whether the kid has been shown `itemId`'s answer, decided from the part's
   * tries alone, never from where its cursor stands (amendment A17). The
   * recorder stores a do-over of such an item practice-only when the kind
   * accepts it at all. The shared cursor's is `answerShownWith(maxRounds, roundsOf)`.
   */
  answerShown(tries: readonly KindTry[], itemId: string): boolean
  /** Whether a do-over of `itemId` may be recorded, given the part's tries so far */
  acceptsDoOver(content: Content, state: State, tries: readonly KindTry[], itemId: string): boolean
  /**
   * Why `acceptsDoOver` refuses, named in the recorder's 409 (K2, amendment
   * A12); null when it accepts. Default: the refusal is `not_accepted`.
   */
  whyNotDoOver?(
    content: Content,
    state: State,
    tries: readonly KindTry[],
    itemId: string
  ): DoOverRefusal | null
  /**
   * The state after a recorded try (`tries` = the part's tries before it).
   * The flow machine hands `t` with its stored record (its row, outcome and
   * payload, A48), so a kind may read what the try says of itself
   */
  applyTry(
    content: Content,
    state: State,
    tries: readonly KindTry[],
    t: KindTry & Partial<KindTryRecord>
  ): State
  /**
   * The state after a do-over recorded while its part is not the one being
   * practiced (a finished part, or any part during a transition or a break):
   * the kind updates what the try changes without moving its cursor. Returns
   * `state` itself when nothing changes. (Phase 3a, §10 P3a-3.)
   */
  applyTryAside(content: Content, state: State, tries: readonly KindTry[], t: KindTry): State
  /**
   * The part as it stands after a recorded try, for a kind that chooses what
   * comes next during the part (A47 Flash); null = unchanged. The flow
   * machine calls it in the try's own write, after `applyTry` (`state` is the
   * state after the try, `tries` the part's tries before it), and writes the
   * part it returns. Must hold no outside state: the write may run again.
   */
  afterTry?(
    part: Part,
    state: State,
    tries: readonly KindTry[],
    t: KindTry & KindTryRecord
  ): Part | null
  isDone(content: Content, state: State): boolean
  progress(content: Content, state: State, tries: readonly KindTry[]): PartProgress
  /**
   * Rounds still to come for `itemId` after a wrong try where it stands now;
   * 0 = a wrong try shows the answer (feedback's `showAnswer`, R9)
   */
  roundsRemaining(content: Content, state: State, itemId: string): number
  /** Whether `answer` is correct for `itemId` (only an answered try is judged) */
  judge(content: Content, itemId: string, answer: unknown): boolean
  /** What the try is evidence of; null = recorded, not counted */
  evidenceOf(part: Part, t: KindTryRecord): TryEvidence | null
  /** One line naming what the try answered, for MCP, the song and logs */
  describe(part: Part, t: KindTryRecord): string
  /**
   * What the kid answered as a screen prints it, when the row's number alone
   * does not say it (an answer in two boxes); null = the number says it.
   * Absent: every reader prints the row's number. The report's try row
   * carries it (`TryRow.answerText`), so a watcher shows what was typed.
   */
  answerTextOf?(t: KindTryRecord): string | null
  /**
   * The right answer as the kid's screen prints it, when the item's number
   * alone does not say it (`19 r 0` where the remainder box shows); null =
   * the number says it. Absent: readers print the item's answer as before.
   * The report's try row carries it (`TryRow.rightAnswerText`).
   */
  rightAnswerTextOf?(t: KindTryRecord): string | null
  /** The in-memory payload, completed from the row (default: the stored payload) */
  payloadOf(row: StoredTry): TryPayload
  /**
   * The part's presentation: from `part.presentation`, else the kind's legacy
   * field. Its label, emoji, `needsPhysicalAbacus`, mastery mode and ledger
   * axes come from it. Never throws: an id the kind does not register is
   * answered with a presentation of its own (labelled by the id, its own mode).
   */
  presentationOf(part: Part): Presentation<Part>
  /**
   * The id and round of an item `expectedItem` returned, for the recorder's
   * `record_try` (K2, amendment A12). Default: the item's own `itemId`, round 0.
   * K3's shared cursor answers it for every kind on it.
   */
  itemPositionOf?(item: Item): { itemId: string; round: number }
  /**
   * The row fields a try sent in the envelope (`record_try`) stores beside the
   * envelope, and the payload stored (K2, amendment A12). Arithmetic: its
   * top-level snapshot and a skip's frozen projection (§3.1, K14). Default: no
   * fields, the submitted payload. null = no such item. `part` is the stored
   * part the try answered (K8: what a presentation keeps on its part, such
   * as Flash's level and pacing, goes on the payload). `t.tryKind` is the
   * recorder's judgement of the try (first, retry, do-over), so a kind can
   * keep what only a later try can have (Multiply: help on a retry).
   */
  snapshotOf?(
    content: Content,
    itemId: string,
    t: { outcome: TryOutcome; answer: unknown; payload: TryPayload; tryKind?: TryKind },
    part?: Part
  ): { fields: Partial<StoredTry>; payload: TryPayload } | null
  /**
   * What the try gives the song beyond `describe` (K5b); null when the row
   * holds no item to tell of. Absent: the kind's tries make no song moments.
   */
  storyOf?(part: Part, t: KindTryRecord): TryStory | null
  /**
   * The facts of each item, in `items()` order (one entry per item; null for
   * an item with nothing to state), for the share card and the observer
   * (K5b). Absent: the kind's items are not listed there.
   */
  itemFacts?(content: Content): Array<ItemFacts | null>
  /**
   * Why the planner chose each item (focus, review, a challenge…), in
   * `items()` order, whether or not the item has facts to state (one planned
   * before its content was made). For the song (K5b).
   */
  itemPurposes?(content: Content): Array<string | undefined>
  /**
   * What a report reads off one stored try beyond its evidence (the per-kid
   * report): whether the try carries the answer pad's record and how many
   * digits it refused, and for a try shown at a setting (Flash) that setting
   * in plain words, with a key to group by and whether it is the kind's
   * starting setting. A legacy row reads the same way. Absent: the kind's
   * tries carry neither.
   */
  tryReadingOf?(part: Part, t: KindTryRecord): TryReading
}

/** What a report reads off one stored try (`PartKind.tryReadingOf`) */
export interface TryReading {
  /** The pad's record, when the try carries one: how many digits it refused */
  entry: { refused: number } | null
  /** The setting the try was shown at, when its presentation has one */
  setting: TrySetting | null
}

/** A setting a try was shown at, as a report names and groups it */
export interface TrySetting {
  /** One key per distinct setting */
  key: string
  /** The setting in full, in plain words ("2 numbers, 2 seconds each, sums like 3 + 5") */
  words: string
  /** Whether it is the presentation's starting setting, where every kid begins */
  isStart: boolean
}

/** Any registered kind, as structure holds it. */
export type AnyPartKind = PartKind<unknown, unknown, unknown, StoredPart>
