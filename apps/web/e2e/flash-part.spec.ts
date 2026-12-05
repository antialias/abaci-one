/**
 * Flash (practice-kinds K8) in a real session, for a seeded Advanced kid
 * (Flash opens on linear-ready skills): Abacus, the game break, then Flash
 * at level 3 with one wrong total on purpose. The numbers flash one at a
 * time; the server judges every try and stores the part's level on each;
 * the wrong total comes back in a retry round, which flashes it again; the
 * summary names the part and draws its cells. And a Flash part reached
 * through a part transition starts its first flash only once the kid can
 * see it.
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

interface Slot {
  problem: { terms: number[]; answer: number }
}
interface Part {
  kind?: string
  presentation?: string
  level?: number
  pacing?: { perTermMs: number }
  slots?: Slot[]
}
interface Result {
  partNumber: number
  isCorrect: boolean
  studentAnswer: number
  problem: { terms: number[]; answer: number }
  kind?: 'first' | 'retry' | 'do_over'
  payload?: {
    kind?: string
    presentation?: string
    level?: number
    pacing?: { perTermMs: number }
    termsRevealedAtMs?: number[]
    replays?: number
    again?: number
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
        const r = await request.get(`/api/admin/tasks?taskId=${taskId}`)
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

  test('abacus → break → Flash at level 3 with one wrong total → summary', async ({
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
    expect(flash).toMatchObject({ level: 3, pacing: { perTermMs: 1000 } })
    expect(flash.slots).toHaveLength(2)
    for (const s of flash.slots ?? []) expect(s.problem.terms).toHaveLength(3)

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

    // Item 1 wrong, item 2 right, then item 1 again in the retry round
    const first = await answerFlash(page, false)
    const second = await answerFlash(page, true)
    await expect(page.locator('[data-element="retry-indicator"]')).toBeVisible({
      timeout: 15000,
    })
    const again = await answerFlash(page, true, true)
    expect(again.value).toBe(first.value)

    // Each flash showed its problem's three numbers, one at a time
    // Slots by position, never by answer: two slots can share one (#52)
    const slots = flash.slots ?? []
    const slotTerms = slots.map((s) => s.problem.terms.map(formatTerm))
    expect([first.value, second.value]).toEqual(slots.map((s) => s.problem.answer))
    expect(first.terms).toEqual(slotTerms[0])
    expect(second.terms).toEqual(slotTerms[1])
    // The retry flashes the first again
    expect(again.terms).toEqual(slotTerms[0])
    // One number at a time, a blank between: never two terms on screen
    const seen = await seenSoFar(page)
    expect(seen.filter((s) => s.flash === 'term' && s.term === null)).toHaveLength(0)
    expect(seen.some((s) => s.flash === 'gap')).toBe(true)
    // Nothing flashed while a screen covered the item
    expect(seen.filter((s) => s.covered && s.term !== null)).toHaveLength(0)

    await expect(page.locator('[data-component="practice-summary-page"]')).toBeVisible({
      timeout: 30_000,
    })

    const server = await getPlan(request, playerId, sessionId)
    expect(server.status).toBe('completed')
    expect((server.breaks ?? []).map((b) => b.afterPartIndex)).toEqual([0])

    // Every flash try: the server's verdict, the part's level and pacing on its payload
    const tries = server.results.filter((r) => r.partNumber === 2)
    expect(tries).toHaveLength(3)
    for (const t of tries) {
      expect(t.payload).toMatchObject({
        kind: 'arithmetic',
        presentation: 'flash_anzan',
        level: 3,
        pacing: { perTermMs: 1000 },
        replays: 0,
      })
      expect(t.payload?.termsRevealedAtMs).toHaveLength(3)
      expect(t.isCorrect).toBe(t.studentAnswer === t.problem.answer)
    }
    expect(tries.map((t) => [t.kind, t.isCorrect])).toEqual([
      ['first', false],
      ['first', true],
      ['retry', true],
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
      tries: 3,
      firstTryCorrect: 1,
      fixedInRetries: 1,
      unresolved: 0,
    })
    const summary = page.locator('[data-component="practice-summary-page"]')
    await expect(summary).toContainText('Flash')
    await expect(summary.locator('[data-section="all-correct"]')).toHaveCount(0)
    await summary.getByText(/All Session Problems/).click()
    const section = summary.locator('[data-section="part-2"]')
    await expect(section.locator('h3')).toContainText('Flash')
    await expect(section.locator('h3')).toContainText('(2 problems)')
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
    expect(plan.parts[1]).toMatchObject({ presentation: 'flash_anzan', level: 3 })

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
    expect(tries.map((t) => [t.payload?.level, t.payload?.replays])).toEqual([
      [3, 0],
      [3, 0],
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
    const floating = page.locator('[data-component="my-abacus"]')
    for (let i = 0; i < (await floating.count()); i++) {
      const f = await floating.nth(i).boundingBox()
      if (!f) continue
      const apart =
        a!.x + a!.width <= f.x ||
        f.x + f.width <= a!.x ||
        a!.y + a!.height <= f.y ||
        f.y + f.height <= a!.y
      expect(apart, `↻ ${JSON.stringify(a)} under ${JSON.stringify(f)}`).toBe(true)
    }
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
    const second = String(slots[1].problem.answer)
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
})
