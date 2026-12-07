/**
 * Flash (practice-kinds K8, A47) in a real session, for a seeded Advanced
 * kid (Flash opens on linear-ready skills): Abacus, the game break, then
 * Flash at the old level 3 (a hand change: finding at 3 numbers, 1 second
 * each) with one wrong total on purpose. The numbers flash one at a time;
 * the server judges every try, stores the answered slot's dials on each, and
 * after the miss makes the next problem easier (A47); the miss shows its
 * right total and never comes back (A50: no retry round); the summary names the part
 * and draws its cells. The server's next problem is the same after a reload
 * and in a second tab, and the bar's dots never change count. And a Flash
 * part reached through a part transition starts its first flash only once
 * the kid can see it. The verdict shows before the server's reply (review
 * F7: the reply is held by a route handler until the verdict is on screen),
 * and each try says the dials the screen showed (review F2). The summary's
 * card (A47, picture 3) says what finding found and why it looked: still
 * finding after the real session, and for a stored part that found the
 * level in the owner's eight problems, the picture's card.
 *
 * With `FLASH_CARD_SHOTS=<dir>` the card test photographs the card found and
 * still finding, at 390 and 1180 wide, light, the kid renamed Robin (made up).
 *
 * Turns `practice_kinds.flash_anzan` on for the run and puts it back after (off
 * when it had no row: none is left enabled).
 *
 *   BASE_URL=http://localhost:3032 npx playwright test flash-part --workers=1
 */
import { createClient } from '@libsql/client'
import { type APIRequestContext, expect, type Page, test } from '@playwright/test'
import { answerArithmetic } from './helpers/answerArithmetic'

const FLAG = 'practice_kinds.flash_anzan'
/** Where Watch again's screenshots go, when set */
const SHOTS = process.env.FLASH_SHOTS_DIR
/** Where the summary card's photos go, when set */
const CARD_SHOTS = process.env.FLASH_CARD_SHOTS

interface Dials {
  numbers: number
  perTermMs: number
  sums: number
}
interface Slot {
  problem: { terms: number[]; answer: number }
  flash?: Dials
}
interface Part {
  kind?: string
  presentation?: string
  level?: number
  pacing?: { perTermMs: number }
  slots?: Slot[]
  flash?: { mode: string; reason?: string; dials: Dials }
}
interface Result {
  partNumber: number
  isCorrect: boolean
  studentAnswer: number
  problem: { terms: number[]; answer: number }
  kind?: 'first' | 'retry' | 'do_over'
  outcome?: 'answered' | 'skipped' | 'timeout'
  payload?: {
    kind?: string
    presentation?: string
    level?: number
    flash?: Dials
    dialsShown?: Dials
    pacing?: { perTermMs: number }
    termsRevealedAtMs?: number[]
    replays?: number
    again?: number
    gaveUp?: boolean
  }
}
interface Plan {
  id: string
  status: string
  parts: Part[]
  results: Result[]
  breaks?: { afterPartIndex: number }[]
}

/** What the flash showed, in order: one entry each time the screen changed */
interface Seen {
  flash: string | null
  term: string | null
  covered: boolean
}

let flagBefore: { exists: boolean; enabled: boolean } = { exists: false, enabled: false }

async function setFlag(request: APIRequestContext, enabled: boolean) {
  const list = await request.get('/api/admin/feature-flags')
  expect(list.ok(), await list.text()).toBeTruthy()
  const { flags } = (await list.json()) as { flags: { key: string; enabled: boolean }[] }
  const existing = flags.find((f) => f.key === FLAG)
  const r = existing
    ? await request.patch(`/api/admin/feature-flags/${FLAG}`, { data: { enabled } })
    : await request.post('/api/admin/feature-flags', { data: { key: FLAG, enabled } })
  expect(r.ok(), await r.text()).toBeTruthy()
  return existing ? { exists: true, enabled: existing.enabled } : { exists: false, enabled: false }
}

/**
 * Put the flag back as it was: off when no row was there. Migration 0151
 * seeds every practice-kind flag's row (off), so a run never deletes one;
 * no practice-kind flag is left enabled that was not before.
 */
async function restoreFlag(request: APIRequestContext) {
  const r = await request.patch(`/api/admin/feature-flags/${FLAG}`, {
    data: { enabled: flagBefore.enabled },
  })
  expect(r.ok(), await r.text()).toBeTruthy()
}

/** Seed one ladder student and wait for the task to finish */
async function seedStudent(request: APIRequestContext, profile: string): Promise<string> {
  const seed = await request.post('/api/debug/seed-students', { data: { profiles: [profile] } })
  expect(seed.ok(), await seed.text()).toBeTruthy()
  const { taskId } = await seed.json()
  let playerId = ''
  await expect
    .poll(
      async () => {
        // A connection dropped while the seed runs reads as not done yet
        const r = await request.get(`/api/admin/tasks?taskId=${taskId}`).catch(() => null)
        if (!r?.ok()) return 'unreachable'
        const { task } = await r.json()
        for (const e of task.events) {
          if (e.eventType !== 'student_completed') continue
          const payload = typeof e.payload === 'string' ? JSON.parse(e.payload) : e.payload
          playerId = payload.playerId
        }
        return task.status
      },
      { timeout: 120_000 }
    )
    .toBe('completed')
  expect(playerId).not.toBe('')
  return playerId
}

/**
 * Every answer in the student's completed sessions right (as
 * start-practice-modal's): the seeder's random answers leave a seeded
 * Advanced linear-ready on some runs only.
 */
async function answerEverythingRight(playerId: string) {
  const db = createClient({ url: 'file:./data/sqlite.db' })
  const sessions = await db.execute({
    sql: "SELECT id, results FROM session_plans WHERE player_id = ? AND status = 'completed'",
    args: [playerId],
  })
  expect(sessions.rows.length).toBeGreaterThan(0)
  for (const row of sessions.rows) {
    const results = (JSON.parse(String(row.results)) as { problem: { answer: number } }[]).map(
      (r) => ({
        ...r,
        isCorrect: true,
        studentAnswer: r.problem.answer,
        answer: r.problem.answer,
        incorrectAttempts: 0,
        hadHelp: false,
        helpTrigger: 'none',
      })
    )
    await db.execute({
      sql: 'UPDATE session_plans SET results = ? WHERE id = ?',
      args: [JSON.stringify(results), row.id],
    })
  }
  db.close()
}

/**
 * The kid's sessions left unfinished, removed as an adult removes one
 * (`deleted`, its status kept for a restore): an unfinished session's Flash
 * tries move the next start (A49), and the next tests start from none
 */
async function forgetUnfinished(playerId: string): Promise<void> {
  const db = createClient({ url: 'file:./data/sqlite.db' })
  await db.execute({
    sql: `UPDATE session_plans SET status_before_deletion = status, status = 'deleted', deleted_at = ?
      WHERE player_id = ? AND status IN ('abandoned', 'in_progress')`,
    args: [Math.floor(Date.now() / 1000), playerId],
  })
  db.close()
}

