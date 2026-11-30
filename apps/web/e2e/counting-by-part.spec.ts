/**
 * Counting by (counting by T12) in a real session: Abacus, the game break,
 * then three stretches at level 1 with the pace forced to 1 s an addition
 * (`paceOverride`), so the check-in timer comes due at its 20 s floor.
 *
 * Stretch 1: the set gate, the prompt; the timer asks "Where are you now?",
 * a value off the way is told where to be; then a check-in one too many,
 * the slip and C73. Stretch 2 opens on the set gate with the expected
 * value, and after the tap the prompt says it; a right check-in. Stretch 3
 * right. The stored first try carries the timed check-in with the server's
 * placement; the report's part row counts the part; a watcher's screen
 * shows the prompt as the kid sees it.
 *
 * Run twice: 390 wide on a touch phone (the on-screen keypad) and 1180 wide
 * with a keyboard. Each saves the six screens to COUNTING_SHOTS_DIR when set.
 *
 * Turns `practice_kinds.counting_by` on for the run and puts it back after.
 *
 *   PORT=3034 ~/.local/bin/agent-ops run -- npx playwright test e2e/counting-by-part.spec.ts
 */
import { type APIRequestContext, expect, type Page, test } from '@playwright/test'

const FLAG = 'practice_kinds.counting_by'
const SHOTS = process.env.COUNTING_SHOTS_DIR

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

/** A value no index of the stretch reaches */
function offTheWay(run: Run, item: Item) {
  const sign = run.direction === 'down' ? -1 : 1
  if (run.chain.shape === 'same' && run.chain.step === 1) return valueAt(run, item.count + 10)
  return valueAt(run, item.from + 2) - sign
}

/** Types the shown arithmetic problem's answer and waits for the server to store the try */
async function answerArithmetic(
  page: Page,
  request: APIRequestContext,
  playerId: string,
  planId: string,
  touch: boolean
) {
  await expect(page.locator('[data-component="active-session"]')).toHaveAttribute(
    'data-phase',
    'inputting',
    { timeout: 20000 }
  )
  const problem = page.locator('[data-component="vertical-problem"][data-status="active"]')
  await expect(problem).toBeVisible({ timeout: 15000 })
  const value = await problem.getAttribute('data-correct-answer')
  if (!value) throw new Error('No data-correct-answer on vertical problem')
  const before = (await getPlan(request, playerId, planId)).results.length
  await expect(page.locator('[data-element="outgoing-problem"]')).toHaveCount(0)
  if (touch) {
    // A right answer submits itself
    for (const digit of value) await keypad(page, digit)
  } else {
    const cells = problem.locator('[data-element="answer-cell"]')
    await expect(async () => {
      if ((await cells.count()) === 0) await page.keyboard.press(value[0])
      await expect(cells).not.toHaveCount(0, { timeout: 1000 })
    }).toPass({ timeout: 10000 })
    for (const digit of value.slice(1)) await page.keyboard.press(digit)
    if (await problem.isVisible()) await page.keyboard.press('Enter')
  }
  await expect
    .poll(async () => (await getPlan(request, playerId, planId)).results.length, {
      timeout: 15000,
    })
    .toBe(before + 1)
}

