/**
 * Divide (multiply-divide T19) in a real session, from the debug route's
 * `divide` preset (one part, built directly, no break). Level 5: the
 * remainder box, Enter moving the focus from the quotient box to it, a
 * `remainder-too-big` slip named on the feedback, the item back in the
 * retry round under "Last time: …" with "Show me", the help opened and the
 * item answered, then the summary. Run on a phone (the answer pad, its ✓
 * as Enter) and on a tablet-wide desktop (the keyboard). Level 7: the help's
 * path through a revised guess.
 *
 * Turns `practice_kinds.divide` on for the run and puts it back after.
 * Screenshots of each accepted picture's state go to DIVIDE_SHOTS_DIR.
 *
 *   PORT=3038 npx playwright test e2e/divide-part.spec.ts --reporter=line
 */
import { type APIRequestContext, expect, type Page, test } from '@playwright/test'
import {
  expectDisjoint,
  expectInViewNoScroll,
  expectReachable,
  expectReachableEl,
  helpLayout,
  scrollAreaToTop,
} from './step-help-fit'

const FLAG = 'practice_kinds.divide'
const SHOTS = process.env.DIVIDE_SHOTS_DIR ?? '/tmp/divide-shots'

interface DivideItem {
  itemId: string
  dividend: number
  divisor: number
}
interface Part {
  kind?: string
  presentation?: string
  content?: { level: number; rods: number; showRemainder: boolean; items: DivideItem[] }
}
interface Result {
  partNumber: number
  itemId?: string
  isCorrect: boolean
  studentAnswer: number
  kind?: 'first' | 'retry' | 'do_over'
  hadHelp?: boolean
  evidence?: unknown
  payload?: {
    kind?: string
    level?: number
    said?: { quotient: number; remainder: number }
    slip?: string
    help?: boolean
  }
}
interface Plan {
  id: string
  status: string
  parts: Part[]
  results: Result[]
}

let flagBefore = { enabled: false }

async function setFlag(request: APIRequestContext, enabled: boolean) {
  const list = await request.get('/api/admin/feature-flags')
  expect(list.ok(), await list.text()).toBeTruthy()
  const { flags } = (await list.json()) as { flags: { key: string; enabled: boolean }[] }
  const existing = flags.find((f) => f.key === FLAG)
  // Migration 0154 seeds the row (off)
  expect(existing, `${FLAG} has no row`).toBeDefined()
  const r = await request.patch(`/api/admin/feature-flags/${FLAG}`, { data: { enabled } })
  expect(r.ok(), await r.text()).toBeTruthy()
  return { enabled: existing?.enabled ?? false }
}

async function getPlan(request: APIRequestContext, playerId: string, planId: string) {
  const r = await request.get(`/api/curriculum/${playerId}/sessions/plans/${planId}`)
  expect(r.ok()).toBeTruthy()
  return (await r.json()).plan as Plan
}

async function storedCount(request: APIRequestContext, ids: Ids) {
  return (await getPlan(request, ids.playerId, ids.planId)).results.length
}

type Ids = { playerId: string; planId: string }
type Input = 'keypad' | 'keyboard'

const session = (page: Page) =>
  page.locator('[data-component="active-session"][data-kind="divide"]')
const box = (page: Page, which: 'quotient' | 'remainder') =>
  session(page).locator(`[data-element="divide-${which}-box"]`).last()

/** Waits for the next item to listen; its id and the division */
async function nextItem(page: Page, items: Map<string, DivideItem>) {
  const s = session(page)
  await expect(s).toHaveAttribute('data-listening', 'true', { timeout: 20000 })
  await expect(s.locator('[data-element="outgoing-problem"]')).toHaveCount(0)
  const itemId =
    (await s.locator('[data-element="problem-container"]').getAttribute('data-item-id')) ?? ''
  const item = items.get(itemId)
  if (!item) throw new Error(`no item ${itemId}`)
  return {
    ...item,
    quotient: Math.floor(item.dividend / item.divisor),
    remainder: item.dividend % item.divisor,
  }
}

/** A key: a tap on the keypad, or a key press */
async function key(page: Page, input: Input, k: string) {
  if (input === 'keypad') {
    const name = k === 'Enter' ? 'submit' : k === 'Backspace' ? 'backspace' : k
    await page.locator(`[data-component="answer-pad"] [data-key="${name}"]`).click()
  } else {
    await page.keyboard.press(k)
  }
}

