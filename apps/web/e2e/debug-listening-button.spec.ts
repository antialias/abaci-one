/**
 * The debug practice page's Listening button, with `practice_kinds.listening`
 * OFF: it starts a session whose last part is Listening, straight away. The
 * start screen cannot offer Listening while its flag is off, so this button
 * is how a grown-up hears it on a real device before the flag is turned on.
 * (Running a session never reads the flag; only building one from a practice
 * plan does. `listening-part.spec.ts` plays the part itself.)
 *
 *   BASE_URL=http://localhost:3032 npx playwright test debug-listening-button --workers=1
 */
import { expect, test } from '@playwright/test'

const FLAG = 'practice_kinds.listening'

test.describe('Debug page: the Listening button', () => {
  test.setTimeout(120_000)
  let playerId = ''
  let wasOn = false

  test.beforeAll(async ({ request }) => {
    const list = await request.get('/api/admin/feature-flags')
    expect(list.ok()).toBeTruthy()
    const { flags } = (await list.json()) as { flags: { key: string; enabled: boolean }[] }
    wasOn = flags.find((f) => f.key === FLAG)?.enabled === true
    if (wasOn) {
      const off = await request.patch(`/api/admin/feature-flags/${FLAG}`, {
        data: { enabled: false },
      })
      expect(off.ok(), await off.text()).toBeTruthy()
    }
  })

  test.afterAll(async ({ request }) => {
    if (wasOn) await request.patch(`/api/admin/feature-flags/${FLAG}`, { data: { enabled: true } })
    if (playerId) await request.delete(`/api/players/${playerId}`).catch(() => {})
  })

  test('starts a session with a Listening part while the flag is off', async ({
    page,
    request,
  }) => {
    await page.goto('/debug/practice')
    const created = page.waitForResponse(
      (r) => r.url().includes('/api/debug/practice-session') && r.request().method() === 'POST'
    )
    await page.locator('[data-action="preset-listening"]').click()
    const response = await created
    expect(response.ok(), await response.text()).toBeTruthy()
    // Sent as a real start, whatever the page's "use the start screen" box says
    expect(response.request().postDataJSON()).toMatchObject({
      preset: 'listening',
      setupOnly: false,
    })
    const body = (await response.json()) as { playerId: string; sessionId: string }
    playerId = body.playerId

    await page.waitForURL(new RegExp(`/practice/${playerId}`))

    const plan = await request.get(`/api/curriculum/${playerId}/sessions/plans/${body.sessionId}`)
    expect(plan.ok()).toBeTruthy()
    const { parts } = (await plan.json()).plan as {
      parts: { presentation?: string; level?: number; slots?: unknown[] }[]
    }
    expect(parts.map((p) => p.presentation)).toEqual(['abacus', 'listening'])
    expect(parts[1]).toMatchObject({ level: 3 })
    expect(parts[1].slots).toHaveLength(2)
  })
})
