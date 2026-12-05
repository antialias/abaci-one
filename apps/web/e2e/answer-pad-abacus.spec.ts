/**
 * The answer pad's abacus face (plan of record A44), on a phone (390 × 844)
 * and an iPad held upright (820 × 1180), by touch: the pad opens on the
 * keys and there is no floating abacus button; the pad's corner button, a
 * picture, swaps the digit keys for the abacus, ⌫ and ✓ keeping their cells
 * and their size; beads moved are the answer in the problem; ⌫ clears them;
 * ✓ sends the beads' value as the try; the choice holds over a reload; the
 * corner button brings the keys back.
 *
 * With ANSWER_PAD_ABACUS_SHOTS set, a second test photographs the abacus
 * face in the Abacus kind and in Divide at five sizes, and the keys face of
 * the Abacus kind upright (it turns `practice_kinds.divide` on for that and
 * puts it back after).
 *
 *   PORT=3041 npx @playwright/test test e2e/answer-pad-abacus.spec.ts --reporter=line
 */
import { type APIRequestContext, expect, type Page, test } from '@playwright/test'

const SHOTS = process.env.ANSWER_PAD_ABACUS_SHOTS
const TERMS = [12, 34]

type Box = { x: number; y: number; width: number; height: number }
const apart = (a: Box, b: Box) =>
  a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y

async function openSession(page: Page, query: string, data: Record<string, unknown>) {
  const created = await page.request.post(`/api/debug/practice-session${query}`, { data })
  expect(created.ok(), await created.text()).toBeTruthy()
  const { playerId, redirectUrl } = await created.json()
  await page.goto(redirectUrl)
  const notice = page.locator('[data-component="abacus-notice-screen"]')
  const session = page.locator('[data-component="active-session"]')
  await expect(notice.or(session).first()).toBeVisible({ timeout: 20_000 })
  if (await notice.isVisible()) await page.locator('[data-action="continue-abacus-notice"]').click()
  await expect(page.locator('[data-component="answer-pad"]')).toHaveAttribute(
    'data-enabled',
    'true',
    { timeout: 20_000 }
  )
  return String(playerId)
}

const pad = (page: Page) => page.locator('[data-component="answer-pad"]')
const swap = (page: Page) => pad(page).locator('[data-action="swap-answer-pad-face"]')
const padAbacus = (page: Page) =>
  pad(page).locator('[data-element="answer-pad-abacus"] [data-component="my-abacus"]')
const typed = async (page: Page) =>
  ((await page.locator('[data-element="answer-row"]').textContent()) ?? '').replace(/\D/g, '')

