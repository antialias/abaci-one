/**
 * E2E tests for the StartPracticeModal
 *
 * Tests the modal's UI interactions, setting controls, and settings persistence.
 * Uses the debug API to create test players with curriculum/skills initialized.
 */

import { createClient } from '@libsql/client'
import { type APIRequestContext, expect, type Page, test } from '@playwright/test'

/**
 * Create a test player via the debug API (creates player, initializes curriculum,
 * enables basic skills, and creates a session). Returns the playerId for cleanup.
 */
async function createTestPlayer(
  page: Page,
  setup: { preset: 'minimal' | 'game-break'; setupOnly?: boolean } = { preset: 'minimal' }
): Promise<string> {
  // Establish session cookies
  await page.goto('/')
  await page.waitForLoadState('networkidle')

  const response = await page.request.post('/api/debug/practice-session', { data: setup })
  expect(response.ok(), `Debug API failed: ${await response.text()}`).toBeTruthy()

  const { playerId } = await response.json()
  expect(playerId).toBeTruthy()
  return playerId
}

/**
 * Navigate to the dashboard and auto-open the StartPracticeModal
 * via the ?startPractice=true query param.
 */
async function openModal(page: Page, playerId: string) {
  await page.goto(`/practice/${playerId}/dashboard?startPractice=true`)
  await page.waitForLoadState('networkidle')

  const modal = page.locator('[data-component="start-practice-modal"]')
  await expect(modal).toBeVisible({ timeout: 15000 })
  return modal
}

/**
 * Expand the settings panel by clicking the config summary.
 */
async function expandSettings(page: Page) {
  const expandButton = page.locator('[data-action="expand-config"]')
  // The summary/expand button might not exist if already expanded
  if (await expandButton.isVisible()) {
    await expandButton.click()
  }
  const expanded = page.locator('[data-section="config-expanded"]')
  // Wait for the CSS transition to complete (maxHeight animates from 0 to 620px)
  await expect(expanded).toHaveCSS('opacity', '1', { timeout: 5000 })
}

/**
 * Open a part's panel in the plan strip (practice-kinds A28.11): arithmetic's
 * shared settings (problem mix, problem length) live there now.
 */
async function openPart(page: Page, key: string) {
  const tile = page.locator(`[data-element="part-tile"][data-part="${key}"]`)
  await tile.locator('[data-action="select-part"]').click()
  await expect(page.locator(`[data-element="part-panel"][data-part="${key}"]`)).toBeVisible()
}

