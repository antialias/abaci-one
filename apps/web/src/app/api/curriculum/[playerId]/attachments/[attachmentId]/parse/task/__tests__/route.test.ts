/**
 * @vitest-environment node
 *
 * The monthly worksheet-parsing allowance (`maxOfflineParsingPerMonth`), on
 * the real route, access rules, task manager, tiers and an EphemeralDatabase.
 * The parse itself is a stub stream that fails or completes; nothing calls
 * an LLM.
 *
 * - It is the student's: the best plan among the student's parents sets it,
 *   and every parse of that student counts, whichever parent scans.
 * - A teacher scanning for a present student is held to their own plan too.
 * - The task row records its owner (the viewer) and its student.
 * - Parses that did not fail count (completed, running, pending): a failed or
 *   cancelled one is free, as is a re-parse of selected problems.
 * - Another student's parses do not count.
 * - The check and the task's creation are one statement, so a parse that
 *   slips in between the route's count and its insert cannot run past it.
 */

import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as schema from '@/db/schema'
import type { SessionPlan } from '@/db/schema/session-plans'
import { registerTaskHooks } from '@/lib/task-manager'
import { startWorksheetReparse } from '@/lib/tasks/worksheet-reparse'
import { TIER_LIMITS } from '@/lib/tier-limits'
import { fixtureParts } from '@/test/fixtures/session-report'
import {
  createEphemeralDatabase,
  type EphemeralDbResult,
  getCurrentEphemeralDb,
  setCurrentEphemeralDb,
} from '@/test/journey-simulator/EphemeralDatabase'

const { getUserId, readFile, parseOutcome } = vi.hoisted(() => ({
  getUserId: vi.fn(async (): Promise<string> => 'parent'),
  readFile: vi.fn(async (): Promise<Buffer> => Buffer.from('img')),
  parseOutcome: { current: 'fail' as 'fail' | 'complete' },
}))

vi.mock('server-only', () => ({}))
vi.mock('@/db', () => ({
  get db() {
    return getCurrentEphemeralDb()
  },
  schema,
}))
vi.mock('@/socket-server', () => ({ getSocketIO: () => null }))
vi.mock('@/lib/viewer', () => ({ getUserId }))
vi.mock('fs/promises', () => ({ readFile, default: { readFile } }))
vi.mock('@/lib/auth/withAuth', () => ({
  withAuth:
    (handler: (req: NextRequest, ctx: unknown) => Promise<Response>) =>
    (req: NextRequest, ctx: { params: Promise<unknown> }) =>
      handler(req, { userId: '', userEmail: null, userRole: 'user', params: ctx.params }),
}))
vi.mock('@/lib/llm', () => ({
  createTaskLLM: () => ({}),
  createPersistenceMiddleware: () => ({}),
  LLM_SNAPSHOT_INTERVAL_MS: 3000,
  llm: { getDefaultModel: () => 'stub-model', getProviderName: () => 'stub' },
}))
vi.mock('@/lib/ai-usage/llm-middleware', () => ({ createUsageRecordingMiddleware: () => ({}) }))
vi.mock('@/lib/worksheet-parsing', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  buildWorksheetParsingPrompt: () => 'prompt',
  getDefaultModelConfig: () => ({ id: 'stub' }),
  computeParsingStats: () => ({}),
  // The scan: unreadable (fails) or read (completes)
  streamParseWorksheetImage: async function* () {
    if (parseOutcome.current === 'fail') {
      yield { type: 'error', message: 'Could not read the worksheet' }
      return
    }
    yield {
      type: 'complete',
      data: { problems: [], needsReview: false, overallConfidence: 1 },
      usage: { promptTokens: 1, completionTokens: 1 },
    }
  },
}))

import { POST } from '../route'

const PLAYER = 'kid'
const OTHER_PLAYER = 'other-kid'
const ATTACHMENT = 'att-1'

let eph: EphemeralDbResult
const settled: Array<() => void> = []
/** Resolves when the next task ends (completed or failed): no waiting on time. */
function nextTaskEnd() {
  return new Promise<void>((resolve) => settled.push(resolve))
}

