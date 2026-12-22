/**
 * Prometheus Metrics Library
 *
 * Comprehensive application metrics for observability:
 * - HTTP request duration and counts
 * - Socket.IO connection metrics
 * - Database query metrics
 * - Practice and arcade game metrics
 * - Worksheet and flowchart usage
 * - Classroom and user activity
 * - Node.js runtime metrics (default collectors)
 *
 * Usage:
 *   import { metrics } from '@/lib/metrics'
 *
 *   // Track a problem attempt
 *   metrics.practice.problemsTotal.inc({ game: 'addition', correct: 'true', difficulty: '2-digit' })
 *
 *   // Track request timing
 *   const end = metrics.http.requestDuration.startTimer({ method: 'GET', route: '/api/health' })
 *   // ... handle request ...
 *   end({ status_code: '200' })
 */

import { Counter, collectDefaultMetrics, Gauge, Histogram, Registry, Summary } from 'prom-client'

// Create a custom registry to avoid conflicts
export const metricsRegistry = new Registry()

// Set default labels for all metrics
metricsRegistry.setDefaultLabels({
  app: 'abaci-app',
})

// Collect default Node.js metrics (memory, CPU, event loop, etc.)
collectDefaultMetrics({
  register: metricsRegistry,
  prefix: 'nodejs_',
})

// =============================================================================
// HTTP METRICS
// =============================================================================

export const httpRequestDuration = new Histogram({
  name: 'http_request_duration_seconds',
  help: 'Duration of HTTP requests in seconds',
  labelNames: ['method', 'route', 'status_code'],
  buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
  registers: [metricsRegistry],
})

export const httpRequestTotal = new Counter({
  name: 'http_requests_total',
  help: 'Total number of HTTP requests',
  labelNames: ['method', 'route', 'status_code'],
  registers: [metricsRegistry],
})

export const httpRequestsInFlight = new Gauge({
  name: 'http_requests_in_flight',
  help: 'Number of HTTP requests currently being processed',
  labelNames: ['method', 'route'],
  registers: [metricsRegistry],
})

export const httpRequestSize = new Summary({
  name: 'http_request_size_bytes',
  help: 'Size of HTTP request bodies',
  labelNames: ['method', 'route'],
  registers: [metricsRegistry],
})

export const httpResponseSize = new Summary({
  name: 'http_response_size_bytes',
  help: 'Size of HTTP response bodies',
  labelNames: ['method', 'route'],
  registers: [metricsRegistry],
})

// =============================================================================
// SOCKET.IO METRICS
// =============================================================================

export const socketConnections = new Gauge({
  name: 'socketio_connections_active',
  help: 'Number of active Socket.IO connections',
  registers: [metricsRegistry],
})

export const socketConnectionsTotal = new Counter({
  name: 'socketio_connections_total',
  help: 'Total number of Socket.IO connections',
  registers: [metricsRegistry],
})

export const socketEventsTotal = new Counter({
  name: 'socketio_events_total',
  help: 'Total Socket.IO events by type',
  labelNames: ['event', 'direction'], // direction: 'in' or 'out'
  registers: [metricsRegistry],
})

export const socketRoomsActive = new Gauge({
  name: 'socketio_rooms_active',
  help: 'Number of active Socket.IO rooms',
  labelNames: ['room_type'], // 'practice', 'classroom', 'remote-camera'
  registers: [metricsRegistry],
})

// =============================================================================
// DATABASE METRICS
// =============================================================================

export const dbQueryDuration = new Histogram({
  name: 'db_query_duration_seconds',
  help: 'Duration of database queries in seconds',
  labelNames: ['operation', 'table'],
  buckets: [0.001, 0.005, 0.01, 0.05, 0.1, 0.5, 1],
  registers: [metricsRegistry],
})

export const dbQueryTotal = new Counter({
  name: 'db_queries_total',
  help: 'Total number of database queries',
  labelNames: ['operation', 'table', 'success'],
  registers: [metricsRegistry],
})

export const dbConnectionsActive = new Gauge({
  name: 'db_connections_active',
  help: 'Number of active database connections',
  registers: [metricsRegistry],
})

// =============================================================================
// PRACTICE & LEARNING METRICS
// =============================================================================

