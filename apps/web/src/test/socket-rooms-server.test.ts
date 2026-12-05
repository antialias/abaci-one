/**
 * @vitest-environment node
 *
 * The rooms and relays that had no check, on the real socket server with real
 * clients and cookies (socket-server-harness.ts) and the real access rules
 * over an EphemeralDatabase:
 * - `classroom:<id>`: the teacher only (since PR 3; the tutorial, the teacher
 *   room's feed and who hears what are in `socket-teacher-room-server.test.ts`);
 * - `player:<id>`: whoever may `view` the player;
 * - the kid's session broadcasts and vision events: only from the kid's
 *   screen (admitted by `join-session`), recorded under the session's own
 *   player;
 * - co-play offers: only from an observer admitted to the session;
 * - `task:*`: the task's owner, an admin, or (a worksheet) who may see its player.
 * Each flow that must keep working is driven as its client drives it, with an
 * old tab's payload ids where it sends them.
 */

import type { Socket as ClientSocket } from 'socket.io-client'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import * as schema from '@/db/schema'
import type { SessionPart, SessionPlan } from '@/db/schema/session-plans'
import { createRoom } from '@/lib/arcade/room-manager'
import { addRoomMember } from '@/lib/arcade/room-membership'
import { createGuestToken, GUEST_COOKIE_NAME } from '@/lib/guest-token'
import {
  createRemoteCameraSession,
  getRemoteCameraSession,
  markPhoneDisconnected,
} from '@/lib/remote-camera/session-manager'
import { createSessionShare } from '@/lib/session-share'
import { VisionRecorder } from '@/lib/vision/recording'
import { fixtureParts } from './fixtures/session-report'
import {
  createEphemeralDatabase,
  type EphemeralDbResult,
  getCurrentEphemeralDb,
  setCurrentEphemeralDb,
} from './journey-simulator/EphemeralDatabase'
import {
  client,
  collect,
  cookieFor,
  disconnectClients,
  joined,
  next,
  roomsOf,
  startSocketServer,
  stopSocketServer,
} from './socket-server-harness'

vi.mock('server-only', () => ({}))
vi.mock('@/db', () => ({
  get db() {
    return getCurrentEphemeralDb()
  },
  schema,
}))
// The server's background-task start-up, and the task state it serves
const { taskManager } = vi.hoisted(() => ({
  taskManager: {
    getTaskStateForClient: vi.fn(async (id: string) => ({
      id,
      status: 'completed',
      progress: 100,
    })),
    getTaskEvents: vi.fn(async (_id: string) => [] as unknown[]),
    cancelTask: vi.fn(async (_id: string) => true),
  },
}))
// The real session manager, with its disconnect mark spied so one test can make it throw
vi.mock('@/lib/remote-camera/session-manager', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/remote-camera/session-manager')>()
  return { ...real, markPhoneDisconnected: vi.fn(real.markPhoneDisconnected) }
})
vi.mock('@/lib/task-manager', () => ({
  cleanupZombieTasks: async () => 0,
  registerTaskHooks: () => {},
  initCancellationSubscriber: () => {},
  initCancellationDbSync: () => {},
  ...taskManager,
}))

const CLASSROOM = 'cls-1'

/** Users: a teacher, two parents whose kids are in the class, a stranger, an admin. */
async function seed(db: ReturnType<typeof getCurrentEphemeralDb>) {
  for (const id of ['teacher', 'parent-a', 'parent-b', 'stranger', 'admin']) {
    await db
      .insert(schema.users)
      .values({ id, guestId: `guest-${id}`, role: id === 'admin' ? 'admin' : 'user' })
  }
  for (const [id, userId] of [
    ['kid-a', 'parent-a'],
    ['kid-b', 'parent-b'],
  ]) {
    await db
      .insert(schema.players)
      .values({ id, userId, name: id, emoji: '🧒', color: '#000', isActive: true })
  }
  await db
    .insert(schema.classrooms)
    .values({ id: CLASSROOM, teacherId: 'teacher', name: 'Class', code: 'CLS-1' })
  for (const playerId of ['kid-a', 'kid-b']) {
    await db.insert(schema.classroomEnrollments).values({ classroomId: CLASSROOM, playerId })
  }
  // kid-a is in class today (the teacher may observe and steer kid-a)
  await db
    .insert(schema.classroomPresence)
    .values({ playerId: 'kid-a', classroomId: CLASSROOM, enteredBy: 'parent-a' })
}

async function insertLivePlan(playerId: string, parts: SessionPart[] = fixtureParts()) {
  const id = `plan-${Math.random().toString(36).slice(2, 10)}`
  const now = new Date()
  await getCurrentEphemeralDb()
    .insert(schema.sessionPlans)
    .values({
      id,
      playerId,
      targetDurationMinutes: 6,
      estimatedProblemCount: 10,
      avgTimePerProblemSeconds: 20,
      gameBreakSettings: {
        enabled: false,
        maxDurationMinutes: 5,
        selectionMode: 'kid-chooses',
        selectedGame: null,
      },
      parts,
      summary: {} as SessionPlan['summary'],
      masteredSkillIds: [],
      status: 'in_progress',
      flowState: 'practicing',
      flowUpdatedAt: now,
      flowVersion: 0,
      currentPartIndex: 0,
      results: [],
      adjustments: [],
      createdAt: now,
      approvedAt: now,
      startedAt: now,
    })
  return id
}

/**
 * Wait until the server has finished everything this client sent so far,
 * including handlers that only await: a `join-player` of no player is
 * answered after the access check's database reads.
 */
async function settled(sock: ClientSocket) {
  const answer = next(sock, 'channel-error', 5000)
  sock.emit('join-player', { playerId: 'no-such-player' })
  expect(await answer).toMatchObject({ channel: 'player', id: 'no-such-player' })
}

/** The kid's session screen (`useSessionBroadcast`): `join-session`, admitted. */
async function kidScreen(cookie: string, sessionId: string, playerId = 'kid-a') {
  const kid = await client(cookie)
  const admitted = next(kid, 'session-room-joined', 5000)
  kid.emit('join-session', { sessionId, playerId })
  expect(await admitted).toEqual({ sessionId })
  return kid
}

/** An observer (`useSessionObserver`): `observe-session`, admitted to the live room. */
async function observer(cookie: string | undefined, request: Record<string, unknown>) {
  const sock = await client(cookie)
  sock.emit('observe-session', request)
  await joined(sock, `session:${request.sessionId}`)
  return sock
}