/** The start screen open, Flash in the plan and its panel open (as flash-start-screen's) */
async function openFlashPanel(page: Page, playerId: string) {
  await page.goto(`/practice/${playerId}/dashboard?startPractice=true`)
  await page.waitForLoadState('networkidle')
  await expect(page.locator('[data-component="start-practice-modal"]')).toBeVisible({
    timeout: 15000,
  })
  const expand = page.locator('[data-action="expand-config"]')
  if (await expand.isVisible()) await expand.click()
  await expect(page.locator('[data-section="config-expanded"]')).toHaveCSS('opacity', '1', {
    timeout: 5000,
  })
  const FLASH = 'arithmetic:flash_anzan'
  const tile = page.locator(`[data-element="part-tile"][data-part="${FLASH}"]`)
  if ((await tile.count()) === 0) {
    await page.locator('[data-action="add-part"]').click()
    await page
      .locator(`[data-element="add-row"][data-part="${FLASH}"] [data-action="add-kind"]`)
      .click()
  }
  await tile.locator('[data-action="select-part"]').click()
  const panel = page.locator(`[data-element="part-panel"][data-part="${FLASH}"]`)
  await expect(panel.locator('[data-element="dials-panel"]')).toBeVisible()
  return panel
}

/** The seeded kid renamed Robin (made up), as a family's kid has a short name */
async function nameRobin(playerId: string): Promise<void> {
  const db = createClient({ url: 'file:./data/sqlite.db' })
  await db.execute({ sql: 'UPDATE players SET name = ? WHERE id = ?', args: ['Robin', playerId] })
  db.close()
}

/** One counted first try finding read: the dials it was asked at, and whether it was right */
interface FindingTry {
  dials: Dials
  right: boolean
}

/** The owner's run (A47 §5): 2 ✓ 3 ✓ 4 ✓ 5 ✗, then 1.5 s ✓ 1 s ✗, then 7 + 8 ✓ 23 + 50 ✗ */
const OWNER_RUN: FindingTry[] = [
  { dials: { numbers: 2, perTermMs: 2000, sums: 1 }, right: true },
  { dials: { numbers: 3, perTermMs: 2000, sums: 1 }, right: true },
  { dials: { numbers: 4, perTermMs: 2000, sums: 1 }, right: true },
  { dials: { numbers: 5, perTermMs: 2000, sums: 1 }, right: false },
  { dials: { numbers: 4, perTermMs: 1500, sums: 1 }, right: true },
  { dials: { numbers: 4, perTermMs: 1000, sums: 1 }, right: false },
  { dials: { numbers: 4, perTermMs: 1500, sums: 2 }, right: true },
  { dials: { numbers: 4, perTermMs: 1500, sums: 3 }, right: false },
]
const BOUNDS = { numbersMaxAtSums: [5, 7, 7, 7], sums: [1, 2, 3, 4] }

/**
 * A completed session of one Flash part, just now, whose first tries are
 * these (a first Flash, 90 s from the first to the last), its run as the
 * engine left it: after the owner's eight, everyday at 4, 1.5 s, 7 + 8 with
 * the level found by the last; after his first five, still finding (numbers
 * found at 4, seconds each climbing from 1.5)
 */
async function addFindingSession(playerId: string, tries: FindingTry[], found: boolean) {
  const end = Date.now()
  const gap = tries.length > 1 ? (found ? 90_000 : 50_000) / (tries.length - 1) : 0
  const at = (i: number) => new Date(end - (tries.length - 1 - i) * gap)
  const id = `e2e-flash-card-${playerId}-${end}`
  const slots = tries.map((t, index) => {
    const terms = Array.from({ length: t.dials.numbers }, (_, k) =>
      t.dials.sums >= 3 && k === 0 ? 12 : 1
    )
    return {
      slotId: `${id}-s${index}`,
      index,
      purpose: 'focus',
      constraints: {},
      problem: { terms, answer: terms.reduce((a, b) => a + b, 0), skillsRequired: [] },
      flash: t.dials,
    }
  })
  const last = at(tries.length - 1).toISOString()
  const run = found
    ? {
        mode: 'everyday',
        dials: { numbers: 4, perTermMs: 1500, sums: 2 },
        run: 0,
        missesInRow: 0,
        lastHarder: null,
        next: 'numbers',
        bounds: BOUNDS,
        foundAt: last,
        foundBy: 'first',
        // As the rules record it when finding ends (A47 §10)
        found: {
          dials: { numbers: 4, perTermMs: 1500, sums: 2 },
          how: {
            numbers: { by: 'miss', at: 5 },
            perTermMs: { by: 'miss', at: 1000 },
            sums: { by: 'miss', at: 3 },
          },
        },
      }
    : {
        mode: 'finding',
        reason: 'first',
        dials: { numbers: 4, perTermMs: 1000, sums: 1 },
        found: { numbers: true, perTermMs: false, sums: false },
        how: { numbers: { by: 'miss', at: 5 } },
        foothold: true,
        footholdNext: 'numbers',
        lastRight: { numbers: 4, perTermMs: 1500, sums: 1 },
        bounds: BOUNDS,
      }
  const part = {
    kind: 'arithmetic',
    partNumber: 1,
    type: 'flash_anzan',
    presentation: 'flash_anzan',
    format: 'vertical',
    useAbacus: false,
    estimatedMinutes: 2,
    slots,
    pacing: { perTermMs: 2000 },
    flash: run,
  }
  const results = slots.map((slot, i) => ({
    tryId: `${slot.slotId}-t`,
    kind: 'first',
    round: 0,
    partNumber: 1,
    slotIndex: slot.index,
    slotId: slot.slotId,
    problem: slot.problem,
    studentAnswer: tries[i].right ? slot.problem.answer : slot.problem.answer + 1,
    isCorrect: tries[i].right,
    responseTimeMs: 3000,
    skillsExercised: [],
    usedOnScreenAbacus: false,
    timestamp: at(i).toISOString(),
    hadHelp: false,
    incorrectAttempts: tries[i].right ? 0 : 1,
    payload: {
      kind: 'arithmetic',
      presentation: 'flash_anzan',
      flash: slot.flash,
      dialsShown: slot.flash,
      pacing: { perTermMs: slot.flash.perTermMs },
    },
  }))
  const db = createClient({ url: 'file:./data/sqlite.db' })
  // Completed after every session of the kid's, even one that ended this same second
  // (the summary shows the newest)
  const newest = await db.execute({
    sql: 'SELECT MAX(completed_at) AS newest FROM session_plans WHERE player_id = ?',
    args: [playerId],
  })
  const seconds = Math.max(Math.floor(end / 1000), Number(newest.rows[0]?.newest ?? 0) + 1)
  await db.execute({
    sql: `INSERT INTO session_plans (id, player_id, target_duration_minutes, estimated_problem_count,
      avg_time_per_problem_seconds, parts, summary, mastered_skill_ids, status, current_part_index,
      results, created_at, approved_at, started_at, completed_at)
      VALUES (?, ?, 2, ?, 10, ?, ?, '[]', 'completed', 1, ?, ?, ?, ?, ?)`,
    args: [
      id,
      playerId,
      slots.length,
      JSON.stringify([part]),
      JSON.stringify({ totalProblemCount: slots.length }),
      JSON.stringify(results),
      seconds,
      seconds,
      seconds,
      seconds,
    ],
  })
  db.close()
}