export const practiceSessionsActive = new Gauge({
  name: 'practice_sessions_active',
  help: 'Number of active practice sessions',
  labelNames: ['mode'], // 'timed', 'untimed', 'curriculum'
  registers: [metricsRegistry],
})

export const practiceSessionsTotal = new Counter({
  name: 'practice_sessions_total',
  help: 'Total practice sessions started',
  labelNames: ['mode'],
  registers: [metricsRegistry],
})

export const practiceProblemsTotal = new Counter({
  name: 'practice_problems_total',
  help: 'Total number of practice problems attempted',
  labelNames: ['operation', 'correct', 'digits'],
  registers: [metricsRegistry],
})

export const practiceResponseTime = new Histogram({
  name: 'practice_response_time_seconds',
  help: 'Time taken to answer practice problems',
  labelNames: ['operation', 'correct', 'digits'],
  buckets: [1, 2, 5, 10, 15, 30, 60, 120],
  registers: [metricsRegistry],
})

export const practiceStreakMax = new Gauge({
  name: 'practice_streak_current_max',
  help: 'Current maximum streak across all active sessions',
  registers: [metricsRegistry],
})

/**
 * Glitch rows stored (practice-kinds §8 A23.3), plus `kind="malformed"` for a
 * glitch write the route refused. Every label value is an enum the route owns
 * (`glitchCounterLabels`, `lib/curriculum/glitches.ts`), never a client
 * string, so the series cannot grow. `kind="verdict_corrected"` at zero over a
 * week is the screen/server verdict parity check.
 */
export const practiceGlitchesTotal = new Counter({
  name: 'practice_glitches_total',
  help: 'Practice glitches recorded, by kind and a fixed detail label',
  labelNames: ['kind', 'detail'],
  registers: [metricsRegistry],
})

// =============================================================================
// PRACTICE PICKER METRICS
// =============================================================================

