/**
 * job-stages — the print-stages wire projection, the elapsed arithmetic and
 * the wording the job row shows. The one rule worth pinning hardest: a running
 * stage's time is the service's own clock (`asOf - startedAt`) carried forward
 * by the time since the answer arrived, never the browser's clock minus
 * `startedAt`.
 */
import { describe, expect, it } from 'vitest'
import {
  activeElapsedS,
  activeStages,
  bedHeldCopy,
  cancelModeOf,
  formatAbout,
  formatElapsed,
  isOlderAnswer,
  jobHeadlineWord,
  mergeJobIntoRoster,
  needsFollowing,
  normalizeControl,
  normalizeStages,
  notAnsweringLine,
  RECEIVED_AT_KEY,
  reconcileRoster,
  SETTLING_TRUST_MS,
  settlingNow,
  stageLine,
  stampRosterReceived,
} from '../job-stages'

const BED_CHECK = {
  key: 'bed_check',
  label: 'Checking the bed',
  state: 'active',
  startedAt: 1000,
  endedAt: null,
  waitingOn: 'the camera and the vision model',
  detail: 'photo 3 of 6',
  typicalS: 331.5,
}

describe('normalizeStages', () => {
  it('keeps the service order and every field', () => {
    const stages = normalizeStages([
      BED_CHECK,
      { key: 'slicing', label: 'Slicing', state: 'pending', typicalS: null },
    ])
    expect(stages.map((s) => s.label)).toEqual(['Checking the bed', 'Slicing'])
    expect(stages[0]).toEqual(BED_CHECK)
    expect(stages[1]).toMatchObject({ startedAt: null, waitingOn: null, typicalS: null })
  })

  it('keeps a key and a state it has never seen', () => {
    const [stage] = normalizeStages([{ key: 'cooling', label: 'Cooling down', state: 'resting' }])
    expect(stage).toMatchObject({ key: 'cooling', label: 'Cooling down', state: 'resting' })
  })

  it('drops an entry with no label and tolerates absence', () => {
    expect(normalizeStages([{ key: 'x', state: 'active' }, null, 3])).toEqual([])
    expect(normalizeStages(undefined)).toEqual([])
  })
})

describe('normalizeControl', () => {
  it('reads cancel and undoS', () => {
    expect(normalizeControl({ cancel: 'deferred', undoS: 8 })).toEqual({
      cancel: 'deferred',
      undoS: 8,
    })
  })
  it('null cancel means the job is over; absent control is null', () => {
    expect(normalizeControl({ cancel: null, undoS: 8 })?.cancel).toBeNull()
    expect(normalizeControl(undefined)).toBeNull()
  })
})

describe('cancelModeOf', () => {
  it("follows the service's control when it sends one", () => {
    expect(cancelModeOf({ phase: 'starting', control: { cancel: 'wait', undoS: 8 } })).toBe('wait')
  })
  it('derives it from the phase for a job from before the contract', () => {
    expect(cancelModeOf({ phase: 'printing' })).toBe('stop')
    expect(cancelModeOf({ phase: 'needs_attention' })).toBe('deferred')
    expect(cancelModeOf({ phase: 'slicing' })).toBe('immediate')
    expect(cancelModeOf({ phase: 'completed' })).toBeNull()
  })
})

describe('needsFollowing', () => {
  it('follows a live job and a settling cancelled one, not a finished one', () => {
    expect(needsFollowing({ phase: 'preflight' })).toBe(true)
    expect(needsFollowing({ phase: 'canceled', settling: true })).toBe(true)
    expect(needsFollowing({ phase: 'canceled', settling: false })).toBe(false)
    expect(needsFollowing({ phase: 'completed' })).toBe(false)
  })
})

describe('activeElapsedS', () => {
  it("counts on the service's clock, plus the time since the answer arrived", () => {
    // Service: started at 1000, answered at 1100. The answer arrived 5 s ago.
    const receivedAtMs = 50_000
    expect(activeElapsedS({ startedAt: 1000 }, 1100, receivedAtMs, receivedAtMs + 5_000)).toBe(105)
  })

  it("ignores the browser's own clock reading entirely", () => {
    // A browser clock hours away from the service's changes nothing.
    const skewed = 9_999_999_999_000
    expect(activeElapsedS({ startedAt: 1000 }, 1100, skewed, skewed)).toBe(100)
  })

  it('is unknown without a start or a service clock', () => {
    expect(activeElapsedS({ startedAt: null }, 1100, 0, 0)).toBeNull()
    expect(activeElapsedS({ startedAt: 1000 }, null, 0, 0)).toBeNull()
  })
})

