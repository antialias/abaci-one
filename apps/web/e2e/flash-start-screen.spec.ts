/**
 * Flash's level on the start screen (A47): a seeded Advanced kid with every
 * answer right (Flash opens on linear-ready skills). Its panel shows TIME,
 * FIND THE LEVEL with its switch, the tinted box, LEVEL and three stepper
 * rows (NUMBERS, SECONDS EACH, SUMS LIKE), in that order; on a first Flash
 * the switch is on with the first-Flash words. For a kid whose level was
 * found yesterday the switch is off with the "Found on" line, its day in the
 * browser's own time zone (review F5); a stepper tap turns it on with the
 * hand words, the save keeps it, and a reload shows the same. No grey
 * why-line while no stepper is stopped by a step not offered (review F6).
 * Every seeded kid is renamed Robin, a made-up name, so the words read as a
 * family's will.
 *
 * Turns `practice_kinds.flash_anzan` on for the run and puts it back after.
 *
 * With `FLASH_START_SHOTS=<dir>` a second test photographs, at 390x844 (as a
 * phone, touch) and 1180x820: on by the app (a first Flash), on after a
 * stepper tap, off by the switch, off with the level found, and one in the
 * dark theme.
 *
 *   PORT=3041 npx playwright test --reporter=line e2e/flash-start-screen.spec.ts
 */
import { createClient } from '@libsql/client'
import { type APIRequestContext, devices, expect, type Page, test } from '@playwright/test'

const FLAG = 'practice_kinds.flash_anzan'
const SHOTS = process.env.FLASH_START_SHOTS
const FLASH = 'arithmetic:flash_anzan'

let flagBefore: { exists: boolean; enabled: boolean } | null = null

async function setFlag(request: APIRequestContext) {
  const list = await request.get('/api/admin/feature-flags')
  expect(list.ok(), await list.text()).toBeTruthy()
  const { flags } = (await list.json()) as { flags: { key: string; enabled: boolean }[] }
  const existing = flags.find((f) => f.key === FLAG)
  flagBefore = existing
    ? { exists: true, enabled: existing.enabled }
    : { exists: false, enabled: false }
  const r = existing
    ? await request.patch(`/api/admin/feature-flags/${FLAG}`, { data: { enabled: true } })
    : await request.post('/api/admin/feature-flags', { data: { key: FLAG, enabled: true } })
  expect(r.ok(), await r.text()).toBeTruthy()
}

