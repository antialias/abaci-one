/**
 * Query key factories for React Query
 *
 * These are used for both server-side prefetching and client-side queries.
 * Kept in a separate file (not 'use client') so they can be imported by server components.
 */

// Player query keys
export const playerKeys = {
  all: ['players'] as const,
  lists: () => [...playerKeys.all, 'list'] as const,
  list: () => [...playerKeys.lists()] as const,
  listWithSkillData: () => [...playerKeys.all, 'listWithSkillData'] as const,
  detail: (id: string) => [...playerKeys.all, 'detail', id] as const,
  enrolledClassrooms: (playerId: string) =>
    [...playerKeys.all, playerId, 'enrolled-classrooms'] as const,
  presence: (playerId: string) => [...playerKeys.all, playerId, 'presence'] as const,
  observationStats: (playerId: string) =>
    [...playerKeys.all, playerId, 'observation-stats'] as const,
}

// Versioned practice-picker contract keys. Kept separate from generic player
// queries so contract migrations cannot silently reuse incompatible cache data.
export const practicePickerKeys = {
  all: ['practice-picker'] as const,
  versions: () => [...practicePickerKeys.all, 'version'] as const,
  v1: () => [...practicePickerKeys.versions(), 'v1', 'students'] as const,
  notes: (playerId: string) => [...practicePickerKeys.all, 'notes', playerId] as const,
}

// Curriculum query keys
export const curriculumKeys = {
  all: ['curriculum'] as const,
  detail: (playerId: string) => [...curriculumKeys.all, playerId] as const,
  linearReadiness: (playerId: string) =>
    [...curriculumKeys.all, playerId, 'linear-readiness'] as const,
}

// Session plan query keys
export const sessionPlanKeys = {
  all: ['sessionPlans'] as const,
  lists: () => [...sessionPlanKeys.all, 'list'] as const,
  list: (playerId: string) => [...sessionPlanKeys.lists(), playerId] as const,
  active: (playerId: string) => [...sessionPlanKeys.all, 'active', playerId] as const,
  detail: (planId: string) => [...sessionPlanKeys.all, 'detail', planId] as const,
}

// Session report query keys (session architecture §4, Phase 4a): one report
// per session, read by plan id (signed-in viewers) or by share token
export const sessionReportKeys = {
  all: ['sessionReport'] as const,
  plan: (planId: string) => [...sessionReportKeys.all, 'plan', planId] as const,
  token: (token: string) => [...sessionReportKeys.all, 'token', token] as const,
}

// Session history query keys (for paginated history)
export const sessionHistoryKeys = {
  all: ['sessionHistory'] as const,
  list: (playerId: string) => [...sessionHistoryKeys.all, playerId] as const,
}

// Timing review & repair query keys (#158)
export const timingReviewKeys = {
  all: ['timingReview'] as const,
  detail: (playerId: string) => [...timingReviewKeys.all, playerId] as const,
}

// Classroom query keys
export const classroomKeys = {
  all: ['classrooms'] as const,
  mine: () => [...classroomKeys.all, 'mine'] as const,
  byCode: (code: string) => [...classroomKeys.all, 'byCode', code] as const,
  detail: (id: string) => [...classroomKeys.all, 'detail', id] as const,
  enrollments: (id: string) => [...classroomKeys.all, 'enrollments', id] as const,
  presence: (id: string) => [...classroomKeys.all, 'presence', id] as const,
  activeSessions: (id: string) => [...classroomKeys.all, 'activeSessions', id] as const,
  pendingParentApprovals: () => [...classroomKeys.all, 'pendingParentApprovals'] as const,
  pendingRequests: (id: string) => [...classroomKeys.detail(id), 'pending-requests'] as const,
  awaitingParentApproval: (id: string) =>
    [...classroomKeys.detail(id), 'awaiting-parent-approval'] as const,
}

// Entry prompt query keys
export const entryPromptKeys = {
  all: ['entry-prompts'] as const,
  pending: () => [...entryPromptKeys.all, 'pending'] as const,
}