describe('formatting', () => {
  it('elapsed', () => {
    expect(formatElapsed(8.9)).toBe('8 s')
    expect(formatElapsed(125)).toBe('2 min 5 s')
    expect(formatElapsed(120)).toBe('2 min')
    expect(formatElapsed(3840)).toBe('1 h 4 min')
  })
  it('about: rounded as the print service rounds it', () => {
    expect(formatAbout(null)).toBeNull()
    expect(formatAbout(0)).toBeNull()
    expect(formatAbout(-3)).toBeNull()
    expect(formatAbout(0.2)).toBe('about 1 s')
    expect(formatAbout(18.2)).toBe('about 18 s')
    expect(formatAbout(59.4)).toBe('about 59 s')
    expect(formatAbout(59.6)).toBe('about 1 min')
    expect(formatAbout(75)).toBe('about 1½ min')
    expect(formatAbout(331.5)).toBe('about 5½ min')
    expect(formatAbout(420)).toBe('about 7 min')
    expect(formatAbout(599)).toBe('about 10 min')
    expect(formatAbout(720)).toBe('about 12 min')
    expect(formatAbout(3600)).toBe('about 1 h')
    expect(formatAbout(4500)).toBe('about 1 h 15 min')
  })
})

describe('stageLine', () => {
  const clock = { asOf: 1100, receivedAtMs: 0, nowMs: 2_000 }

  it('an active stage: ticking time, its live line, what it waits on, its usual time', () => {
    const line = stageLine(normalizeStages([BED_CHECK])[0], clock)
    expect(line).toMatchObject({
      label: 'Checking the bed',
      timing: '1 min 42 s',
      detail: 'photo 3 of 6',
      note: 'waiting on the camera and the vision model · usually about 5½ min',
    })
  })

  it('says "usually" only when the service knows a typical time', () => {
    const [stage] = normalizeStages([{ ...BED_CHECK, typicalS: null }])
    expect(stageLine(stage, clock).note).toBe('waiting on the camera and the vision model')
  })

  it('a done stage: how long it took and how it came out', () => {
    const [stage] = normalizeStages([
      { ...BED_CHECK, state: 'done', endedAt: 1331, detail: 'the plate is clear' },
    ])
    expect(stageLine(stage, clock)).toMatchObject({
      timing: 'took 5 min 31 s',
      detail: 'the plate is clear',
      note: null,
    })
  })

  it('a cancelled stage: where it stopped and why', () => {
    const [stage] = normalizeStages([
      {
        ...BED_CHECK,
        state: 'canceled',
        endedAt: 1060,
        detail: 'cancelled: the bed is coming back down, then the printer is free',
      },
    ])
    expect(stageLine(stage, clock)).toMatchObject({
      marker: '✕',
      timing: 'after 1 min',
      detail: 'cancelled: the bed is coming back down, then the printer is free',
    })
  })

  it('a skipped stage says so; a pending one says only its usual time, when known', () => {
    const [skipped, pending, ahead] = normalizeStages([
      { key: 'bed_check', label: 'Checking the bed', state: 'skipped', detail: 'not run' },
      { key: 'slicing', label: 'Slicing', state: 'pending', waitingOn: 'the slicer' },
      { key: 'warming', label: 'Printer getting ready', state: 'pending', typicalS: 420 },
    ])
    expect(stageLine(skipped, clock)).toMatchObject({ timing: 'skipped', detail: 'not run' })
    expect(stageLine(pending, clock)).toMatchObject({ timing: null, detail: null, note: null })
    expect(stageLine(ahead, clock)).toMatchObject({
      timing: 'usually about 7 min',
      detail: null,
      note: null,
    })
  })

  it('does not assume one active stage', () => {
    const stages = normalizeStages([BED_CHECK, { ...BED_CHECK, key: 'slicing', label: 'Slicing' }])
    expect(activeStages(stages)).toHaveLength(2)
  })
})

describe('notAnsweringLine', () => {
  it('says nothing for a quiet job (gone, or refused by our own sign-in), however old', () => {
    expect(notAnsweringLine(10_000, 60_000, false, true)).toBeNull()
  })

  it('is quiet while answers arrive', () => {
    expect(notAnsweringLine(10_000, 13_000, false)).toBeNull()
  })
  it('says how long ago it last heard once an ask fails', () => {
    expect(notAnsweringLine(10_000, 50_000, true)).toBe(
      'Printer service not answering. Last heard 40 s ago.'
    )
  })
  it('says so too when the asks are hanging with no answer', () => {
    expect(notAnsweringLine(10_000, 30_000, false)).toMatch(/Last heard 20 s ago/)
  })
  it('has nothing to say with no answer ever', () => {
    expect(notAnsweringLine(null, 30_000, true)).toBeNull()
  })
})

describe('jobHeadlineWord', () => {
  it('keeps the phase for a job without stages', () => {
    expect(jobHeadlineWord({ phase: 'preflight', stages: [] })).toBe('preflight')
  })
  it('says only the outcome for a job with stages', () => {
    const stages = normalizeStages([BED_CHECK])
    expect(jobHeadlineWord({ phase: 'preflight', stages })).toBeNull()
    expect(jobHeadlineWord({ phase: 'canceled', stages })).toBe('Cancelled')
    expect(jobHeadlineWord({ phase: 'printing', stages })).toBe('Printing')
  })
})