export const practicePickerLoadDuration = new Histogram({
  name: 'practice_picker_load_duration_seconds',
  help: 'Time to load and enrich the parented-student practice picker roster',
  labelNames: ['outcome'],
  buckets: [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
  registers: [metricsRegistry],
})

export const practicePickerPayloadSize = new Histogram({
  name: 'practice_picker_payload_size_bytes',
  help: 'Serialized size of practice picker student data at the server/client boundary',
  labelNames: ['outcome'],
  buckets: [1024, 5_000, 10_000, 25_000, 50_000, 100_000, 250_000, 500_000, 1_000_000],
  registers: [metricsRegistry],
})

export const practicePickerStudentsReturned = new Histogram({
  name: 'practice_picker_students_returned',
  help: 'Number of parented practice students returned by archive state',
  labelNames: ['state'],
  buckets: [0, 1, 2, 5, 10, 25, 50, 100, 250, 500],
  registers: [metricsRegistry],
})

export const practicePickerBktLoadDuration = new Histogram({
  name: 'practice_picker_bkt_load_duration_seconds',
  help: 'Time to load bounded BKT evidence for the practice picker',
  labelNames: ['outcome'],
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
  registers: [metricsRegistry],
})

export const practicePickerBktPlayers = new Histogram({
  name: 'practice_picker_bkt_players',
  help: 'Number of active players requiring BKT evidence in a picker load',
  buckets: [0, 1, 2, 5, 10, 25, 50, 100, 250],
  registers: [metricsRegistry],
})

export const practicePickerBktChunks = new Histogram({
  name: 'practice_picker_bkt_chunks',
  help: 'Number of bounded libSQL chunks required for a picker BKT load',
  buckets: [0, 1, 2, 3, 5, 10, 25, 50],
  registers: [metricsRegistry],
})

export const practicePickerBktSessions = new Counter({
  name: 'practice_picker_bkt_sessions_total',
  help: 'Finished sessions whose BKT evidence a picker load needed, by where it came from',
  labelNames: ['source'], // 'cache', 'database'
  registers: [metricsRegistry],
})

export const practicePickerBktEvidence = new Histogram({
  name: 'practice_picker_bkt_evidence',
  help: 'Number of projected BKT evidence records returned for a picker load',
  buckets: [0, 10, 50, 100, 250, 500, 1_000, 2_500, 5_000, 10_000, 25_000],
  registers: [metricsRegistry],
})

// =============================================================================
// ARCADE GAME METRICS
// =============================================================================

export const arcadeSessionsActive = new Gauge({
  name: 'arcade_sessions_active',
  help: 'Number of active arcade game sessions',
  labelNames: ['game'],
  registers: [metricsRegistry],
})

export const arcadeSessionsTotal = new Counter({
  name: 'arcade_sessions_total',
  help: 'Total arcade game sessions started',
  labelNames: ['game'],
  registers: [metricsRegistry],
})

export const arcadeGamesCompleted = new Counter({
  name: 'arcade_games_completed_total',
  help: 'Total arcade games completed',
  labelNames: ['game', 'outcome'], // outcome: 'win', 'lose', 'timeout', 'quit'
  registers: [metricsRegistry],
})

export const arcadeScoreHistogram = new Histogram({
  name: 'arcade_score',
  help: 'Distribution of arcade game scores',
  labelNames: ['game'],
  buckets: [0, 100, 500, 1000, 2500, 5000, 10000, 25000, 50000],
  registers: [metricsRegistry],
})

export const arcadeHighScore = new Gauge({
  name: 'arcade_high_score',
  help: 'Current high score by game',
  labelNames: ['game'],
  registers: [metricsRegistry],
})

// =============================================================================
// WORKSHEET METRICS
// =============================================================================

export const worksheetGenerationsTotal = new Counter({
  name: 'worksheet_generations_total',
  help: 'Total worksheets generated',
  labelNames: ['operator', 'digits', 'format'], // format: 'pdf', 'preview'
  registers: [metricsRegistry],
})

export const worksheetGenerationDuration = new Histogram({
  name: 'worksheet_generation_duration_seconds',
  help: 'Time to generate worksheets',
  labelNames: ['operator', 'format'],
  buckets: [0.1, 0.5, 1, 2, 5, 10, 30],
  registers: [metricsRegistry],
})

export const worksheetProblemsGenerated = new Counter({
  name: 'worksheet_problems_generated_total',
  help: 'Total problems generated in worksheets',
  labelNames: ['operator'],
  registers: [metricsRegistry],
})

// =============================================================================
// FLASHCARD METRICS
// =============================================================================

export const flashcardGenerationsTotal = new Counter({
  name: 'flashcard_generations_total',
  help: 'Total flashcard sets generated',
  labelNames: ['type'], // 'number-bonds', 'complements', 'custom'
  registers: [metricsRegistry],
})

export const flashcardCardsGenerated = new Counter({
  name: 'flashcard_cards_generated_total',
  help: 'Total flashcards generated',
  labelNames: ['type'],
  registers: [metricsRegistry],
})

// =============================================================================
// FLOWCHART METRICS
// =============================================================================

export const flowchartViewsTotal = new Counter({
  name: 'flowchart_views_total',
  help: 'Total flowchart views',
  labelNames: ['flowchart', 'language'],
  registers: [metricsRegistry],
})

export const flowchartWorkshopSessionsActive = new Gauge({
  name: 'flowchart_workshop_sessions_active',
  help: 'Active flowchart workshop sessions',
  registers: [metricsRegistry],
})

export const flowchartWorkshopProblemsTotal = new Counter({
  name: 'flowchart_workshop_problems_total',
  help: 'Problems completed in flowchart workshop',
  labelNames: ['flowchart', 'correct'],
  registers: [metricsRegistry],
})

// =============================================================================
// VISION / CAMERA METRICS
// =============================================================================

export const visionRecordingsActive = new Gauge({
  name: 'vision_recordings_active',
  help: 'Number of active vision recording sessions',
  registers: [metricsRegistry],
})

export const visionRecordingsTotal = new Counter({
  name: 'vision_recordings_total',
  help: 'Total vision recordings started',
  registers: [metricsRegistry],
})

export const visionFramesProcessed = new Counter({
  name: 'vision_frames_processed_total',
  help: 'Total video frames processed',
  registers: [metricsRegistry],
})

export const visionRecognitionsTotal = new Counter({
  name: 'vision_recognitions_total',
  help: 'Total abacus recognitions attempted',
  labelNames: ['success'],
  registers: [metricsRegistry],
})

export const remoteCameraSessionsActive = new Gauge({
  name: 'remote_camera_sessions_active',
  help: 'Active remote camera sessions',
  registers: [metricsRegistry],
})

// =============================================================================
// CLASSROOM / USER METRICS
// =============================================================================

export const classroomsActive = new Gauge({
  name: 'classrooms_active',
  help: 'Number of active classrooms',
  registers: [metricsRegistry],
})

export const classroomStudentsTotal = new Gauge({
  name: 'classroom_students_total',
  help: 'Total students across all classrooms',
  registers: [metricsRegistry],
})

export const playerLoginsTotal = new Counter({
  name: 'player_logins_total',
  help: 'Total player logins',
  labelNames: ['method'], // 'code', 'returning', 'guest'
  registers: [metricsRegistry],
})

export const teacherLoginsTotal = new Counter({
  name: 'teacher_logins_total',
  help: 'Total teacher logins',
  registers: [metricsRegistry],
})

// =============================================================================
// CURRICULUM / BKT METRICS
// =============================================================================

export const curriculumSkillMastery = new Histogram({
  name: 'curriculum_skill_mastery',
  help: 'Distribution of skill mastery levels',
  labelNames: ['skill_category'],
  buckets: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.95, 1.0],
  registers: [metricsRegistry],
})

