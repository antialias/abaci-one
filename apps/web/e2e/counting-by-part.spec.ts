/**
 * Counting by (counting by T12, A39) in a real session: Abacus, the game
 * break, then three stretches at level 1 ("By 2s and 5s"), each a trail.
 *
 * Stretch 1 opens on its trail with the start and the start's picture, no
 * gate; a number on the trail before its end is a check-in on the way (the
 * marker, no try); then one hop too many is a wrong try: the finished trail
 * stays with the right number's picture until the tick. Stretch 2 opens on
 * its trail from that number with its picture; a right try. Stretch 3 right,
 * with no picture. The stored first try carries the check-in on the way
 * with the server's placement; the report's part row counts the part; a
 * watcher's screen draws the trail, the held stretch and its digits.
 *
 * Run twice: 390 wide on a touch phone (the answer pad) and 1180 wide with
 * a keyboard (its first key hides the pad). Each saves its screens to COUNTING_SHOTS_DIR when set.
 *
 * Turns `practice_kinds.counting_by` on for the run and puts it back after.
 *
 *   PORT=3034 ~/.local/bin/agent-ops run -- npx playwright test e2e/counting-by-part.spec.ts
 */
import { type APIRequestContext, expect, type Page, test } from '@playwright/test'
import { answerArithmetic } from './helpers/answerArithmetic'

const FLAG = 'practice_kinds.counting_by'
const SHOTS = process.env.COUNTING_SHOTS_DIR
/** The photographs' file prefix: one review's set beside another's */
const SHOTS_PREFIX = process.env.COUNTING_SHOTS_PREFIX ?? 'trail'

type Cue = { cue: 'pass'; target: number } | { cue: 'count'; n: number }
interface Run {
  chain: { shape: 'same'; step: number } | { shape: 'running' }
  direction: 'up' | 'down'
  start: number
}
interface Item {
  itemId: string
  run: number
  from: number
  count: number
  cue: Cue
}
interface Part {
  kind?: string
  presentation?: string
  slots?: unknown[]
  content?: { level: number; secondsPerAddition: number; runs: Run[]; items: Item[] }
}
interface Result {
  partNumber: number
  itemId?: string
  isCorrect: boolean
  studentAnswer: number
  kind?: string
  outcome?: string
  payload?: {
    kind?: string
    level?: number
    slip?: { slip: string; by?: number }
    timed?: { atMs: number; value: number; placement: { on: boolean; index?: number } }[]
    item?: { startValue: number; expected: number }
  }
}
interface Plan {
  id: string
  status: string
  parts: Part[]
  results: Result[]
}

let flagBefore = { exists: false, enabled: false }

async function setFlag(request: APIRequestContext, enabled: boolean) {
  const list = await request.get('/api/admin/feature-flags')
  expect(list.ok(), await list.text()).toBeTruthy()
  const { flags } = (await list.json()) as { flags: { key: string; enabled: boolean }[] }
  const existing = flags.find((f) => f.key === FLAG)
  if (existing) {
    const r = await request.patch(`/api/admin/feature-flags/${FLAG}`, { data: { enabled } })
    expect(r.ok(), await r.text()).toBeTruthy()
  } else {
    const r = await request.post('/api/admin/feature-flags', { data: { key: FLAG, enabled } })
    expect(r.ok(), await r.text()).toBeTruthy()
  }
  return existing ? { exists: true, enabled: existing.enabled } : { exists: false, enabled: false }
}

async function getPlan(request: APIRequestContext, playerId: string, planId: string) {
  const r = await request.get(`/api/curriculum/${playerId}/sessions/plans/${planId}`)
  expect(r.ok()).toBeTruthy()
  return (await r.json()).plan as Plan
}

/** The chain's value after `index` additions (CB2) */
function valueAt(run: Run, index: number) {
  const sign = run.direction === 'down' ? -1 : 1
  return run.chain.shape === 'same'
    ? run.start + sign * run.chain.step * index
    : run.start + (sign * index * (index + 1)) / 2
}

