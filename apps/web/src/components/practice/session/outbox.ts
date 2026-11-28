/**
 * The outbox (practice-kinds plan of record §8 A23.4): a session's server
 * writes (tries, do-overs and glitch rows) in submit order, kept for the life
 * of the tab, not of the page. Replaces `writeQueue.ts`, which dropped every
 * write queued behind a failure.
 *
 * - **A module store keyed by plan** (`outboxFor(planId)`). The practice page
 *   leaves for the summary when the plan ends; the entries stay here and the
 *   page that attaches next (the summary) drains them.
 * - **The head is in flight alone**; the next entry is sent only after the
 *   head's reply. A reply to try N acknowledges every try before it, so every
 *   screen a reply produces is reached with no try pending.
 * - **Retryable** failures (network, T1's timeout, 5xx, 503 contention, 409
 *   `unknown_kind`) resend the head on the backoff T3 (`0, 1, 2, 4, 8, 16,
 *   30, 30…` s); `online`, the tab turning visible and **Send now** cut it
 *   short. The resend is safe: the server answers a duplicate `tryId` from
 *   the stored row before anything else.
 * - **Terminal** failures (every other 4xx) drop the entry alone, tell the
 *   attached page (`onDropped`) and send the next entry: the server judges each
 *   on its own. The page resyncs once no try is pending (`onDrained`).
 * - **T2**: the head not landed 5 s after it was enqueued flips `delayed`
 *   (the pill, the hold line). One outage episode runs from that moment until
 *   no try is pending; it is reported once (`onEpisodeEnd`).
 * - Mirrored to `sessionStorage` (`abaci.outbox.<planId>`) on every change and
 *   deleted when empty: it survives a reload and dies with the tab.
 *
 * T2 and T3 are the only timers here (T1 is the transport's, per attempt), both
 * cleared when no page is attached. Kind-blind and React-free; React reads it
 * through `useOutboxState.ts`.
 */

/** Why the head's last attempt failed, as the `save_delayed` row names it */
export type SaveFailure = 'timeout' | 'network' | 'http_5xx' | 'contention' | 'unknown_kind'

/** What the screen needs of a pending try (projection, the hold, the glitch rows) */
export interface PendingTry {
  tryId: string
  partIndex: number
  itemId: string
  round: number
  mode: 'first_or_retry' | 'do_over'
  /** A skip: recorded wrong, its answer shown */
  skipped: boolean
  /** The answer sent (the glitch rows carry it) */
  answer: number | string | null
}

export interface OutboxEntry {
  /** The try's id, or the glitch's reference */
  id: string
  type: 'try' | 'glitch'
  playerId: string
  planId: string
  /** The request body as it is sent (the record wire's submission, or the glitch POST) */
  body: unknown
  /** A try's position and answer */
  try?: PendingTry
  enqueuedAt: number
  /** Attempts made so far */
  attempts: number
}

/** How an entry ended: landed with the server's reply, or dropped on a terminal failure */
export type EntryOutcome = { landed: true; reply: unknown } | { landed: false; error: unknown }

/** One outage episode: from the pill showing until no try is pending (A23.1 G3) */
export interface SaveDelayedEpisode {
  tries: number
  attempts: number
  firstEnqueuedAt: number
  pillShownAt: number
  /** From the pill showing until the last pending try landed or dropped */
  resolvedAfterMs: number
  lastFailure: SaveFailure
}

/** What the attached page gives the outbox: the wire, and where to say what happened. */
export interface OutboxTransport {
  /**
   * Send one entry, once. Resolves to the reply; rejects with an error whose
   * `retryable: true` (and `failure`) marks a retryable failure, anything else
   * being terminal. Must give up when `signal` aborts.
   */
  send(entry: OutboxEntry, signal: AbortSignal): Promise<unknown>
  /** A terminal failure dropped this entry */
  onDropped?(entry: OutboxEntry, error: unknown): void
  /** No try is pending any more, and one was dropped since the last drain: resync */
  onDrained?(): void
  /** An outage episode ended */
  onEpisodeEnd?(episode: SaveDelayedEpisode): void
}