async function typeDigits(page: Page, input: Input, digits: number) {
  for (const d of String(digits)) await key(page, input, d)
}

/** Fills both boxes and submits, waiting for the server to store the try */
async function answer(
  page: Page,
  request: APIRequestContext,
  ids: Ids,
  input: Input,
  said: { quotient: number; remainder: number }
) {
  const before = await storedCount(request, ids)
  await typeDigits(page, input, said.quotient)
  await key(page, input, 'Enter')
  await expect(box(page, 'remainder')).toHaveAttribute('data-focused', 'true')
  await typeDigits(page, input, said.remainder)
  await key(page, input, 'Enter')
  await expect.poll(() => storedCount(request, ids), { timeout: 15000 }).toBe(before + 1)
}

/** The help's picture fades in over 1 s; waits until it is fully shown */
async function helpShown(page: Page) {
  const picture = page.locator('[data-component="step-help"] [data-component="help-abacus"]')
  if ((await picture.count()) > 0) await expect(picture).toHaveCSS('opacity', '1')
}

async function startDivide(request: APIRequestContext, level: number) {
  const created = await request.post('/api/debug/practice-session', {
    data: { preset: 'divide', level, rods: 4 },
  })
  expect(created.ok(), await created.text()).toBeTruthy()
  const { playerId, sessionId, redirectUrl } = await created.json()
  const ids: Ids = { playerId, planId: sessionId as string }
  const plan = await getPlan(request, playerId, sessionId)
  expect(plan.parts.map((p) => [p.kind, p.presentation])).toEqual([['divide', 'divide']])
  const part = plan.parts[0].content!
  expect(part.level).toBe(level)
  const items = new Map(part.items.map((i) => [i.itemId, i]))
  return { ids, redirectUrl: redirectUrl as string, items }
}

