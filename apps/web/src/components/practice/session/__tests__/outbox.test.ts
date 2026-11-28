/**
 * @vitest-environment jsdom
 *
 * The outbox (practice-kinds plan of record §8 A23.4, A23.7): the head in
 * flight alone, terminal drops alone, the T3 backoff and what cuts it short,
 * T2 and the outage episode, Send now, the sessionStorage mirror and its
 * 24 h sweep, and the tab's one transport (no page attaches). Fake timers
 * throughout: T2 and T3 are the only timers, and nothing polls.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  BACKOFF_MS,
  createOutbox,
  type OutboxEntry,
  type OutboxTransport,
  outboxFor,
  PILL_DELAY_MS,
  planHasPendingTries,
  resetOutboxStore,
  STORAGE_MAX_AGE_MS,
  STORAGE_PREFIX,
  setOutboxTransport,
} from '../outbox'

/** A send the test settles: its entry, its signal, and the two outcomes */
interface Attempt {
  entry: OutboxEntry
  signal: AbortSignal
  land(reply?: unknown): void
  fail(error: unknown): void
}

function wire(extra: Partial<OutboxTransport> = {}) {
  const attempts: Attempt[] = []
  const transport: OutboxTransport = {
    send: (entry, signal) =>
      new Promise((resolve, reject) => {
        attempts.push({ entry, signal, land: (r = { ok: entry.id }) => resolve(r), fail: reject })
      }),
    onDropped: vi.fn(),
    onDrained: vi.fn(),
    onEpisodeEnd: vi.fn(),
    ...extra,
  }
  return { attempts, transport, last: () => attempts[attempts.length - 1] }
}

const retryable = (failure = 'network') =>
  Object.assign(new Error(failure), { retryable: true, failure })
const refused = () => Object.assign(new Error('refused'), { status: 400 })

const tryEntry = (n: number) => ({
  id: `try-${n}`,
  type: 'try' as const,
  playerId: 'kid-1',
  planId: 'plan-1',
  body: { tryId: `try-${n}` },
  try: {
    tryId: `try-${n}`,
    partIndex: 0,
    itemId: `p0s${n}`,
    round: 0,
    mode: 'first_or_retry' as const,
    skipped: false,
    answer: n,
  },
})

const flush = () => vi.advanceTimersByTimeAsync(0)

beforeEach(() => {
  vi.useFakeTimers()
  sessionStorage.clear()
})
afterEach(() => {
  resetOutboxStore()
  vi.useRealTimers()
})