async function getPlan(request: APIRequestContext, playerId: string, planId: string) {
  const r = await request.get(`/api/curriculum/${playerId}/sessions/plans/${planId}`)
  expect(r.ok()).toBeTruthy()
  return (await r.json()).plan as Plan
}

/**
 * Records every change of what the flash shows, before the page's own code
 * runs: the flash's step, the term on screen, and whether a transition or
 * notice covers the item.
 */
async function watchFlash(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __flash: Seen[] }
    w.__flash = []
    const read = (): Seen => {
      const root = document.querySelector(
        '[data-component="active-session"][data-presentation="flash_anzan"]'
      )
      const term = root?.querySelector(
        '[data-element="problem-container"] [data-element="flash-term"]'
      )
      return {
        flash: root?.getAttribute('data-flash') ?? null,
        term: term?.textContent ?? null,
        covered: !!document.querySelector(
          '[data-component="part-transition-screen"], [data-component="abacus-notice-screen"], [data-component="game-break-screen"]'
        ),
      }
    }
    const note = () => {
      const now = read()
      const last = w.__flash[w.__flash.length - 1]
      if (
        !last ||
        last.flash !== now.flash ||
        last.term !== now.term ||
        last.covered !== now.covered
      )
        w.__flash.push(now)
    }
    new MutationObserver(note).observe(document, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    })
  })
}

const seenSoFar = (page: Page) =>
  page.evaluate(() => (window as unknown as { __flash: Seen[] }).__flash.slice())

/** The terms the flash showed from log entry `from` on, in order */
function termsShown(seen: Seen[], from: number): string[] {
  const out: string[] = []
  let last: string | null = null
  for (const s of seen.slice(from)) {
    if (s.term !== null && s.term !== last) out.push(s.term)
    last = s.term
  }
  return out
}

const formatTerm = (t: number) => (t < 0 ? `−${Math.abs(t)}` : String(t))

/**
 * Waits out one flash, then types its total (right, or one more), and
 * returns the item's answer and the terms shown in this flash
 */
async function answerFlash(page: Page, right: boolean, last = false) {
  const session = page.locator('[data-component="active-session"][data-presentation="flash_anzan"]')
  await expect(session.locator('[data-element="outgoing-problem"]')).toHaveCount(0, {
    timeout: 15000,
  })
  // This item's flash (the last item's verdict may still be on screen)
  await expect(session).not.toHaveAttribute('data-flash', 'done', { timeout: 15000 })
  // No answer box until the last number has gone blank
  await expect(session).toHaveAttribute('data-flash', 'done', { timeout: 20000 })
  const item = session.locator('[data-element="problem-container"]')
  const value = Number(await item.getAttribute('data-correct-answer'))
  const answer = item.locator('[data-element="flash-answer"]')
  const typed = String(right ? value : value + 1)
  // The first key is pressed until its digit shows (as glitch-notes' pressFirstKey)
  await expect(async () => {
    if (((await answer.textContent()) ?? '').trim() === '') await page.keyboard.press(typed[0])
    await expect(answer).toHaveText(typed[0], { timeout: 1000 })
  }).toPass({ timeout: 10000 })
  for (const digit of typed.slice(1)) await page.keyboard.press(digit)
  await expect(answer).toHaveText(typed)
  await page.keyboard.press('Enter')
  // Every run of a flash begins with its lead-in: the terms since the last one
  const seen = await seenSoFar(page)
  const from = seen.map((e) => e.flash).lastIndexOf('lead')
  expect(from).toBeGreaterThanOrEqual(0)
  const terms = termsShown(seen, from)
  if (!last) {
    const verdict = session.locator(
      `[data-element="flash-answer"][data-verdict="${right ? 'correct' : 'incorrect'}"]`
    )
    await expect(verdict.first()).toBeVisible({ timeout: 15000 })
  }
  return { value, terms }
}

/** From a fresh `flash-no-game` session's start to its Flash part on screen */
async function throughToFlash(
  page: Page,
  request: APIRequestContext,
  playerId: string,
  { touch = false }: { touch?: boolean } = {}
): Promise<{ sessionId: string; plan: Plan }> {
  const created = await request.post('/api/debug/practice-session', {
    data: { preset: 'flash-no-game', playerId },
  })
  expect(created.ok(), await created.text()).toBeTruthy()
  const { sessionId, redirectUrl } = await created.json()
  const plan = await getPlan(request, playerId, sessionId)
  await page.goto(redirectUrl)
  await page.waitForLoadState('networkidle')
  for (let i = 0; i < (plan.parts[0].slots?.length ?? 0); i++) {
    // On a touch device the pad's keys answer, so the pad stays showing (a key would put it away)
    await answerArithmetic(page, request, playerId, sessionId, { touch })
  }
  const transition = page.locator('[data-component="part-transition-screen"]')
  await expect(transition).toBeVisible({ timeout: 15000 })
  await expect(transition).toBeHidden({ timeout: 20000 })
  const notice = page.locator('[data-component="abacus-notice-screen"]')
  if (await notice.isVisible()) await page.locator('[data-action="continue-abacus-notice"]').click()
  return { sessionId, plan }
}

/**
 * The give-up character as drawn (A48): its body, the box round every
 * part it draws (the hands reach past the body), the answer box and the
 * card it must stay inside
 */
async function giveUpLayout(page: Page) {
  return page.evaluate(() => {
    const rect = (el: Element | null) => {
      const r = el?.getBoundingClientRect()
      return r ? { left: r.left, right: r.right, top: r.top, bottom: r.bottom } : null
    }
    const button = document.querySelector('[data-action="give-up"]')
    const drawn = Array.from(button?.querySelectorAll('svg path, svg rect, svg circle') ?? [])
      .filter((el) => !el.closest('clipPath') && !el.closest('[opacity="0"]'))
      .map((el) => el.getBoundingClientRect())
    return {
      body: rect(button),
      drawn: drawn.length
        ? {
            left: Math.min(...drawn.map((r) => r.left)),
            right: Math.max(...drawn.map((r) => r.right)),
            top: Math.min(...drawn.map((r) => r.top)),
            bottom: Math.max(...drawn.map((r) => r.bottom)),
          }
        : null,
      answer: rect(
        document.querySelector('[data-element="problem-container"] [data-element="flash-answer"]')
      ),
      again: rect(document.querySelector('[data-action="flash-again"]')),
      card: rect(document.querySelector('[data-section="problem-area"]')),
      pad: rect(
        Array.from(document.querySelectorAll('[data-component="answer-pad"]')).find((el) =>
          el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
        ) ?? null
      ),
      nav: rect(document.querySelector('[data-component="practice-sub-nav"]')),
      // What a tap at the button's middle reaches: the button, unless something covers it
      reached: (() => {
        const r = button?.getBoundingClientRect()
        const at = r ? document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) : null
        return !!(at && button?.contains(at))
      })(),
    }
  })
}

type Rect = { left: number; right: number; top: number; bottom: number }
const meets = (a: Rect, b: Rect) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top