for (const width of [390, 1180] as const) {
  const input: Input = width === 390 ? 'keypad' : 'keyboard'
  test.describe(`Divide at level 5, ${width} wide (T19)`, () => {
    test.use(
      width === 390
        ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
        : { viewport: { width: 1180, height: 820 } }
    )
    test.setTimeout(240_000)
    test.beforeAll(async ({ request }) => {
      flagBefore = await setFlag(request, true)
    })
    test.afterAll(async ({ request }) => {
      await setFlag(request, flagBefore.enabled)
    })

    test('the remainder box, a named slip, Show me in the retry round, the summary', async ({
      page,
      context,
      request,
    }) => {
      const { ids, redirectUrl, items } = await startDivide(request, 5)
      try {
        await page.goto(redirectUrl)
        await page.waitForLoadState('networkidle')
        // The watcher, on another tab (§7.4)
        const watcher = await context.newPage()
        await watcher.goto(`/practice/${ids.playerId}/observe`)
        const watched = watcher.locator('[data-component="divide-observer-view"]').first()
        await expect(watched).toBeVisible({ timeout: 20_000 })
        await expect(session(page)).toHaveAttribute('data-level', '5')
        if (input === 'keypad') {
          await expect(page.locator('[data-component="answer-pad"]')).toBeVisible()
        }

        // 1: the quotient, Enter: the focus moves to the remainder box (picture 2)
        const one = await nextItem(page, items)
        await expect(box(page, 'quotient')).toHaveAttribute('data-focused', 'true')
        await typeDigits(page, input, one.quotient)
        await key(page, input, 'Enter')
        await expect(box(page, 'remainder')).toHaveAttribute('data-focused', 'true')
        await expect(box(page, 'quotient')).toHaveText(String(one.quotient))
        await page.screenshot({ path: `${SHOTS}/2-divide-with-remainder-${width}.png` })

        // …then one fewer with the divisor left in the remainder: a remainder too big
        await box(page, 'quotient').click()
        for (const _ of String(one.quotient)) await key(page, input, 'Backspace')
        const said = { quotient: one.quotient - 1, remainder: one.remainder + one.divisor }
        const before = await storedCount(request, ids)
        if (said.quotient > 0) await typeDigits(page, input, said.quotient)
        else await key(page, input, '0')
        await key(page, input, 'Enter')
        await typeDigits(page, input, said.remainder)
        await key(page, input, 'Enter')
        await expect.poll(() => storedCount(request, ids), { timeout: 15000 }).toBe(before + 1)
        const feedback = session(page).locator('[data-component="divide-feedback"]')
        await expect(feedback).toBeVisible()
        await expect(feedback).toContainText('Not quite.')
        await expect(feedback.locator('[data-element="divide-slip"]')).toHaveAttribute(
          'data-slip',
          'remainder-too-big'
        )
        const slipLine = `${said.remainder} is not smaller than ${one.divisor}: ${one.divisor} fits one more time.`
        await expect(feedback.locator('[data-element="divide-slip-strong"]')).toHaveText(
          `${said.remainder} is not smaller than ${one.divisor}:`
        )
        await expect(feedback.locator('button')).toHaveCount(0)
        await page.screenshot({ path: `${SHOTS}/3-wrong-answer-names-the-slip-${width}.png` })
        // The watcher's slip line: the one the server stored
        await expect(watched.locator('[data-element="divide-slip"]')).toHaveAttribute(
          'data-line',
          slipLine,
          {
            timeout: 10_000,
          }
        )
        await watcher.screenshot({ path: `${SHOTS}/watcher-slip-${width}.png` })
        await watcher.close()

        // 2: right
        const two = await nextItem(page, items)
        expect(two.itemId).not.toBe(one.itemId)
        await answer(page, request, ids, input, two)

        // The retry round: 1 comes back under the slip, with Show me (picture 4)
        await expect(page.locator('[data-element="retry-indicator"]')).toBeVisible({
          timeout: 20000,
        })
        const again = await nextItem(page, items)
        expect(again.itemId).toBe(one.itemId)
        await expect(session(page).locator('[data-element="divide-last-time"]')).toHaveText(
          `Last time: ${slipLine}`
        )
        const showMe = session(page).locator('[data-action="divide-show-me"]')
        await expect(showMe).toHaveText('Show me')
        await page.screenshot({ path: `${SHOTS}/4-comes-back-with-show-me-${width}.png` })

        // Show me opens the steps in the item's place (picture 5)
        await showMe.click()
        const help = page.locator('[data-component="step-help"]')
        await expect(help).toBeVisible()
        await expect(help).toContainText(`${one.dividend} ÷ ${one.divisor}`)
        await help.locator('[data-action="step-help-next"]').click()
        await helpShown(page)
        await page.screenshot({ path: `${SHOTS}/5-show-me-step-${width}.png` })
        await help.locator('[data-action="step-help-close"]').click()
        await expect(help).toHaveCount(0)

        // On a phone: an iPhone SE with Safari's bars in, and the same phone
        // turned. The help opens at its top; ✕, Back and Next are reached as
        // a finger reaches them, after a step change too
        if (width === 390) {
          // A phone turned (an SE, a 14, a Pro Max): the item keeps clear of
          // the answer pad; no floating abacus button (A44: the abacus is the pad's)
          for (const size of [
            { width: 667, height: 375 },
            { width: 844, height: 390 },
            { width: 932, height: 430 },
          ]) {
            await page.setViewportSize(size)
            const s = session(page)
            await expect(
              page.locator('[data-component="my-abacus"][data-mode="button"]')
            ).toHaveCount(0)
            await expect(showMe).toBeEnabled()
            await page.screenshot({ path: `${SHOTS}/4-turned-${size.width}x${size.height}.png` })
            await expectDisjoint({
              pad: page.locator('[data-component="answer-pad"] [data-element="answer-pad-grid"]'),
              problem: s.locator(
                '[data-element="problem-container"] [data-element="divide-problem"]'
              ),
              boxes: s.locator('[data-element="problem-container"] [data-element="divide-answer"]'),
              'last time': s.locator('[data-element="divide-last-time"]'),
              'Show me': showMe,
            })
          }
          for (const size of [
            { width: 375, height: 548 },
            { width: 667, height: 375 },
          ]) {
            await page.setViewportSize(size)
            // The retry's item at the short size: its parts drawn apart, Show
            // me reached (in view with no scroll at 375 x 548), and from the
            // top the badge and the last-time line below the session bar
            const s = session(page)
            const shown = `${size.width}x${size.height}`
            const last = s.locator('[data-element="divide-last-time"]')
            const parts = {
              'last time': last,
              problem: s.locator(
                '[data-element="problem-container"] [data-element="divide-problem"]'
              ),
              boxes: s.locator('[data-element="problem-container"] [data-element="divide-answer"]'),
              'Show me': showMe,
            }
            await expect(showMe).toBeEnabled()
            await page.screenshot({ path: `${SHOTS}/4-item-${shown}.png` })
            await expectDisjoint(parts)
            // In view with no scroll at both sizes: the item fills the area
            // the answer pad leaves, its type sized to that room (input step 3)
            await expectInViewNoScroll(page, showMe, 'Show me')
            await expectReachableEl(page, showMe, 'Show me')
            if (size.height < 548)
              await page.screenshot({ path: `${SHOTS}/4-item-${shown}-at-show-me.png` })
            await scrollAreaToTop(page)
            for (const [name, el] of [
              ['retry badge', s.locator('[data-element="retry-indicator"]')],
              ['last time', last],
            ] as const)
              await expectReachableEl(page, el, name)
            await expectReachableEl(page, showMe, 'Show me')
            await showMe.click()
            await expect(help.locator('[data-element="step-help-count"]')).toHaveText(/^1 of /)
            // The pad yields its region to the help
            await expect(page.locator('[data-component="answer-pad"]')).toHaveAttribute(
              'data-collapsed',
              'true'
            )
            await expect(page.locator('[data-component="answer-pad"]')).toBeHidden()
            console.log(
              `help layout ${size.width}x${size.height}`,
              JSON.stringify(await helpLayout(page))
            )
            const close = (await help.locator('[data-action="step-help-close"]').boundingBox())!
            const bar = (await page.locator('[data-component="practice-sub-nav"]').boundingBox())!
            expect(close.y, 'the close button below the session bar').toBeGreaterThanOrEqual(
              bar.y + bar.height - 1
            )
            await helpShown(page)
            await page.screenshot({
              path: `${SHOTS}/5-show-me-${size.width}x${size.height}.png`,
            })
            for (const el of [help, help.locator('[data-element="step-help-say"]')])
              expect(await el.evaluate((e) => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(
                1
              )
            await expectReachable(page, 'step-help-next')
            await help.locator('[data-action="step-help-next"]').click()
            await expect(help.locator('[data-element="step-help-count"]')).toHaveText(/^2 of /)
            for (const action of ['step-help-close', 'step-help-back', 'step-help-next'])
              await expectReachable(page, action)
            await help.locator('[data-action="step-help-close"]').click()
            await expect(help).toHaveCount(0)
          }
          await page.setViewportSize({ width: 390, height: 844 })
        }
        await answer(page, request, ids, input, again)

        // The summary
        const summary = page.locator('[data-component="practice-summary-page"]')
        await expect(summary).toBeVisible({ timeout: 30_000 })
        const server = await getPlan(request, ids.playerId, ids.planId)
        expect(server.status).toBe('completed')
        expect(server.results.map((r) => [r.itemId, r.kind, r.isCorrect, r.studentAnswer])).toEqual(
          [
            [one.itemId, 'first', false, said.quotient],
            [two.itemId, 'first', true, two.quotient],
            [one.itemId, 'retry', true, one.quotient],
          ]
        )
        expect(server.results[0].payload).toMatchObject({
          kind: 'divide',
          level: 5,
          said,
          slip: 'remainder-too-big',
        })
        expect(server.results[2]).toMatchObject({ hadHelp: true, payload: { help: true } })
        for (const r of server.results) expect(r.evidence ?? null).toBeNull()

        await expect(summary).toContainText('Divide')
        const review = summary.locator('[data-component="problems-to-review-panel"]')
        await expect(review).toBeVisible()
        // The item's card shows its last try, right after help: no slip line
        await expect(review.locator('[data-element="divide-try-slip"]')).toHaveCount(0)
        await summary.getByText(/All Session Problems/).click()
        const section = summary.locator('[data-section="part-1"]')
        await expect(section.locator('[data-component="divide-item-card"]')).toHaveCount(2)
        await page.screenshot({ path: `${SHOTS}/summary-${width}.png`, fullPage: true })
      } finally {
        await request.delete(`/api/players/${ids.playerId}`).catch(() => {})
      }
    })

    test("a miss to the end: the summary's card carries the stored slip line (§11)", async ({
      page,
      request,
    }) => {
      const { ids, redirectUrl, items } = await startDivide(request, 5)
      try {
        await page.goto(redirectUrl)
        await page.waitForLoadState('networkidle')
        const summary = page.locator('[data-component="practice-summary-page"]')
        const listening = page.locator(
          '[data-component="active-session"][data-kind="divide"][data-listening="true"]'
        )
        const lines = new Set<string>()
        // Every try one fewer with the divisor left over, through every retry round
        for (let n = 0; n < 12; n++) {
          await expect(summary.or(listening)).toBeVisible({ timeout: 30_000 })
          if (await summary.isVisible()) break
          const it = await nextItem(page, items)
          const said = { quotient: it.quotient - 1, remainder: it.remainder + it.divisor }
          lines.add(
            `${said.remainder} is not smaller than ${it.divisor}: ${it.divisor} fits one more time.`
          )
          await answer(page, request, ids, input, said)
        }
        await expect(summary).toBeVisible({ timeout: 30_000 })
        const review = summary.locator('[data-component="problems-to-review-panel"]')
        await expect(review).toBeVisible()
        const shown = review.locator('[data-element="divide-try-slip"]')
        await expect(shown.first()).toBeVisible()
        for (const text of await shown.allTextContents()) expect(lines).toContain(text)
        await expect(shown.first()).toHaveAttribute('data-slip', 'remainder-too-big')
        await review.screenshot({ path: `${SHOTS}/summary-try-card-slip-${width}.png` })
      } finally {
        await request.delete(`/api/players/${ids.playerId}`).catch(() => {})
      }
    })
  })
}

test.describe('Divide at level 7: the help revises a guess (T19)', () => {
  test.use({ viewport: { width: 1180, height: 820 } })
  test.setTimeout(240_000)
  test.beforeAll(async ({ request }) => {
    flagBefore = await setFlag(request, true)
  })
  test.afterAll(async ({ request }) => {
    await setFlag(request, flagBefore.enabled)
  })

  test('Show me steps through the guess that is one too many, and gives back', async ({
    page,
    request,
  }) => {
    const { ids, redirectUrl, items } = await startDivide(request, 7)
    try {
      await page.goto(redirectUrl)
      await page.waitForLoadState('networkidle')
      await expect(session(page)).toHaveAttribute('data-level', '7')
      const one = await nextItem(page, items)
      await answer(page, request, ids, 'keyboard', {
        quotient: one.quotient + 1,
        remainder: one.remainder,
      })
      await expect(session(page).locator('[data-component="divide-feedback"]')).toBeVisible()
      for (let i = 1; i < items.size; i++) {
        const next = await nextItem(page, items)
        await answer(page, request, ids, 'keyboard', next)
      }

      await expect(page.locator('[data-element="retry-indicator"]')).toBeVisible({
        timeout: 20000,
      })
      const again = await nextItem(page, items)
      expect(again.itemId).toBe(one.itemId)
      await session(page).locator('[data-action="divide-show-me"]').click()
      const help = page.locator('[data-component="step-help"]')
      await expect(help).toBeVisible()
      const kinds: string[] = []
      for (let i = 0; i < 40; i++) {
        kinds.push((await help.getAttribute('data-step-kind')) ?? '')
        if (kinds.at(-1) === 'revise') {
          await helpShown(page)
          await page.screenshot({ path: `${SHOTS}/5-show-me-step-revise-1180.png` })
        }
        const next = help.locator('[data-action="step-help-next"]')
        if (!(await next.isEnabled())) break
        await next.click()
      }
      expect(kinds).toContain('revise')
      // The revision comes before its give-back, and the last step reads the answer
      expect(kinds.indexOf('revise')).toBeLessThan(kinds.lastIndexOf('add'))
      expect(kinds.at(-1)).toBe('read')
      await help.locator('[data-action="step-help-close"]').click()
      await answer(page, request, ids, 'keyboard', again)

      const summary = page.locator('[data-component="practice-summary-page"]')
      await expect(summary).toBeVisible({ timeout: 30_000 })
      await expect(summary).toContainText('Divide')
    } finally {
      await request.delete(`/api/players/${ids.playerId}`).catch(() => {})
    }
  })
})