async function keypad(page: Page, key: string) {
  await page
    // The answer pad: below the item upright, to its right sideways
    .locator(`[data-component="answer-pad"] [data-key="${key}"]`)
    .click()
}

async function throughBreak(page: Page) {
  const transition = page.locator('[data-component="part-transition-screen"]')
  await expect(transition).toBeVisible({ timeout: 15000 })
  await page.locator('[data-action="skip-transition"]').click()
  await expect(page.locator('[data-component="game-break-screen"]')).toBeVisible({
    timeout: 15000,
  })
  await page.locator('[data-action="skip-break"]').click()
  const notice = page.locator('[data-component="abacus-notice-screen"]')
  const item = page.locator('[data-component="active-session"]')
  await expect(notice.or(item).first()).toBeVisible({ timeout: 15000 })
  if (await notice.isVisible()) await page.locator('[data-action="continue-abacus-notice"]').click()
}

/**
 * Waits until any abacus on the page has stopped moving (the pad's, A44,
 * as the pad comes and goes): its animations that end finished and its box
 * the same on two animation frames in a row
 */
async function abacusAtRest(page: Page) {
  await page.evaluate(async () => {
    const boxes = () =>
      [...document.querySelectorAll('[data-component="my-abacus"]')]
        .map((el) => {
          const r = el.getBoundingClientRect()
          return `${r.x},${r.y},${r.width},${r.height}`
        })
        .join('|')
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve))
    for (const el of document.querySelectorAll('[data-component="my-abacus"]')) {
      // Only the ones that end: its glow pulses for ever
      const ending = el
        .getAnimations({ subtree: true })
        .filter((a) => a.effect?.getComputedTiming().endTime !== Number.POSITIVE_INFINITY)
      await Promise.all(ending.map((a) => a.finished.catch(() => {})))
    }
    let last = boxes()
    for (;;) {
      await frame()
      const now = boxes()
      if (now === last) return
      last = now
    }
  })
}

const counting = (page: Page) =>
  page.locator('[data-component="active-session"][data-kind="counting_by"]')

/** The picture drawn in the answer pad's keys' place (A46), never in the item */
const padPicture = (page: Page) =>
  page.locator('[data-component="answer-pad"] [data-element="counting-picture"]')

/** The picture, scaled to fit, inside the pad's slot (A46) */
async function pictureInSlot(page: Page) {
  const slot = (await page.locator('[data-element="answer-pad-slot"]').boundingBox())!
  await expect
    .poll(async () => {
      const p = await padPicture(page).boundingBox()
      return (
        !!p &&
        p.x >= slot.x - 1 &&
        p.y >= slot.y - 1 &&
        p.x + p.width <= slot.x + slot.width + 1 &&
        p.y + p.height <= slot.y + slot.height + 1
      )
    })
    .toBe(true)
}

// One flag, saved before the file's tests and put back after them all; the
// tests run one after another so neither can see the other's flag state
/** A held miss on a touch screen: the held picture in the digits' place, ✓ live beside it (A46) */
async function onlyTheTickIsLive(page: Page) {
  const pad = page.locator('[data-component="answer-pad"]')
  const key = (k: string) => pad.locator(`[data-key="${k}"]`)
  await expect(pad).toHaveAttribute('data-keys', 'tick')
  await expect(pad).toHaveAttribute('data-face', 'picture')
  await expect(key('submit')).toHaveCSS('opacity', '1')
  await expect(key('7')).toHaveCount(0)
  await expect(key('backspace')).toHaveCount(0)
}

test.describe.configure({ mode: 'serial' })
test.beforeAll(async ({ request }) => {
  flagBefore = await setFlag(request, true)
})
test.afterAll(async ({ request }) => {
  const r = await request.patch(`/api/admin/feature-flags/${FLAG}`, {
    data: { enabled: flagBefore.enabled },
  })
  expect(r.ok(), await r.text()).toBeTruthy()
})