/**
 * The character beside the answer, never over it, wholly inside the card;
 * with the answer pad showing (a touch device, as the kids'), nothing of it
 * over the pad or the top bar and nothing over it. Returns the answer box,
 * so a caller can check it never moves
 */
async function expectGiveUpFits(page: Page): Promise<Rect> {
  const at = await giveUpLayout(page)
  const said = JSON.stringify(at)
  expect(at.body && at.drawn && at.answer && at.card, said).toBeTruthy()
  // Mirrored to Watch again: the answer's right, the same height
  expect(at.body!.left).toBeGreaterThan(at.answer!.right)
  expect(at.drawn!.left, said).toBeGreaterThanOrEqual(at.answer!.right)
  expect(at.drawn!.right, said).toBeLessThanOrEqual(at.card!.right)
  expect(at.drawn!.top, said).toBeGreaterThanOrEqual(at.card!.top)
  expect(at.drawn!.bottom, said).toBeLessThanOrEqual(at.card!.bottom)
  expect(at.body!.right - at.body!.left).toBeGreaterThanOrEqual(48)
  if (at.again) {
    const middle = (r: { top: number; bottom: number }) => (r.top + r.bottom) / 2
    expect(Math.abs(middle(at.again) - middle(at.body!))).toBeLessThan(1)
  }
  // The pad shows, and nothing meets it or the top bar; nothing covers the button
  expect(at.pad, said).toBeTruthy()
  expect(meets(at.drawn!, at.pad!), said).toBe(false)
  expect(meets(at.answer!, at.pad!), said).toBe(false)
  if (at.nav) expect(meets(at.drawn!, at.nav), said).toBe(false)
  expect(at.reached, said).toBe(true)
  return at.answer!
}

/** The answer box where it was: it never moves for the character */
function expectSameBox(now: Rect, before: Rect) {
  for (const side of ['left', 'right', 'top', 'bottom'] as const) {
    expect(
      Math.abs(now[side] - before[side]),
      `${side}: ${JSON.stringify({ now, before })}`
    ).toBeLessThan(0.5)
  }
}

/** A key on the answer pad, tapped */
const padKey = (page: Page, key: string) =>
  page.locator(`[data-component="answer-pad"] [data-key="${key}"]:visible`).first()