describe('order: the head is in flight alone', () => {
  it('sends the next entry only after the head is answered, and resolves each with its reply', async () => {
    const w = wire()
    const outbox = createOutbox('plan-1', { transport: w.transport })
    const a = outbox.enqueue(tryEntry(1))
    const b = outbox.enqueue(tryEntry(2))
    await flush()
    expect(w.attempts.map((x) => x.entry.id)).toEqual(['try-1'])
    expect(outbox.getSnapshot().pendingTries).toBe(2)

    w.last().land({ plan: 'after-1' })
    await flush()
    expect(await a).toEqual({ landed: true, reply: { plan: 'after-1' } })
    expect(w.attempts.map((x) => x.entry.id)).toEqual(['try-1', 'try-2'])

    w.last().land()
    expect((await b).landed).toBe(true)
    expect(outbox.getSnapshot().pendingTries).toBe(0)
    // The landed tries are remembered, in order (the projection reads them)
    expect(outbox.getSnapshot().recentlyLanded.map((t) => t.tryId)).toEqual(['try-1', 'try-2'])
    outbox.dispose()
  })

  it('a terminal failure drops that entry alone; the next is still sent; one resync once none is pending', async () => {
    const w = wire()
    const outbox = createOutbox('plan-1', { transport: w.transport })
    const a = outbox.enqueue(tryEntry(1))
    const b = outbox.enqueue(tryEntry(2))
    await flush()
    const error = refused()
    w.last().fail(error)
    await flush()
    expect(await a).toEqual({ landed: false, error })
    expect(w.transport.onDropped).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'try-1' }),
      error
    )
    // try-2 is pending: no resync yet
    expect(w.transport.onDrained).not.toHaveBeenCalled()
    expect(w.last().entry.id).toBe('try-2')

    w.last().land()
    expect((await b).landed).toBe(true)
    await flush()
    expect(w.transport.onDrained).toHaveBeenCalledTimes(1)
    expect(w.transport.onDrained).toHaveBeenCalledWith({ planId: 'plan-1', playerId: 'kid-1' })
    outbox.dispose()
  })

  it('a dropped try stays in the settled tries, in submit order, until the resync resolves it (A25 (24))', async () => {
    const w = wire()
    const outbox = createOutbox('plan-1', { transport: w.transport })
    void outbox.enqueue(tryEntry(1))
    void outbox.enqueue(tryEntry(2))
    void outbox.enqueue(tryEntry(3))
    await flush()
    w.last().land()
    await flush()
    w.last().fail(refused())
    await flush()
    w.last().land()
    await flush()
    // The screen projects past try-2 as if it landed: the drop does not move it
    expect(outbox.getSnapshot().recentlyLanded.map((t) => [t.tryId, t.dropped ?? false])).toEqual([
      ['try-1', false],
      ['try-2', true],
      ['try-3', false],
    ])
    // The server's plan is applied: the drop stops counting
    outbox.resolveDrops()
    expect(outbox.getSnapshot().recentlyLanded.map((t) => t.tryId)).toEqual(['try-1', 'try-3'])
    outbox.dispose()
  })

  it("a glitch entry's 404 drops it alone: one request, the try behind it sent, no resync", async () => {
    const w = wire()
    const outbox = createOutbox('plan-1', { transport: w.transport })
    const glitch = outbox.enqueue({
      id: 'GL-7K2Q',
      type: 'glitch',
      playerId: 'kid-1',
      planId: 'plan-1',
      body: { ref: 'GL-7K2Q' },
    })
    void outbox.enqueue(tryEntry(1))
    await flush()
    w.last().fail(Object.assign(new Error('not found'), { status: 404 }))
    expect((await glitch).landed).toBe(false)
    await flush()
    expect(w.attempts.map((x) => x.entry.id)).toEqual(['GL-7K2Q', 'try-1'])
    w.last().land()
    await flush()
    // A dropped glitch row is not a dropped try: nothing to resync
    expect(w.transport.onDrained).not.toHaveBeenCalled()
    outbox.dispose()
  })

  it('no drop, no resync', async () => {
    const w = wire()
    const outbox = createOutbox('plan-1', { transport: w.transport })
    void outbox.enqueue(tryEntry(1))
    await flush()
    w.last().land()
    await flush()
    expect(w.transport.onDrained).not.toHaveBeenCalled()
    outbox.dispose()
  })
})

describe('T3: the backoff', () => {
  it('resends on 0, 1, 2, 4, 8, 16, 30, 30 s, the same entry each time', async () => {
    const w = wire()
    const outbox = createOutbox('plan-1', { transport: w.transport })
    void outbox.enqueue(tryEntry(1))
    await flush()
    const waits = [...BACKOFF_MS, 30000]
    expect(waits).toEqual([0, 1000, 2000, 4000, 8000, 16000, 30000, 30000])
    for (const wait of waits) {
      const sent = w.attempts.length
      w.last().fail(retryable())
      await flush()
      if (wait > 0) {
        expect(w.attempts.length).toBe(sent)
        await vi.advanceTimersByTimeAsync(wait - 1)
        expect(w.attempts.length).toBe(sent)
        await vi.advanceTimersByTimeAsync(1)
      }
      expect(w.attempts.length).toBe(sent + 1)
    }
    expect(new Set(w.attempts.map((x) => x.entry.id))).toEqual(new Set(['try-1']))
    expect(w.last().entry.attempts).toBe(9)
    outbox.dispose()
  })

  it('`online` and the tab turning visible cut a wait short', async () => {
    const w = wire()
    const outbox = createOutbox('plan-1', { transport: w.transport })
    void outbox.enqueue(tryEntry(1))
    await flush()
    w.last().fail(retryable()) // resent at once
    await flush()
    w.last().fail(retryable()) // now waits 1 s
    await flush()
    expect(w.attempts).toHaveLength(2)
    window.dispatchEvent(new Event('online'))
    await flush()
    expect(w.attempts).toHaveLength(3)

    w.last().fail(retryable()) // waits 2 s
    await flush()
    expect(w.attempts).toHaveLength(3)
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
    await flush()
    expect(w.attempts).toHaveLength(4)
    outbox.dispose()
  })
})