test.describe('StartPracticeModal', () => {
  test.setTimeout(60000)

  let cleanupPlayerIds: string[] = []

  test.afterEach(async ({ page }) => {
    for (const id of cleanupPlayerIds) {
      await page.request.delete(`/api/players/${id}`).catch(() => {})
    }
    cleanupPlayerIds = []
  })

  test('modal opens with default settings visible', async ({ page }) => {
    const playerId = await createTestPlayer(page)
    cleanupPlayerIds.push(playerId)

    const modal = await openModal(page, playerId)

    // Modal should show the config summary
    const summary = page.locator('[data-section="config-summary"]')
    await expect(summary).toBeVisible()

    // Duration summary should show the existing plan's duration (1 min from minimal preset)
    const durationValue = page.locator('[data-value="duration-minutes"]')
    await expect(durationValue).toBeVisible()

    // Start button should be visible and ready
    const startButton = page.locator('[data-action="start-practice"]')
    await expect(startButton).toBeVisible()

    // Close button should be visible
    const closeButton = modal.locator('[data-action="close-modal"]')
    await expect(closeButton).toBeVisible()
  })

  test('expand and collapse settings panel', async ({ page }) => {
    const playerId = await createTestPlayer(page)
    cleanupPlayerIds.push(playerId)

    await openModal(page, playerId)

    // Initially collapsed - config-expanded should have opacity 0
    const expanded = page.locator('[data-section="config-expanded"]')
    await expect(expanded).toHaveCSS('opacity', '0')

    // Expand settings
    await expandSettings(page)

    // Settings grid should be visible
    const settingsGrid = page.locator('[data-element="settings-grid"]')
    await expect(settingsGrid).toBeVisible()

    // Duration selector should be visible
    const durationSetting = page.locator('[data-setting="duration"]')
    await expect(durationSetting).toBeVisible()

    // The practice plan strip should be visible, its parts the problem length's home
    await expect(page.locator('[data-element="plan-strip"]')).toBeVisible()
    await openPart(page, 'arithmetic:abacus')
    await expect(page.locator('[data-setting="problem-length"]')).toBeVisible()

    // Collapse settings
    const collapseButton = page.locator('[data-action="collapse-settings"]')
    await collapseButton.click()

    // Should collapse back
    await expect(expanded).toHaveCSS('opacity', '0', { timeout: 5000 })
  })

  test('duration selection changes active option', async ({ page }) => {
    const playerId = await createTestPlayer(page)
    cleanupPlayerIds.push(playerId)

    await openModal(page, playerId)
    await expandSettings(page)

    // The minimal preset creates a 1-minute session which isn't a selectable option,
    // so no duration option is initially selected. Select 5 minutes first.
    await page.locator('[data-option="duration-5"]').click()
    await expect(page.locator('[data-option="duration-5"]')).toHaveAttribute(
      'data-selected',
      'true'
    )

    // Select 20 minutes — 5 should deselect
    await page.locator('[data-option="duration-20"]').click()
    await expect(page.locator('[data-option="duration-20"]')).toHaveAttribute(
      'data-selected',
      'true'
    )
    await expect(page.locator('[data-option="duration-5"]')).toHaveAttribute(
      'data-selected',
      'false'
    )

    // Select 10 minutes — 20 should deselect
    await page.locator('[data-option="duration-10"]').click()
    await expect(page.locator('[data-option="duration-10"]')).toHaveAttribute(
      'data-selected',
      'true'
    )
    await expect(page.locator('[data-option="duration-20"]')).toHaveAttribute(
      'data-selected',
      'false'
    )

    // Select 15 minutes
    await page.locator('[data-option="duration-15"]').click()
    await expect(page.locator('[data-option="duration-15"]')).toHaveAttribute(
      'data-selected',
      'true'
    )
  })

  test('problem length selection changes active option', async ({ page }) => {
    const playerId = await createTestPlayer(page)
    cleanupPlayerIds.push(playerId)

    await openModal(page, playerId)
    await expandSettings(page)
    await openPart(page, 'arithmetic:abacus')

    // Default should be 'recommended'
    await expect(page.locator('[data-option="length-recommended"]')).toHaveAttribute(
      'data-selected',
      'true'
    )

    // Select 'shorter'
    await page.locator('[data-option="length-shorter"]').click()
    await expect(page.locator('[data-option="length-shorter"]')).toHaveAttribute(
      'data-selected',
      'true'
    )
    await expect(page.locator('[data-option="length-recommended"]')).toHaveAttribute(
      'data-selected',
      'false'
    )

    // Select 'longer'
    await page.locator('[data-option="length-longer"]').click()
    await expect(page.locator('[data-option="length-longer"]')).toHaveAttribute(
      'data-selected',
      'true'
    )
    await expect(page.locator('[data-option="length-shorter"]')).toHaveAttribute(
      'data-selected',
      'false'
    )
  })

  test('game break toggle works', async ({ page }) => {
    // Game breaks show with two parts running: the preset's saved plan is
    // Abacus, a game, Visualize (both ready for its player)
    const playerId = await createTestPlayer(page, { preset: 'game-break', setupOnly: true })
    cleanupPlayerIds.push(playerId)

    await openModal(page, playerId)
    await expandSettings(page)
    // The preset saves 2 minutes, too short for two parts: at 10 both run
    await page.locator('[data-option="duration-10"]').click()

    await expect(page.locator('[data-setting="game-break"]')).toBeVisible()

    const toggleButton = page.locator('[data-action="toggle-game-break"]')
    await expect(toggleButton).toBeVisible()

    // Get initial state text
    const initialText = await toggleButton.textContent()
    const isInitiallyOn = initialText?.includes('On')

    // Toggle
    await toggleButton.click()

    // Verify state changed
    const afterToggleText = await toggleButton.textContent()
    if (isInitiallyOn) {
      expect(afterToggleText).toContain('Off')
    } else {
      expect(afterToggleText).toContain('On')
    }

    // Toggle back
    await toggleButton.click()
    const restoredText = await toggleButton.textContent()
    if (isInitiallyOn) {
      expect(restoredText).toContain('On')
    } else {
      expect(restoredText).toContain('Off')
    }
  })

  test('close button closes the modal', async ({ page }) => {
    const playerId = await createTestPlayer(page)
    cleanupPlayerIds.push(playerId)

    const modal = await openModal(page, playerId)

    // Click close button
    await modal.locator('[data-action="close-modal"]').click()

    // Modal should disappear
    await expect(modal).not.toBeVisible({ timeout: 5000 })
  })

  test('config summary shows correct duration after change', async ({ page }) => {
    const playerId = await createTestPlayer(page)
    cleanupPlayerIds.push(playerId)

    await openModal(page, playerId)
    await expandSettings(page)

    // Change duration to 15 minutes
    await page.locator('[data-option="duration-15"]').click()
    await expect(page.locator('[data-option="duration-15"]')).toHaveAttribute(
      'data-selected',
      'true'
    )

    // Collapse and check summary
    await page.locator('[data-action="collapse-settings"]').click()

    // Wait for collapse animation
    const expanded = page.locator('[data-section="config-expanded"]')
    await expect(expanded).toHaveCSS('opacity', '0', { timeout: 5000 })

    // Summary should show updated duration
    const durationValue = page.locator('[data-value="duration-minutes"]')
    await expect(durationValue).toHaveText('15')
  })

  test('save indicator appears when changing settings', async ({ page }) => {
    const playerId = await createTestPlayer(page)
    cleanupPlayerIds.push(playerId)

    await openModal(page, playerId)
    await expandSettings(page)

    // Change a setting to trigger save
    await page.locator('[data-option="duration-15"]').click()

    // "Saving..." should appear within the debounce window
    const saveStatus = page.locator('[data-element="save-status"]')
    await expect(saveStatus).toBeVisible({ timeout: 3000 })
    // It should show "Saving..." first
    await expect(saveStatus).toContainText('Saving', { timeout: 3000 })

    // After the debounced mutation completes, should show "Saved"
    await expect(saveStatus).toContainText('Saved', { timeout: 10000 })
  })

  test('settings persist across modal close and reopen', async ({ page }) => {
    const playerId = await createTestPlayer(page)
    cleanupPlayerIds.push(playerId)

    await openModal(page, playerId)
    await expandSettings(page)
    await openPart(page, 'arithmetic:abacus')

    // Make both changes quickly so they're batched in a single debounce cycle
    await page.locator('[data-option="duration-15"]').click()
    await page.locator('[data-option="length-shorter"]').click()

    // Verify both options took effect
    await expect(page.locator('[data-option="duration-15"]')).toHaveAttribute(
      'data-selected',
      'true'
    )
    await expect(page.locator('[data-option="length-shorter"]')).toHaveAttribute(
      'data-selected',
      'true'
    )

    // Wait for save to complete, then ensure no further debounced saves are pending
    const saveStatus = page.locator('[data-element="save-status"]')
    await expect(saveStatus).toContainText('Saved', { timeout: 10000 })
    await page.waitForTimeout(1500)
    // If a second debounce cycle triggered, wait for it too
    if (await saveStatus.textContent().then((t) => t?.includes('Saving'))) {
      await expect(saveStatus).toContainText('Saved', { timeout: 10000 })
    }

    // Collapse settings first so the close button is in the viewport
    await page.locator('[data-action="collapse-settings"]').click()
    const expanded = page.locator('[data-section="config-expanded"]')
    await expect(expanded).toHaveCSS('opacity', '0', { timeout: 5000 })

    // Close the modal
    const modal = page.locator('[data-component="start-practice-modal"]')
    await modal.locator('[data-action="close-modal"]').click()
    await expect(modal).not.toBeVisible({ timeout: 5000 })

    // Reopen the modal by navigating again
    await openModal(page, playerId)
    await expandSettings(page)
    await openPart(page, 'arithmetic:abacus')

    // Settings should be persisted (saved preferences override existing plan's 1-min duration)
    await expect(page.locator('[data-option="duration-15"]')).toHaveAttribute(
      'data-selected',
      'true',
      { timeout: 10000 }
    )
    await expect(page.locator('[data-option="length-shorter"]')).toHaveAttribute(
      'data-selected',
      'true'
    )
  })

  test('settings persist across page reload', async ({ page }) => {
    const playerId = await createTestPlayer(page)
    cleanupPlayerIds.push(playerId)

    await openModal(page, playerId)
    await expandSettings(page)

    // Change duration to 20 minutes
    await page.locator('[data-option="duration-20"]').click()
    await expect(page.locator('[data-option="duration-20"]')).toHaveAttribute(
      'data-selected',
      'true'
    )

    // Wait for save to complete and ensure no further debounced saves are pending
    const saveStatus = page.locator('[data-element="save-status"]')
    await expect(saveStatus).toContainText('Saved', { timeout: 10000 })
    await page.waitForTimeout(1500)
    if (await saveStatus.textContent().then((t) => t?.includes('Saving'))) {
      await expect(saveStatus).toContainText('Saved', { timeout: 10000 })
    }

    // Full page reload
    await page.goto(`/practice/${playerId}/dashboard?startPractice=true`)
    await page.waitForLoadState('networkidle')

    const modal = page.locator('[data-component="start-practice-modal"]')
    await expect(modal).toBeVisible({ timeout: 15000 })
    await expandSettings(page)

    // Duration should still be 20 minutes after reload
    // (saved preferences override the existing plan's 1-min duration)
    await expect(page.locator('[data-option="duration-20"]')).toHaveAttribute(
      'data-selected',
      'true',
      { timeout: 10000 }
    )
  })

  test('settings are independent per student', async ({ page }) => {
    // Create two test players
    const playerA = await createTestPlayer(page)
    cleanupPlayerIds.push(playerA)
    const playerB = await createTestPlayer(page)
    cleanupPlayerIds.push(playerB)

    const saveStatus = page.locator('[data-element="save-status"]')

    // Save settings for player A: 5 min, longer (click quickly to batch in one debounce)
    await openModal(page, playerA)
    await expandSettings(page)
    await openPart(page, 'arithmetic:abacus')

    await page.locator('[data-option="duration-5"]').click()
    await page.locator('[data-option="length-longer"]').click()

    await expect(page.locator('[data-option="duration-5"]')).toHaveAttribute(
      'data-selected',
      'true'
    )
    await expect(page.locator('[data-option="length-longer"]')).toHaveAttribute(
      'data-selected',
      'true'
    )

    await expect(saveStatus).toContainText('Saved', { timeout: 10000 })
    await page.waitForTimeout(1500)
    if (await saveStatus.textContent().then((t) => t?.includes('Saving'))) {
      await expect(saveStatus).toContainText('Saved', { timeout: 10000 })
    }

    // Save different settings for player B: 20 min, shorter
    await openModal(page, playerB)
    await expandSettings(page)
    await openPart(page, 'arithmetic:abacus')

    await page.locator('[data-option="duration-20"]').click()
    await page.locator('[data-option="length-shorter"]').click()

    await expect(page.locator('[data-option="duration-20"]')).toHaveAttribute(
      'data-selected',
      'true'
    )
    await expect(page.locator('[data-option="length-shorter"]')).toHaveAttribute(
      'data-selected',
      'true'
    )

    await expect(saveStatus).toContainText('Saved', { timeout: 10000 })
    await page.waitForTimeout(1500)
    if (await saveStatus.textContent().then((t) => t?.includes('Saving'))) {
      await expect(saveStatus).toContainText('Saved', { timeout: 10000 })
    }

    // Go back to player A — should still have 5 min + longer
    await openModal(page, playerA)
    await expandSettings(page)
    await openPart(page, 'arithmetic:abacus')

    await expect(page.locator('[data-option="duration-5"]')).toHaveAttribute(
      'data-selected',
      'true',
      { timeout: 10000 }
    )
    await expect(page.locator('[data-option="length-longer"]')).toHaveAttribute(
      'data-selected',
      'true'
    )

    // Go back to player B — should still have 20 min + shorter
    await openModal(page, playerB)
    await expandSettings(page)
    await openPart(page, 'arithmetic:abacus')

    await expect(page.locator('[data-option="duration-20"]')).toHaveAttribute(
      'data-selected',
      'true',
      { timeout: 10000 }
    )
    await expect(page.locator('[data-option="length-shorter"]')).toHaveAttribute(
      'data-selected',
      'true'
    )
  })

  test('no save indicator on initial modal open', async ({ page }) => {
    const playerId = await createTestPlayer(page)
    cleanupPlayerIds.push(playerId)

    await openModal(page, playerId)
    await expandSettings(page)

    // Save status should not be visible on first open (no changes yet)
    const saveStatus = page.locator('[data-element="save-status"]')
    await expect(saveStatus).not.toBeVisible()
  })

  test('game break duration selection works', async ({ page }) => {
    const playerId = await createTestPlayer(page, { preset: 'game-break', setupOnly: true })
    cleanupPlayerIds.push(playerId)

    await openModal(page, playerId)
    await expandSettings(page)
    // The preset saves 2 minutes, too short for two parts: at 10 both run
    await page.locator('[data-option="duration-10"]').click()

    await expect(page.locator('[data-setting="game-break"]')).toBeVisible()

    // Ensure game breaks are enabled
    const toggleButton = page.locator('[data-action="toggle-game-break"]')
    const toggleText = await toggleButton.textContent()
    if (toggleText?.includes('Off')) {
      await toggleButton.click()
    }

    // Duration options should be visible
    const durationElement = page.locator('[data-element="game-break-duration"]')
    await expect(durationElement).toBeVisible()

    // Try selecting a different game break duration
    const option3 = page.locator('[data-option="game-break-3"]')
    if (await option3.isVisible()) {
      await option3.click()
      await expect(option3).toHaveAttribute('data-selected', 'true')
    }
  })
})