test.describe('Flash in a session (K8)', () => {
  test.describe.configure({ mode: 'serial' })
  test.setTimeout(180_000)
  let playerId = ''

  test.beforeAll(async ({ request }) => {
    test.setTimeout(300_000)
    flagBefore = await setFlag(request, true)
    playerId = await seedStudent(request, 'Advanced')
    await answerEverythingRight(playerId)
  })
  test.afterAll(async ({ request }) => {
    await restoreFlag(request)
    if (playerId) await request.delete(`/api/players/${playerId}`).catch(() => {})
  })

  // First: the kid has no Flash history yet, so the part starts at the
  // preset's hand change (3 numbers, 1 second each) and a miss steps it easier
  test("the server's next problem (A47): the same after a reload and in a second tab; the dots never change count", async ({
    page,
    request,
    context,
  }) => {
    const created = await request.post('/api/debug/practice-session', {
      data: { preset: 'flash-no-game', playerId },
    })
    expect(created.ok(), await created.text()).toBeTruthy()
    const { sessionId, redirectUrl } = await created.json()
    const plan = await getPlan(request, playerId, sessionId)
    await watchFlash(page)
    await page.goto(redirectUrl)
    await page.waitForLoadState('networkidle')
    for (let i = 0; i < (plan.parts[0].slots?.length ?? 0); i++) {
      await answerArithmetic(page, request, playerId, sessionId)
    }
    const transition = page.locator('[data-component="part-transition-screen"]')
    await expect(transition).toBeVisible({ timeout: 15000 })
    await expect(transition).toBeHidden({ timeout: 20000 })
    const notice = page.locator('[data-component="abacus-notice-screen"]')
    if (await notice.isVisible())
      await page.locator('[data-action="continue-abacus-notice"]').click()

    const dots = page.locator(
      '[data-component="session-progress-indicator"] [data-element="expanded-section"] [data-slot-index]'
    )
    const session = page.locator(
      '[data-component="active-session"][data-presentation="flash_anzan"]'
    )
    await expect(session).toHaveAttribute('data-dials', '3/1000/3', { timeout: 15000 })
    const dotsBefore = await dots.count()
    expect(dotsBefore).toBeGreaterThan(0)

    // A miss: the next item is the server's, one number fewer
    await answerFlash(page, false)
    await expect(session).toHaveAttribute('data-dials', '2/1000/3', { timeout: 15000 })
    const shownAnswer = async (p: Page) =>
      p
        .locator(
          '[data-component="active-session"][data-presentation="flash_anzan"] [data-element="problem-container"]'
        )
        .getAttribute('data-correct-answer')
    const next = await shownAnswer(page)
    const server = (await getPlan(request, playerId, sessionId)).parts[1].slots ?? []
    expect(server[1].flash).toEqual({ numbers: 2, perTermMs: 1000, sums: 3 })
    expect(next).toBe(String(server[1].problem.answer))
    expect(await dots.count()).toBe(dotsBefore)

    // A reload shows the same problem
    await page.reload()
    await page.waitForLoadState('networkidle')
    await expect(session).toHaveAttribute('data-dials', '2/1000/3', { timeout: 15000 })
    expect(await shownAnswer(page)).toBe(next)
    expect(await dots.count()).toBe(dotsBefore)

    // So does a second tab
    const other = await context.newPage()
    await other.goto(redirectUrl)
    await other.waitForLoadState('networkidle')
    await expect(
      other.locator('[data-component="active-session"][data-presentation="flash_anzan"]')
    ).toHaveAttribute('data-dials', '2/1000/3', { timeout: 15000 })
    expect(await shownAnswer(other)).toBe(next)
    await other.close()

    // Left unfinished, still finding the level: abandoned (the next test reads it)
    const abandoned = await request.patch(
      `/api/curriculum/${playerId}/sessions/plans/${sessionId}`,
      { data: { action: 'abandon' } }
    )
    expect(abandoned.ok(), await abandoned.text()).toBeTruthy()
  })

  // A49: the session the last test left unfinished, one miss at 3 numbers
  // and still finding, moves where Flash starts next time
  test('left unfinished while finding (A49): the start screen says still finding, and the next Flash starts where it stopped', async ({
    page,
    request,
  }) => {
    const STOPPED = { numbers: 2, perTermMs: 1000, sums: 3 }
    const panel = await openFlashPanel(page, playerId)
    await expect(panel.locator('[data-action="finding-switch"]')).toHaveAttribute(
      'data-state',
      'checked'
    )
    await expect(panel.locator('[data-element="finding-text"]')).toHaveText(
      'Still finding the level from last time.'
    )
    const value = (dial: string) =>
      panel.locator(`[data-element="dial-row"][data-dial="${dial}"] [data-element="dial-value"]`)
    await expect(value('numbers')).toHaveText('2')
    await expect(value('perTermMs')).toHaveText('1')
    await expect(value('sums')).toHaveText('23 + 50')

    // The next session (the preset's hand change is older than that try):
    // Flash carries on, its first problem at the dials the last one stopped at
    const created = await request.post('/api/debug/practice-session', {
      data: { preset: 'flash-no-game', playerId },
    })
    expect(created.ok(), await created.text()).toBeTruthy()
    const { sessionId, redirectUrl } = await created.json()
    const plan = await getPlan(request, playerId, sessionId)
    expect(plan.parts[1].flash).toMatchObject({
      mode: 'finding',
      reason: 'unfinished',
      dials: STOPPED,
    })
    expect(plan.parts[1].slots?.[0].flash).toEqual(STOPPED)
    await page.goto(redirectUrl)
    await page.waitForLoadState('networkidle')
    for (let i = 0; i < (plan.parts[0].slots?.length ?? 0); i++) {
      await answerArithmetic(page, request, playerId, sessionId)
    }
    const transition = page.locator('[data-component="part-transition-screen"]')
    await expect(transition).toBeVisible({ timeout: 15000 })
    await expect(transition).toBeHidden({ timeout: 20000 })
    const notice = page.locator('[data-component="abacus-notice-screen"]')
    if (await notice.isVisible())
      await page.locator('[data-action="continue-abacus-notice"]').click()
    await expect(
      page.locator('[data-component="active-session"][data-presentation="flash_anzan"]')
    ).toHaveAttribute('data-dials', '2/1000/3', { timeout: 15000 })

    // Both sessions put away, so the next tests start from no Flash history
    const abandoned = await request.patch(
      `/api/curriculum/${playerId}/sessions/plans/${sessionId}`,
      { data: { action: 'abandon' } }
    )
    expect(abandoned.ok(), await abandoned.text()).toBeTruthy()
    await forgetUnfinished(playerId)
  })

  test('abacus → break → Flash at 3 numbers with one wrong total, the next easier → summary', async ({
    page,
    request,
  }) => {
    await watchFlash(page)
    const created = await request.post('/api/debug/practice-session', {
      data: { preset: 'flash', playerId },
    })
    expect(created.ok(), await created.text()).toBeTruthy()
    const { sessionId, redirectUrl } = await created.json()

    const plan = await getPlan(request, playerId, sessionId)
    expect(plan.parts.map((p) => p.presentation)).toEqual(['abacus', 'flash_anzan'])
    const flash = plan.parts[1]
    // The preset's old nudge to level 3 is a hand change at its dials (A47)
    const START = { numbers: 3, perTermMs: 1000, sums: 3 }
    expect(flash).toMatchObject({
      pacing: { perTermMs: 1000 },
      flash: { mode: 'finding', reason: 'hand', dials: START },
    })
    expect(flash.level).toBeUndefined()
    expect(flash.slots).toHaveLength(2)
    for (const s of flash.slots ?? []) {
      expect(s.flash).toEqual(START)
      expect(s.problem.terms).toHaveLength(3)
    }

    await page.goto(redirectUrl)
    await page.waitForLoadState('networkidle')
    for (let i = 0; i < (plan.parts[0].slots?.length ?? 0); i++) {
      await answerArithmetic(page, request, playerId, sessionId)
    }

    // Abacus → the transition, the game break, then the abacus put aside
    await expect(page.locator('[data-component="part-transition-screen"]')).toBeVisible({
      timeout: 15000,
    })
    await page.locator('[data-action="skip-transition"]').click()
    await expect(page.locator('[data-component="game-break-screen"]')).toBeVisible({
      timeout: 15000,
    })
    await page.locator('[data-action="skip-break"]').click()
    const notice = page.locator('[data-component="abacus-notice-screen"]')
    await expect(notice).toBeVisible({ timeout: 15000 })
    await expect(notice.locator('[data-element="abacus-action"]')).toHaveText(
      /Put your abacus aside/
    )
    await page.locator('[data-action="continue-abacus-notice"]').click()

    // Item 1 wrong, item 2 right, and no retry round (A50): the miss shows
    // its total at once and is not asked again. Item 1's reply is held until
    // its verdict is on screen (F7): the feedback shows at once, only the
    // move to the next problem waits
    let release: () => void = () => {}
    const released = new Promise<void>((resolve) => {
      release = resolve
    })
    let held = 0
    // The held write, sent on once released; awaited before the route goes
    let forwarded: Promise<void> = Promise.resolve()
    const tryRoute = `**/api/curriculum/${playerId}/sessions/plans/${sessionId}`
    await page.route(tryRoute, (route) => {
      const body = route.request().postData() ?? ''
      if (route.request().method() === 'PATCH' && body.includes('"record_try"') && held === 0) {
        held++
        forwarded = released.then(() => route.continue())
        return forwarded
      }
      return route.continue()
    })
    const first = await answerFlash(page, false)
    // The verdict is on screen, the reply still held, the item not moved on
    expect(held).toBe(1)
    const shownItem = page.locator(
      '[data-component="active-session"][data-presentation="flash_anzan"] [data-element="problem-container"]'
    )
    await expect(shownItem.first()).toHaveAttribute('data-correct-answer', String(first.value))
    // The right total shows with the miss, as a last round's miss shows it (A50)
    await expect(page.locator('[data-element="practice-feedback"]')).toHaveText(
      `The answer was ${first.value}`
    )
    release()
    await forwarded
    await page.unroute(tryRoute)
    const second = await answerFlash(page, true, true)

    // The miss made the next problem easier: the server's slot 2, one number fewer
    const made = (await getPlan(request, playerId, sessionId)).parts[1].slots ?? []
    expect(made[1].flash).toEqual({ ...START, numbers: 2 })
    expect(made[1].problem.terms).toHaveLength(2)
    // Each flash showed its problem's numbers, one at a time
    // Slots by position, never by answer: two slots can share one (#52)
    const slots = flash.slots ?? []
    expect(first.value).toBe(slots[0].problem.answer)
    expect(first.terms).toEqual(slots[0].problem.terms.map(formatTerm))
    expect(second.value).toBe(made[1].problem.answer)
    expect(second.terms).toEqual(made[1].problem.terms.map(formatTerm))
    // One number at a time, a blank between: never two terms on screen
    const seen = await seenSoFar(page)
    expect(seen.filter((s) => s.flash === 'term' && s.term === null)).toHaveLength(0)
    expect(seen.some((s) => s.flash === 'gap')).toBe(true)
    // Nothing flashed while a screen covered the item
    expect(seen.filter((s) => s.covered && s.term !== null)).toHaveLength(0)

    await expect(page.locator('[data-component="practice-summary-page"]')).toBeVisible({
      timeout: 30_000,
    })
    // No retry round came between the last problem and the summary
    expect(await page.locator('[data-element="retry-indicator"]').count()).toBe(0)

    const server = await getPlan(request, playerId, sessionId)
    expect(server.status).toBe('completed')
    expect((server.breaks ?? []).map((b) => b.afterPartIndex)).toEqual([0])

    // Every flash try: the server's verdict, the answered slot's dials on its payload
    const tries = server.results.filter((r) => r.partNumber === 2)
    expect(tries).toHaveLength(2)
    for (const t of tries) {
      expect(t.payload).toMatchObject({
        kind: 'arithmetic',
        presentation: 'flash_anzan',
        pacing: { perTermMs: 1000 },
        replays: 0,
      })
      expect(t.payload?.level).toBeUndefined()
      expect(t.payload?.termsRevealedAtMs).toHaveLength(t.problem.terms.length)
      expect(t.isCorrect).toBe(t.studentAnswer === t.problem.answer)
      // The screen said the dials it showed: the answered slot's (F2)
      expect(t.payload?.dialsShown).toEqual(t.payload?.flash)
    }
    expect(tries.map((t) => t.payload?.flash?.numbers)).toEqual([3, 2])
    expect(tries.map((t) => [t.kind, t.isCorrect])).toEqual([
      ['first', false],
      ['first', true],
    ])
    expect(tries[0].studentAnswer).toBe(first.value + 1)

    // The part's line in the session's report, and on the summary
    const report = await request.get(
      `/api/curriculum/${playerId}/sessions/plans/${sessionId}/report`
    )
    expect(report.ok()).toBeTruthy()
    const { parts } = (await report.json()).report as {
      parts: Record<string, unknown>[]
    }
    expect(parts[1]).toMatchObject({
      kind: 'arithmetic',
      presentation: 'flash_anzan',
      problems: 2,
      tries: 2,
      firstTryCorrect: 1,
      fixedInRetries: 0,
      unresolved: 1,
    })
    const summary = page.locator('[data-component="practice-summary-page"]')
    await expect(summary).toContainText('Flash')
    await expect(summary.locator('[data-section="all-correct"]')).toHaveCount(0)
    await summary.getByText(/All Session Problems/).click()
    const section = summary.locator('[data-section="part-2"]')
    await expect(section.locator('h3')).toContainText('Flash')
    await expect(section.locator('h3')).toContainText('(2 problems)')

    // The card (A47, picture 3): a miss at 3 numbers, then right at 2, so
    // finding goes on next time; no dial is found yet
    const card = summary.locator('[data-component="flash-finding-card"]')
    await expect(card).toHaveAttribute('data-finished', 'false')
    await expect(card.locator('[data-element="flash-finding-heading"]')).toHaveText(
      /^⚡Flash is still finding .+'s level$/
    )
    await expect(card.locator('[data-element="flash-finding-count"]')).toHaveText(
      '2 problems, under a minute.'
    )
    await expect(card.locator('[data-element="flash-finding-mark"]')).toHaveText(['×1', '✓2'])
    await expect(card.locator('[data-element="flash-finding-dial"]')).toHaveText([
      'NUMBERS2so far',
      'SECONDS EACH1so far',
      'SUMS LIKE23 + 50so far',
    ])
    await expect(card.locator('[data-element="flash-finding-reason"]')).toHaveText(
      'It looked because the level was changed by hand.'
    )
    await expect(card.locator('[data-element="flash-finding-next"]')).toHaveText(
      'It carries on next time.'
    )
  })

  test('through a part transition: the first flash starts only once the kid can see it', async ({
    page,
    request,
  }) => {
    await watchFlash(page)
    const created = await request.post('/api/debug/practice-session', {
      data: { preset: 'flash-no-game', playerId },
    })
    expect(created.ok(), await created.text()).toBeTruthy()
    const { sessionId, redirectUrl } = await created.json()
    const plan = await getPlan(request, playerId, sessionId)
    expect(plan.parts[1]).toMatchObject({
      presentation: 'flash_anzan',
      flash: { dials: { numbers: 3, perTermMs: 1000, sums: 3 } },
    })

    await page.goto(redirectUrl)
    await page.waitForLoadState('networkidle')
    for (let i = 0; i < (plan.parts[0].slots?.length ?? 0); i++) {
      await answerArithmetic(page, request, playerId, sessionId)
    }

    // No game between the parts: the transition covers the flash item until
    // its own countdown ends, longer than a whole level-3 flash
    const transition = page.locator('[data-component="part-transition-screen"]')
    await expect(transition).toBeVisible({ timeout: 15000 })
    await expect(transition).toBeHidden({ timeout: 20000 })
    const notice = page.locator('[data-component="abacus-notice-screen"]')
    if (await notice.isVisible())
      await page.locator('[data-action="continue-abacus-notice"]').click()

    const one = await answerFlash(page, true)
    expect(one.terms).toHaveLength(3)
    const seen = await seenSoFar(page)
    // Covered, the flash never left idle; uncovered, it ran from its lead-in
    expect(seen.filter((s) => s.covered && s.flash !== null && s.flash !== 'idle')).toEqual([])
    const firstRun = seen.findIndex((s) => s.flash !== null && s.flash !== 'idle')
    expect(seen[firstRun]).toMatchObject({ flash: 'lead', covered: false })
    await answerFlash(page, true, true)
    await expect(page.locator('[data-component="practice-summary-page"]')).toBeVisible({
      timeout: 30_000,
    })
    const tries = (await getPlan(request, playerId, sessionId)).results.filter(
      (r) => r.partNumber === 2
    )
    expect(tries.map((t) => [t.payload?.flash?.perTermMs, t.payload?.replays])).toEqual([
      [1000, 0],
      [1000, 0],
    ])
  })

  test('Watch again (A43): ↻ once the flash is done replays it; digits stay; the try stores again: 1 and is right', async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await watchFlash(page)
    const created = await request.post('/api/debug/practice-session', {
      data: { preset: 'flash-no-game', playerId },
    })
    expect(created.ok(), await created.text()).toBeTruthy()
    const { sessionId, redirectUrl } = await created.json()
    const plan = await getPlan(request, playerId, sessionId)
    const slots = plan.parts[1].slots ?? []

    await page.goto(redirectUrl)
    await page.waitForLoadState('networkidle')
    for (let i = 0; i < (plan.parts[0].slots?.length ?? 0); i++) {
      await answerArithmetic(page, request, playerId, sessionId)
    }
    const transition = page.locator('[data-component="part-transition-screen"]')
    await expect(transition).toBeVisible({ timeout: 15000 })
    await expect(transition).toBeHidden({ timeout: 20000 })
    const notice = page.locator('[data-component="abacus-notice-screen"]')
    if (await notice.isVisible())
      await page.locator('[data-action="continue-abacus-notice"]').click()

    const session = page.locator(
      '[data-component="active-session"][data-presentation="flash_anzan"]'
    )
    const watchAgain = session.locator('[data-action="flash-again"]')
    // Not during the flash
    await expect(session).toHaveAttribute('data-flash', /lead|term|gap/, { timeout: 15000 })
    await expect(watchAgain).toHaveCount(0)
    await expect(session).toHaveAttribute('data-flash', 'done', { timeout: 20000 })

    // Once it is done: ↻, a picture and no word, left of the answer, 48 px each way
    await expect(watchAgain).toBeVisible()
    await expect(watchAgain).toHaveAttribute('aria-label', 'Watch again')
    expect(((await watchAgain.textContent()) ?? '').trim()).toBe('')
    const answer = session.locator(
      '[data-element="problem-container"] [data-element="flash-answer"]'
    )
    const [a, box] = [await watchAgain.boundingBox(), await answer.boundingBox()]
    expect(a && box).toBeTruthy()
    expect(Math.min(a!.width, a!.height)).toBeGreaterThanOrEqual(48)
    expect(a!.x + a!.width).toBeLessThanOrEqual(box!.x)
    expect(a!.x).toBeGreaterThanOrEqual(0)
    // No floating abacus button on the session's screen (A44: the abacus is the pad's)
    await expect(page.locator('[data-component="my-abacus"][data-mode="button"]')).toHaveCount(0)
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/flash-again-390x844.png` })

    // A digit typed, then ↻: the same terms play again from the lead-in
    const value = slots[0].problem.answer
    const typed = String(value)
    await expect(async () => {
      if (((await answer.textContent()) ?? '').trim() === '') await page.keyboard.press(typed[0])
      await expect(answer).toHaveText(typed[0], { timeout: 1000 })
    }).toPass({ timeout: 10000 })
    const before = (await seenSoFar(page)).length
    await watchAgain.click()
    await expect(session).toHaveAttribute('data-again', '1')
    await expect(watchAgain).toHaveCount(0)
    await expect(session).not.toHaveAttribute('data-flash', 'done')
    await expect(session).toHaveAttribute('data-flash', 'done', { timeout: 20000 })
    const replay = (await seenSoFar(page)).slice(before)
    expect(replay.find((e) => e.flash !== 'done')?.flash).toMatch(/idle|lead/)
    expect(termsShown(replay, 0)).toEqual(slots[0].problem.terms.map(formatTerm))
    // The digit typed before stays; ↻ is back
    await expect(answer).toHaveText(typed[0])
    await expect(watchAgain).toBeVisible()
    for (const digit of typed.slice(1)) await page.keyboard.press(digit)
    await expect(answer).toHaveText(typed)
    await page.keyboard.press('Enter')
    await expect(
      session.locator('[data-element="flash-answer"][data-verdict="correct"]').first()
    ).toBeVisible({ timeout: 15000 })

    // The second item at a tablet's size: ↻ is there; no tap
    await page.setViewportSize({ width: 820, height: 1180 })
    await expect(session).toHaveAttribute('data-again', '0', { timeout: 15000 })
    await expect(session).toHaveAttribute('data-flash', 'done', { timeout: 20000 })
    await expect(watchAgain).toBeVisible()
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/flash-again-820x1180.png` })
    // The second problem is the server's, made after the first try (A47)
    const second =
      (await session
        .locator('[data-element="problem-container"]')
        .getAttribute('data-correct-answer')) ?? ''
    expect(second).not.toBe('')
    await expect(async () => {
      if (((await answer.textContent()) ?? '').trim() === '') await page.keyboard.press(second[0])
      await expect(answer).toHaveText(second[0], { timeout: 1000 })
    }).toPass({ timeout: 10000 })
    for (const digit of second.slice(1)) await page.keyboard.press(digit)
    await expect(answer).toHaveText(second)
    await page.keyboard.press('Enter')
    await expect(page.locator('[data-component="practice-summary-page"]')).toBeVisible({
      timeout: 30_000,
    })

    // The stored tries: the first carries again: 1 and is still right
    const tries = (await getPlan(request, playerId, sessionId)).results.filter(
      (r) => r.partNumber === 2
    )
    expect(tries.map((t) => [t.isCorrect, t.payload?.again, t.payload?.replays])).toEqual([
      [true, 1, 0],
      [true, undefined, 0],
    ])
  })

  test("the summary's card for a Flash part that found the level (A47, picture 3)", async ({
    browser,
    page,
  }) => {
    await nameRobin(playerId)
    // The owner's eight problems: the picture's card
    await addFindingSession(playerId, OWNER_RUN, true)
    await page.goto(`/practice/${playerId}/summary`)
    const card = page.locator('[data-component="flash-finding-card"]')
    await expect(card).toBeVisible({ timeout: 30_000 })
    await expect(card).toHaveAttribute('data-finished', 'true')
    await expect(card.locator('[data-element="flash-finding-heading"]')).toHaveText(
      "⚡Flash found Robin's level"
    )
    await expect(card.locator('[data-element="flash-finding-count"]')).toHaveText(
      '8 problems, about a minute and a half.'
    )
    await expect(card.locator('[data-element="flash-finding-mark"]')).toHaveText(
      OWNER_RUN.map((t, i) => `${t.right ? '✓' : '×'}${i + 1}`)
    )
    await expect(card.locator('[data-element="flash-finding-dial"]')).toHaveText([
      'NUMBERS4missed at 5',
      'SECONDS EACH1.5missed at 1',
      'SUMS LIKE7 + 8missed at 23 + 50',
    ])
    await expect(card.locator('[data-element="flash-finding-reason"]')).toHaveText(
      "It looked because this was Robin's first Flash."
    )
    await expect(card.locator('[data-element="flash-finding-next"]')).toHaveText(
      'From here the level moves a step at a time by itself.'
    )
    // A missed mark is grey, never red
    const missed = card.locator('[data-element="flash-finding-mark"][data-right="false"]').first()
    await expect(missed.locator('[data-element="flash-finding-disc"]')).toHaveCSS(
      'background-color',
      'rgb(229, 231, 235)'
    )

    const shoot = async (file: string) => {
      if (!CARD_SHOTS) return
      for (const width of [390, 1180]) {
        const context = await browser.newContext({
          // Tall enough for the whole card below the sticky header
          viewport: { width, height: 1000 },
          storageState: 'e2e/.auth/admin.json',
          colorScheme: 'light',
        })
        await context.addInitScript(() => localStorage.setItem('theme', 'light'))
        const shotPage = await context.newPage()
        await shotPage.goto(`/practice/${playerId}/summary`)
        const shown = shotPage.locator('[data-component="flash-finding-card"]')
        await expect(shown).toBeVisible({ timeout: 30_000 })
        // Clear of the sticky header: the card's top 160 px below the window's
        await shown.evaluate((el) =>
          window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 160)
        )
        await shown.screenshot({ path: `${CARD_SHOTS}/${file}-${width}.png` })
        await shotPage.screenshot({ path: `${CARD_SHOTS}/${file}-${width}-page.png` })
        await context.close()
      }
    }
    await shoot('card-found')

    // Still finding: the same kid stopped after five problems
    await addFindingSession(playerId, OWNER_RUN.slice(0, 5), false)
    await page.goto(`/practice/${playerId}/summary`)
    await expect(card).toHaveAttribute('data-finished', 'false', { timeout: 30_000 })
    await expect(card.locator('[data-element="flash-finding-heading"]')).toHaveText(
      "⚡Flash is still finding Robin's level"
    )
    await expect(card.locator('[data-element="flash-finding-count"]')).toHaveText(
      '5 problems, about a minute.'
    )
    await expect(card.locator('[data-element="flash-finding-dial"]')).toHaveText([
      'NUMBERS4missed at 5',
      'SECONDS EACH1.5so far',
      'SUMS LIKE3 + 5so far',
    ])
    await expect(card.locator('[data-element="flash-finding-next"]')).toHaveText(
      'It carries on next time.'
    )
    await shoot('card-still-finding')
  })

  // The give-up (A48), for a kid of its own with no Flash history: its
  // first Flash part starts at the preset's hand change
  test.describe('give up (A48)', () => {
    // A touch device, as the kids' phones and tablets: the answer pad shows
    test.use({ hasTouch: true, isMobile: true })
    let giveUpKid = ''
    test.beforeAll(async ({ request }) => {
      test.setTimeout(300_000)
      giveUpKid = await seedStudent(request, 'Advanced')
      await answerEverythingRight(giveUpKid)
    })
    test.afterAll(async ({ request }) => {
      if (giveUpKid) await request.delete(`/api/players/${giveUpKid}`).catch(() => {})
    })

    test('give up (A48): a tap shows the total calmly, the next is easier, and it never comes back', async ({
      page,
      request,
    }) => {
      await page.setViewportSize({ width: 390, height: 844 })
      const { sessionId } = await throughToFlash(page, request, giveUpKid, { touch: true })
      const session = page.locator(
        '[data-component="active-session"][data-presentation="flash_anzan"]'
      )
      const giveUp = session.locator('[data-action="give-up"]')
      const answer = session.locator(
        '[data-element="problem-container"] [data-element="flash-answer"]'
      )
      // A kid with no Flash history: the preset's hand change, still finding a
      // foothold, where a miss steps easier (as the first test's)
      await expect(session).toHaveAttribute('data-dials', '3/1000/3', { timeout: 15000 })
      // Not during the flash; with Watch again once it is done, at the shrug
      await expect(session).toHaveAttribute('data-flash', /lead|term|gap/, { timeout: 15000 })
      await expect(giveUp).toHaveCount(0)
      await expect(session).toHaveAttribute('data-flash', 'done', { timeout: 20000 })
      await expect(giveUp).toBeVisible()
      await expect(session.locator('[data-action="flash-again"]')).toBeVisible()
      await expect(giveUp).toHaveAttribute('data-pose', 'shrug')
      await expect(giveUp).toHaveAttribute('aria-label', 'I give up')
      const box = await expectGiveUpFits(page)
      // Left alone, it shrugs bigger once on the stall cue: still clear of all of it
      await expect(giveUp).toHaveAttribute('data-pose', 'bigger', { timeout: 60_000 })
      await expectGiveUpFits(page)
      await expect(giveUp).toHaveAttribute('data-pose', 'shrug', { timeout: 5000 })
      const value = await session
        .locator('[data-element="problem-container"]')
        .getAttribute('data-correct-answer')

      // The tap: hands up at once, the total in the box with no verdict's colour
      await giveUp.tap()
      await expect(giveUp).toHaveAttribute('data-pose', 'up')
      expectSameBox(await expectGiveUpFits(page), box)
      await expect(answer).toHaveText(String(value))
      await expect(answer).toHaveAttribute('data-verdict', 'none')
      await expect(session).toHaveAttribute('data-gave-up', 'true')
      await expect(session.locator('[data-element="practice-feedback"]')).toHaveCount(0)
      await expect(session.locator('[data-verdict="incorrect"]')).toHaveCount(0)
      // Then it looks at the total
      await expect(giveUp).toHaveAttribute('data-pose', 'look', { timeout: 2000 })
      expectSameBox(await expectGiveUpFits(page), box)

      // The next item is the server's, one number fewer (a miss), at the shrug
      await expect(session).toHaveAttribute('data-dials', '2/1000/3', { timeout: 15000 })
      await expect(session).not.toHaveAttribute('data-gave-up', 'true')
      await expect(session).toHaveAttribute('data-flash', 'done', { timeout: 20000 })
      await expect(giveUp).toHaveAttribute('data-pose', 'shrug')
      const second =
        (await session
          .locator('[data-element="problem-container"]')
          .getAttribute('data-correct-answer')) ?? ''
      for (const digit of second) await padKey(page, digit).tap()
      await expect(answer).toHaveText(second)
      await padKey(page, 'submit').tap()

      // No retry round brings the given-up problem back: the session ends
      await expect(page.locator('[data-component="practice-summary-page"]')).toBeVisible({
        timeout: 30_000,
      })
      const tries = (await getPlan(request, giveUpKid, sessionId)).results.filter(
        (r) => r.partNumber === 2
      )
      expect(
        tries.map((t) => [t.kind, t.isCorrect, t.outcome ?? 'answered', t.payload?.gaveUp])
      ).toEqual([
        ['first', false, 'skipped', true],
        ['first', true, 'answered', undefined],
      ])
    })

    test('give up (A48): ✓ with nothing typed plays it again, then gives up; it fits at 360x740, 1180x820 and 820x1180', async ({
      page,
      request,
    }) => {
      await page.setViewportSize({ width: 360, height: 740 })
      const { sessionId } = await throughToFlash(page, request, giveUpKid, { touch: true })
      const session = page.locator(
        '[data-component="active-session"][data-presentation="flash_anzan"]'
      )
      const giveUp = session.locator('[data-action="give-up"]')
      // The pad's own ✓
      const check = { click: () => padKey(page, 'submit').tap() }
      await expect(session).toHaveAttribute('data-flash', 'done', { timeout: 30000 })
      await expect(giveUp).toBeVisible()
      const box = await expectGiveUpFits(page)

      // The first empty ✓: Watch again
      await check.click()
      await expect(session).toHaveAttribute('data-again', '1')
      await expect(session).not.toHaveAttribute('data-flash', 'done')
      await expect(session).toHaveAttribute('data-flash', 'done', { timeout: 20000 })
      // The second: a give-up, as the button's
      await check.click()
      await expect(session).toHaveAttribute('data-gave-up', 'true')
      await expect(giveUp).toHaveAttribute('data-pose', /up|look/)
      await expect(
        session.locator('[data-element="problem-container"] [data-element="flash-answer"]')
      ).toHaveAttribute('data-verdict', 'none')
      await expect(giveUp).toHaveAttribute('data-pose', 'look', { timeout: 2000 })
      expectSameBox(await expectGiveUpFits(page), box)

      // The next item at a tablet's width
      await page.setViewportSize({ width: 1180, height: 820 })
      await expect(session).not.toHaveAttribute('data-gave-up', 'true', { timeout: 15000 })
      await expect(session).toHaveAttribute('data-flash', 'done', { timeout: 20000 })
      await expect(giveUp).toBeVisible()
      await expectGiveUpFits(page)
      // And held upright
      await page.setViewportSize({ width: 820, height: 1180 })
      await expect(giveUp).toBeVisible()
      await expect(async () => expectGiveUpFits(page)).toPass({ timeout: 5000 })

      const tries = (await getPlan(request, giveUpKid, sessionId)).results.filter(
        (r) => r.partNumber === 2
      )
      expect(
        tries.map((t) => [t.isCorrect, t.outcome, t.payload?.gaveUp, t.payload?.again])
      ).toEqual([[false, 'skipped', true, 1]])
      const abandoned = await request.patch(
        `/api/curriculum/${giveUpKid}/sessions/plans/${sessionId}`,
        { data: { action: 'abandon' } }
      )
      expect(abandoned.ok(), await abandoned.text()).toBeTruthy()
    })
  })
})