async function restoreFlag(request: APIRequestContext) {
  if (!flagBefore) return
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
        // The seed keeps the server busy: a dropped read is asked again
        const r = await request.get(`/api/admin/tasks?taskId=${taskId}`).catch(() => null)
        if (!r?.ok()) return 'unread'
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

/** Every answer in the student's completed sessions right: its skills solid */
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
 * A completed Flash session from yesterday whose part ended everyday at
 * these dials, the level found when it completed (the "Found on" line)
 */
async function addFoundSession(
  playerId: string,
  dials: { numbers: number; perTermMs: number; sums: number }
) {
  const at = new Date(Date.now() - 24 * 60 * 60 * 1000)
  const id = `e2e-flash-found-${playerId}-${at.getTime()}`
  const slots = Array.from({ length: 4 }, (_, index) => ({
    slotId: `${id}-s${index}`,
    index,
    purpose: 'focus',
    constraints: {},
    problem: { terms: [index + 1, 2], answer: index + 3, skillsRequired: [] },
    flash: dials,
  }))
  const part = {
    kind: 'arithmetic',
    partNumber: 1,
    type: 'flash_anzan',
    presentation: 'flash_anzan',
    format: 'vertical',
    useAbacus: false,
    estimatedMinutes: 2,
    slots,
    pacing: { perTermMs: dials.perTermMs },
    flash: {
      mode: 'everyday',
      dials,
      run: 0,
      missesInRow: 0,
      lastHarder: null,
      next: 'numbers',
      bounds: { numbersMaxAtSums: [5, 7, 7, 7], sums: [1, 3] },
      foundAt: at.toISOString(),
    },
  }
  const results = slots.map((slot) => ({
    tryId: `${slot.slotId}-t`,
    kind: 'first',
    round: 0,
    partNumber: 1,
    slotIndex: slot.index,
    slotId: slot.slotId,
    problem: slot.problem,
    studentAnswer: slot.problem.answer,
    isCorrect: true,
    responseTimeMs: 3000,
    skillsExercised: [],
    usedOnScreenAbacus: false,
    timestamp: at.toISOString(),
    hadHelp: false,
    incorrectAttempts: 0,
    payload: { kind: 'arithmetic', presentation: 'flash_anzan', flash: dials },
  }))
  const seconds = Math.floor(at.getTime() / 1000)
  const db = createClient({ url: 'file:./data/sqlite.db' })
  await db.execute({
    sql: `INSERT INTO session_plans (id, player_id, target_duration_minutes, estimated_problem_count,
      avg_time_per_problem_seconds, parts, summary, mastered_skill_ids, status, current_part_index,
      results, created_at, approved_at, started_at, completed_at)
      VALUES (?, ?, 2, 4, 10, ?, ?, '[]', 'completed', 1, ?, ?, ?, ?, ?)`,
    args: [
      id,
      playerId,
      JSON.stringify([part]),
      JSON.stringify({ totalProblemCount: 4 }),
      JSON.stringify(results),
      seconds,
      seconds,
      seconds,
      seconds,
    ],
  })
  db.close()
  return at
}

/** The seeded kid renamed Robin (made up), as a family's kid has a short name */
async function nameRobin(playerId: string): Promise<void> {
  const db = createClient({ url: 'file:./data/sqlite.db' })
  await db.execute({ sql: 'UPDATE players SET name = ? WHERE id = ?', args: ['Robin', playerId] })
  db.close()
}

async function playerName(playerId: string): Promise<string> {
  const db = createClient({ url: 'file:./data/sqlite.db' })
  const { rows } = await db.execute({
    sql: 'SELECT name FROM players WHERE id = ?',
    args: [playerId],
  })
  db.close()
  return String(rows[0].name)
}

/** The start screen open, its settings (the plan strip) expanded */
async function openStart(page: Page, playerId: string) {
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
}

/** The start screen with Flash added to the plan and its panel open */
async function openFlash(page: Page, playerId: string) {
  await openStart(page, playerId)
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

/** The panel's pieces in the order they are drawn */
const pieces = (panel: ReturnType<Page['locator']>) =>
  panel
    .locator(
      [
        '[data-element="part-time"]',
        '[data-element="finding-row"]',
        '[data-element="finding-box"]',
        '[data-element="finding-line"]',
        '[data-element="dials-panel"] > [data-element="panel-label"]',
        '[data-element="dial-row"]',
      ].join(', ')
    )
    .evaluateAll((els) =>
      els.map((el) => {
        const name = el.getAttribute('data-element')
        return name === 'dial-row' ? `dial:${el.getAttribute('data-dial')}` : name
      })
    )

const rowValue = (panel: ReturnType<Page['locator']>, dial: string) =>
  panel.locator(`[data-element="dial-row"][data-dial="${dial}"] [data-element="dial-value"]`)

/** Waits for the save a tap sends */
const saved = (page: Page) =>
  page.waitForResponse(
    (r) => r.url().includes('/session-preferences') && r.request().method() === 'PUT',
    { timeout: 15000 }
  )

const HAND =
  'The level was changed by hand. Flash will start there and move after every answer until it fits'

test.describe("Flash's level on the start screen (A47)", () => {
  test.describe.configure({ mode: 'serial' })
  test.setTimeout(120_000)
  const made: string[] = []

  test.beforeAll(async ({ request }) => {
    test.setTimeout(300_000)
    await setFlag(request)
  })
  test.afterAll(async ({ request }) => {
    await restoreFlag(request)
    for (const id of made) await request.delete(`/api/players/${id}`).catch(() => {})
  })

  test('a first Flash: TIME, FIND THE LEVEL on, the box, LEVEL and three rows, in that order', async ({
    page,
    request,
  }) => {
    test.setTimeout(300_000)
    const playerId = await seedStudent(request, 'Advanced')
    made.push(playerId)
    await answerEverythingRight(playerId)
    await nameRobin(playerId)
    const name = await playerName(playerId)

    const panel = await openFlash(page, playerId)
    expect(await pieces(panel)).toEqual([
      'part-time',
      'finding-row',
      'finding-box',
      'panel-label',
      'dial:numbers',
      'dial:perTermMs',
      'dial:sums',
    ])
    await expect(panel.locator('[data-element="finding-row"]')).toContainText(/find the level/i)
    await expect(panel.locator('[data-action="finding-switch"]')).toHaveAttribute(
      'data-state',
      'checked'
    )
    await expect(panel.locator('[data-element="finding-heading"]')).toHaveText(
      'On for the next session'
    )
    await expect(panel.locator('[data-element="finding-text"]')).toHaveText(
      `${name} hasn't done Flash yet. Flash will start easy and climb until it finds the level.`
    )
    const labels = panel.locator('[data-element="dial-row"] [data-element="panel-label"]')
    await expect(labels).toHaveText([/^numbers$/i, /^seconds each$/i, /^sums like$/i])
    await expect(rowValue(panel, 'numbers')).toHaveText('2')
    await expect(rowValue(panel, 'perTermMs')).toHaveText('2')
    await expect(rowValue(panel, 'sums')).toHaveText('3 + 5')
    // 2 numbers with 3 + 5: no stepper is stopped by a step not offered (F6)
    await expect(panel.locator('[data-element="dials-why"]')).toHaveCount(0)
    expect(name).toBe('Robin')
  })

  test('found yesterday: off with its date; a stepper tap turns it on by hand, kept after a reload', async ({
    page,
    request,
  }) => {
    test.setTimeout(300_000)
    const playerId = await seedStudent(request, 'Advanced')
    made.push(playerId)
    await answerEverythingRight(playerId)
    await nameRobin(playerId)
    const name = await playerName(playerId)
    const foundAt = await addFoundSession(playerId, { numbers: 4, perTermMs: 1000, sums: 3 })

    const panel = await openFlash(page, playerId)
    // The day as the browser's own zone has it (F5)
    const timeZone = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone)
    const day = foundAt.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone })
    const switchOf = panel.locator('[data-action="finding-switch"]')
    await expect(switchOf).toHaveAttribute('data-state', 'unchecked')
    await expect(panel.locator('[data-element="finding-line"]')).toHaveText(
      `Found on ${day}. It moves a step at a time by itself.`
    )
    await expect(rowValue(panel, 'numbers')).toHaveText('4')

    const save = saved(page)
    await panel.locator('[data-action="dial-plus"][data-dial="numbers"]').click()
    await expect(rowValue(panel, 'numbers')).toHaveText('5')
    await expect(switchOf).toHaveAttribute('data-state', 'checked')
    await expect(panel.locator('[data-element="finding-text"]')).toHaveText(`${HAND} ${name}.`)
    await save

    const again = await openFlash(page, playerId)
    await expect(rowValue(again, 'numbers')).toHaveText('5')
    await expect(again.locator('[data-action="finding-switch"]')).toHaveAttribute(
      'data-state',
      'checked'
    )
    await expect(again.locator('[data-element="finding-text"]')).toHaveText(`${HAND} ${name}.`)
  })

  test('photographs', async ({ browser, request }) => {
    test.skip(!SHOTS, 'FLASH_START_SHOTS not set')
    test.setTimeout(900_000)
    for (const width of [390, 1180]) {
      // A fresh kid for each width (a seed of the same profile replaces the last one)
      const playerId = await seedStudent(request, 'Advanced')
      made.push(playerId)
      await answerEverythingRight(playerId)
      await nameRobin(playerId)
      const open = async () => {
        const context = await browser.newContext({
          ...(width < 600 ? devices['iPhone 13'] : {}),
          viewport: { width, height: width < 600 ? 844 : 820 },
          storageState: 'e2e/.auth/admin.json',
          colorScheme: 'light',
        })
        await context.addInitScript(() => localStorage.setItem('theme', 'light'))
        const page = await context.newPage()
        const panel = await openFlash(page, playerId)
        return {
          page,
          panel,
          shot: async (file: string) => {
            await panel.locator('[data-element="dials-panel"]').scrollIntoViewIfNeeded()
            await page.screenshot({ path: `${SHOTS}/${file}-${width}.png`, fullPage: true })
          },
          close: () => context.close(),
        }
      }

      // 1. On by the app: a first Flash
      const first = await open()
      await first.shot('1-on-first')
      // 2. On after a stepper tap
      const tapped = saved(first.page)
      await first.panel.locator('[data-action="dial-plus"][data-dial="numbers"]').click()
      await tapped
      await first.shot('2-on-after-tap')
      // 3. Off by the switch
      const switched = saved(first.page)
      await first.panel.locator('[data-action="finding-switch"]').click()
      await expect(first.panel.locator('[data-element="finding-line"]')).toBeVisible()
      await switched
      await first.shot('3-off-by-switch')
      await first.close()

      // 4. Off with the level found: a kid whose level was found yesterday
      const found = await seedStudent(request, 'Advanced')
      made.push(found)
      await answerEverythingRight(found)
      await nameRobin(found)
      await addFoundSession(found, { numbers: 4, perTermMs: 1000, sums: 3 })
      const context = await browser.newContext({
        ...(width < 600 ? devices['iPhone 13'] : {}),
        viewport: { width, height: width < 600 ? 844 : 820 },
        storageState: 'e2e/.auth/admin.json',
      })
      const page = await context.newPage()
      const panel = await openFlash(page, found)
      await expect(panel.locator('[data-element="finding-line"]')).toContainText('Found on')
      await panel.locator('[data-element="dials-panel"]').scrollIntoViewIfNeeded()
      await page.screenshot({ path: `${SHOTS}/4-off-found-${width}.png`, fullPage: true })
      await context.close()

      // 5. The dark theme, on by the app (the first kid's switch is off now: a fresh one)
      const darkKid = await seedStudent(request, 'Advanced')
      made.push(darkKid)
      await answerEverythingRight(darkKid)
      await nameRobin(darkKid)
      const darkContext = await browser.newContext({
        ...(width < 600 ? devices['iPhone 13'] : {}),
        viewport: { width, height: width < 600 ? 844 : 820 },
        storageState: 'e2e/.auth/admin.json',
        colorScheme: 'dark',
      })
      await darkContext.addInitScript(() => localStorage.setItem('theme', 'dark'))
      const darkPage = await darkContext.newPage()
      const darkPanel = await openFlash(darkPage, darkKid)
      await darkPanel.locator('[data-element="dials-panel"]').scrollIntoViewIfNeeded()
      await darkPage.screenshot({ path: `${SHOTS}/5-dark-on-${width}.png`, fullPage: true })
      await darkContext.close()
    }
  })
})