describe('T2: the pill and the outage episode', () => {
  it('flips delayed 5 s after the head was enqueued, and reports the episode once when it ends', async () => {
    let clock = 1_000_000
    const w = wire()
    const outbox = createOutbox('plan-1', { now: () => clock, transport: w.transport })
    void outbox.enqueue(tryEntry(1))
    void outbox.enqueue(tryEntry(2))
    await flush()
    w.last().fail(retryable('timeout'))
    await flush()

    clock += PILL_DELAY_MS - 1
    await vi.advanceTimersByTimeAsync(PILL_DELAY_MS - 1)
    expect(outbox.getSnapshot().delayed).toBe(false)
    clock += 1
    await vi.advanceTimersByTimeAsync(1)
    expect(outbox.getSnapshot().delayed).toBe(true)

    // The tries land: the episode ends, once, with what it saw
    clock += 3000
    w.last().land()
    await flush()
    expect(outbox.getSnapshot().delayed).toBe(true) // try-2 is pending
    w.last().land()
    await flush()
    expect(outbox.getSnapshot().delayed).toBe(false)
    expect(w.transport.onEpisodeEnd).toHaveBeenCalledTimes(1)
    expect(w.transport.onEpisodeEnd).toHaveBeenCalledWith(
      {
        tries: 2,
        attempts: 3,
        firstEnqueuedAt: 1_000_000,
        pillShownAt: 1_000_000 + PILL_DELAY_MS,
        resolvedAfterMs: 3000,
        lastFailure: 'timeout',
      },
      { planId: 'plan-1', playerId: 'kid-1' }
    )
    outbox.dispose()
  })

  it('a blip resent at 0 s and answered at once shows nothing', async () => {
    const w = wire()
    const outbox = createOutbox('plan-1', { transport: w.transport })
    void outbox.enqueue(tryEntry(1))
    await flush()
    w.last().fail(retryable('network'))
    await flush()
    expect(w.attempts).toHaveLength(2)
    w.last().land()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(outbox.getSnapshot().delayed).toBe(false)
    expect(w.transport.onEpisodeEnd).not.toHaveBeenCalled()
    outbox.dispose()
  })

  it('a head answered inside 5 s shows nothing', async () => {
    const w = wire()
    const outbox = createOutbox('plan-1', { transport: w.transport })
    void outbox.enqueue(tryEntry(1))
    await vi.advanceTimersByTimeAsync(4000)
    w.last().land()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(outbox.getSnapshot().delayed).toBe(false)
    expect(w.transport.onEpisodeEnd).not.toHaveBeenCalled()
    outbox.dispose()
  })
})

describe('Send now', () => {
  it('aborts the attempt in flight and sends the head again at once; the aborted reply is ignored', async () => {
    const w = wire()
    const outbox = createOutbox('plan-1', { transport: w.transport })
    const a = outbox.enqueue(tryEntry(1))
    await flush()
    const first = w.last()

    outbox.sendNow()
    await flush()
    expect(first.signal.aborted).toBe(true)
    expect(w.attempts).toHaveLength(2)
    expect(outbox.getSnapshot().sending).toBe(true)

    // The aborted attempt's late answer changes nothing
    first.fail(retryable())
    await flush()
    expect(w.attempts).toHaveLength(2)

    w.last().land({ plan: 'p' })
    expect(await a).toEqual({ landed: true, reply: { plan: 'p' } })
    expect(outbox.getSnapshot().sending).toBe(false)
    outbox.dispose()
  })

  it('cuts a backoff wait short', async () => {
    const w = wire()
    const outbox = createOutbox('plan-1', { transport: w.transport })
    void outbox.enqueue(tryEntry(1))
    await flush()
    w.last().fail(retryable())
    await flush()
    w.last().fail(retryable()) // waits 1 s
    await flush()
    expect(w.attempts).toHaveLength(2)
    outbox.sendNow()
    await flush()
    expect(w.attempts).toHaveLength(3)
    outbox.dispose()
  })
})