async function keypad(page: Page, key: string) {
  await page
    .locator(`[data-component="numeric-keypad"][data-layout="portrait"] [data-skbtn="${key}"]`)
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
 * Waits until the floating abacus button has stopped moving (it slides
 * 0.6 s when the keypad comes and goes): its animations that end finished
 * and its box the same on two animation frames in a row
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

// One flag, saved before the file's tests and put back after them all; the
// tests run one after another so neither can see the other's flag state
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
  test.describe(`Counting by in a session (T12), ${view.width} wide`, () => {
    test.setTimeout(240_000)
    test.use({
      viewport: { width: view.width, height: view.height },
      hasTouch: view.touch,
      isMobile: view.touch,
    })
    test('the gate, the prompt, a timed check-in off the way, a slip, the gate again → summary', async ({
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
        if (view.touch) await keypad(page, '{enter}')
        else await page.keyboard.press('Enter')
      }

      const created = await request.post('/api/debug/practice-session', {
        data: { preset: 'counting-by', paceOverride: 1 },
      })
      expect(created.ok(), await created.text()).toBeTruthy()
      const { playerId, sessionId, redirectUrl } = await created.json()
      try {
        const plan = await getPlan(request, playerId, sessionId)
        expect(plan.parts.map((p) => p.kind ?? 'arithmetic')).toEqual(['arithmetic', 'counting_by'])
        const content = plan.parts[1].content!
        expect(plan.parts[1].presentation).toBe('chain')
        expect(content.level).toBe(1)
        expect(content.secondsPerAddition).toBe(1)
        expect(content.items).toHaveLength(3)
        const [first, second, third] = content.items
        const runOf = (i: Item) => content.runs[i.run]
        const expectedOf = (i: Item) => valueAt(runOf(i), i.count)

        await page.goto(redirectUrl)
        await page.waitForLoadState('networkidle')
        // The watcher, on another tab (wide run only)
        const watcher = view.touch ? null : await context.newPage()
        if (watcher) await watcher.goto(`/practice/${playerId}/observe`)

        for (let i = 0; i < (plan.parts[0].slots?.length ?? 0); i++) {
          await answerArithmetic(page, request, playerId, sessionId, view.touch)
        }
        await throughBreak(page)
        const s = counting(page)
        await expect(s).toHaveAttribute('data-level', '1')

        // 1: the set gate (picture 1)
        await expect(s).toHaveAttribute('data-stage', 'gate', { timeout: 20000 })
        await expect(s).toHaveAttribute('data-listening', 'true')
        const start = valueAt(runOf(first), first.from)
        await expect(s.locator('[data-element="counting-gate"]')).toHaveText(
          `Set your abacus to ${start}.`
        )
        await shot('1-set-the-start')
        await s.locator('[data-action="counting-set"]').click()

        // The prompt (picture 2)
        await expect(s).toHaveAttribute('data-stage', 'prompt')
        await expect(s.locator('[data-element="counting-on"]')).toHaveText(`You're on ${start}.`)
        await shot('2-count-on-the-abacus')

        // The timer at its 20 s floor (picture 5)
        await expect(s).toHaveAttribute('data-stage', 'timed', { timeout: 30_000 })
        await expect(s.locator('[data-element="counting-timed"]')).toHaveText('Where are you now?')
        // No keypad on screen: a Submit button
        if (!view.touch) await expect(page.locator('[data-action="submit"]')).toBeVisible()
        await shot('5-timer-check-in')
        const off = offTheWay(runOf(first), first)
        await type(off)
        await enter()

        // Off the way (picture 6), then the prompt again
        await expect(s).toHaveAttribute('data-stage', 'timed-off')
        await expect(s.locator('[data-element="counting-timed-off"]')).toContainText(
          `${off} isn't on the way.`
        )
        await shot('6-timer-caught-a-slip')
        await s.locator('[data-action="counting-set"]').click()
        await expect(s).toHaveAttribute('data-stage', 'prompt')

        // One too many (picture 4)
        await s.locator('[data-action="counting-cue"]').click()
        await expect(s).toHaveAttribute('data-stage', 'entry')
        const tooMany = valueAt(runOf(first), first.count + 1)
        await type(tooMany)
        await enter()
        const slip = s.locator('[data-element="counting-slip"]')
        await expect(slip).toBeVisible({ timeout: 5000 })
        await expect(slip).toContainText('One too many.')
        await expect(slip).toContainText(`Set ${expectedOf(first)} and carry on.`)
        await shot('4-one-too-many')

        // 2: opens on the set gate with the expected value; after the tap the prompt says it
        await expect(s.locator('[data-element="problem-container"]')).toHaveAttribute(
          'data-item-id',
          second.itemId,
          { timeout: 15000 }
        )
        await expect(s).toHaveAttribute('data-stage', 'gate')
        await expect(s.locator('[data-element="counting-gate"]')).toHaveText(
          `Set your abacus to ${expectedOf(first)}.`
        )
        await s.locator('[data-action="counting-set"]').click()
        await expect(s.locator('[data-element="counting-on"]')).toHaveText(
          `You're on ${expectedOf(first)}.`
        )
        // The watcher sees the prompt as the kid does
        if (watcher) {
          const watched = watcher.locator('[data-component="counting-observer-view"]')
          await expect(watched.locator('[data-element="counting-on"]')).toHaveText(
            `You're on ${expectedOf(first)}.`,
            { timeout: 20_000 }
          )
          await expect(watched.locator('[data-element="counting-cue"]')).toHaveText(
            (await s.locator('[data-element="counting-cue"]').textContent()) ?? ''
          )
        }
        await s.locator('[data-action="counting-cue"]').click()
        await type(expectedOf(second))
        // The answer box with its value (picture 3)
        if (!view.touch) await expect(page.locator('[data-action="submit"]')).toBeEnabled()
        await shot('3-check-in-after-the-target')
        await enter()
        await expect(s.locator('[data-element="counting-on-track"]')).toBeVisible({
          timeout: 5000,
        })

        // 3: right after right: no gate
        await expect(s.locator('[data-element="problem-container"]')).toHaveAttribute(
          'data-item-id',
          third.itemId,
          { timeout: 15000 }
        )
        await expect(s).toHaveAttribute('data-stage', 'prompt')
        await s.locator('[data-action="counting-cue"]').click()
        await type(expectedOf(third))
        await enter()

        const summary = page.locator('[data-component="practice-summary-page"]')
        await expect(summary).toBeVisible({ timeout: 30_000 })

        // The stored tries: the server's verdicts, the slip, the timed check-in placed
        const server = await getPlan(request, playerId, sessionId)
        expect(server.status).toBe('completed')
        const tries = server.results.filter((r) => r.partNumber === 2)
        expect(tries.map((t) => [t.itemId, t.kind, t.isCorrect])).toEqual([
          [first.itemId, 'first', false],
          [second.itemId, 'first', true],
          [third.itemId, 'first', true],
        ])
        expect(tries[0].studentAnswer).toBe(tooMany)
        expect(tries[0].payload?.slip).toEqual({ slip: 'too-many', by: 1 })
        expect(tries[0].payload?.timed).toHaveLength(1)
        expect(tries[0].payload?.timed?.[0]).toMatchObject({
          value: off,
          placement: { on: false },
        })
        expect(tries[0].payload?.timed?.[0].atMs).toBeGreaterThanOrEqual(20_000)
        expect(tries[1].payload?.timed ?? []).toEqual([])
        expect(tries[1].payload?.item).toMatchObject({
          startValue: expectedOf(first),
          expected: expectedOf(second),
        })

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