// Game results query keys (for scoreboard and history)
export const gameResultsKeys = {
  all: ['game-results'] as const,
  playerHistory: (playerId: string) => [...gameResultsKeys.all, 'player', playerId] as const,
  classroomLeaderboard: (classroomId: string, gameName?: string) =>
    [...gameResultsKeys.all, 'leaderboard', 'classroom', classroomId, gameName] as const,
}

// Skill metrics query keys (for scoreboard)
export const skillMetricsKeys = {
  all: ['skill-metrics'] as const,
  player: (playerId: string) => [...skillMetricsKeys.all, 'player', playerId] as const,
  classroomLeaderboard: (classroomId: string) =>
    [...skillMetricsKeys.all, 'leaderboard', 'classroom', classroomId] as const,
}

// Workshop session query keys
export const workshopSessionKeys = {
  all: ['workshop-sessions'] as const,
  list: () => [...workshopSessionKeys.all, 'list'] as const,
  detail: (sessionId: string) => [...workshopSessionKeys.all, 'detail', sessionId] as const,
}

// Flowchart version history query keys (for workshop sessions)
export const versionHistoryKeys = {
  all: ['flowchart-version-history'] as const,
  session: (sessionId: string) => [...versionHistoryKeys.all, sessionId] as const,
}

// Session preferences query keys (per-student StartPracticeModal settings)
export const sessionPreferencesKeys = {
  all: ['session-preferences'] as const,
  detail: (playerId: string) => [...sessionPreferencesKeys.all, playerId] as const,
}

// The kid's report (practice-kinds A58)
export const kidReportKeys = {
  all: ['kid-report'] as const,
  detail: (playerId: string) => [...kidReportKeys.all, playerId] as const,
}

// Player abacus identity query keys (the player-bound "my abacus" style/form)
export const playerAbacusIdentityKeys = {
  all: ['player-abacus-identity'] as const,
  detail: (playerId: string) => [...playerAbacusIdentityKeys.all, playerId] as const,
}

// Abacus design snapshot query keys (?design=<id> deep-link hydration, #22)
export const abacusDesignKeys = {
  all: ['abacus-design'] as const,
  detail: (designId: string) => [...abacusDesignKeys.all, designId] as const,
  // 'share' sits BEFORE the id on purpose: who may open a design is mutable,
  // and must not live as a prefix-invalidatable child of the immutable
  // snapshot key (which is cached with staleTime: Infinity).
  share: (designId: string) => [...abacusDesignKeys.all, 'share', designId] as const,
  /** the caller's designs — "my abacuses" (#11), grown from #24's shared-only
   *  ledger. Mutable, like `share`: invalidated by every share flip, every
   *  rename, and every save. It is also where a design's NAME lives, since the
   *  immutable `detail` snapshot must not carry mutable metadata. */
  list: () => [...abacusDesignKeys.all, 'list'] as const,
}

// Collected clips query keys (admin audio TTS generation)
export const collectedClipKeys = {
  all: ['collected-clips'] as const,
  list: (voice?: string) => [...collectedClipKeys.all, 'list', voice ?? ''] as const,
}

// ElevenLabs voices the admin can add (admin audio)
export const elevenLabsVoiceKeys = {
  all: ['elevenlabs-voices'] as const,
}

// Practice config query keys (admin term count scaling)
export const practiceConfigKeys = {
  all: ['practice-config'] as const,
  config: () => [...practiceConfigKeys.all, 'config'] as const,
}

// Euclid progress query keys (tech tree completion tracking)
export const euclidKeys = {
  all: ['euclid'] as const,
  progress: (playerId: string) => [...euclidKeys.all, 'progress', playerId] as const,
  creations: (tab: string, playerId?: string | null) =>
    [...euclidKeys.all, 'creations', tab, playerId ?? 'none'] as const,
}

// Teacher flowchart query keys
export const flowchartKeys = {
  all: ['teacher-flowcharts'] as const,
  mine: () => [...flowchartKeys.all, 'mine'] as const,
}

// Admin pricing query keys (Stripe price management)
export const pricingKeys = {
  all: ['admin-pricing'] as const,
  config: () => [...pricingKeys.all, 'config'] as const,
}