for (const view of [
  { width: 390, height: 844, touch: true },
  { width: 1180, height: 820, touch: false },
] as const) {
  test.describe(`Counting by in a session (T12, A39), ${view.width} wide`, () => {
    test.setTimeout(240_000)
    test.use({
      viewport: { width: view.width, height: view.height },
      hasTouch: view.touch,
      isMobile: view.touch,
    })
    test('the trail and its picture, a check-in on the way, a hop past the end (right), a wrong try, right → summary', async ({
      page,
      context,
      request,
    }) => {
      const shot = async (name: string) => {
        if (!SHOTS) return
        await abacusAtRest(page)
        await page.screenshot({ path: `${SHOTS}/${name}-${view.width}.png` })
      }
      const type = async (value: number) => {
        for (const d of String(value)) {
          if (view.touch) await keypad(page, d)
          else await page.keyboard.press(d)
        }
      }
      const enter = async () => {
        if (view.touch) await keypad(page, 'submit')
        else await page.keyboard.press('Enter')
      }

      const created = await request.post('/api/debug/practice-session', {
        data: { preset: 'counting-by' },
      })
      expect(created.ok(), await created.text()).toBeTruthy()
      const { playerId, sessionId, redirectUrl } = await created.json()
      try {
        const plan = await getPlan(request, playerId, sessionId)
        expect(plan.parts.map((p) => p.kind ?? 'arithmetic')).toEqual(['arithmetic', 'counting_by'])
        const content = plan.parts[1].content!
        expect(plan.parts[1].presentation).toBe('chain')
        expect(content.level).toBe(1)
        expect(content.items).toHaveLength(3)
        const [first, second, third] = content.items
        const runOf = (i: Item) => content.runs[i.run]
        const expectedOf = (i: Item) => valueAt(runOf(i), i.count)

        await page.goto(redirectUrl)
        await page.waitForLoadState('networkidle')
        // The watcher, on another tab (wide run only)
        const watcher = view.touch ? null : await context.newPage()
        if (watcher) await watcher.goto(`/practice/${playerId}/observe`)
        const watched = watcher?.locator('[data-component="counting-observer-view"]')

        for (let i = 0; i < (plan.parts[0].slots?.length ?? 0); i++) {
          await answerArithmetic(page, request, playerId, sessionId, { touch: view.touch })
        }
        await throughBreak(page)
        const s = counting(page)
        await expect(s).toHaveAttribute('data-level', '1')

        // 1: the trail with the start and its picture; no gate
        await expect(s).toHaveAttribute('data-stage', 'trail', { timeout: 20000 })
        await expect(s).toHaveAttribute('data-listening', 'true')
        const start = valueAt(runOf(first), first.from)
        const hops = first.count - first.from
        await expect(s.locator('[data-element="counting-trail-start"]')).toHaveAttribute(
          'data-value',
          String(start)
        )
        await expect(s.locator('[data-element="counting-hop"]')).toHaveCount(hops)
        // The start's picture under the start box (A39 §1: no gate, the box
        // takes digits from the start); the pad shows its keys, not a picture
        await expect(s.locator('[data-element="counting-picture"]')).toHaveAttribute(
          'data-value',
          String(start)
        )
        await expect(padPicture(page)).toHaveCount(0)
        await expect(s.locator('[data-action="counting-set"]')).toHaveCount(0)
        await expect(s.locator('[data-element="counting-grown-line"]')).toContainText('each hop.')
        // The pad's keys by touch; with a keyboard, the first key hid the pad
        // and the corner button brings it back
        await expect(
          page.locator(view.touch ? '[data-key="7"]' : '[data-action="show-answer-pad"]')
        ).toBeVisible()
        await shot('1-start')
        if (view.touch) {
          // A reload draws the same: the start's picture under the start box,
          // the keys in the pad
          await page.reload()
          const notice = page.locator('[data-component="abacus-notice-screen"]')
          await expect(notice.or(s).first()).toBeVisible({ timeout: 30000 })
          if (await notice.isVisible())
            await page.locator('[data-action="continue-abacus-notice"]').click()
          await expect(s).toHaveAttribute('data-listening', 'true', { timeout: 30000 })
          await expect(s.locator('[data-element="counting-picture"]')).toHaveAttribute(
            'data-value',
            String(start)
          )
          await expect(padPicture(page)).toHaveCount(0)
          await expect(page.locator('[data-component="answer-pad"]')).toHaveAttribute(
            'data-face',
            'keys'
          )
        }
        if (watched) {
          await expect(watched.locator('[data-element="counting-trail-start"]')).toHaveAttribute(
            'data-value',
            String(start),
            { timeout: 20_000 }
          )
          await expect(watched.locator('[data-element="counting-picture"]')).toBeVisible()
        }

        // A check-in on the way: the marker, the box clears, no try
        const onTheWay = valueAt(runOf(first), first.from + 1)
        await type(onTheWay)
        await enter()
        await expect(s.locator('[data-element="counting-marker"]')).toHaveAttribute(
          'data-at',
          String(onTheWay)
        )
        await expect(s.locator('[data-element="counting-answer-digits"]')).toHaveCount(0)
        await expect(s.locator('[data-element="counting-hop"][data-lit="true"]')).toHaveCount(
          hops - 1
        )
        expect(
          (await getPlan(request, playerId, sessionId)).results.filter((r) => r.partNumber === 2)
        ).toEqual([])
        await shot('2-on-the-way')
        if (watched) {
          await expect(watched.locator('[data-element="counting-marker"]')).toHaveAttribute(
            'data-at',
            String(onTheWay),
            { timeout: 20_000 }
          )
        }

        // One hop too many, short of the next stretch's end: right (A39 as
        // amended): green, her number past the box, no struck number, no picture
        expect(second.run).toBe(first.run)
        expect(second.from).toBe(first.count)
        const tooMany = valueAt(runOf(first), first.count + 1)
        await type(tooMany)
        if (watched) {
          await expect(watched.locator('[data-element="counting-answer-digits"]')).toHaveText(
            String(tooMany),
            { timeout: 20_000 }
          )
        }
        await enter()
        await expect(
          s.locator('[data-component="counting-trail"][data-state="right"]')
        ).toBeVisible({ timeout: 5000 })
        await expect(s.locator('[data-element="counting-beyond"]')).toHaveAttribute(
          'data-at',
          String(tooMany)
        )
        await expect(s.locator('[data-element="counting-struck"]')).toHaveCount(0)
        await expect(padPicture(page)).toHaveCount(0)
        await shot('3-past-the-end')
        if (watched) {
          await expect(watched.locator('[data-element="counting-beyond"]')).toHaveAttribute(
            'data-at',
            String(tooMany),
            { timeout: 20_000 }
          )
        }

        // 2: its trail from her number, one hop fewer, no picture, no tick
        await expect(s.locator('[data-element="problem-container"]')).toHaveAttribute(
          'data-item-id',
          second.itemId,
          { timeout: 15000 }
        )
        await expect(s).toHaveAttribute('data-stage', 'trail')
        // The stretch on screen (the one before may still be sliding out)
        const now = s.locator('[data-element="problem-container"]')
        await expect(now.locator('[data-element="counting-trail-start"]')).toHaveAttribute(
          'data-value',
          String(tooMany)
        )
        await expect(now.locator('[data-element="counting-hop"]')).toHaveCount(
          second.count - second.from - 1
        )
        await expect(padPicture(page)).toHaveCount(0)
        await expect(s.locator('[data-action="counting-set"]')).toHaveCount(0)
        await expect(s).toHaveAttribute('data-listening', 'true')
        await shot('4-after-past')
        if (watched) {
          await expect(watched.locator('[data-element="counting-trail-start"]')).toHaveAttribute(
            'data-value',
            String(tooMany),
            { timeout: 20_000 }
          )
        }

        // A value off the chain: a wrong try. Held (picture, tick, "Set … and
        // carry on") only when the run carries on; at a run's end, the right
        // number and hers struck, then the next run's own start (review F1)
        const offChain = expectedOf(second) + 1
        const holds = third.run === second.run && third.from === second.count
        // The pad's size on its keys, to hold the picture face to (A46)
        const padBox = page.locator('[data-component="answer-pad"]')
        const keysSize = view.touch ? await padBox.boundingBox() : null
        const samePad = async (where: string) => {
          if (!keysSize) return
          const now = (await padBox.boundingBox())!
          expect(
            [Math.round(now.width - keysSize.width), Math.round(now.height - keysSize.height)],
            `${where}: the pad's size as on its keys`
          ).toEqual([0, 0])
        }
        await type(offChain)
        await enter()
        await expect(s.locator('[data-element="counting-struck"]')).toHaveAttribute(
          'data-value',
          String(offChain),
          { timeout: 5000 }
        )
        await expect(s.locator('[data-element="counting-answer-digits"]')).toHaveText(
          String(expectedOf(second))
        )
        if (holds) {
          await expect(padPicture(page)).toHaveAttribute('data-value', String(expectedOf(second)))
          await expect(padPicture(page)).toHaveAttribute('data-picture', 'held')
          await expect(s.locator('[data-element="counting-picture"]')).toHaveCount(0)
          await expect(s).toHaveAttribute('data-stage', 'fix', { timeout: 15000 })
          await pictureInSlot(page)
          await expect(s.locator('[data-element="problem-container"]')).toHaveAttribute(
            'data-item-id',
            third.itemId
          )
          // The tick is the pad's ✓ beside the held picture (A46)
          await expect(s.locator('[data-action="counting-set"]')).toHaveCount(0)
          await expect(page.locator('[data-component="answer-pad"]')).toHaveAttribute(
            'data-face',
            'picture'
          )
          await expect(s).toHaveAttribute('data-listening', 'true')
          await expect(s.locator('[data-element="counting-grown-line"]')).toContainText(
            `Set ${expectedOf(second)} and carry on.`
          )
          if (view.touch) await onlyTheTickIsLive(page)
          await samePad('the held picture')
          await shot('5-wrong-held')
          if (watched) {
            await expect(watched.locator('[data-element="counting-struck"]')).toHaveAttribute(
              'data-value',
              String(offChain),
              { timeout: 20_000 }
            )
            await expect(watched.locator('[data-element="counting-picture"]')).toBeVisible()
          }
          await page.locator('[data-component="answer-pad"] [data-action="submit"]').click()
          await expect(padPicture(page)).toHaveCount(0)
          await samePad('after the tick')
        } else {
          await expect(padPicture(page)).toHaveCount(0)
          await expect(s.locator('[data-action="counting-set"]')).toHaveCount(0)
          await expect(s.locator('[data-element="counting-grown-line"]')).not.toContainText(
            'carry on'
          )
          await shot('5-wrong-run-end')
          if (watched) {
            await expect(watched.locator('[data-element="counting-struck"]')).toHaveAttribute(
              'data-value',
              String(offChain),
              { timeout: 20_000 }
            )
            await expect(watched.locator('[data-element="counting-picture"]')).toHaveCount(0)
          }
        }

        // 3: its trail from the right number (or its run's own start), with its picture
        const thirdStart = valueAt(runOf(third), third.from)
        await expect(s.locator('[data-element="problem-container"]')).toHaveAttribute(
          'data-item-id',
          third.itemId,
          { timeout: 15000 }
        )
        await expect(s).toHaveAttribute('data-stage', 'trail')
        await expect(now.locator('[data-element="counting-trail-start"]')).toHaveAttribute(
          'data-value',
          String(thirdStart)
        )
        await expect(now.locator('[data-element="counting-picture"]')).toHaveAttribute(
          'data-value',
          String(thirdStart)
        )
        await expect(padPicture(page)).toHaveCount(0)
        await expect(s).toHaveAttribute('data-listening', 'true')
        await type(expectedOf(third))
        await enter()

        const summary = page.locator('[data-component="practice-summary-page"]')
        await expect(summary).toBeVisible({ timeout: 30_000 })

        // The stored tries: the server's verdicts, the slip, the check-in on the way placed
        const server = await getPlan(request, playerId, sessionId)
        expect(server.status).toBe('completed')
        const tries = server.results.filter((r) => r.partNumber === 2)
        expect(tries.map((t) => [t.itemId, t.kind, t.isCorrect])).toEqual([
          [first.itemId, 'first', true],
          [second.itemId, 'first', false],
          [third.itemId, 'first', true],
        ])
        expect(tries[0].studentAnswer).toBe(tooMany)
        expect(tries[0].payload?.slip).toEqual({ slip: 'too-many', by: 1 })
        expect(tries[0].payload?.timed).toHaveLength(1)
        expect(tries[0].payload?.timed?.[0]).toMatchObject({
          value: onTheWay,
          placement: { on: true, index: first.from + 1 },
        })
        expect(tries[1].studentAnswer).toBe(offChain)
        expect(tries[1].payload?.timed ?? []).toEqual([])

        // The report's part row, and the summary
        const report = await request.get(
          `/api/curriculum/${playerId}/sessions/plans/${sessionId}/report`
        )
        expect(report.ok()).toBeTruthy()
        const { parts } = (await report.json()).report as { parts: Record<string, unknown>[] }
        expect(parts[1]).toMatchObject({
          kind: 'counting_by',
          presentation: 'chain',
          problems: 3,
          tries: 3,
          firstTryCorrect: 2,
          unresolved: 1,
        })
        await expect(summary).toContainText('Counting by')
        await expect(summary.locator('[data-component="problems-to-review-panel"]')).toBeVisible()
        await expect(summary.locator('[data-component="counting-try-card"]').first()).toBeVisible()
        await shot('summary')
      } finally {
        await request.delete(`/api/players/${playerId}`).catch(() => {})
      }
    })
  })
}

