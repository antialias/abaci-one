/**
 * The kid's rods on the start screen (`LevelInfo.rods`): a seeded Advanced
 * kid with every answer right (Multiply's three bead skills solid) whose
 * "my abacus" is saved at 4 rods in coloured beads. With Multiply in the
 * plan, its level panel shows SH1 (`Levels past 6 need a wider abacus.`)
 * and the line `<Name>'s abacus: 4 rods`. A grown-up taps Change, steps to
 * 13 and saves: after `/offers` is refetched the cap and its note are gone,
 * the line says 13, and the saved identity kept its colours.
 *
 * Turns `practice_kinds.multiply` on for the run and puts it back after.
 *
 * With `RODS_SHOTS=<dir>` a second test photographs, at 390x844 (as a
 * phone, touch) and 1180x820: the line not set yet (a fresh kid), saved,
 * the control open, after saving, and a failed save (the PUT answered 500
 * in the browser).
 *
 *   BASE_URL=http://localhost:3041 npx @playwright/test test e2e/rods-start-screen.spec.ts
 */
import { createClient } from '@libsql/client'
import { type APIRequestContext, devices, expect, type Page, test } from '@playwright/test'

const FLAG = 'practice_kinds.multiply'
const SHOTS = process.env.RODS_SHOTS
const SH1 = 'Levels past 6 need a wider abacus.'
const COLOURS = { colorScheme: 'heaven-earth', colorPalette: 'nature' }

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

/** The kid's "my abacus" row removed (no API deletes one): its rods are not set yet */
async function forgetIdentity(playerId: string) {
  const db = createClient({ url: 'file:./data/sqlite.db' })
  await db.execute({
    sql: 'DELETE FROM player_abacus_identity WHERE player_id = ?',
    args: [playerId],
  })
  db.close()
}

async function saveIdentity(request: APIRequestContext, playerId: string, columns: number) {
  const r = await request.put(`/api/players/${playerId}/abacus-identity`, {
    data: { identity: { ...COLOURS, columns } },
  })
  expect(r.ok(), await r.text()).toBeTruthy()
}