// Household query keys (household membership + management)
export const householdKeys = {
  all: ['households'] as const,
  list: () => [...householdKeys.all, 'list'] as const,
  detail: (id: string) => [...householdKeys.all, id] as const,
}

// Billing/tier query keys (subscription tier + limits)
export const billingKeys = {
  all: ['billing'] as const,
  tier: () => [...billingKeys.all, 'tier'] as const,
  prices: () => [...billingKeys.all, 'prices'] as const,
  effectiveTier: (playerId: string) => [...billingKeys.all, 'effective-tier', playerId] as const,
  coverage: () => [...billingKeys.all, 'coverage'] as const,
}

// Admin subscription management query keys
export const adminSubscriptionKeys = {
  all: ['admin-subscriptions'] as const,
  search: (email: string) => [...adminSubscriptionKeys.all, 'search', email] as const,
}

// Debug / seed students query keys
export const debugKeys = {
  all: ['debug'] as const,
  seedProfiles: () => [...debugKeys.all, 'seed-profiles'] as const,
  seedEmbeddingStatus: () => [...debugKeys.all, 'seed-embedding-status'] as const,
  seededStudents: () => [...debugKeys.all, 'seeded-students'] as const,
  seedSearch: (query: string) => [...debugKeys.all, 'seed-search', query] as const,
  buildInfo: () => [...debugKeys.all, 'build-info'] as const,
  cleanupPreview: () => [...debugKeys.all, 'cleanup-preview'] as const,
}

// Feature flag query keys (admin + client feature gating)
export const featureFlagKeys = {
  all: ['feature-flags'] as const,
  list: () => [...featureFlagKeys.all, 'list'] as const,
  detail: (key: string) => [...featureFlagKeys.all, 'detail', key] as const,
}

// User notification preference query keys
export const notificationPreferenceKeys = {
  all: ['notification-preferences'] as const,
  settings: () => [...notificationPreferenceKeys.all, 'settings'] as const,
}

// Notification subscription query keys
export const notificationSubscriptionKeys = {
  all: ['notification-subscriptions'] as const,
  mine: () => [...notificationSubscriptionKeys.all, 'mine'] as const,
  list: (playerId: string) => [...notificationSubscriptionKeys.all, 'list', playerId] as const,
  detail: (id: string) => [...notificationSubscriptionKeys.all, 'detail', id] as const,
}

// Session song query keys (AI-generated celebration songs)
export const sessionSongKeys = {
  all: ['sessionSongs'] as const,
  forPlan: (planId: string) => [...sessionSongKeys.all, 'plan', planId] as const,
  /** Per-song word-alignment JSON (keyed on the alignment URL since it's content-addressable). */
  alignment: (alignmentPath: string) =>
    [...sessionSongKeys.all, 'alignment', alignmentPath] as const,
}

// Page spots query keys (admin content spot management)
export const pageSpotKeys = {
  all: ['page-spots'] as const,
  status: () => [...pageSpotKeys.all, 'status'] as const,
  html: (pageId: string, spotId: string) => [...pageSpotKeys.all, 'html', pageId, spotId] as const,
}

// Session song query keys
export const songKeys = {
  all: ['songs'] as const,
  player: (playerId: string) => [...songKeys.all, 'player', playerId] as const,
}

// Song share link query keys (permanent, revocable public links to a song)
export const songShareKeys = {
  all: ['songShares'] as const,
  forSong: (songId: string) => [...songShareKeys.all, 'song', songId] as const,
}

// Number line postcard query keys
export const postcardKeys = {
  all: ['postcards'] as const,
  list: (playerId?: string) => [...postcardKeys.all, 'list', playerId ?? 'all'] as const,
  detail: (id: string) => [...postcardKeys.all, 'detail', id] as const,
  unreadCount: (playerId?: string) => [...postcardKeys.all, 'unread', playerId ?? 'all'] as const,
}

