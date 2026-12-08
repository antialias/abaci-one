/**
 * The kid's report page (practice-kinds A58), end to end: a made-up kid with
 * a long history, the report's first glance at the top of Overview, "Make it
 * the focus" (and its Undo state), the start screen's line, and Take it off.
 *
 * The kid is the seeder's "Chart: 25 Sessions" profile. Its sessions are
 * Linear sums of one move each, so no move can stand out; as the start-modal
 * spec does with its answers, the seeded rows are then made Abacus sums where
 * every other sum needs one move and half of those come out wrong. Made-up
 * data only.
 */

import { createClient } from '@libsql/client'
import { type APIRequestContext, expect, test } from '@playwright/test'

const MOVE = 'tenComplements.6=10-4'
const MOVE_NAME = "Adding 6 when there's no room"

/** Seed one profile and wait for the seeding task to finish */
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
  expect(playerId).toBeTruthy()
  return playerId
}

/** Make the seeded sessions Abacus sums in which one move came out wrong far more often */
async function makeOneMoveStandOut(playerId: string) {
  const db = createClient({ url: 'file:./data/sqlite.db' })
  const sessions = await db.execute({
    sql: "SELECT id, parts, results FROM session_plans WHERE player_id = ? AND status = 'completed'",
    args: [playerId],
  })
  expect(sessions.rows.length).toBeGreaterThanOrEqual(20)
  for (const row of sessions.rows) {
    const parts = (JSON.parse(String(row.parts)) as Record<string, unknown>[]).map((p) => ({
      ...p,
      type: 'abacus',
      format: 'vertical',
      useAbacus: true,
    }))
    const results = (JSON.parse(String(row.results)) as Record<string, unknown>[]).map((r, i) => ({
      ...r,
      skillsExercised: i % 2 === 0 ? [MOVE] : ['basic.directAddition'],
      isCorrect: i % 2 === 1 || i % 4 === 0,
      hadHelp: false,
    }))
    await db.execute({
      sql: 'UPDATE session_plans SET parts = ?, results = ? WHERE id = ?',
      args: [JSON.stringify(parts), JSON.stringify(results), row.id],
    })
  }
  // No request left from an earlier run
  await db.execute({
    sql: 'DELETE FROM player_session_preferences WHERE player_id = ?',
    args: [playerId],
  })
  db.close()
}

test.describe("the kid's report page", () => {
  test.setTimeout(240_000)
  let playerId = ''

  test.afterEach(async ({ request }) => {
    if (playerId) await request.delete(`/api/players/${playerId}`).catch(() => {})
  })

  test('first glance on Overview → Make it the focus → the start screen line → Take it off', async ({
    page,
    request,
  }) => {
    playerId = await seedStudent(request, '📈 Chart: 25 Sessions')
    await makeOneMoveStandOut(playerId)

    await page.goto(`/practice/${playerId}/dashboard`)
    const report = page.locator('[data-component="kid-report"]')
    await expect(report).toBeVisible({ timeout: 30_000 })

    // At the top of Overview: right under the tabs, nothing of Overview before it
    const before = await report.evaluate((r) =>
      r.previousElementSibling?.getAttribute('data-component')
    )
    expect(before).toBe('tab-navigation')

    await expect(report.locator('[data-element="headline"]')).toHaveText(/is stuck on one move\.$/)
    await expect(report.locator('[data-element="next-session"]')).toContainText(
      `Practise it: ${MOVE_NAME}`
    )
    await expect(report.locator('[data-mark-of]')).toHaveCount(5)

    // Make it the focus → the next session will lean on it, with Undo
    // Wait for the server's answer, not the clock: a busy dev server can be slow
    const put = page.waitForResponse(
      (r) =>
        new URL(r.url()).pathname.endsWith('/next-session-focus') && r.request().method() === 'PUT',
      { timeout: 60_000 }
    )
    // The card stays busy until the report has been read again after the PUT
    const reread = page.waitForResponse(
      (r) => new URL(r.url()).pathname.endsWith('/report') && r.request().method() === 'GET',
      { timeout: 60_000 }
    )
    await report.locator('[data-action="make-it-the-focus"]').click()
    expect((await put).ok()).toBe(true)
    expect((await reread).ok()).toBe(true)
    await expect(report.locator('[data-element="focus-pending"]')).toContainText(
      'The next session will lean on this'
    )
    await expect(report.locator('[data-action="undo-focus"]')).toBeVisible()

    // The start screen shows the line
    await page.goto(`/practice/${playerId}/dashboard?startPractice=true`)
    const modal = page.locator('[data-component="start-practice-modal"]')
    await expect(modal).toBeVisible({ timeout: 30_000 })
    const line = modal.locator('[data-component="focus-request-line"]')
    await expect(line).toContainText('This session leans on')
    await expect(line).toContainText(MOVE_NAME)
    await expect(line).toContainText('Asked for on the report, today.')

    // Take it off: the line goes, and the request is gone from the server
    const del = page.waitForResponse(
      (r) =>
        new URL(r.url()).pathname.endsWith('/next-session-focus') &&
        r.request().method() === 'DELETE',
      { timeout: 60_000 }
    )
    await line.locator('[data-action="take-it-off"]').click()
    expect((await del).ok()).toBe(true)
    await expect(line).toHaveCount(0)
    const prefs = await (
      await request.get(`/api/curriculum/${playerId}/session-preferences`)
    ).json()
    expect(prefs.preferences?.nextSessionFocus).toBeUndefined()
  })
})