async function identityOf(request: APIRequestContext, playerId: string) {
  const r = await request.get(`/api/players/${playerId}/abacus-identity`)
  expect(r.ok()).toBeTruthy()
  return (await r.json()).identity as { colorScheme: string; colorPalette: string; columns: number }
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

const MULTIPLY_ROW = '[data-element="add-row"][data-part^="multiply"]'

/** The start screen with Multiply added to the plan and its panel open */
async function openMultiply(page: Page, playerId: string) {
  await openStart(page, playerId)
  const tile = page.locator('[data-element="part-tile"][data-part^="multiply"]')
  if ((await tile.count()) === 0) {
    await page.locator('[data-action="add-part"]').click()
    await page.locator(`${MULTIPLY_ROW} [data-action="add-kind"]`).click()
  }
  await tile.locator('[data-action="select-part"]').click()
  const panel = page.locator('[data-element="part-panel"][data-part^="multiply"]')
  await expect(panel).toBeVisible()
  return panel
}

/** The order of the plan's tiles, as drawn */
const tileOrder = (page: Page) =>
  page
    .locator('[data-element="part-tile"]')
    .evaluateAll((tiles) => tiles.map((t) => t.getAttribute('data-part')))

test.describe('The rods on the start screen', () => {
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

  test('a grown-up sets 13 rods: the cap is gone and the colours kept', async ({
    page,
    request,
  }) => {
    test.setTimeout(300_000)
    const playerId = await seedStudent(request, 'Advanced')
    made.push(playerId)
    await answerEverythingRight(playerId)
    await saveIdentity(request, playerId, 4)
    const name = await playerName(playerId)

    const panel = await openMultiply(page, playerId)
    const level = panel.locator('[data-element="level-panel"]')
    await expect(level.locator('[data-element="level-cap-note"]')).toHaveText(SH1)
    const line = level.locator('[data-element="rods-line-text"]')
    await expect(line).toHaveText(`${name}'s abacus: 4 rods`)
    const order = await tileOrder(page)

    await level.locator('[data-action="rods-change"]').click()
    await expect(level.locator('[data-action="rods-save"]')).toBeDisabled()
    await level.locator('[data-element="rods-picker"]').selectOption('13')
    await level.locator('[data-action="rods-save"]').click()

    // The refetch: the line, the cap and its note follow the saved rods, in
    // the same open panel, the tiles in the same order
    await expect(line).toHaveText(`${name}'s abacus: 13 rods`)
    await expect(panel).toBeVisible()
    await expect(level.locator('[data-element="rods-editor"]')).toHaveCount(0)
    await expect(level.locator('[data-element="level-cap-note"]')).toHaveCount(0)
    await expect(level.locator('[data-element="level-note"]')).toBeVisible()
    expect(await tileOrder(page)).toEqual(order)
    expect(await identityOf(request, playerId)).toEqual({ ...COLOURS, columns: 13 })
  })

  test('a kid locked out of Multiply by 1 rod: set 13 there, then Multiply opens with a level', async ({
    page,
    request,
  }) => {
    test.setTimeout(300_000)
    const playerId = await seedStudent(request, 'Advanced')
    made.push(playerId)
    await answerEverythingRight(playerId)
    await saveIdentity(request, playerId, 1)
    const name = await playerName(playerId)

    await openStart(page, playerId)
    await page.locator('[data-action="add-part"]').click()
    const row = page.locator(MULTIPLY_ROW)
    await expect(row).toHaveAttribute('data-locked', 'true')
    await expect(row.locator('[data-element="add-row-sentence"]')).toHaveText(
      `Not yet: Multiply needs an abacus with at least 3 rods; ${name}'s has 1.`
    )
    await expect(row.locator('[data-element="rods-line-text"]')).toHaveText(
      `${name}'s abacus: 1 rod`
    )
    await row.locator('[data-action="rods-change"]').click()
    await row.locator('[data-element="rods-picker"]').selectOption('13')
    await row.locator('[data-action="rods-save"]').click()

    // The refetch opens it: no lock, no rods line, an Add
    await expect(row).not.toHaveAttribute('data-locked', 'true')
    await expect(row.locator('[data-element="rods-line"]')).toHaveCount(0)
    await row.locator('[data-action="add-kind"]').click()
    const tile = page.locator('[data-element="part-tile"][data-part^="multiply"]')
    await tile.locator('[data-action="select-part"]').click()
    const level = page.locator(
      '[data-element="part-panel"][data-part^="multiply"] [data-element="level-panel"]'
    )
    await expect(level.locator('[data-element="panel-label"]')).toHaveText(/^Level \d of 8$/i)
    await expect(level.locator('[data-element="rods-line-text"]')).toHaveText(
      `${name}'s abacus: 13 rods`
    )
    expect(await identityOf(request, playerId)).toEqual({ ...COLOURS, columns: 13 })
  })

  test('photographs', async ({ browser, request }) => {
    test.skip(!SHOTS, 'RODS_SHOTS not set')
    test.setTimeout(600_000)
    for (const width of [390, 1180]) {
      // A fresh kid for each width, with no identity: not set yet at first.
      // (A seed of the same profile replaces the last one, so one at a time.)
      const playerId = await seedStudent(request, 'Advanced')
      made.push(playerId)
      await answerEverythingRight(playerId)
      await forgetIdentity(playerId)
      const context = await browser.newContext({
        ...(width < 600 ? devices['iPhone 13'] : {}),
        viewport: { width, height: width < 600 ? 844 : 820 },
        storageState: 'e2e/.auth/admin.json',
      })
      const page = await context.newPage()
      // The whole start screen, scrolled to what the picture is of
      const shot = async (name: string, at: ReturnType<Page['locator']>) => {
        await at.scrollIntoViewIfNeeded()
        await page.screenshot({ path: `${SHOTS}/${name}-${width}.png`, fullPage: true })
      }
      const panel = await openMultiply(page, playerId)
      const level = panel.locator('[data-element="level-panel"]')
      const line = level.locator('[data-element="rods-line"]')
      await expect(line).toHaveAttribute('data-saved', 'false')
      await shot('1-not-set-yet', line)
      await level.locator('[data-action="rods-change"]').click()
      await level.locator('[data-element="rods-picker"]').selectOption('5')
      await shot('2-picker-open', line)
      // A failed save: the PUT answers 500 in this browser
      await page.route('**/api/players/*/abacus-identity', (route) =>
        route.request().method() === 'PUT'
          ? route.fulfill({ status: 500, body: '{"error":"Failed to save abacus identity"}' })
          : route.continue()
      )
      await level.locator('[data-action="rods-save"]').click()
      await expect(level.locator('[data-element="rods-error"]')).toBeVisible()
      await shot('5-failure', line)
      await page.unroute('**/api/players/*/abacus-identity')
      await level.locator('[data-action="rods-save"]').click()
      await expect(level.locator('[data-element="rods-editor"]')).toHaveCount(0)
      await expect(line).toHaveAttribute('data-saved', 'true')
      await shot('3-after-saving', line)
      // Saved, capped: 4 rods with its note
      await saveIdentity(request, playerId, 4)
      const again = await openMultiply(page, playerId)
      await expect(again.locator('[data-element="rods-line-text"]')).toContainText(': 4 rods')
      await shot('4-saved', again.locator('[data-element="rods-line"]'))
      // Locked by 1 rod, then set to 13 in the add list
      const locked = await seedStudent(request, 'Advanced')
      made.push(locked)
      await answerEverythingRight(locked)
      await saveIdentity(request, locked, 1)
      await openStart(page, locked)
      await page.locator('[data-action="add-part"]').click()
      const row = page.locator(MULTIPLY_ROW)
      await expect(row).toHaveAttribute('data-locked', 'true')
      await shot('6-locked-before', row)
      await row.locator('[data-action="rods-change"]').click()
      await row.locator('[data-element="rods-picker"]').selectOption('13')
      await row.locator('[data-action="rods-save"]').click()
      await expect(row).not.toHaveAttribute('data-locked', 'true')
      await shot('7-locked-after', row)
      await context.close()
    }
  })
})