for (const device of [
  { name: 'phone', width: 390, height: 844 },
  { name: 'iPad', width: 820, height: 1180 },
]) {
  test.describe(`The pad's abacus face on a ${device.name} (A44)`, () => {
    test.use({
      viewport: { width: device.width, height: device.height },
      hasTouch: true,
      isMobile: device.name === 'phone',
    })

    test('swap, beads as the answer, ⌫ clears, ✓ sends, remembered, swap back', async ({
      page,
      request,
    }) => {
      test.setTimeout(90_000)
      const playerId = await openSession(page, '?kind=arithmetic&presentation=abacus', {
        preset: 'minimal',
        breaks: false,
        overrideProblemTerms: TERMS,
      })
      try {
        // On the keys, no floating abacus button
        await expect(pad(page)).toHaveAttribute('data-face', 'keys')
        await expect(page.locator('[data-component="my-abacus"][data-mode="button"]')).toHaveCount(
          0
        )
        const sizeOf = async (key: string) =>
          (await pad(page).locator(`[data-key="${key}"]`).boundingBox())!
        const [submitKeys, backKeys] = [await sizeOf('submit'), await sizeOf('backspace')]

        // The corner button: a picture with a name, no words
        await expect(swap(page)).toHaveAttribute('aria-label', 'Use the abacus')
        await expect(swap(page).locator('svg')).toHaveCount(1)
        await swap(page).tap()
        await expect(pad(page)).toHaveAttribute('data-face', 'abacus')
        await expect(padAbacus(page)).toBeVisible({ timeout: 10_000 })
        await expect(pad(page).locator('[data-key="7"]')).toHaveCount(0)
        await expect(swap(page)).toHaveAttribute('aria-label', 'Use the number keys')

        // ⌫ and ✓ in their cells, their size unchanged; the abacus off them
        const [submitAbacus, backAbacus] = [await sizeOf('submit'), await sizeOf('backspace')]
        for (const [was, now] of [
          [submitKeys, submitAbacus],
          [backKeys, backAbacus],
        ]) {
          expect(Math.abs(now.width - was.width)).toBeLessThanOrEqual(1)
          expect(Math.abs(now.height - was.height)).toBeLessThanOrEqual(1)
          expect(Math.abs(now.x - was.x)).toBeLessThanOrEqual(1)
        }
        const abacusBox = (await pad(page)
          .locator('[data-element="answer-pad-abacus"]')
          .boundingBox())!
        expect(apart(abacusBox, submitAbacus), 'the abacus off ✓').toBe(true)
        expect(apart(abacusBox, backAbacus), 'the abacus off ⌫').toBe(true)
        expect(abacusBox.y + abacusBox.height).toBeLessThanOrEqual(device.height)

        // The beads are the answer: the ones rod's heaven bead is 5
        const heaven = padAbacus(page).locator('[data-testid="bead-place-0-heaven"]')
        await heaven.tap()
        await expect.poll(() => typed(page)).toBe('5')
        // ⌫ clears the beads, and the answer
        await pad(page).locator('[data-key="backspace"]').tap()
        await expect.poll(() => typed(page)).toBe('')
        // ✓ sends the beads' value as the try (5: no running total of 12 + 34)
        await heaven.tap()
        await expect.poll(() => typed(page)).toBe('5')
        const sent = page.waitForRequest(
          (r) => r.method() === 'PATCH' && (r.postData() ?? '').includes('"record_try"'),
          { timeout: 20_000 }
        )
        await pad(page).locator('[data-key="submit"]').tap()
        const body = JSON.parse((await sent).postData() ?? '{}')
        expect(body.result?.studentAnswer).toBe(5)

        // Remembered on the device: a reload opens on the abacus
        expect(await page.evaluate(() => localStorage.getItem('abaci.answerPadFace'))).toBe(
          'abacus'
        )
        await page.reload()
        await expect(pad(page)).toHaveAttribute('data-face', 'abacus', { timeout: 20_000 })
        await expect(padAbacus(page)).toBeVisible({ timeout: 10_000 })

        // The corner button brings the keys back
        await swap(page).tap()
        await expect(pad(page)).toHaveAttribute('data-face', 'keys')
        await expect(pad(page).locator('[data-key="7"]')).toBeVisible()
        expect(await page.evaluate(() => localStorage.getItem('abaci.answerPadFace'))).toBeNull()
      } finally {
        await request.delete(`/api/players/${playerId}`).catch(() => {})
      }
    })
  })
}

async function setFlag(request: APIRequestContext, key: string, enabled: boolean) {
  const list = await request.get('/api/admin/feature-flags')
  expect(list.ok(), await list.text()).toBeTruthy()
  const { flags } = (await list.json()) as { flags: { key: string; enabled: boolean }[] }
  const existing = flags.find((f) => f.key === key)
  const r = existing
    ? await request.patch(`/api/admin/feature-flags/${key}`, { data: { enabled } })
    : await request.post('/api/admin/feature-flags', { data: { key, enabled } })
  expect(r.ok(), await r.text()).toBeTruthy()
  return existing?.enabled ?? false
}

const SIZES = [
  { width: 390, height: 844 },
  { width: 390, height: 664 },
  { width: 667, height: 375 },
  { width: 820, height: 1180 },
  { width: 1180, height: 820 },
]

test.describe("The pad's abacus face, photographed (A44)", () => {
  test.skip(!SHOTS, 'ANSWER_PAD_ABACUS_SHOTS names the folder')
  test.use({ hasTouch: true })

  test('the Abacus kind and Divide at five sizes; the keys face upright', async ({
    page,
    request,
  }) => {
    test.setTimeout(180_000)
    const FLAG = 'practice_kinds.divide'
    const before = await setFlag(request, FLAG, true)
    const made: string[] = []
    try {
      for (const kind of [
        {
          name: 'abacus',
          query: '?kind=arithmetic&presentation=abacus',
          data: { preset: 'minimal', breaks: false, overrideProblemTerms: [234, 567, 89] },
        },
        { name: 'divide', query: '', data: { preset: 'divide', breaks: false } },
      ]) {
        await page.setViewportSize(SIZES[0])
        made.push(await openSession(page, kind.query, kind.data))
        if (kind.name === 'abacus') {
          await page.screenshot({ path: `${SHOTS}/abacus-keys-390x844.png` })
        }
        await swap(page).tap()
        await expect(padAbacus(page)).toBeVisible({ timeout: 10_000 })
        for (const size of SIZES) {
          await page.setViewportSize(size)
          await expect(padAbacus(page)).toBeVisible()
          // The pad's layout settles on the next frames after a resize
          await page.evaluate(
            () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
          )
          await page.screenshot({
            path: `${SHOTS}/${kind.name}-abacus-${size.width}x${size.height}.png`,
          })
        }
        await swap(page).tap()
      }
    } finally {
      for (const id of made) await request.delete(`/api/players/${id}`).catch(() => {})
      await setFlag(request, FLAG, before)
    }
  })
})