export const curriculumSkillsUnlocked = new Counter({
  name: 'curriculum_skills_unlocked_total',
  help: 'Total skills unlocked by students',
  labelNames: ['skill_category'],
  registers: [metricsRegistry],
})

export const curriculumSessionsCompleted = new Counter({
  name: 'curriculum_sessions_completed_total',
  help: 'Total curriculum sessions completed',
  labelNames: ['mode'], // 'daily', 'review', 'custom'
  registers: [metricsRegistry],
})

// =============================================================================
// LLM / AI METRICS
// =============================================================================

export const llmRequestsTotal = new Counter({
  name: 'llm_requests_total',
  help: 'Total LLM API requests',
  labelNames: ['provider', 'model', 'success'],
  registers: [metricsRegistry],
})

export const llmRequestDuration = new Histogram({
  name: 'llm_request_duration_seconds',
  help: 'LLM API request duration',
  labelNames: ['provider', 'model'],
  buckets: [0.5, 1, 2, 5, 10, 30, 60],
  registers: [metricsRegistry],
})

export const llmTokensUsed = new Counter({
  name: 'llm_tokens_used_total',
  help: 'Total LLM tokens used',
  labelNames: ['provider', 'model', 'type'], // type: 'input', 'output'
  registers: [metricsRegistry],
})

// =============================================================================
// SESSION / USAGE METRICS
// =============================================================================

export const sessionsActive = new Gauge({
  name: 'sessions_active',
  help: 'Number of active user sessions (heartbeat within last 60s)',
  registers: [metricsRegistry],
})

export const sessionDuration = new Histogram({
  name: 'session_duration_seconds',
  help: 'Duration of user sessions',
  buckets: [30, 60, 120, 300, 600, 1200, 1800, 3600, 7200],
  registers: [metricsRegistry],
})

export const pageViewsTotal = new Counter({
  name: 'page_views_total',
  help: 'Total page views',
  labelNames: ['path'],
  registers: [metricsRegistry],
})

export const uniqueVisitorsDaily = new Gauge({
  name: 'unique_visitors_daily',
  help: 'Approximate unique visitors in the last 24 hours',
  registers: [metricsRegistry],
})

// =============================================================================
// E2E SMOKE TEST METRICS
// =============================================================================
//
// MIGRATION NOTE: the smoke RESULT is now also pushed to the Prometheus
// Pushgateway by the smoke-tests CronJob runner (one series, no pod label) —
// see soroban infra/terraform/monitoring.tf + smoke-test-runner.ts. The six
// per-pod smokeTestLast* gauges below are the OLD per-replica source and are
// slated for removal once the Pushgateway is confirmed serving.
//
// DO NOT remove smokeTestRunsTotal (the Counter, below) or the coverage_*
// metrics in that cleanup: they are NOT pushed to the Pushgateway, and the
// Grafana "Testing" dashboard panels 106 ("Total Runs") and 301 ("Run History")
// read smoke_test_runs_total directly. Deleting it would send those panels to
// No-Data with no replacement. Only the six smokeTestLast* gauges migrate.