/**
 * The photographs (A39 D13): every state of the trail at each size the
 * owner named, light, and one set dark, saved to COUNTING_SHOTS_DIR (only
 * when it is set). Each checks what must hold at every size: no floating
 * abacus button (A44: the abacus is the pad's), and the answer box and the
 * tick reachable (the card scrolls from its true top).
 */

const SIZES = [
  { name: '390x844', width: 390, height: 844, touch: true, dark: false },
  { name: '375x548', width: 375, height: 548, touch: true, dark: false },
  { name: '667x375', width: 667, height: 375, touch: true, dark: false },
  { name: '568x320', width: 568, height: 320, touch: true, dark: false },
  { name: '1180x820', width: 1180, height: 820, touch: false, dark: false },
  { name: '390x844-dark', width: 390, height: 844, touch: true, dark: true },
] as const

for (const size of SIZES) {
  test.describe(`Counting by's trail, photographed at ${size.name}`, () => {
    test.describe.configure({ mode: 'default' })
    test.skip(!SHOTS, 'only with COUNTING_SHOTS_DIR')
    test.setTimeout(300_000)
    test.use({
      viewport: { width: size.width, height: size.height },
      hasTouch: size.touch,
      isMobile: size.touch,
      colorScheme: size.dark ? 'dark' : 'light',
    })

    test('every state', async ({ page, request }) => {
      if (size.dark) await page.addInitScript(() => localStorage.setItem('theme', 'dark'))
      else await page.addInitScript(() => localStorage.setItem('theme', 'light'))
      const type = async (value: number) => {
        for (const d of String(value)) {
          if (size.touch) await keypad(page, d)
          else await page.keyboard.press(d)
        }
      }
      const enter = async () => {
        if (size.touch) await keypad(page, 'submit')
        else await page.keyboard.press('Enter')
      }
      const s = counting(page)
      /** No floating abacus button; the box and the tick reachable */
      const fits = async (name: string) => {
        const card = s.locator('[data-section="problem-area"]')
        expect
          .soft(
            await page.locator('[data-component="my-abacus"][data-mode="button"]').count(),
            `${name}: no floating abacus button`
          )
          .toBe(0)
        // The answer box: on screen with the card at its top
        await card.evaluate((el) => el.scrollTo({ top: 0 }))
        const answer = await s.locator('[data-element="counting-answer"]').first().boundingBox()
        expect.soft(answer, `${name}: the answer box`).not.toBeNull()
        if (answer) {
          expect.soft(answer.y, `${name}: the answer box on screen`).toBeGreaterThanOrEqual(0)
          expect
            .soft(answer.y + answer.height, `${name}: the answer box on screen`)
            .toBeLessThanOrEqual(size.height)
        }
        // The picture and the tick: on screen with the card scrolled to its end
        await card.evaluate((el) => el.scrollTo({ top: el.scrollHeight }))
        for (const sel of [
          '[data-element="counting-picture"]',
          '[data-component="answer-pad"] [data-action="submit"]',
        ]) {
          const el = page.locator(sel).first()
          if ((await el.count()) === 0) continue
          const box = await el.boundingBox()
          if (!box) continue
          expect.soft(box.y, `${name}: ${sel} on screen`).toBeGreaterThanOrEqual(0)
          expect
            .soft(box.y + box.height, `${name}: ${sel} on screen`)
            .toBeLessThanOrEqual(size.height)
        }
        await card.evaluate((el) => el.scrollTo({ top: 0 }))
      }
      const shot = async (name: string, rest = true) => {
        if (rest) await abacusAtRest(page)
        await page.screenshot({ path: `${SHOTS}/${SHOTS_PREFIX}-${name}-${size.name}.png` })
      }

      const session = async (level: number) => {
        const created = await request.post('/api/debug/practice-session', {
          data: { preset: 'counting-by-long', countingAt: level },
        })
        expect(created.ok(), await created.text()).toBeTruthy()
        const made = (await created.json()) as {
          playerId: string
          sessionId: string
          redirectUrl: string
        }
        const plan = await getPlan(request, made.playerId, made.sessionId)
        const part = plan.parts.find((p) => p.kind === 'counting_by')!
        await page.goto(made.redirectUrl)
        await page.waitForLoadState('networkidle')
        const notice = page.locator('[data-component="abacus-notice-screen"]')
        await expect(notice.or(s).first()).toBeVisible({ timeout: 20_000 })
        if (await notice.isVisible()) {
          await page.locator('[data-action="continue-abacus-notice"]').click()
        }
        await expect(s).toHaveAttribute('data-listening', 'true', { timeout: 20_000 })
        return { ...made, content: part.content! }
      }
      const onItem = async (itemId: string) => {
        await expect(s.locator('[data-element="problem-container"]')).toHaveAttribute(
          'data-item-id',
          itemId,
          { timeout: 15_000 }
        )
        await expect(s).toHaveAttribute('data-listening', 'true')
      }

      const players: string[] = []
      try {
        // Level 1: the start, on the way, right, one hop past the end and the
        // stretch after it, a wrong one held, a wrong one at a run's end
        {
          const { playerId, content } = await session(1)
          players.push(playerId)
          const items = content.items
          const nextOf = (i: number) =>
            items[i + 1]?.run === items[i].run && items[i + 1]?.from === items[i].count
          const [a, b] = items
          const run = content.runs[a.run]
          await shot('1-start')
          await fits('start')
          await type(valueAt(run, a.from + 1))
          await enter()
          await expect(s.locator('[data-element="counting-marker"]')).toBeVisible()
          await shot('2-on-the-way')
          await fits('on-the-way')
          await type(valueAt(run, a.count))
          await enter()
          await expect(
            s.locator('[data-component="counting-trail"][data-state="right"]')
          ).toBeVisible()
          await shot('3-right', false)
          await onItem(b.itemId)
          let at = 1
          if (nextOf(1)) {
            await type(valueAt(run, b.count + 1))
            await enter()
            await expect(s.locator('[data-element="counting-beyond"]')).toBeVisible()
            await shot('4-past-the-end', false)
            await onItem(items[2].itemId)
            await shot('5-after-past')
            await fits('after-past')
            at = 2
          }
          let held = false
          let ended = false
          for (; at < items.length && !(held && ended); at++) {
            const item = items[at]
            const r = content.runs[item.run]
            await onItem(item.itemId)
            const holds = nextOf(at)
            if ((holds && !held) || (!holds && !ended && at < items.length - 1)) {
              await type(valueAt(r, item.count) + 1)
              await enter()
              await expect(s.locator('[data-element="counting-struck"]')).toBeVisible()
              if (holds) {
                held = true
                await expect(s).toHaveAttribute('data-stage', 'fix', { timeout: 15_000 })
                if (size.touch) await onlyTheTickIsLive(page)
                await shot('6-wrong-held')
                await fits('wrong-held')
                await page.locator('[data-component="answer-pad"] [data-action="submit"]').click()
                await expect(s).toHaveAttribute('data-stage', 'trail')
                await shot('7-after-the-tick')
                await fits('after-the-tick')
              } else {
                ended = true
                await shot('6-wrong-run-end', false)
                await fits('wrong-run-end')
                await onItem(items[at + 1].itemId)
                await shot('7-next-run')
                await fits('next-run')
              }
              continue
            }
            await type(valueAt(r, item.count))
            await enter()
          }
        }
        if (size.dark) return
        // Level 4: counting down
        {
          const { playerId } = await session(4)
          players.push(playerId)
          await shot('8-counting-down')
          await fits('down')
        }
        // Level 6: the running sum, ten hops in two rows; each stretch is its
        // own run, so a wrong try is at a run's end: not held
        {
          const { playerId, content } = await session(6)
          players.push(playerId)
          await expect(s.locator('[data-component="counting-trail"]').first()).toHaveAttribute(
            'data-rows',
            '2'
          )
          await shot('9-two-rows')
          await fits('two-rows')
          const [a, b] = content.items
          if (b && b.run !== a.run) {
            await type(valueAt(content.runs[a.run], a.count) + 1)
            await enter()
            await expect(s.locator('[data-element="counting-struck"]')).toBeVisible()
            await expect(s.locator('[data-action="counting-set"]')).toHaveCount(0)
            await shot('10-wrong-run-end', false)
            await fits('wrong-run-end-two-rows')
            await onItem(b.itemId)
            await shot('11-next-run')
          }
        }
        // Level 9: zoomed with pips; then a wrong one with a four-digit number
        {
          const { playerId, content } = await session(9)
          players.push(playerId)
          const run = content.runs[content.items[0].run]
          const atFour = content.items.findIndex((i) => valueAt(run, i.count) >= 1000)
          for (let i = 0; i < content.items.length; i++) {
            const item = content.items[i]
            await onItem(item.itemId)
            if (i === 3) {
              await expect(s.locator('[data-component="counting-trail"]').first()).toHaveAttribute(
                'data-zoomed',
                'true'
              )
              await shot('12-zoomed-pips')
              await fits('zoomed')
            }
            if (i === atFour) {
              await type(valueAt(run, item.count) - 10)
              await enter()
              await expect(s).toHaveAttribute('data-stage', 'fix', { timeout: 15_000 })
              await shot('13-wrong-four-digits')
              await fits('wrong-big')
              break
            }
            await type(valueAt(run, item.count))
            await enter()
          }
        }
      } finally {
        for (const id of players) await request.delete(`/api/players/${id}`).catch(() => {})
      }
    })
  })
}