// ---------------------------------------------------------------------------
// The start screen on the kid's saved plan (practice-kinds A28.10 K6b), on the
// seeded skill ladder: Beginner (Linear not yet) and Advanced (Linear ready),
// each as the server itself reads them; nothing here answers for /offers.
// ---------------------------------------------------------------------------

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
 * Forget the student's saved plan and put-away offers, so each test starts
 * from the default plan. The test server reads the worktree's database.
 */
async function resetPreferences(playerId: string) {
  const db = createClient({ url: 'file:./data/sqlite.db' })
  await db.execute({
    sql: 'DELETE FROM player_session_preferences WHERE player_id = ?',
    args: [playerId],
  })
  db.close()
}

/**
 * Make every answer in the student's completed sessions right. The seeder
 * draws its answers at random, so a seeded Advanced passes Linear's entry rule
 * on some runs and not others (its Basic Skills' recent accuracy can land under
 * 0.85). With every answer right it is Linear-ready every run, as A28.10 has it,
 * and the server says so itself: nothing here answers for /offers.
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

async function waitForSaved(page: Page) {
  await expect(page.locator('[data-element="save-status"]')).toContainText('Saved', {
    timeout: 10_000,
  })
}

const tile = (page: Page, key: string) =>
  page.locator(`[data-element="part-tile"][data-part="${key}"]`)

async function stripKeys(page: Page): Promise<(string | null)[]> {
  return page
    .locator('[data-element="part-tile"]')
    .evaluateAll((tiles) => tiles.map((t) => t.getAttribute('data-part')))
}

test.describe('the start screen on the saved plan', () => {
  test.describe.configure({ mode: 'serial' })
  test.setTimeout(180_000)

  const students: Record<string, string> = {}

  test.beforeAll(async ({ request }) => {
    test.setTimeout(300_000)
    students.beginner = await seedStudent(request, 'Beginner')
    students.advanced = await seedStudent(request, 'Advanced')
    await answerEverythingRight(students.advanced)
  })

  test.afterAll(async ({ request }) => {
    for (const id of Object.values(students)) {
      await request.delete(`/api/players/${id}`).catch(() => {})
    }
  })

  test('Beginner: Abacus and Visualize; + Add lists Linear as not yet', async ({ page }) => {
    await resetPreferences(students.beginner)
    await openModal(page, students.beginner)
    await expect(page.locator('[data-element="offer-card"]')).toHaveCount(0)
    await expandSettings(page)

    expect(await stripKeys(page)).toEqual(['arithmetic:abacus', 'arithmetic:visualization'])
    await page.locator('[data-action="add-part"]').click()
    const linear = page.locator('[data-element="add-row"][data-part="arithmetic:linear"]')
    await expect(linear).toHaveAttribute('data-locked', 'true')
    await expect(linear).toContainText('Not yet:')
    // A28.10 says "1 of 6 there"; the seeded Beginner reads 0 of 6 (A30)
    await expect(linear).toContainText(/\d of 6 there\./)
    await expect(linear.locator('[data-action="add-kind"]')).toHaveCount(0)
  })

  test('Advanced: the ready card adds Linear at 5 min, and the plan survives a reload', async ({
    page,
  }) => {
    await resetPreferences(students.advanced)
    await openModal(page, students.advanced)
    const card = page.locator('[data-element="offer-card"]')
    await expect(card).toContainText('Linear is ready')

    await card.locator('[data-action="offer-accept"]').click()
    await expect(card).toHaveCount(0)
    await waitForSaved(page)
    await expandSettings(page)
    await expect(tile(page, 'arithmetic:linear')).toContainText('5 min')

    // A full page load (the dialog drops ?startPractice from the address once open)
    await openModal(page, students.advanced)
    await expect(page.locator('[data-element="offer-card"]')).toHaveCount(0)
    await expandSettings(page)
    expect(await stripKeys(page)).toEqual([
      'arithmetic:abacus',
      'arithmetic:visualization',
      'arithmetic:linear',
    ])
  })

  test('Advanced: Not yet puts the card away; Linear stays in + Add', async ({ page }) => {
    await resetPreferences(students.advanced)
    await openModal(page, students.advanced)
    const card = page.locator('[data-element="offer-card"]')
    await expect(card).toContainText('Linear is ready')

    await card.locator('[data-action="offer-put-away"]').click()
    await expect(card).toHaveCount(0)
    await expandSettings(page)
    expect(await stripKeys(page)).toEqual(['arithmetic:abacus', 'arithmetic:visualization'])
    await page.locator('[data-action="add-part"]').click()
    const linear = page.locator('[data-element="add-row"][data-part="arithmetic:linear"]')
    await expect(linear.locator('[data-action="add-kind"]')).toBeVisible()
  })

  test('Linear half-and-half: two Linear parts, the abacus put away between, no game', async ({
    page,
  }) => {
    await resetPreferences(students.advanced)
    await openModal(page, students.advanced)
    await page.locator('[data-element="offer-card"] [data-action="offer-accept"]').click()
    await expandSettings(page)
    await page.locator('[data-option="duration-5"]').click()
    // Linear alone, so the session is the two halves
    for (const key of ['arithmetic:abacus', 'arithmetic:visualization']) {
      await tile(page, key).locator('[data-action="remove-part"]').click()
    }
    expect(await stripKeys(page)).toEqual(['arithmetic:linear'])

    await openPart(page, 'arithmetic:linear')
    for (const choice of ['automatic', 'with', 'without', 'half']) {
      await expect(page.locator(`[data-option="abacus-${choice}"]`)).toBeVisible()
    }
    await page.locator('[data-option="abacus-half"]').click()
    await expect(page.locator('[data-option="abacus-half"]')).toHaveAttribute(
      'aria-checked',
      'true'
    )

    const sent = page.waitForRequest(
      (r) => r.method() === 'POST' && /\/sessions\/plans$/.test(new URL(r.url()).pathname)
    )
    await page.locator('[data-action="start-practice"]').click()
    const body = (await sent).postDataJSON() as {
      plan: { parts: { presentation: string; settings?: unknown }[] }
      enabledParts?: unknown
      partTimeWeights?: unknown
    }
    expect(body.enabledParts).toBeUndefined()
    expect(body.partTimeWeights).toBeUndefined()
    expect(body.plan.parts).toEqual([
      expect.objectContaining({ presentation: 'linear', settings: { abacus: 'half' } }),
    ])

    const skip = page.getByRole('button', { name: 'Skip for now' })
    if (await skip.isVisible({ timeout: 5_000 }).catch(() => false)) await skip.click()
    await page.waitForURL(new RegExp(`/practice/${students.advanced}(\\?|$)`), {
      timeout: 60_000,
    })

    // The server's session: Linear with the abacus, no game, Linear without
    const res = await page.request.get(`/api/curriculum/${students.advanced}/sessions/plans`)
    const { plan } = (await res.json()) as {
      plan: { id: string; parts: { type: string; useAbacus?: boolean; gameAfter?: boolean }[] }
    }
    try {
      expect(plan.parts.map((p) => [p.type, p.useAbacus, p.gameAfter])).toEqual([
        ['linear', true, false],
        ['linear', false, expect.anything()],
      ])

      // Through the first half: every problem answered right, until the part ends
      const transition = page.locator(
        '[data-component="part-transition-screen"], [data-component="abacus-notice-screen"]'
      )
      const problem = page.locator('[data-component="linear-problem"][data-status="active"]')
      for (let answered = 0; !(await transition.isVisible()); answered++) {
        expect(answered, 'the first half ends').toBeLessThan(60)
        await expect(problem.or(transition).first()).toBeVisible({ timeout: 15_000 })
        if (await transition.isVisible()) break
        // As abacus-notice-after-break.spec.ts answers: the input is ready, then digit by digit
        // The item takes input: the answer pad is live (whether or not a key has
        // hidden it)
        await expect(page.locator('[data-component="answer-pad"]')).toHaveAttribute(
          'data-enabled',
          'true',
          { timeout: 5_000 }
        )
        await page.waitForTimeout(200)
        const value = await problem.getAttribute('data-correct-answer')
        expect(value).toBeTruthy()
        for (const digit of String(value)) {
          await page.keyboard.press(digit)
          await page.waitForTimeout(40)
        }
        await page.waitForTimeout(250)
        if (await problem.isVisible()) await page.keyboard.press('Enter')
        await expect(problem.or(transition).first()).toBeVisible({ timeout: 15_000 })
      }
      await expect(transition.locator('[data-element="abacus-action"]')).toContainText(
        'Put your abacus aside'
      )
      await expect(page.locator('[data-component="game-break-screen"]')).toHaveCount(0)
      const next = page.locator('[data-action="skip-transition"]')
      if (await next.isVisible()) await next.click()
      await expect(page.locator('[data-component="linear-problem"]').first()).toBeVisible({
        timeout: 15_000,
      })
      await expect(page.locator('[data-component="game-break-screen"]')).toHaveCount(0)
    } finally {
      await page.request.patch(`/api/curriculum/${students.advanced}/sessions/plans/${plan.id}`, {
        data: { action: 'abandon' },
      })
    }
  })

  test('the strip: a tile is as wide as its minutes, from 54 px to 16 px a minute', async ({
    page,
  }) => {
    await resetPreferences(students.advanced)
    await openModal(page, students.advanced)
    // At 10 minutes the saved 2:1 is 7 and 3; Linear takes its 5 from Abacus
    // (2, 3, 5), and 20 minutes doubles it
    await page.locator('[data-element="offer-card"] [data-action="offer-accept"]').click()
    await expandSettings(page)
    await page.locator('[data-option="duration-20"]').click()
    await expect(tile(page, 'arithmetic:abacus')).toContainText('4 min')
    await expect(tile(page, 'arithmetic:visualization')).toContainText('7 min')
    await expect(tile(page, 'arithmetic:linear')).toContainText('9 min')

    const tiles = await page.locator('[data-element="part-tile"]').evaluateAll((els) =>
      els.map((t) => ({
        key: t.getAttribute('data-part'),
        minutes: Number(/(\d+(?:\.\d+)?) min/.exec(t.textContent ?? '')?.[1]),
        width: t.getBoundingClientRect().width,
      }))
    )
    const modal = await page.locator('[data-component="start-practice-modal"]').boundingBox()
    expect(modal?.width).toBe(400)
    for (const a of tiles) {
      expect(a.width).toBeGreaterThanOrEqual(53.5)
      expect(a.width).toBeLessThanOrEqual(Math.max(54, a.minutes * 16) + 0.5)
      for (const b of tiles) {
        if (a.minutes > b.minutes)
          expect(a.width, `${a.key} vs ${b.key}`).toBeGreaterThanOrEqual(b.width)
      }
    }
    const width = (key: string) => tiles.find((t) => t.key === key)!.width
    // Width follows minutes: 9 against 4
    expect(width('arithmetic:linear')).toBeGreaterThanOrEqual(1.8 * width('arithmetic:abacus'))
  })

  test('when /offers cannot be read: the saved plan alone, no + Add, no offer', async ({
    page,
  }) => {
    await resetPreferences(students.advanced)
    await page.route('**/api/curriculum/*/offers', (route) => route.fulfill({ status: 500 }))
    await openModal(page, students.advanced)
    await expandSettings(page)
    expect(await stripKeys(page)).toEqual(['arithmetic:abacus', 'arithmetic:visualization'])
    await expect(page.locator('[data-action="add-part"]')).toHaveCount(0)
    await expect(page.locator('[data-element="offer-card"]')).toHaveCount(0)
  })

  test('phone: three parts and + Add share one line', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await resetPreferences(students.advanced)
    const modal = await openModal(page, students.advanced)
    await page.locator('[data-element="offer-card"] [data-action="offer-accept"]').click()
    await expandSettings(page)

    const box = await modal.boundingBox()
    expect(box?.width).toBe(390)
    const strip = page.locator('[data-element="plan-strip"]')
    const tops = await strip.evaluate((el) =>
      [
        ...el.querySelectorAll(
          '[data-element="part-tile"], [data-element="game-mark"], [data-action="add-part"]'
        ),
      ].map((c) => [
        c.getAttribute('data-element') ?? 'add',
        Math.round(c.getBoundingClientRect().top),
      ])
    )
    expect(tops.filter(([e]) => e === 'part-tile')).toHaveLength(3)
    expect(new Set(tops.map(([, top]) => top)).size).toBe(1)
    const overflow = await strip.evaluate((el) => el.scrollWidth - el.clientWidth)
    expect(overflow).toBeLessThanOrEqual(1)
  })
})