export const smokeTestLastStatus = new Gauge({
  name: 'smoke_test_last_status',
  help: 'Status of the last smoke test run (1=passed, 0=failed/error)',
  registers: [metricsRegistry],
})

export const smokeTestLastRunTimestamp = new Gauge({
  name: 'smoke_test_last_run_timestamp_seconds',
  help: 'Unix timestamp of the last completed smoke test run',
  registers: [metricsRegistry],
})

export const smokeTestLastDuration = new Gauge({
  name: 'smoke_test_last_duration_seconds',
  help: 'Duration of the last smoke test run in seconds',
  registers: [metricsRegistry],
})

export const smokeTestLastTotal = new Gauge({
  name: 'smoke_test_last_total_count',
  help: 'Total number of tests in the last smoke test run',
  registers: [metricsRegistry],
})

export const smokeTestLastPassed = new Gauge({
  name: 'smoke_test_last_passed_count',
  help: 'Number of passed tests in the last smoke test run',
  registers: [metricsRegistry],
})

export const smokeTestLastFailed = new Gauge({
  name: 'smoke_test_last_failed_count',
  help: 'Number of failed tests in the last smoke test run',
  registers: [metricsRegistry],
})

// KEEP app-side. Not pushed to the Pushgateway; panels 106/301 depend on it.
// (See the migration note at the top of this section.)
export const smokeTestRunsTotal = new Counter({
  name: 'smoke_test_runs_total',
  help: 'Total number of completed smoke test runs',
  labelNames: ['status'], // 'passed', 'failed', 'error'
  registers: [metricsRegistry],
})

/**
 * Update smoke test gauges from a result object.
 * Used both for DB initialization and when new results arrive via API.
 */
export function updateSmokeTestMetrics(run: {
  status: string
  startedAt: Date
  completedAt: Date | null
  totalTests: number | null
  passedTests: number | null
  failedTests: number | null
  durationMs: number | null
}) {
  smokeTestLastStatus.set(run.status === 'passed' ? 1 : 0)
  smokeTestLastRunTimestamp.set((run.completedAt ?? run.startedAt).getTime() / 1000)
  if (run.durationMs != null) {
    smokeTestLastDuration.set(run.durationMs / 1000)
  }
  if (run.totalTests != null) {
    smokeTestLastTotal.set(run.totalTests)
  }
  if (run.passedTests != null) {
    smokeTestLastPassed.set(run.passedTests)
  }
  if (run.failedTests != null) {
    smokeTestLastFailed.set(run.failedTests)
  }
}

/**
 * Initialize smoke test metrics from DB.
 * Called from the /api/metrics handler on first scrape so it runs in a
 * proper request context on every pod. Guarded to only execute once.
 */
let _smokeTestMetricsInitialized = false
export async function initSmokeTestMetrics() {
  if (_smokeTestMetricsInitialized) return
  _smokeTestMetricsInitialized = true

  try {
    const { db } = await import('@/db')
    const { smokeTestRuns } = await import('@/db/schema')
    const { desc, ne } = await import('drizzle-orm')

    const latestRun = await db
      .select()
      .from(smokeTestRuns)
      .where(ne(smokeTestRuns.status, 'running'))
      .orderBy(desc(smokeTestRuns.startedAt))
      .limit(1)
      .get()

    if (latestRun) {
      updateSmokeTestMetrics(latestRun)
    }
  } catch (err) {
    // Allow retry on next scrape if init fails
    _smokeTestMetricsInitialized = false
    console.error('Failed to initialize smoke test metrics from DB:', err)
  }
}

// =============================================================================
// UNIT TEST COVERAGE METRICS
// =============================================================================

export const coverageLinesPct = new Gauge({
  name: 'coverage_lines_pct',
  help: 'Line coverage percentage from unit tests',
  registers: [metricsRegistry],
})