async function seed() {
  const db = getCurrentEphemeralDb()
  for (const id of ['parent', 'co-parent', 'other-parent', 'teacher']) {
    await db.insert(schema.users).values({ id, guestId: `guest-${id}` })
  }
  await db
    .insert(schema.players)
    .values({ id: PLAYER, userId: 'parent', name: 'Kid', emoji: '🧒', color: '#000' })
  await db
    .insert(schema.players)
    .values({ id: OTHER_PLAYER, userId: 'other-parent', name: 'Other', emoji: '🧒', color: '#000' })
  // A second parent of the same kid (parent_child), on no plan of their own
  await db
    .insert(schema.parentChild)
    .values({ parentUserId: 'co-parent', childPlayerId: PLAYER, linkedAt: new Date() })
  // The kid's teacher; the kid is in class today
  await db
    .insert(schema.classrooms)
    .values({ id: 'cls-1', teacherId: 'teacher', name: 'Class', code: 'CLS-1' })
  await db.insert(schema.classroomEnrollments).values({ classroomId: 'cls-1', playerId: PLAYER })
  await db
    .insert(schema.classroomPresence)
    .values({ playerId: PLAYER, classroomId: 'cls-1', enteredBy: 'parent' })
  const now = new Date()
  await db.insert(schema.sessionPlans).values({
    id: 'plan-1',
    playerId: PLAYER,
    targetDurationMinutes: 6,
    estimatedProblemCount: 10,
    avgTimePerProblemSeconds: 20,
    gameBreakSettings: {
      enabled: false,
      maxDurationMinutes: 5,
      selectionMode: 'kid-chooses',
      selectedGame: null,
    },
    parts: fixtureParts(),
    summary: {} as SessionPlan['summary'],
    masteredSkillIds: [],
    status: 'completed',
    currentPartIndex: 0,
    results: [],
    adjustments: [],
    createdAt: now,
  })
  await db.insert(schema.practiceAttachments).values({
    id: ATTACHMENT,
    playerId: PLAYER,
    sessionId: 'plan-1',
    filename: 'sheet.jpg',
    mimeType: 'image/jpeg',
    fileSize: 3,
    uploadedBy: 'parent',
  })
}

/** Past parse tasks, as rows: `status` of `type`, by `userId`, about `playerId`. */
async function pastTasks(
  n: number,
  status: string,
  {
    userId = 'parent',
    playerId = PLAYER,
    type = 'worksheet-parse',
    createdAt = new Date(),
  }: {
    userId?: string | null
    playerId?: string | null
    type?: string
    createdAt?: Date
  } = {}
) {
  for (let i = 0; i < n; i++) {
    await getCurrentEphemeralDb()
      .insert(schema.backgroundTasks)
      .values({ type, status, userId, playerId, createdAt, input: { attachmentId: `old-${i}` } })
  }
}

/** The family plan, on `userId`. */
async function familyPlan(userId: string) {
  await getCurrentEphemeralDb()
    .insert(schema.subscriptions)
    .values({ userId, stripeCustomerId: `cus_${userId}`, plan: 'family', status: 'active' })
}

function parse() {
  return POST(
    new NextRequest(
      `http://localhost/api/curriculum/${PLAYER}/attachments/${ATTACHMENT}/parse/task`,
      {
        method: 'POST',
        body: JSON.stringify({}),
      }
    ),
    { params: Promise.resolve({ playerId: PLAYER, attachmentId: ATTACHMENT }) }
  )
}

/** A parse that is admitted, run to its end. */
async function parseToEnd(outcome: 'fail' | 'complete') {
  parseOutcome.current = outcome
  const ended = nextTaskEnd()
  const res = await parse()
  expect(res.status).toBe(200)
  await ended
  return (await res.json()).taskId as string
}

async function taskRow(id: string) {
  return getCurrentEphemeralDb().query.backgroundTasks.findFirst({
    where: (t, { eq }) => eq(t.id, id),
  })
}

beforeEach(async () => {
  eph = createEphemeralDatabase()
  setCurrentEphemeralDb(eph.db)
  await seed()
  settled.length = 0
  getUserId.mockResolvedValue('parent')
  readFile.mockImplementation(async () => Buffer.from('img'))
  registerTaskHooks({
    onTaskCompleted: () => settled.shift()?.(),
    onTaskFailed: () => settled.shift()?.(),
  })
})

afterEach(() => {
  registerTaskHooks({})
  setCurrentEphemeralDb(null)
  eph.cleanup()
})