export interface OutboxSnapshot {
  /** Pending entries, the head first */
  entries: readonly OutboxEntry[]
  /** Pending tries (the pill's count) */
  pendingTries: number
  /** T2 flipped in the episode now running (stays until no try is pending) */
  delayed: boolean
  /** A Send now attempt is in flight */
  sending: boolean
  /**
   * Tries landed in this tab, newest last (at most {@link RECENT_LANDED}): with
   * the pending ones, the tries a plan from the server may not show yet.
   */
  recentlyLanded: readonly PendingTry[]
}

export interface Outbox {
  readonly planId: string
  /** Queue an entry at the tail; resolves when it lands or is dropped. */
  enqueue(
    entry: Omit<OutboxEntry, 'attempts' | 'enqueuedAt'> & { enqueuedAt?: number }
  ): Promise<EntryOutcome>
  /** Abort any attempt in flight, reset the backoff and send the head at once. */
  sendNow(): void
  /** Attach a page's transport (one at a time; the latest wins). Returns the detach. */
  attach(transport: OutboxTransport): () => void
  subscribe(listener: () => void): () => void
  getSnapshot(): OutboxSnapshot
  /** Stop timers and listeners (tests; the store never disposes a live outbox) */
  dispose(): void
}

/** T2: the head not landed this long after it was enqueued shows the pill */
export const PILL_DELAY_MS = 5000
/** T3: the delay before each resend, by consecutive failures (the first is today's immediate resend) */
export const BACKOFF_MS = [0, 1000, 2000, 4000, 8000, 16000, 30000] as const
/** How many landed tries the snapshot remembers */
export const RECENT_LANDED = 50
/** The sessionStorage key prefix */
export const STORAGE_PREFIX = 'abaci.outbox.'
/** A stored outbox older than this is deleted unread */
export const STORAGE_MAX_AGE_MS = 24 * 60 * 60 * 1000

/** Whether a transport's failure is worth a resend (and which failure it was). */
export function retryableFailure(error: unknown): SaveFailure | null {
  if (error && typeof error === 'object' && (error as { retryable?: unknown }).retryable === true) {
    const failure = (error as { failure?: unknown }).failure
    return typeof failure === 'string' ? (failure as SaveFailure) : 'network'
  }
  return null
}

interface StoredOutbox {
  savedAt: number
  entries: OutboxEntry[]
}

export interface CreateOutboxOptions {
  /** Mirror to this storage (sessionStorage in the browser); none in tests by default */
  storage?: Storage | null
  now?: () => number
}