// Abacus Studio print proxy (connections, printer discovery, filament roster,
// job tracking — Gitea epic #5, ticket #8)
export const abacusPrintKeys = {
  all: ['abacus-print'] as const,
  connections: () => [...abacusPrintKeys.all, 'connections'] as const,
  // Connection-scoped reads, prefix-scoped invalidations — one React Query
  // hierarchy, not a legacy shim. A read passes the selected connectionId so each
  // printer's roster/filaments/capabilities cache independently; the doorbell ring
  // invalidates the BARE prefix (no id) on purpose, so one ring refreshes every
  // connection's cached entry in a single call. Same reason `job(jobId)` sits
  // under its own segment.
  printers: (connectionId?: string) =>
    connectionId
      ? ([...abacusPrintKeys.all, 'printers', connectionId] as const)
      : ([...abacusPrintKeys.all, 'printers'] as const),
  filaments: (printerId: string, connectionId?: string) =>
    connectionId
      ? ([...abacusPrintKeys.all, 'filaments', printerId, connectionId] as const)
      : ([...abacusPrintKeys.all, 'filaments', printerId] as const),
  jobs: (connectionId?: string) =>
    connectionId
      ? ([...abacusPrintKeys.all, 'jobs', connectionId] as const)
      : ([...abacusPrintKeys.all, 'jobs'] as const),
  job: (jobId: string) => [...abacusPrintKeys.all, 'job', jobId] as const,
  capabilities: (connectionId?: string) =>
    [...abacusPrintKeys.all, 'capabilities', connectionId ?? 'sole'] as const,
  // Pre-slice support-interface recommendation (THH#367 / Gitea #23) — keyed on
  // the model family too, since the service's ladder ranks against it.
  supportRecommendation: (printerId: string, modelFamily: string, connectionId?: string) =>
    [
      ...abacusPrintKeys.all,
      'support-recommendation',
      printerId,
      modelFamily,
      connectionId ?? 'sole',
    ] as const,
  // The filament plan (THH#442 / Gitea #37) — which loaded spool each palette
  // role prints in. Keyed on BOTH of its inputs, because it is a pure function of
  // exactly those two and nothing else: the request bytes (the design's colour and
  // constraint intent) and a signature over the raw roster rows the plan resolves
  // against. Any change to either mints a new key and refetches; no change reuses
  // the cached plan even across a roster poll that returned identical rows.
  //
  // Structural invalidation rather than an invalidate call, on purpose. The
  // planner's answer moves when a spool is swapped, and a subscriber that had to
  // *remember* to invalidate is a subscriber that will eventually paint a plan for
  // a spool that is no longer loaded. Keying on the roster makes the stale state
  // unrepresentable instead of merely unlikely. The doorbell's prefix invalidation
  // still reaches this (the key opens with `abacusPrintKeys.all`), which covers a
  // service-side planner change that the roster bytes cannot show.
  filamentPlan: (
    printerId: string,
    requestKey: string,
    rosterSignature: string,
    connectionId?: string
  ) =>
    [
      ...abacusPrintKeys.all,
      'filament-plan',
      printerId,
      requestKey,
      rosterSignature,
      connectionId ?? 'sole',
    ] as const,
  settings: () => [...abacusPrintKeys.all, 'settings'] as const,
  // The packed kit plate behind the bed preview (Gitea #32). Local work, not a
  // fetch — it lives here because it caches like one: the key IS the layout's
  // inputs (design + bed + tower + supports), so a hit is exact by construction
  // and an unchanged design never pays for the module export again.
  kitPlate: (signature: string) => [...abacusPrintKeys.all, 'kit-plate', signature] as const,
}

// Attachment query keys (for practice photos and worksheet parsing)
export const attachmentKeys = {
  // All attachments for a player
  all: (playerId: string) => ['attachments', playerId] as const,

  // Attachments for a specific session
  session: (playerId: string, sessionId: string) =>
    [...attachmentKeys.all(playerId), 'session', sessionId] as const,

  // Single attachment detail (includes parsing data)
  detail: (playerId: string, attachmentId: string) =>
    [...attachmentKeys.all(playerId), attachmentId] as const,

  // Parsing-specific data for an attachment
  parsing: (playerId: string, attachmentId: string) =>
    [...attachmentKeys.detail(playerId, attachmentId), 'parsing'] as const,

  // Review progress for an attachment (resumable review state)
  reviewProgress: (playerId: string, attachmentId: string) =>
    [...attachmentKeys.detail(playerId, attachmentId), 'review-progress'] as const,
}