describe('worksheet parsing: the monthly allowance', () => {
  it('records the viewer as the task owner, and the student', async () => {
    const taskId = await parseToEnd('complete')
    expect(await taskRow(taskId)).toMatchObject({
      type: 'worksheet-parse',
      userId: 'parent',
      playerId: PLAYER,
      status: 'completed',
    })
  })

  it('bites at the free tier’s number: the next parse is refused with PARSING_LIMIT_REACHED', async () => {
    const max = TIER_LIMITS.free.maxOfflineParsingPerMonth
    for (let i = 0; i < max; i++) await parseToEnd('complete')
    const res = await parse()
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({
      error: 'Monthly parsing limit reached',
      code: 'PARSING_LIMIT_REACHED',
      limit: max,
      count: max,
    })
  })

  it('bites at the family tier’s number', async () => {
    const max = TIER_LIMITS.family.maxOfflineParsingPerMonth
    await familyPlan('parent')
    await pastTasks(max - 1, 'completed')
    await parseToEnd('complete')
    const res = await parse()
    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({ code: 'PARSING_LIMIT_REACHED', limit: max })
  })

  it('a failed or cancelled parse does not use it up', async () => {
    const max = TIER_LIMITS.free.maxOfflineParsingPerMonth
    await pastTasks(max - 1, 'completed')
    await pastTasks(2, 'cancelled')
    const failed = await parseToEnd('fail')
    expect(await taskRow(failed)).toMatchObject({ status: 'failed', userId: 'parent' })
    // Still one left: the retry runs
    await parseToEnd('complete')
    expect((await parse()).status).toBe(403)
  })

  it('a parse still running or pending counts, so a burst cannot pass it', async () => {
    await pastTasks(1, 'running')
    await pastTasks(1, 'pending')
    await pastTasks(1, 'completed')
    expect((await parse()).status).toBe(403)
  })

  it('a free co-parent of a family-plan student gets the family number', async () => {
    const max = TIER_LIMITS.family.maxOfflineParsingPerMonth
    await familyPlan('parent')
    getUserId.mockResolvedValue('co-parent')
    await pastTasks(max - 1, 'completed')
    await parseToEnd('complete')
    const res = await parse()
    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({
      code: 'PARSING_LIMIT_REACHED',
      limit: max,
      count: max,
    })
  })

  it('a parent covered only through a household owner’s plan gets the family number', async () => {
    const max = TIER_LIMITS.family.maxOfflineParsingPerMonth
    // The owner of a household the parent belongs to pays; nobody linked to
    // the kid has a plan of their own
    const db = getCurrentEphemeralDb()
    await db
      .insert(schema.users)
      .values({ id: 'household-owner', guestId: 'guest-household-owner' })
    await familyPlan('household-owner')
    await db
      .insert(schema.households)
      .values({ id: 'home', name: 'Home', ownerId: 'household-owner' })
    await db.insert(schema.householdMembers).values([
      { householdId: 'home', userId: 'household-owner', role: 'owner' },
      { householdId: 'home', userId: 'parent', role: 'member' },
    ])
    await pastTasks(max - 1, 'completed')
    await parseToEnd('complete')
    const res = await parse()
    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({
      code: 'PARSING_LIMIT_REACHED',
      limit: max,
      count: max,
    })
  })

  it('two parents of one student share one allowance', async () => {
    const max = TIER_LIMITS.free.maxOfflineParsingPerMonth
    await pastTasks(max - 1, 'completed', { userId: 'parent' })
    getUserId.mockResolvedValue('co-parent')
    await parseToEnd('complete')
    getUserId.mockResolvedValue('parent')
    expect((await parse()).status).toBe(403)
    getUserId.mockResolvedValue('co-parent')
    expect((await parse()).status).toBe(403)
  })

  it('another student’s scans, re-parses, rows with no student and last month’s do not count', async () => {
    const max = TIER_LIMITS.free.maxOfflineParsingPerMonth
    await pastTasks(max, 'completed', { userId: 'other-parent', playerId: OTHER_PLAYER })
    await pastTasks(max, 'completed', { userId: 'parent', playerId: OTHER_PLAYER })
    await pastTasks(max, 'completed', { type: 'worksheet-reparse' })
    await pastTasks(max, 'completed', { userId: null, playerId: null }) // before this fix
    const lastMonth = new Date()
    lastMonth.setDate(0) // the last day of the previous month
    await pastTasks(max, 'completed', { createdAt: lastMonth })
    await parseToEnd('complete')
  })

  it('a teacher scanning a present student is held to their own plan, not the family’s', async () => {
    const teacherMax = TIER_LIMITS.free.maxOfflineParsingPerMonth
    await familyPlan('parent') // the student has 30
    getUserId.mockResolvedValue('teacher')
    // The teacher's scans for other students count against the teacher
    await pastTasks(teacherMax - 1, 'completed', { userId: 'teacher', playerId: OTHER_PLAYER })
    const taskId = await parseToEnd('complete')
    expect(await taskRow(taskId)).toMatchObject({ userId: 'teacher', playerId: PLAYER })
    const res = await parse()
    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({ code: 'PARSING_LIMIT_REACHED', limit: teacherMax })
    // The family's own allowance is still there for the parent
    getUserId.mockResolvedValue('parent')
    await parseToEnd('complete')
  })

  it('two at once cannot both take the last place: the insert checks again', async () => {
    const max = TIER_LIMITS.free.maxOfflineParsingPerMonth
    await pastTasks(max - 1, 'completed')
    // Another request's parse (by the other parent) lands after this one's
    // count, before its insert
    readFile.mockImplementationOnce(async () => {
      await pastTasks(1, 'pending', { userId: 'co-parent' })
      return Buffer.from('img')
    })
    const res = await parse()
    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({ code: 'PARSING_LIMIT_REACHED', limit: max })
    const rows = await getCurrentEphemeralDb().query.backgroundTasks.findMany()
    expect(rows).toHaveLength(max) // nothing of this request's
  })

  it('a re-parse of selected problems records its owner and student', async () => {
    const ended = nextTaskEnd()
    const taskId = await startWorksheetReparse({
      attachmentId: ATTACHMENT,
      playerId: PLAYER,
      problemIndices: [0],
      boundingBoxes: [{ x: 0, y: 0, width: 1, height: 1 }],
      _userId: 'parent',
    })
    await ended // it fails: the stub attachment has no parse to re-parse
    expect(await taskRow(taskId)).toMatchObject({
      type: 'worksheet-reparse',
      userId: 'parent',
      playerId: PLAYER,
    })
  })
})