export function createOutbox(planId: string, options: CreateOutboxOptions = {}): Outbox {
  const storage = options.storage ?? null
  const now = options.now ?? (() => Date.now())
  const key = `${STORAGE_PREFIX}${planId}`

  let entries: OutboxEntry[] = restore()
  const waiters = new Map<string, (outcome: EntryOutcome) => void>()
  const listeners = new Set<() => void>()
  let transport: OutboxTransport | null = null
  let recentlyLanded: PendingTry[] = []

  // The attempt in flight: its generation (a reply of an older one is ignored)
  let generation = 0
  let inFlight: AbortController | null = null
  let sending = false
  // T3
  let backoffTimer: ReturnType<typeof setTimeout> | null = null
  let consecutiveFailures = 0
  let lastFailure: SaveFailure | null = null
  // T2, armed for the head it names
  let pillTimer: ReturnType<typeof setTimeout> | null = null
  let pillTimerFor: string | null = null
  // The episode running, if any
  let episode: {
    pillShownAt: number
    tryIds: Set<string>
    attempts: number
    firstEnqueuedAt: number
  } | null = null
  let droppedSinceDrain = false
  // Drops that happened with no page attached, told to the next one
  const untoldDrops: Array<{ entry: OutboxEntry; error: unknown }> = []

  let snapshot = makeSnapshot()

  function pendingTryCount() {
    return entries.reduce((n, e) => n + (e.type === 'try' ? 1 : 0), 0)
  }

  function makeSnapshot(): OutboxSnapshot {
    return {
      entries: [...entries],
      pendingTries: pendingTryCount(),
      delayed: episode !== null,
      sending,
      recentlyLanded,
    }
  }

  function changed() {
    persist()
    snapshot = makeSnapshot()
    for (const listener of [...listeners]) listener()
  }

  function restore(): OutboxEntry[] {
    if (!storage) return []
    try {
      const raw = storage.getItem(key)
      if (!raw) return []
      const stored = JSON.parse(raw) as StoredOutbox
      if (!Array.isArray(stored.entries)) return []
      return stored.entries
    } catch {
      return []
    }
  }

  function persist() {
    if (!storage) return
    try {
      if (entries.length === 0) storage.removeItem(key)
      else storage.setItem(key, JSON.stringify({ savedAt: now(), entries } satisfies StoredOutbox))
    } catch {
      // Storage full or unavailable: the in-memory outbox still runs
    }
  }

  function clearBackoff() {
    if (backoffTimer !== null) clearTimeout(backoffTimer)
    backoffTimer = null
  }

  function clearPillTimer() {
    if (pillTimer !== null) clearTimeout(pillTimer)
    pillTimer = null
    pillTimerFor = null
  }

  /** The head has waited past T2: the episode starts (once), if a try is pending. */
  function startEpisode() {
    if (episode || pendingTryCount() === 0) return
    const tries = entries.filter((e) => e.type === 'try')
    episode = {
      pillShownAt: now(),
      tryIds: new Set(tries.map((e) => e.id)),
      // Every attempt of the episode's tries, those before the pill included
      attempts: tries.reduce((n, e) => n + e.attempts, 0),
      firstEnqueuedAt: Math.min(...tries.map((e) => e.enqueuedAt)),
    }
    changed()
  }

  /** Arm T2 for the head, if it is not armed for it already. */
  function armPillTimer() {
    const head = entries[0]
    if (!head || !transport || episode) return
    if (pillTimerFor === head.id) return
    clearPillTimer()
    const due = head.enqueuedAt + PILL_DELAY_MS - now()
    if (due <= 0) {
      startEpisode()
      return
    }
    pillTimerFor = head.id
    pillTimer = setTimeout(() => {
      pillTimer = null
      startEpisode()
    }, due)
  }

  /** No try pending: the episode (if any) ends, and a drop since the last drain resyncs. */
  function afterSettled() {
    if (pendingTryCount() > 0) return
    if (episode) {
      const ended = episode
      episode = null
      const resolvedAt = now()
      transport?.onEpisodeEnd?.({
        tries: ended.tryIds.size,
        attempts: ended.attempts,
        firstEnqueuedAt: ended.firstEnqueuedAt,
        pillShownAt: ended.pillShownAt,
        resolvedAfterMs: resolvedAt - ended.pillShownAt,
        // A head that never failed and was only slow: no reply in time
        lastFailure: lastFailure ?? 'timeout',
      })
      lastFailure = null
      // The pill goes with the episode
      changed()
    }
    // A failure outside an episode is not the next episode's
    lastFailure = null
    if (droppedSinceDrain) {
      droppedSinceDrain = false
      transport?.onDrained?.()
    }
  }

  function settleHead(outcome: EntryOutcome) {
    const head = entries[0]
    if (!head) return
    entries = entries.slice(1)
    inFlight = null
    sending = false
    consecutiveFailures = 0
    clearPillTimer()
    if (outcome.landed && head.try) {
      recentlyLanded = [...recentlyLanded, head.try].slice(-RECENT_LANDED)
    }
    if (!outcome.landed && head.type === 'try') droppedSinceDrain = true
    const waiter = waiters.get(head.id)
    waiters.delete(head.id)
    if (!outcome.landed) {
      if (transport?.onDropped) transport.onDropped(head, outcome.error)
      else untoldDrops.push({ entry: head, error: outcome.error })
    }
    changed()
    waiter?.(outcome)
    afterSettled()
    pump()
  }

  function pump() {
    if (!transport || inFlight || backoffTimer !== null) return
    const head = entries[0]
    if (!head) return
    armPillTimer()
    const gen = ++generation
    const controller = new AbortController()
    inFlight = controller
    const sent: OutboxEntry = { ...head, attempts: head.attempts + 1 }
    entries = [sent, ...entries.slice(1)]
    if (episode && sent.type === 'try') {
      episode.attempts += 1
      episode.tryIds.add(sent.id)
    }
    changed()
    const send = transport.send
    let promise: Promise<unknown>
    try {
      promise = send(sent, controller.signal)
    } catch (error) {
      promise = Promise.reject(error)
    }
    promise.then(
      (reply) => {
        if (gen !== generation) return
        settleHead({ landed: true, reply })
      },
      (error) => {
        if (gen !== generation) return
        const failure = retryableFailure(error)
        if (failure === null) {
          settleHead({ landed: false, error })
          return
        }
        inFlight = null
        sending = false
        lastFailure = failure
        consecutiveFailures += 1
        const delay = BACKOFF_MS[Math.min(consecutiveFailures - 1, BACKOFF_MS.length - 1)]
        changed()
        if (delay === 0) {
          pump()
          return
        }
        backoffTimer = setTimeout(() => {
          backoffTimer = null
          pump()
        }, delay)
      }
    )
  }

  /** `online`, or the tab turning visible: a backoff wait ends now. */
  function cutBackoffShort() {
    if (backoffTimer === null) return
    clearBackoff()
    pump()
  }
  const onVisibility = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') cutBackoffShort()
  }
  if (typeof window !== 'undefined') window.addEventListener('online', cutBackoffShort)
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility)

  return {
    planId,
    enqueue(input) {
      const entry: OutboxEntry = {
        ...input,
        enqueuedAt: input.enqueuedAt ?? now(),
        attempts: 0,
      }
      const outcome = new Promise<EntryOutcome>((resolve) => waiters.set(entry.id, resolve))
      entries = [...entries, entry]
      if (episode && entry.type === 'try') episode.tryIds.add(entry.id)
      changed()
      pump()
      return outcome
    },
    sendNow() {
      if (entries.length === 0) return
      inFlight?.abort()
      inFlight = null
      generation += 1
      clearBackoff()
      consecutiveFailures = 0
      sending = true
      changed()
      pump()
    },
    attach(next) {
      transport = next
      while (untoldDrops.length > 0 && next.onDropped) {
        const drop = untoldDrops.shift()!
        next.onDropped(drop.entry, drop.error)
      }
      if (inFlight === null) clearBackoff()
      pump()
      armPillTimer()
      return () => {
        if (transport !== next) return
        transport = null
        // Unmounted: the timers stop; an attempt in flight finishes and is processed
        clearBackoff()
        clearPillTimer()
      }
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    getSnapshot() {
      return snapshot
    },
    dispose() {
      inFlight?.abort()
      clearBackoff()
      clearPillTimer()
      if (typeof window !== 'undefined') window.removeEventListener('online', cutBackoffShort)
      if (typeof document !== 'undefined')
        document.removeEventListener('visibilitychange', onVisibility)
    },
  }
}