describe("the tab's one transport: no page attaches anything (A25 (23))", () => {
  it('with no transport the entries wait and no timer runs; once it is set they are sent', async () => {
    void outboxFor('plan-1').enqueue(tryEntry(1))
    await vi.advanceTimersByTimeAsync(60_000)
    expect(vi.getTimerCount()).toBe(0)
    expect(outboxFor('plan-1').getSnapshot().delayed).toBe(false)

    const w = wire()
    setOutboxTransport(w.transport)
    await flush()
    expect(w.attempts.map((x) => x.entry.id)).toEqual(['try-1'])
    w.last().land()
    await flush()
    expect(outboxFor('plan-1').getSnapshot().pendingTries).toBe(0)
  })

  it("drains this tab's stored outboxes with no page mounted, and its backoff runs with none", async () => {
    sessionStorage.setItem(
      `${STORAGE_PREFIX}plan-9`,
      JSON.stringify({ savedAt: Date.now(), entries: [{ ...tryEntry(1), planId: 'plan-9' }] })
    )
    const w = wire()
    setOutboxTransport(w.transport)
    await flush()
    expect(w.attempts.map((x) => x.entry.id)).toEqual(['try-1'])
    w.last().fail(retryable())
    await flush()
    w.last().fail(retryable()) // a 1 s wait, armed with no page mounted
    await vi.advanceTimersByTimeAsync(1000)
    expect(w.attempts).toHaveLength(3)
    w.last().land()
    await flush()
    expect(sessionStorage.getItem(`${STORAGE_PREFIX}plan-9`)).toBeNull()
  })

  it('a drop with no page mounted is told to the transport, and so is the drain and the episode', async () => {
    const w = wire()
    setOutboxTransport(w.transport)
    const outbox = outboxFor('plan-1')
    void outbox.enqueue(tryEntry(1))
    await flush()
    await vi.advanceTimersByTimeAsync(PILL_DELAY_MS)
    expect(outbox.getSnapshot().delayed).toBe(true)
    const error = refused()
    w.last().fail(error)
    await flush()
    expect(w.transport.onDropped).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'try-1' }),
      error
    )
    expect(w.transport.onDrained).toHaveBeenCalledWith({ planId: 'plan-1', playerId: 'kid-1' })
    expect(w.transport.onEpisodeEnd).toHaveBeenCalledTimes(1)
  })
})

describe('sessionStorage: survives a reload, dies with the tab', () => {
  it('mirrors every change under abaci.outbox.<planId>, deletes it when empty, and restores it', async () => {
    const key = `${STORAGE_PREFIX}plan-1`
    const outbox = createOutbox('plan-1', { storage: sessionStorage })
    void outbox.enqueue(tryEntry(1)) // no page: kept, not sent
    void outbox.enqueue(tryEntry(2))
    const stored = JSON.parse(sessionStorage.getItem(key)!)
    expect(stored.entries.map((e: OutboxEntry) => e.id)).toEqual(['try-1', 'try-2'])
    outbox.dispose()

    // The reload: a fresh outbox reads them back, and the page drains them
    const reloaded = createOutbox('plan-1', { storage: sessionStorage })
    expect(reloaded.getSnapshot().pendingTries).toBe(2)
    reloaded.dispose()
    const w = wire()
    const drained = createOutbox('plan-1', { storage: sessionStorage, transport: w.transport })
    await flush()
    w.last().land()
    await flush()
    w.last().land()
    await flush()
    expect(w.attempts.map((x) => x.entry.id)).toEqual(['try-1', 'try-2'])
    expect(sessionStorage.getItem(key)).toBeNull()
    drained.dispose()
  })

  it('outboxFor sweeps stored outboxes older than 24 h, and only those', () => {
    const now = Date.now()
    sessionStorage.setItem(
      `${STORAGE_PREFIX}old`,
      JSON.stringify({ savedAt: now - STORAGE_MAX_AGE_MS - 1, entries: [tryEntry(1)] })
    )
    sessionStorage.setItem(
      `${STORAGE_PREFIX}fresh`,
      JSON.stringify({ savedAt: now - 1000, entries: [tryEntry(2)] })
    )
    sessionStorage.setItem('someone.else', 'kept')

    outboxFor('another-plan')

    expect(sessionStorage.getItem(`${STORAGE_PREFIX}old`)).toBeNull()
    expect(sessionStorage.getItem(`${STORAGE_PREFIX}fresh`)).not.toBeNull()
    expect(sessionStorage.getItem('someone.else')).toBe('kept')
    expect(outboxFor('fresh').getSnapshot().pendingTries).toBe(1)
  })

  it("the store answers the active-plan query's gate by plan, not by player", () => {
    void outboxFor('plan-1').enqueue(tryEntry(1))
    expect(planHasPendingTries('plan-1')).toBe(true)
    // The same player's next session is not held by this one's outbox
    expect(planHasPendingTries('plan-2')).toBe(false)
  })
})