export const coverageBranchesPct = new Gauge({
  name: 'coverage_branches_pct',
  help: 'Branch coverage percentage from unit tests',
  registers: [metricsRegistry],
})

export const coverageFunctionsPct = new Gauge({
  name: 'coverage_functions_pct',
  help: 'Function coverage percentage from unit tests',
  registers: [metricsRegistry],
})

export const coverageStatementsPct = new Gauge({
  name: 'coverage_statements_pct',
  help: 'Statement coverage percentage from unit tests',
  registers: [metricsRegistry],
})

export const coverageLastRunTimestamp = new Gauge({
  name: 'coverage_last_run_timestamp_seconds',
  help: 'Unix timestamp of the last coverage report',
  registers: [metricsRegistry],
})

/**
 * Update coverage gauges from a result object.
 * Used both for DB initialization and when new results arrive via API.
 */
export function updateCoverageMetrics(run: {
  linesPct: number
  branchesPct: number
  functionsPct: number
  statementsPct: number
  timestamp: Date
}) {
  coverageLinesPct.set(run.linesPct)
  coverageBranchesPct.set(run.branchesPct)
  coverageFunctionsPct.set(run.functionsPct)
  coverageStatementsPct.set(run.statementsPct)
  coverageLastRunTimestamp.set(run.timestamp.getTime() / 1000)
}

/**
 * Initialize coverage metrics from DB.
 * Called from the /api/metrics handler on first scrape so it runs in a
 * proper request context on every pod. Guarded to only execute once.
 */
let _coverageMetricsInitialized = false
export async function initCoverageMetrics() {
  if (_coverageMetricsInitialized) return
  _coverageMetricsInitialized = true

  try {
    const { db } = await import('@/db')
    const { coverageResults } = await import('@/db/schema')
    const { desc } = await import('drizzle-orm')

    const latest = await db
      .select()
      .from(coverageResults)
      .orderBy(desc(coverageResults.timestamp))
      .limit(1)
      .get()

    if (latest) {
      updateCoverageMetrics(latest)
    }
  } catch (err) {
    // Allow retry on next scrape if init fails
    _coverageMetricsInitialized = false
    console.error('Failed to initialize coverage metrics from DB:', err)
  }
}

// =============================================================================
// ERROR METRICS
// =============================================================================

export const errorsTotal = new Counter({
  name: 'errors_total',
  help: 'Total application errors',
  labelNames: ['type', 'location'], // type: 'api', 'render', 'database', 'external'
  registers: [metricsRegistry],
})

export const errorsByCode = new Counter({
  name: 'errors_by_code_total',
  help: 'Errors by HTTP status code',
  labelNames: ['status_code', 'route'],
  registers: [metricsRegistry],
})

// =============================================================================
// KID-SONGS DOORBELL METRICS
// =============================================================================
// The emitter half of the abaci -> Yoto card easter egg. It is deliberately
// fire-and-forget: a committed song mutation must never be rolled back or
// delayed because the NAS receiver is down, so ringKidSongsDoorbell() resolves
// on every path and the caller cannot tell the difference. These counters are
// the only way that difference becomes visible.
//
// The receiver publishes its own /metrics on the NAS (job="abaci-song-doorbell",
// wired in infra/terraform/abaci-song-doorbell-monitor.tf), but it can only
// count pings that ARRIVED. A ring that never landed — receiver down, secret
// rotated on one side, LAN partition — is invisible there by construction and
// visible only here. Comparing the two sides is the point.

export const kidSongsDoorbellRingsTotal = new Counter({
  name: 'kid_songs_doorbell_rings_total',
  help: 'Doorbell rings after a committed kid-song mutation, by terminal outcome',
  // delivered = 202 accepted; rejected = a non-retryable status; exhausted = all
  // three attempts failed; unconfigured = no URL (the normal state off prod);
  // misconfigured = URL/secret failed validation; error = the emitter itself threw.
  labelNames: ['outcome'],
  registers: [metricsRegistry],
})

export const kidSongsDoorbellAttemptsTotal = new Counter({
  name: 'kid_songs_doorbell_attempts_total',
  help: 'Individual HTTP attempts made to the doorbell; one ring makes up to three',
  registers: [metricsRegistry],
})