describe('PR 2: the rooms and relays that had no check', () => {
  let eph: EphemeralDbResult

  beforeAll(async () => {
    await startSocketServer()
  })
  afterAll(async () => {
    await stopSocketServer()
  })
  beforeEach(async () => {
    eph = createEphemeralDatabase()
    setCurrentEphemeralDb(eph.db)
    await seed(eph.db)
    for (const fn of Object.values(taskManager)) fn.mockClear()
  })
  afterEach(() => {
    disconnectClients()
    vi.restoreAllMocks()
    setCurrentEphemeralDb(null)
    eph.cleanup()
  })

  describe('classroom:<id>: the teacher only (PR 3)', () => {
    it('the teacher joins; an enrolled kid’s device, a stranger and an anonymous socket are refused', async () => {
      const teacher = await client(await cookieFor('teacher'))
      const ack = next(teacher, 'channel-joined', 5000)
      teacher.emit('join-classroom', { classroomId: CLASSROOM })
      expect(await ack).toEqual({ channel: 'classroom', id: CLASSROOM })
      expect((await roomsOf(teacher)).has(`classroom:${CLASSROOM}`)).toBe(true)

      for (const sock of [
        await client(await cookieFor('parent-a')),
        await client(await cookieFor('stranger')),
        await client(),
      ]) {
        const refused = next(sock, 'channel-error', 5000)
        sock.emit('join-classroom', { classroomId: CLASSROOM })
        expect(await refused).toMatchObject({ channel: 'classroom', id: CLASSROOM })
        expect((await roomsOf(sock)).has(`classroom:${CLASSROOM}`)).toBe(false)
      }

      // Leaving is never checked
      teacher.emit('leave-classroom', { classroomId: CLASSROOM })
      await settled(teacher)
      expect((await roomsOf(teacher)).has(`classroom:${CLASSROOM}`)).toBe(false)
    })
  })

  describe('player:<id>: whoever may view the player', () => {
    it('the parent and the enrolled kid’s teacher join; a classmate’s parent and a stranger are refused', async () => {
      for (const id of ['parent-a', 'teacher']) {
        const sock = await client(await cookieFor(id))
        const ack = next(sock, 'channel-joined', 5000)
        sock.emit('join-player', { playerId: 'kid-a' })
        expect(await ack).toEqual({ channel: 'player', id: 'kid-a' })
        expect((await roomsOf(sock)).has('player:kid-a')).toBe(true)
      }
      for (const sock of [
        await client(await cookieFor('parent-b')),
        await client(await cookieFor('stranger')),
        await client(),
      ]) {
        const refused = next(sock, 'channel-error', 5000)
        sock.emit('join-player', { playerId: 'kid-a' })
        expect(await refused).toMatchObject({ channel: 'player', id: 'kid-a' })
        expect((await roomsOf(sock)).has('player:kid-a')).toBe(false)
      }
    })
  })

  describe('the kid’s session broadcasts', () => {
    let sessionId = ''
    beforeEach(async () => {
      sessionId = await insertLivePlan('kid-a')
    })

    it('reach a parent observing on another device; a stranger’s are dropped', async () => {
      const kid = await kidScreen(await cookieFor('parent-a'), sessionId)
      // The parent's phone, observing (an old tab sends its observerId)
      const parentPhone = await observer(await cookieFor('parent-a'), {
        sessionId,
        observerId: 'parent-a',
        playerId: 'kid-a',
      })
      const transitions = collect(parentPhone, 'part-transition')

      // A stranger in no room names the session
      const stranger = await client(await cookieFor('stranger'))
      stranger.emit('part-transition', { sessionId, fake: true })
      stranger.emit('session-flow-state', { sessionId, flowState: 'fake' })
      await settled(stranger)

      for (const [event, data] of [
        [
          'part-transition',
          { sessionId, previousPartType: 'abacus', nextPartType: 'visualization' },
        ],
        ['part-transition-complete', { sessionId }],
        ['session-flow-state', { sessionId, flowState: 'practicing' }],
        ['tutorial-state', { sessionId, currentStep: 1, totalSteps: 3, content: null }],
      ] as const) {
        const heard = next(parentPhone, event, 5000)
        kid.emit(event, data)
        expect(await heard).toEqual(data)
      }
      expect(transitions).toHaveLength(1)
      expect(transitions[0].fake).toBeUndefined()
    })

    it('a broadcast sent while the kid’s join is still being checked is relayed once admitted', async () => {
      const parentPhone = await observer(await cookieFor('parent-a'), {
        sessionId,
        playerId: 'kid-a',
      })
      const kid = await client(await cookieFor('parent-a'))
      const heard = next(parentPhone, 'part-transition', 5000)
      // useSessionBroadcast's connect handler: join, then broadcast at once
      kid.emit('join-session', { sessionId, playerId: 'kid-a' })
      kid.emit('part-transition', { sessionId, early: true })
      expect(await heard).toEqual({ sessionId, early: true })
    })

    it('a teacher observes a present classroom student', async () => {
      const kid = await kidScreen(await cookieFor('parent-a'), sessionId)
      const teacher = await observer(await cookieFor('teacher'), { sessionId, playerId: 'kid-a' })
      const heard = next(teacher, 'practice-state', 5000)
      kid.emit('practice-state', { sessionId, sessionParts: [], slotResults: [] })
      expect(await heard).toMatchObject({ sessionId })
    })

    it('a share-link observer hears the kid; its own broadcasts and recording requests are dropped', async () => {
      const share = await createSessionShare(sessionId, 'kid-a', 'parent-a', '1h')
      const kid = await kidScreen(await cookieFor('parent-a'), sessionId)
      // PublicObservationClient: anonymous, with the token (and an empty observerId)
      const holder = await observer(undefined, { sessionId, shareToken: share.id, observerId: '' })
      const kidHeard = collect(kid, 'part-transition')
      const start = vi.spyOn(VisionRecorder.getInstance(), 'startSession')

      holder.emit('part-transition', { sessionId, fromHolder: true })
      holder.emit('start-vision-recording', { sessionId, playerId: 'kid-a' })
      await settled(holder)
      expect(kidHeard).toEqual([])
      expect(start).not.toHaveBeenCalled()

      const heard = next(holder, 'session-flow-state', 5000)
      kid.emit('session-flow-state', { sessionId, flowState: 'practicing' })
      expect(await heard).toEqual({ sessionId, flowState: 'practicing' })

      // It may ask for the DVR's state (an admitted member)
      const info = next(holder, 'vision-buffer-info', 5000)
      holder.emit('vision-buffer-info', { sessionId })
      expect(await info).toMatchObject({ sessionId, available: false })
    })

    it('a DVR scrub frame carries the reading recorded with it', async () => {
      const parentPhone = await observer(await cookieFor('parent-a'), {
        sessionId,
        playerId: 'kid-a',
      })
      vi.spyOn(VisionRecorder.getInstance(), 'getDvrFrame').mockReturnValue({
        sessionId,
        imageData: 'data:image/jpeg;base64,DVR',
        detectedValue: 42,
        confidence: 0.9,
        timestamp: 1234,
      })
      const scrubbed = next(parentPhone, 'vision-scrub-frame', 5000)
      parentPhone.emit('vision-scrub', { sessionId, offsetMs: 500 })
      expect(await scrubbed).toEqual({
        sessionId,
        imageData: 'data:image/jpeg;base64,DVR',
        detectedValue: 42,
        confidence: 0.9,
        timestamp: 1234,
        offsetMs: 500,
      })
    })

    it('PR 3: an admitted observer’s broadcasts are dropped (a parent or teacher on a second device)', async () => {
      const kid = await kidScreen(await cookieFor('parent-a'), sessionId)
      const kidHeard = {
        'part-transition': collect(kid, 'part-transition'),
        'part-transition-complete': collect(kid, 'part-transition-complete'),
        'session-flow-state': collect(kid, 'session-flow-state'),
        'tutorial-state': collect(kid, 'tutorial-state'),
        'practice-state': collect(kid, 'practice-state'),
      }
      const parentPhone = await observer(await cookieFor('parent-a'), {
        sessionId,
        playerId: 'kid-a',
      })
      const teacher = await observer(await cookieFor('teacher'), { sessionId, playerId: 'kid-a' })
      const teacherHeard = collect(teacher, 'part-transition')
      for (const sock of [parentPhone, teacher]) {
        sock.emit('part-transition', { sessionId, fromObserver: true })
        sock.emit('part-transition-complete', { sessionId, fromObserver: true })
        sock.emit('session-flow-state', { sessionId, flowState: 'fake' })
        sock.emit('tutorial-state', { sessionId, fromObserver: true })
        sock.emit('practice-state', { sessionId, sessionParts: [], slotResults: [] })
        await settled(sock)
      }
      for (const heard of Object.values(kidHeard)) expect(heard).toEqual([])
      expect(teacherHeard).toEqual([])

      // The kid's screen still reaches both observers
      const both = [
        next(parentPhone, 'part-transition', 5000),
        next(teacher, 'part-transition', 5000),
      ]
      kid.emit('part-transition', { sessionId, fromKid: true })
      expect(await Promise.all(both)).toEqual([
        { sessionId, fromKid: true },
        { sessionId, fromKid: true },
      ])
    })

    it('PR 3: the kid’s first events, sent before its join is decided, still pass', async () => {
      const parentPhone = await observer(await cookieFor('parent-a'), {
        sessionId,
        playerId: 'kid-a',
      })
      const kid = await client(await cookieFor('parent-a'))
      const heard = [
        next(parentPhone, 'session-flow-state', 5000),
        next(parentPhone, 'part-transition', 5000),
        next(parentPhone, 'part-transition-complete', 5000),
        next(parentPhone, 'tutorial-state', 5000),
      ]
      // useSessionBroadcast's connect handler: join, then broadcast at once
      kid.emit('join-session', { sessionId, playerId: 'kid-a' })
      kid.emit('session-flow-state', { sessionId, flowState: 'practicing' })
      kid.emit('part-transition', { sessionId, first: true })
      kid.emit('part-transition-complete', { sessionId, first: true })
      kid.emit('tutorial-state', { sessionId, first: true })
      expect(await Promise.all(heard)).toEqual([
        { sessionId, flowState: 'practicing' },
        { sessionId, first: true },
        { sessionId, first: true },
        { sessionId, first: true },
      ])
    })

    it('PR 3: a share holder with a guest cookie keeps co-play (owner’s decision)', async () => {
      const share = await createSessionShare(sessionId, 'kid-a', 'parent-a', '1h')
      const kid = await kidScreen(await cookieFor('parent-a'), sessionId)
      // In production every visitor carries a guest cookie
      const sid = `guest-sid-${Math.random().toString(36).slice(2, 8)}`
      await getCurrentEphemeralDb().insert(schema.users).values({ id: 'share-guest', guestId: sid })
      const holder = await observer(`${GUEST_COOKIE_NAME}=${await createGuestToken(sid)}`, {
        sessionId,
        shareToken: share.id,
      })
      const player = { name: 'Grandma', emoji: '👵', color: '#0f0' }
      const offered = next(kid, 'observer-coplay-ready', 5000)
      holder.emit('observer-coplay-ready', { sessionId, player })
      expect(await offered).toMatchObject({ sessionId, observerId: 'share-guest', player })
      const left = next(kid, 'observer-coplay-leave', 5000)
      holder.emit('observer-coplay-leave', { sessionId })
      expect(await left).toEqual({ sessionId, observerId: 'share-guest' })
    })
  })

  describe('vision: the kid’s screen only, under the session’s own player', () => {
    let sessionId = ''
    beforeEach(async () => {
      sessionId = await insertLivePlan('kid-a')
    })

    it('recording starts under the session’s player whatever the payload names; a stranger’s is dropped', async () => {
      const recorder = VisionRecorder.getInstance()
      const start = vi.spyOn(recorder, 'startSession')
      vi.spyOn(recorder, 'stopSession').mockResolvedValue()

      const stranger = await client(await cookieFor('stranger'))
      stranger.emit('start-vision-recording', { sessionId, playerId: 'kid-b' })
      stranger.emit('vision-problem-marker', {
        sessionId,
        problemNumber: 1,
        partIndex: 0,
        eventType: 'problem-shown',
        playerId: 'kid-b',
      })
      await settled(stranger)
      expect(start).not.toHaveBeenCalled()

      const kid = await kidScreen(await cookieFor('parent-a'), sessionId)
      const started = next(kid, 'vision-recording-started', 5000)
      kid.emit('start-vision-recording', { sessionId, playerId: 'kid-b' })
      expect(await started).toEqual({ sessionId })
      expect(start).toHaveBeenCalledWith(sessionId, 'kid-a')

      const stopped = next(kid, 'vision-recording-stopped', 5000)
      kid.emit('stop-vision-recording', { sessionId })
      expect(await stopped).toEqual({ sessionId })
    })

    it('PR 3: an admitted observer’s recording requests, markers and frames are dropped', async () => {
      const recorder = VisionRecorder.getInstance()
      const start = vi.spyOn(recorder, 'startSession')
      const stop = vi.spyOn(recorder, 'stopSession').mockResolvedValue()
      const marker = vi.spyOn(recorder, 'onProblemMarker').mockResolvedValue()
      const kid = await kidScreen(await cookieFor('parent-a'), sessionId)
      const kidFrames = collect(kid, 'vision-frame')
      for (const who of ['parent-a', 'teacher']) {
        const sock = await observer(await cookieFor(who), { sessionId, playerId: 'kid-a' })
        sock.emit('start-vision-recording', { sessionId, playerId: 'kid-a' })
        sock.emit('vision-problem-marker', {
          sessionId,
          problemNumber: 1,
          partIndex: 0,
          eventType: 'problem-shown',
          playerId: 'kid-a',
        })
        sock.emit('vision-frame', {
          sessionId,
          imageData: 'x',
          detectedValue: 1,
          confidence: 1,
          timestamp: 1,
        })
        sock.emit('stop-vision-recording', { sessionId })
        await settled(sock)
      }
      expect(start).not.toHaveBeenCalled()
      expect(stop).not.toHaveBeenCalled()
      expect(marker).not.toHaveBeenCalled()
      expect(kidFrames).toEqual([])
    })

    it('a metadata-only marker auto-starts under the session’s player', async () => {
      const start = vi.spyOn(VisionRecorder.getInstance(), 'startSession')
      vi.spyOn(VisionRecorder.getInstance(), 'onProblemMarker').mockResolvedValue()
      const kid = await kidScreen(await cookieFor('parent-a'), sessionId)
      kid.emit('vision-problem-marker', {
        sessionId,
        problemNumber: 1,
        partIndex: 0,
        eventType: 'problem-shown',
        playerId: 'kid-b',
      })
      await vi.waitFor(() => expect(start).toHaveBeenCalledWith(sessionId, 'kid-a'))
    })

    it('a marker whose numbers are not safe non-negative integers is ignored', async () => {
      const start = vi.spyOn(VisionRecorder.getInstance(), 'startSession')
      const marker = vi.spyOn(VisionRecorder.getInstance(), 'onProblemMarker').mockResolvedValue()
      const kid = await kidScreen(await cookieFor('parent-a'), sessionId)
      const base = { sessionId, partIndex: 0, eventType: 'problem-shown' }
      for (const bad of [
        { problemNumber: '../../x' },
        { problemNumber: -1 },
        { problemNumber: 1.5 },
        { problemNumber: 1, epochNumber: '../..' },
        { problemNumber: 1, attemptNumber: Number.MAX_VALUE },
      ]) {
        kid.emit('vision-problem-marker', { ...base, ...bad })
      }
      // An older tab's marker (numbers, epoch and attempt absent) still works
      kid.emit('vision-problem-marker', { ...base, problemNumber: 7 })

      await vi.waitFor(() => expect(marker).toHaveBeenCalled())
      expect(marker).toHaveBeenCalledTimes(1)
      expect(marker).toHaveBeenCalledWith(
        sessionId,
        expect.objectContaining({ problemNumber: 7, epochNumber: 0, attemptNumber: 1 })
      )
      // Bad markers never auto-start a session (the good one may, once)
      expect(start.mock.calls.length).toBeLessThanOrEqual(1)
    })

    it('the remote-camera phone streams to the kid’s screen, which relays its frames to observers', async () => {
      const kid = await kidScreen(await cookieFor('parent-a'), sessionId)
      const parentPhone = await observer(await cookieFor('parent-a'), {
        sessionId,
        playerId: 'kid-a',
      })

      // The phone: a signed-out browser with its middleware guest cookie, and the token
      const camera = await createRemoteCameraSession({ createdBy: 'parent-a', phoneToken: true })
      const phone = await client(`${GUEST_COOKIE_NAME}=${await createGuestToken('phone-sid')}`)
      const connected = next(kid, 'remote-camera:connected', 5000)
      kid.emit('remote-camera:subscribe', { sessionId: camera.id })
      await joined(kid, `remote-camera:${camera.id}`)
      phone.emit('remote-camera:join', { sessionId: camera.id, phoneToken: camera.phoneToken })
      expect(await connected).toMatchObject({ phoneConnected: true })

      const frame = next(kid, 'remote-camera:frame', 5000)
      phone.emit('remote-camera:frame', {
        sessionId: camera.id,
        imageData: 'data:image/jpeg;base64,AA',
        timestamp: 1,
        mode: 'cropped',
      })
      expect(await frame).toMatchObject({ imageData: 'data:image/jpeg;base64,AA' })

      // A frame cut at the frame finder's corners keeps that mark (never training data);
      // any other value is not passed on
      const finderFrame = next(kid, 'remote-camera:frame', 5000)
      phone.emit('remote-camera:frame', {
        sessionId: camera.id,
        imageData: 'data:image/jpeg;base64,AB',
        timestamp: 2,
        mode: 'cropped',
        cutBy: 'finder',
      })
      expect(await finderFrame).toMatchObject({
        imageData: 'data:image/jpeg;base64,AB',
        cutBy: 'finder',
      })
      const oddFrame = next(kid, 'remote-camera:frame', 5000)
      phone.emit('remote-camera:frame', {
        sessionId: camera.id,
        imageData: 'data:image/jpeg;base64,AC',
        timestamp: 3,
        mode: 'cropped',
        cutBy: 'something-else',
      })
      expect((await oddFrame).cutBy).toBeUndefined()

      // A frame cut on its slots carries its column count and where it came from (Gitea #68);
      // only a whole count from 3 to 27 (a soroban's, Gitea #70) with a known source is passed on, and only both together
      const counted = next(kid, 'remote-camera:frame', 5000)
      phone.emit('remote-camera:frame', {
        sessionId: camera.id,
        imageData: 'data:image/jpeg;base64,AD',
        timestamp: 4,
        mode: 'cropped',
        cutBy: 'finder',
        columns: 13,
        columnsBy: 'counted',
      })
      expect(await counted).toMatchObject({ cutBy: 'finder', columns: 13, columnsBy: 'counted' })
      for (const [i, odd] of [
        { columns: 2, columnsBy: 'counted' },
        { columns: 28, columnsBy: 'setting' },
        { columns: 7.5, columnsBy: 'counted' },
        { columns: '7', columnsBy: 'counted' },
        { columns: 7, columnsBy: 'guessed' },
        { columns: 7 },
        { columnsBy: 'setting' },
      ].entries()) {
        const relayedOdd = next(kid, 'remote-camera:frame', 5000)
        phone.emit('remote-camera:frame', {
          sessionId: camera.id,
          imageData: `data:image/jpeg;base64,AE${i}`,
          timestamp: 5 + i,
          mode: 'cropped',
          ...odd,
        })
        const got = await relayedOdd
        expect(got.imageData).toBe(`data:image/jpeg;base64,AE${i}`)
        expect(got).not.toHaveProperty('columns')
        expect(got).not.toHaveProperty('columnsBy')
      }

      // The phone itself sends no vision-* event; the kid's screen forwards
      const relayed = next(parentPhone, 'vision-frame', 5000)
      const visionFrame = {
        sessionId,
        imageData: 'data:image/jpeg;base64,AA',
        detectedValue: 3,
        confidence: 0.9,
        timestamp: 2,
      }
      kid.emit('vision-frame', visionFrame)
      expect(await relayed).toEqual(visionFrame)
    })
  })

  describe('the remote-camera pairing', () => {
    const phoneCookie = async () => `${GUEST_COOKIE_NAME}=${await createGuestToken('phone-sid')}`
    const frame = (sessionId: string, imageData: string) => ({
      sessionId,
      imageData,
      timestamp: Date.now(),
      mode: 'cropped',
    })

    it('a phone that left (its screen hidden) and joins again is back in the room, connected', async () => {
      const camera = await createRemoteCameraSession({ createdBy: 'parent-a', phoneToken: true })
      const kid = await client(await cookieFor('parent-a'))
      kid.emit('remote-camera:subscribe', { sessionId: camera.id })
      await joined(kid, `remote-camera:${camera.id}`)
      const phone = await client(await phoneCookie())
      const connected = next(kid, 'remote-camera:connected', 5000)
      phone.emit('remote-camera:join', { sessionId: camera.id, phoneToken: camera.phoneToken })
      expect(await connected).toMatchObject({ phoneConnected: true })

      const gone = next(kid, 'remote-camera:disconnected', 5000)
      phone.emit('remote-camera:leave', { sessionId: camera.id })
      expect(await gone).toMatchObject({ phoneConnected: false })
      expect((await roomsOf(phone)).has(`remote-camera:${camera.id}`)).toBe(false)
      expect((await getRemoteCameraSession(camera.id))?.phoneConnected).toBe(false)

      const back = next(kid, 'remote-camera:connected', 5000)
      phone.emit('remote-camera:join', { sessionId: camera.id, phoneToken: camera.phoneToken })
      expect(await back).toMatchObject({ phoneConnected: true })
      await joined(phone, `remote-camera:${camera.id}`)
      expect((await getRemoteCameraSession(camera.id))?.phoneConnected).toBe(true)
      const relayed = next(kid, 'remote-camera:frame', 5000)
      phone.emit('remote-camera:frame', frame(camera.id, 'data:image/jpeg;base64,BACK'))
      expect(await relayed).toMatchObject({ imageData: 'data:image/jpeg;base64,BACK' })
    })

    it("the kid's screen subscribing renews the pairing's expiry", async () => {
      const camera = await createRemoteCameraSession({ createdBy: 'parent-a', phoneToken: true })
      // In memory (no Redis here) the stored session is this object: bring its end close
      const stored = (await getRemoteCameraSession(camera.id))!
      const soon = Date.now() + 60 * 60 * 1000
      stored.expiresAt = new Date(soon).toISOString()

      const kid = await client(await cookieFor('parent-a'))
      kid.emit('remote-camera:subscribe', { sessionId: camera.id })
      await joined(kid, `remote-camera:${camera.id}`)
      const renewed = await getRemoteCameraSession(camera.id)
      expect(new Date(renewed!.expiresAt).getTime()).toBeGreaterThan(soon + 22 * 60 * 60 * 1000)
    })

    it('an old socket of the phone closing late does not mark the streaming phone gone', async () => {
      const camera = await createRemoteCameraSession({ createdBy: 'parent-a', phoneToken: true })
      const kid = await client(await cookieFor('parent-a'))
      kid.emit('remote-camera:subscribe', { sessionId: camera.id })
      await joined(kid, `remote-camera:${camera.id}`)
      const gone = collect(kid, 'remote-camera:disconnected')

      const oldPhone = await client(await phoneCookie())
      oldPhone.emit('remote-camera:join', {
        sessionId: camera.id,
        phoneToken: camera.phoneToken,
      })
      await joined(oldPhone, `remote-camera:${camera.id}`)
      // The phone reconnects on a new socket before the old one is closed
      const newPhone = await client(await phoneCookie())
      newPhone.emit('remote-camera:join', {
        sessionId: camera.id,
        phoneToken: camera.phoneToken,
      })
      await joined(newPhone, `remote-camera:${camera.id}`)

      const oldId = oldPhone.id
      oldPhone.disconnect()
      // Gone from the server (its disconnect handled), then a round trip on the others
      await vi.waitFor(
        async () => expect((await roomsOf({ id: oldId } as typeof oldPhone)).size).toBe(0),
        { timeout: 5000 }
      )
      await settled(kid)
      expect(gone).toEqual([])
      expect((await getRemoteCameraSession(camera.id))?.phoneConnected).toBe(true)
      const relayed = next(kid, 'remote-camera:frame', 5000)
      newPhone.emit('remote-camera:frame', frame(camera.id, 'data:image/jpeg;base64,LIVE'))
      expect(await relayed).toMatchObject({ imageData: 'data:image/jpeg;base64,LIVE' })

      // The current socket's own leave still marks it gone
      const left = next(kid, 'remote-camera:disconnected', 5000)
      newPhone.emit('remote-camera:leave', { sessionId: camera.id })
      expect(await left).toMatchObject({ phoneConnected: false })
      expect(gone).toHaveLength(1)
    })
    it("the kid's screen hears the phone go even when marking it gone fails", async () => {
      const camera = await createRemoteCameraSession({ createdBy: 'parent-a', phoneToken: true })
      const kid = await client(await cookieFor('parent-a'))
      kid.emit('remote-camera:subscribe', { sessionId: camera.id })
      await joined(kid, `remote-camera:${camera.id}`)
      const phone = await client(await phoneCookie())
      phone.emit('remote-camera:join', { sessionId: camera.id, phoneToken: camera.phoneToken })
      await joined(phone, `remote-camera:${camera.id}`)

      vi.mocked(markPhoneDisconnected).mockRejectedValueOnce(new Error('redis down'))
      const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
      const gone = next(kid, 'remote-camera:disconnected', 5000)
      phone.disconnect()
      expect(await gone).toMatchObject({ phoneConnected: false })
      errors.mockRestore()
    })
  })

  describe('remote-camera:*: the maker or an admin watches and steers; the phone needs its token', () => {
    const REFUSED = { error: 'Invalid or expired session', code: 'refused' }
    const phoneCookie = async () => `${GUEST_COOKIE_NAME}=${await createGuestToken('phone-sid')}`
    const frame = (sessionId: string, imageData: string) => ({
      sessionId,
      imageData,
      timestamp: Date.now(),
      mode: 'cropped',
    })
    /** A screen that subscribes: admitted (joined the room) or refused (the error) */
    async function subscribes(cookie: string | undefined, sessionId: string) {
      const sock = await client(cookie)
      const refused = next(sock, 'remote-camera:error', 5000)
      const status = next(sock, 'remote-camera:status', 5000)
      sock.emit('remote-camera:subscribe', { sessionId })
      const answer = await Promise.race([refused.then((e) => ({ e })), status.then((s) => ({ s }))])
      return { sock, answer }
    }
    /** A phone that joins: admitted (connected) or refused (the error) */
    async function joins(sessionId: string, phoneToken?: unknown) {
      const sock = await client(await phoneCookie())
      const refused = next(sock, 'remote-camera:error', 5000)
      sock.emit(
        'remote-camera:join',
        phoneToken === undefined ? { sessionId } : { sessionId, phoneToken }
      )
      const admitted = joined(sock, `remote-camera:${sessionId}`).then(() => 'joined' as const)
      const answer = await Promise.race([refused, admitted])
      return { sock, answer }
    }

    it('the maker and an admin subscribe; a stranger, an anonymous socket and a missing pairing are refused alike', async () => {
      const camera = await createRemoteCameraSession({ createdBy: 'parent-a', phoneToken: true })

      for (const id of ['parent-a', 'admin']) {
        const { sock, answer } = await subscribes(await cookieFor(id), camera.id)
        expect(answer).toEqual({ s: { phoneConnected: false } })
        expect((await roomsOf(sock)).has(`remote-camera:${camera.id}`)).toBe(true)
      }
      for (const cookie of [await cookieFor('stranger'), undefined]) {
        const { sock, answer } = await subscribes(cookie, camera.id)
        expect(answer).toEqual({ e: REFUSED })
        expect((await roomsOf(sock)).has(`remote-camera:${camera.id}`)).toBe(false)
      }
      expect((await subscribes(await cookieFor('parent-a'), 'no-such-pairing')).answer).toEqual({
        e: REFUSED,
      })
      // Refusals change nothing
      expect((await getRemoteCameraSession(camera.id))?.createdBy).toBe('parent-a')
    })

    it('a guest that made the pairing subscribes with its guest cookie', async () => {
      const guestCookie = `${GUEST_COOKIE_NAME}=${await createGuestToken('kid-screen-sid')}`
      // The guest's users row, as the creation route's getUserId() makes it
      const probe = await client(guestCookie)
      probe.disconnect()
      const guest = await eph.db.query.users.findFirst({
        where: (u, { eq }) => eq(u.guestId, 'kid-screen-sid'),
      })
      expect(guest).toBeTruthy()
      const camera = await createRemoteCameraSession({ createdBy: guest!.id, phoneToken: true })

      expect((await subscribes(guestCookie, camera.id)).answer).toEqual({
        s: { phoneConnected: false },
      })
      expect((await subscribes(await phoneCookie(), camera.id)).answer).toEqual({ e: REFUSED })
    })

    it('the phone joins with the token; without one, or with a wrong one, it is refused', async () => {
      const camera = await createRemoteCameraSession({ createdBy: 'parent-a', phoneToken: true })

      for (const token of [undefined, '', 'wrong', `${camera.phoneToken}x`, 42]) {
        const { sock, answer } = await joins(camera.id, token)
        expect(answer).toEqual(REFUSED)
        expect((await roomsOf(sock)).has(`remote-camera:${camera.id}`)).toBe(false)
      }
      expect((await getRemoteCameraSession(camera.id))?.phoneConnected).toBe(false)

      expect((await joins(camera.id, camera.phoneToken)).answer).toBe('joined')
      expect((await getRemoteCameraSession(camera.id))?.phoneConnected).toBe(true)
      expect((await joins('no-such-pairing', camera.phoneToken)).answer).toEqual(REFUSED)
    })

    it('an old pairing (no maker, no token): the phone joins without one; the first screen adopts it, and a second account is refused', async () => {
      const camera = await createRemoteCameraSession()
      // In memory (no Redis here) the stored session is this object: make it a pre-deploy one
      const stored = (await getRemoteCameraSession(camera.id))!
      delete stored.createdBy
      delete stored.phoneToken

      const { sock: phone, answer } = await joins(camera.id)
      expect(answer).toBe('joined')

      const { sock: kid, answer: kidAnswer } = await subscribes(
        await cookieFor('parent-a'),
        camera.id
      )
      expect(kidAnswer).toEqual({ s: { phoneConnected: true } })
      expect((await getRemoteCameraSession(camera.id))?.createdBy).toBe('parent-a')

      // Its frames reach the screen that adopted it
      const relayed = next(kid, 'remote-camera:frame', 5000)
      phone.emit('remote-camera:frame', frame(camera.id, 'data:image/jpeg;base64,OLD'))
      expect(await relayed).toMatchObject({ imageData: 'data:image/jpeg;base64,OLD' })

      // The same account again (a reload) is admitted; another account is not; an admin is
      expect((await subscribes(await cookieFor('parent-a'), camera.id)).answer).toMatchObject({
        s: {},
      })
      expect((await subscribes(await cookieFor('parent-b'), camera.id)).answer).toEqual({
        e: REFUSED,
      })
      expect((await subscribes(await cookieFor('admin'), camera.id)).answer).toMatchObject({
        s: {},
      })
      // An anonymous socket adopts nothing
      const other = await createRemoteCameraSession()
      delete (await getRemoteCameraSession(other.id))!.createdBy
      expect((await subscribes(undefined, other.id)).answer).toEqual({ e: REFUSED })
      expect((await getRemoteCameraSession(other.id))?.createdBy).toBeUndefined()
    })

    it("a kid's screen from before the token: its pairing has a maker and no token; the phone joins without one and the maker sees its frames", async () => {
      // What the creation route makes from a POST without { phoneToken: true }
      const camera = await createRemoteCameraSession({ createdBy: 'parent-a' })
      expect(camera.phoneToken).toBeUndefined()

      // Its QR has no fragment, so the phone joins with no token
      const { sock: phone, answer } = await joins(camera.id)
      expect(answer).toBe('joined')
      const { sock: kid, answer: kidAnswer } = await subscribes(
        await cookieFor('parent-a'),
        camera.id
      )
      expect(kidAnswer).toEqual({ s: { phoneConnected: true } })

      const relayed = next(kid, 'remote-camera:frame', 5000)
      phone.emit('remote-camera:frame', frame(camera.id, 'data:image/jpeg;base64,PRE'))
      expect(await relayed).toMatchObject({ imageData: 'data:image/jpeg;base64,PRE' })
      const mode = next(phone, 'remote-camera:set-mode', 5000)
      kid.emit('remote-camera:set-mode', { sessionId: camera.id, mode: 'raw' })
      expect(await mode).toEqual({ mode: 'raw' })

      // It has a maker, so nobody else adopts it
      expect((await subscribes(await cookieFor('stranger'), camera.id)).answer).toEqual({
        e: REFUSED,
      })
      expect((await getRemoteCameraSession(camera.id))?.createdBy).toBe('parent-a')
    })

    it("frames and torch state only from the phone's socket; set-mode and set-torch only from a subscriber", async () => {
      const camera = await createRemoteCameraSession({ createdBy: 'parent-a', phoneToken: true })
      const { sock: kid } = await subscribes(await cookieFor('parent-a'), camera.id)
      const { sock: phone } = await joins(camera.id, camera.phoneToken)
      // A relay never comes back to its sender (socket.to), so each forgery is
      // watched for on the other side: the phone for the kid's, and the other way.
      const kidFrames = collect(kid, 'remote-camera:frame')
      const kidTorch = collect(kid, 'remote-camera:torch-state')
      const kidModes = collect(kid, 'remote-camera:set-mode')
      const kidTorchCommands = collect(kid, 'remote-camera:set-torch')
      const phoneFrames = collect(phone, 'remote-camera:frame')
      const phoneTorchStates = collect(phone, 'remote-camera:torch-state')
      const phoneModes = collect(phone, 'remote-camera:set-mode')
      const phoneTorch = collect(phone, 'remote-camera:set-torch')

      // The subscriber's frames and the phone's commands are not theirs to send
      kid.emit('remote-camera:frame', frame(camera.id, 'data:image/jpeg;base64,KID'))
      kid.emit('remote-camera:torch-state', {
        sessionId: camera.id,
        isTorchOn: true,
        isTorchAvailable: true,
      })
      phone.emit('remote-camera:set-mode', { sessionId: camera.id, mode: 'raw' })
      phone.emit('remote-camera:set-torch', { sessionId: camera.id, on: true })
      await settled(kid)
      await settled(phone)
      expect(phoneFrames).toEqual([])
      expect(phoneTorchStates).toEqual([])
      expect(kidModes).toEqual([])
      expect(kidTorchCommands).toEqual([])

      // Nor a stranger's that knows the pairing id, without subscribing or joining
      const stranger = await client(await cookieFor('stranger'))
      stranger.emit('remote-camera:frame', frame(camera.id, 'data:image/jpeg;base64,FAKE'))
      stranger.emit('remote-camera:torch-state', {
        sessionId: camera.id,
        isTorchOn: true,
        isTorchAvailable: true,
      })
      stranger.emit('remote-camera:set-mode', { sessionId: camera.id, mode: 'raw' })
      stranger.emit('remote-camera:set-torch', { sessionId: camera.id, on: true })
      await settled(stranger)
      await settled(kid)
      await settled(phone)
      for (const heard of [
        kidFrames,
        kidTorch,
        kidModes,
        kidTorchCommands,
        phoneFrames,
        phoneTorchStates,
        phoneModes,
        phoneTorch,
      ]) {
        expect(heard).toEqual([])
      }

      // The real ones go through
      const mode = next(phone, 'remote-camera:set-mode', 5000)
      kid.emit('remote-camera:set-mode', { sessionId: camera.id, mode: 'raw' })
      expect(await mode).toEqual({ mode: 'raw' })
      const torch = next(phone, 'remote-camera:set-torch', 5000)
      kid.emit('remote-camera:set-torch', { sessionId: camera.id, on: true })
      expect(await torch).toEqual({ on: true })
      const state = next(kid, 'remote-camera:torch-state', 5000)
      phone.emit('remote-camera:torch-state', {
        sessionId: camera.id,
        isTorchOn: true,
        isTorchAvailable: true,
      })
      expect(await state).toEqual({ isTorchOn: true, isTorchAvailable: true })
      const relayed = next(kid, 'remote-camera:frame', 5000)
      phone.emit('remote-camera:frame', frame(camera.id, 'data:image/jpeg;base64,REAL'))
      expect(await relayed).toMatchObject({ imageData: 'data:image/jpeg;base64,REAL' })
    })

    it('what a phone or a screen sends right after its join or subscribe is not lost while it is admitted', async () => {
      const camera = await createRemoteCameraSession({ createdBy: 'parent-a', phoneToken: true })
      const kid = await client(await cookieFor('parent-a'))
      const phone = await client(await phoneCookie())
      const torchStates = collect(kid, 'remote-camera:torch-state')

      // The screen asks for raw frames in the same breath as it subscribes
      const mode = next(phone, 'remote-camera:set-mode', 5000)
      phone.emit('remote-camera:join', { sessionId: camera.id, phoneToken: camera.phoneToken })
      await joined(phone, `remote-camera:${camera.id}`)
      kid.emit('remote-camera:subscribe', { sessionId: camera.id })
      kid.emit('remote-camera:set-mode', { sessionId: camera.id, mode: 'raw' })
      expect(await mode).toEqual({ mode: 'raw' })

      // The phone rejoins (shown again) and reports its torch at once, as the page does
      phone.emit('remote-camera:leave', { sessionId: camera.id })
      const state = next(kid, 'remote-camera:torch-state', 5000)
      phone.emit('remote-camera:join', { sessionId: camera.id, phoneToken: camera.phoneToken })
      phone.emit('remote-camera:torch-state', {
        sessionId: camera.id,
        isTorchOn: false,
        isTorchAvailable: true,
      })
      expect(await state).toEqual({ isTorchOn: false, isTorchAvailable: true })
      expect(torchStates).toHaveLength(1)
    })

    it('a screen that left may no longer steer the phone', async () => {
      const camera = await createRemoteCameraSession({ createdBy: 'parent-a', phoneToken: true })
      const { sock: kid } = await subscribes(await cookieFor('parent-a'), camera.id)
      const { sock: phone } = await joins(camera.id, camera.phoneToken)
      const modes = collect(phone, 'remote-camera:set-mode')

      kid.emit('remote-camera:leave', { sessionId: camera.id })
      kid.emit('remote-camera:set-mode', { sessionId: camera.id, mode: 'raw' })
      await settled(kid)
      await settled(phone)
      expect(modes).toEqual([])
    })

    it('no token reaches the server log', async () => {
      const logs = [vi.spyOn(console, 'log'), vi.spyOn(console, 'error'), vi.spyOn(console, 'warn')]
      const camera = await createRemoteCameraSession({ createdBy: 'parent-a', phoneToken: true })
      await subscribes(await cookieFor('parent-a'), camera.id)
      await joins(camera.id, camera.phoneToken)
      await joins(camera.id, 'a-wrong-token-to-log')
      const logged = JSON.stringify(logs.flatMap((l) => l.mock.calls))
      expect(logged).not.toContain(camera.phoneToken!)
      expect(logged).not.toContain('a-wrong-token-to-log')
    })
  })

  describe('co-play offers: admitted observers only', () => {
    it('an admitted observer’s offer reaches the kid as that observer; a non-member’s is dropped', async () => {
      const sessionId = await insertLivePlan('kid-a')
      const kid = await kidScreen(await cookieFor('parent-a'), sessionId)
      const offers = collect(kid, 'observer-coplay-ready')
      const leaves = collect(kid, 'observer-coplay-leave')
      const player = { name: 'Mom', emoji: '👩', color: '#f00' }

      const stranger = await client(await cookieFor('stranger'))
      stranger.emit('observer-coplay-ready', { sessionId, observerId: 'parent-a', player })
      stranger.emit('observer-coplay-leave', { sessionId, observerId: 'parent-a' })
      await settled(stranger)

      // The parent's phone: observes, then offers at once (SessionObserverModal)
      const parentPhone = await client(await cookieFor('parent-a'))
      const offered = next(kid, 'observer-coplay-ready', 5000)
      parentPhone.emit('observe-session', { sessionId, playerId: 'kid-a' })
      parentPhone.emit('observer-coplay-ready', { sessionId, observerId: 'someone', player })
      expect(await offered).toMatchObject({ sessionId, observerId: 'parent-a', player })

      const left = next(kid, 'observer-coplay-leave', 5000)
      parentPhone.emit('observer-coplay-leave', { sessionId })
      expect(await left).toEqual({ sessionId, observerId: 'parent-a' })
      expect(offers).toHaveLength(1)
      expect(leaves).toHaveLength(1)
    })
  })

  describe('task:*: the owner, an admin, or who may see the worksheet’s player', () => {
    async function insertTask(id: string, type: string, userId: string | null, input: unknown) {
      await eph.db.insert(schema.backgroundTasks).values({
        id,
        type: type as never,
        status: 'completed',
        input: input as never,
        userId,
      })
    }

    it('the owner and an admin follow a task; a stranger hears “not found” and joins nothing', async () => {
      await insertTask('t-own', 'flowchart-generate', 'parent-a', { userId: 'parent-a' })
      for (const id of ['parent-a', 'admin']) {
        const sock = await client(await cookieFor(id))
        const state = next(sock, 'task:state', 5000)
        sock.emit('task:subscribe', 't-own')
        expect(await state).toMatchObject({ id: 't-own' })
        expect((await roomsOf(sock)).has('task:t-own')).toBe(true)
      }
      const stranger = await client(await cookieFor('stranger'))
      const error = next(stranger, 'task:error', 5000)
      stranger.emit('task:subscribe', 't-own')
      expect(await error).toEqual({ taskId: 't-own', error: 'Task not found' })
      expect((await roomsOf(stranger)).has('task:t-own')).toBe(false)
    })

    it('a workshop task started before its owner was recorded is followed by the user its input names', async () => {
      await insertTask('t-old', 'flowchart-refine', null, { userId: 'parent-a' })
      const sock = await client(await cookieFor('parent-a'))
      const state = next(sock, 'task:state', 5000)
      sock.emit('task:subscribe', 't-old')
      expect(await state).toMatchObject({ id: 't-old' })
    })

    it('a worksheet parse: the kid’s parent follows and cancels it, the teacher follows it, a stranger neither', async () => {
      await insertTask('t-ws', 'worksheet-parse', null, { playerId: 'kid-a', attachmentId: 'a1' })
      const parent = await client(await cookieFor('parent-a'))
      const state = next(parent, 'task:state', 5000)
      parent.emit('task:subscribe', 't-ws')
      expect(await state).toMatchObject({ id: 't-ws' })

      const teacher = await client(await cookieFor('teacher'))
      const teacherState = next(teacher, 'task:state', 5000)
      teacher.emit('task:subscribe', 't-ws')
      expect(await teacherState).toMatchObject({ id: 't-ws' })

      const stranger = await client(await cookieFor('stranger'))
      const refused = next(stranger, 'task:error', 5000)
      stranger.emit('task:cancel', 't-ws')
      expect(await refused).toEqual({ taskId: 't-ws', error: 'Cannot cancel task' })
      expect(taskManager.cancelTask).not.toHaveBeenCalled()

      parent.emit('task:cancel', 't-ws')
      await vi.waitFor(() => expect(taskManager.cancelTask).toHaveBeenCalledWith('t-ws'))
    })

    it('an admin tool’s task (no owner) is an admin’s only', async () => {
      await insertTask('t-admin', 'blog-image-generate', null, {})
      const user = await client(await cookieFor('parent-a'))
      const refused = next(user, 'task:error', 5000)
      user.emit('task:subscribe', 't-admin')
      expect(await refused).toEqual({ taskId: 't-admin', error: 'Task not found' })
      const admin = await client(await cookieFor('admin'))
      const state = next(admin, 'task:state', 5000)
      admin.emit('task:subscribe', 't-admin')
      expect(await state).toMatchObject({ id: 't-admin' })
    })
  })

  it('the nightly smoke: a guest-owned debug player with a parent_child link, its session, its game-break room', async () => {
    // /api/debug/practice-session: the guest owns the player and is linked to it
    const sid = 'smoke-guest-sid'
    const guestCookie = `${GUEST_COOKIE_NAME}=${await createGuestToken(sid)}`
    await eph.db.insert(schema.users).values({ id: 'smoke-guest', guestId: sid })
    await eph.db.insert(schema.players).values({
      id: 'debug-kid',
      userId: 'smoke-guest',
      name: 'Debug',
      emoji: '🐞',
      color: '#000',
      isActive: true,
    })
    await eph.db
      .insert(schema.parentChild)
      .values({ parentUserId: 'smoke-guest', childPlayerId: 'debug-kid' })
    const sessionId = await insertLivePlan('debug-kid')

    const kid = await kidScreen(guestCookie, sessionId, 'debug-kid')
    const watcher = await observer(guestCookie, { sessionId, playerId: 'debug-kid' })
    const flow = next(watcher, 'session-flow-state', 5000)
    kid.emit('session-flow-state', { sessionId, flowState: 'game_break' })
    expect(await flow).toEqual({ sessionId, flowState: 'game_break' })

    // The game-break room, as POST /api/arcade/rooms makes it
    const room = await createRoom({
      name: "Debug's Game Break",
      createdBy: 'smoke-guest',
      creatorName: 'Debug',
      gameName: 'matching',
      gameConfig: {},
    })
    await addRoomMember({
      roomId: room.id,
      userId: 'smoke-guest',
      displayName: 'Debug',
      isCreator: true,
    })
    const roomJoined = next(kid, 'room-joined', 5000)
    kid.emit('join-room', { userId: 'smoke-guest', roomId: room.id })
    expect(await roomJoined).toMatchObject({ roomId: room.id })
  })
})