describe('roster cache', () => {
  it('stamps each row with when it arrived, keeping the envelope', () => {
    expect(stampRosterReceived({ jobs: [{ jobId: 'a' }] }, 5)).toEqual({
      jobs: [{ jobId: 'a', [RECEIVED_AT_KEY]: 5 }],
    })
    expect(stampRosterReceived([{ id: 'a' }], 5)).toEqual([{ id: 'a', [RECEIVED_AT_KEY]: 5 }])
  })

  it('replaces only the matching row with the fresh answer', () => {
    const roster = {
      jobs: [
        { jobId: 'a', phase: 'preflight' },
        { jobId: 'b', phase: 'completed' },
      ],
    }
    const merged = mergeJobIntoRoster(roster, { jobId: 'a', phase: 'slicing' }, 9)
    expect(merged).toEqual({
      jobs: [
        { jobId: 'a', phase: 'slicing', [RECEIVED_AT_KEY]: 9 },
        { jobId: 'b', phase: 'completed' },
      ],
    })
  })

  it('does not add a job the roster does not list', () => {
    const roster = [{ jobId: 'a' }]
    expect(mergeJobIntoRoster(roster, { jobId: 'z' }, 9)).toEqual([{ jobId: 'a' }])
  })
})

describe('an older answer never overwrites a newer one', () => {
  it('compares only when both rows carry asOf', () => {
    expect(isOlderAnswer({ asOf: 5 }, { asOf: 6 })).toBe(true)
    expect(isOlderAnswer({ asOf: 6 }, { asOf: 6 })).toBe(false)
    expect(isOlderAnswer({}, { asOf: 6 })).toBe(false)
    expect(isOlderAnswer({ asOf: 5 }, {})).toBe(false)
  })

  it('a single-job answer older than the cached row is not merged', () => {
    const roster = { jobs: [{ jobId: 'a', phase: 'slicing', asOf: 20 }] }
    expect(mergeJobIntoRoster(roster, { jobId: 'a', phase: 'preflight', asOf: 10 }, 9)).toEqual(
      roster
    )
  })

  it('rows without asOf (an older service) are taken as they come', () => {
    const roster = { jobs: [{ jobId: 'a', phase: 'slicing' }] }
    expect(mergeJobIntoRoster(roster, { jobId: 'a', phase: 'preflight' }, 9)).toEqual({
      jobs: [{ jobId: 'a', phase: 'preflight', [RECEIVED_AT_KEY]: 9 }],
    })
  })

  it('a roster read keeps a newer row a follow read already put in the cache', () => {
    const cached = {
      jobs: [
        { jobId: 'a', phase: 'slicing', asOf: 20, [RECEIVED_AT_KEY]: 7 },
        { jobId: 'b', phase: 'preflight', asOf: 5 },
      ],
    }
    const fresh = {
      jobs: [
        { jobId: 'new', phase: 'queued', asOf: 21 },
        { jobId: 'a', phase: 'preflight', asOf: 10 },
        { jobId: 'b', phase: 'slicing', asOf: 15 },
      ],
    }
    expect(reconcileRoster(cached, fresh)).toEqual({
      jobs: [
        { jobId: 'new', phase: 'queued', asOf: 21 },
        { jobId: 'a', phase: 'slicing', asOf: 20, [RECEIVED_AT_KEY]: 7 },
        { jobId: 'b', phase: 'slicing', asOf: 15 },
      ],
    })
    expect(reconcileRoster(undefined, fresh)).toBe(fresh)
  })
})

describe('the bed-check hold on the Print button', () => {
  it('trusts settling only while its answer is recent', () => {
    expect(settlingNow({ settling: true, receivedAtMs: 1000 }, 1000 + SETTLING_TRUST_MS)).toBe(true)
    expect(settlingNow({ settling: true, receivedAtMs: 1000 }, 1001 + SETTLING_TRUST_MS)).toBe(
      false
    )
    expect(settlingNow({ settling: false, receivedAtMs: 1000 }, 1000)).toBe(false)
  })

  const none = {
    ownSettlingRecent: false,
    ownBedCheck: false,
    printerBedCheckActive: false,
  }

  it('does not hold on a stale settling row alone', () => {
    expect(bedHeldCopy(none)).toBeNull()
  })

  it('a stale settling row with the printer still checking: no time promised', () => {
    // Our own job said settling 20 s ago; the printers read still says a bed
    // check is running. That may be someone else's by now.
    expect(bedHeldCopy({ ...none, printerBedCheckActive: true })).toBe(
      'The printer is checking the bed for another print. Print opens when it finishes.'
    )
  })

  it("promises about a minute only for this person's own settling job", () => {
    expect(bedHeldCopy({ ...none, ownSettlingRecent: true })).toBe(
      'The printer is finishing a bed check; ready in about a minute.'
    )
    expect(bedHeldCopy({ ...none, printerBedCheckActive: true, ownBedCheck: true })).toBe(
      'The printer is checking the bed for the job below.'
    )
  })

  it("someone else's bed check: no time promised", () => {
    expect(bedHeldCopy({ ...none, printerBedCheckActive: true })).toBe(
      'The printer is checking the bed for another print. Print opens when it finishes.'
    )
  })
})