// ============================================================================
// The module store
// ============================================================================

const store = new Map<string, Outbox>()
let swept = false

function browserStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null
  } catch {
    return null
  }
}

/** Delete stored outboxes older than a day (once per tab). Keys of other plans are left alone. */
function sweepOldOutboxes(storage: Storage, now: number) {
  const stale: string[] = []
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i)
    if (!k?.startsWith(STORAGE_PREFIX)) continue
    try {
      const stored = JSON.parse(storage.getItem(k) ?? '{}') as Partial<StoredOutbox>
      if (typeof stored.savedAt !== 'number' || now - stored.savedAt > STORAGE_MAX_AGE_MS) {
        stale.push(k)
      }
    } catch {
      stale.push(k)
    }
  }
  for (const k of stale) storage.removeItem(k)
}

/** The plan's outbox, restored from sessionStorage on first use in this tab. */
export function outboxFor(planId: string): Outbox {
  let outbox = store.get(planId)
  if (!outbox) {
    const storage = browserStorage()
    if (storage && !swept) {
      swept = true
      sweepOldOutboxes(storage, Date.now())
    }
    outbox = createOutbox(planId, { storage })
    store.set(planId, outbox)
  }
  return outbox
}

/** Whether the plan's outbox holds a try (without creating one). */
export function hasPendingTries(planId: string): boolean {
  return (store.get(planId)?.getSnapshot().pendingTries ?? 0) > 0
}

/** Whether any outbox of this tab holds a try of this player (the active-plan query's gate). */
export function playerHasPendingTries(playerId: string): boolean {
  for (const outbox of store.values()) {
    if (outbox.getSnapshot().entries.some((e) => e.type === 'try' && e.playerId === playerId)) {
      return true
    }
  }
  return false
}

/** Forget every outbox (tests). */
export function resetOutboxStore() {
  for (const outbox of store.values()) outbox.dispose()
  store.clear()
  swept = false
}