// =============================================================================
// CONVENIENCE NAMESPACE EXPORT
// =============================================================================

export const metrics = {
  http: {
    requestDuration: httpRequestDuration,
    requestTotal: httpRequestTotal,
    requestsInFlight: httpRequestsInFlight,
    requestSize: httpRequestSize,
    responseSize: httpResponseSize,
  },
  socket: {
    connections: socketConnections,
    connectionsTotal: socketConnectionsTotal,
    eventsTotal: socketEventsTotal,
    roomsActive: socketRoomsActive,
  },
  db: {
    queryDuration: dbQueryDuration,
    queryTotal: dbQueryTotal,
    connectionsActive: dbConnectionsActive,
  },
  practice: {
    sessionsActive: practiceSessionsActive,
    sessionsTotal: practiceSessionsTotal,
    problemsTotal: practiceProblemsTotal,
    responseTime: practiceResponseTime,
    streakMax: practiceStreakMax,
    glitchesTotal: practiceGlitchesTotal,
  },
  practicePicker: {
    loadDuration: practicePickerLoadDuration,
    payloadSize: practicePickerPayloadSize,
    studentsReturned: practicePickerStudentsReturned,
    bktLoadDuration: practicePickerBktLoadDuration,
    bktPlayers: practicePickerBktPlayers,
    bktChunks: practicePickerBktChunks,
    bktSessions: practicePickerBktSessions,
    bktEvidence: practicePickerBktEvidence,
  },
  arcade: {
    sessionsActive: arcadeSessionsActive,
    sessionsTotal: arcadeSessionsTotal,
    gamesCompleted: arcadeGamesCompleted,
    scoreHistogram: arcadeScoreHistogram,
    highScore: arcadeHighScore,
  },
  worksheet: {
    generationsTotal: worksheetGenerationsTotal,
    generationDuration: worksheetGenerationDuration,
    problemsGenerated: worksheetProblemsGenerated,
  },
  flashcard: {
    generationsTotal: flashcardGenerationsTotal,
    cardsGenerated: flashcardCardsGenerated,
  },
  flowchart: {
    viewsTotal: flowchartViewsTotal,
    workshopSessionsActive: flowchartWorkshopSessionsActive,
    workshopProblemsTotal: flowchartWorkshopProblemsTotal,
  },
  vision: {
    recordingsActive: visionRecordingsActive,
    recordingsTotal: visionRecordingsTotal,
    framesProcessed: visionFramesProcessed,
    recognitionsTotal: visionRecognitionsTotal,
    remoteCameraSessionsActive: remoteCameraSessionsActive,
  },
  classroom: {
    active: classroomsActive,
    studentsTotal: classroomStudentsTotal,
    playerLogins: playerLoginsTotal,
    teacherLogins: teacherLoginsTotal,
  },
  curriculum: {
    skillMastery: curriculumSkillMastery,
    skillsUnlocked: curriculumSkillsUnlocked,
    sessionsCompleted: curriculumSessionsCompleted,
  },
  llm: {
    requestsTotal: llmRequestsTotal,
    requestDuration: llmRequestDuration,
    tokensUsed: llmTokensUsed,
  },
  smokeTest: {
    lastStatus: smokeTestLastStatus,
    lastRunTimestamp: smokeTestLastRunTimestamp,
    lastDuration: smokeTestLastDuration,
    lastTotal: smokeTestLastTotal,
    lastPassed: smokeTestLastPassed,
    lastFailed: smokeTestLastFailed,
    runsTotal: smokeTestRunsTotal,
  },
  coverage: {
    linesPct: coverageLinesPct,
    branchesPct: coverageBranchesPct,
    functionsPct: coverageFunctionsPct,
    statementsPct: coverageStatementsPct,
    lastRunTimestamp: coverageLastRunTimestamp,
  },
  errors: {
    total: errorsTotal,
    byCode: errorsByCode,
  },
  kidSongsDoorbell: {
    rings: kidSongsDoorbellRingsTotal,
    attempts: kidSongsDoorbellAttemptsTotal,
  },
  sessions: {
    active: sessionsActive,
    duration: sessionDuration,
    pageViews: pageViewsTotal,
    uniqueVisitors: uniqueVisitorsDaily,
  },
}
