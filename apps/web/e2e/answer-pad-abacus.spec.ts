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
        expect(body.result?.answer).toBe(5)
        // The beads stop taking taps while the try is sent: the page carries
        // on (a bead's drag hook called only while the abacus took input
        // broke React's hooks, and the error screen took the page)
        await expect(page.getByText('Something Went Wrong')).toHaveCount(0)
        await expect(padAbacus(page)).toBeVisible()

        // Remembered on the device: a reload opens on the abacus
        expect(await page.evaluate(() => localStorage.getItem('abaci.answerPadFace'))).toBe(
          'abacus'
        )
        await page.reload()
        await expect(pad(page)).toHaveAttribute('data-face', 'abacus', { timeout: 20_000 })
        await expect(padAbacus(page)).toBeVisible({ timeout: 10_000 })
        await expect(page.getByText('Something Went Wrong')).toHaveCount(0)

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

test.describe("The try's record of its digits (A51)", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test('a digit the pad refuses, then the right answer: the stored try keeps the refusal', async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000)
    // 12 + 34: running totals 12 and 46, so after a 4 a 7 is refused
    const created = await page.request.post(
      '/api/debug/practice-session?kind=arithmetic&presentation=abacus',
      {
        data: { preset: 'minimal', breaks: false, overrideProblemTerms: TERMS },
      }
    )
    expect(created.ok(), await created.text()).toBeTruthy()
    const body = await created.json()
    const playerId = String(body.playerId)
    try {
      await page.goto(body.redirectUrl)
      const notice = page.locator('[data-component="abacus-notice-screen"]')
      const session = page.locator('[data-component="active-session"]')
      await expect(notice.or(session).first()).toBeVisible({ timeout: 20_000 })
      if (await notice.isVisible())
        await page.locator('[data-action="continue-abacus-notice"]').click()
      await expect(pad(page)).toHaveAttribute('data-enabled', 'true', { timeout: 20_000 })
      await expect(pad(page)).toHaveAttribute('data-face', 'keys')

      const key = (k: string) => pad(page).locator(`[data-key="${k}"]`).tap()
      await key('4')
      await expect.poll(() => typed(page)).toBe('4')
      await key('7')
      // Refused: nothing typed
      await expect.poll(() => typed(page)).toBe('4')
      await key('6')
      // 46 is the answer: sent at once
      await expect
        .poll(async () => (await getPlan(request, playerId, body.sessionId)).results.length, {
          timeout: 15_000,
        })
        .toBe(1)
      const [stored] = (await getPlan(request, playerId, body.sessionId)).results
      expect(stored.isCorrect).toBe(true)
      expect(stored.studentAnswer).toBe(46)
      expect(stored.payload?.entry).toEqual({
        refused: [{ step: 0, after: '4', digit: '7' }],
        backspaces: 0,
      })
    } finally {
      await request.delete(`/api/players/${playerId}`).catch(() => {})
    }
  })

  test('a try interrupted by a reload stores no record (it started again with the page)', async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000)
    const created = await page.request.post(
      '/api/debug/practice-session?kind=arithmetic&presentation=abacus',
      {
        data: { preset: 'minimal', breaks: false, overrideProblemTerms: TERMS },
      }
    )
    expect(created.ok(), await created.text()).toBeTruthy()
    const body = await created.json()
    const playerId = String(body.playerId)
    const ready = async () => {
      const notice = page.locator('[data-component="abacus-notice-screen"]')
      const session = page.locator('[data-component="active-session"]')
      await expect(notice.or(session).first()).toBeVisible({ timeout: 20_000 })
      if (await notice.isVisible())
        await page.locator('[data-action="continue-abacus-notice"]').click()
      await expect(pad(page)).toHaveAttribute('data-enabled', 'true', { timeout: 20_000 })
    }
    try {
      await page.goto(body.redirectUrl)
      await ready()
      const key = (k: string) => pad(page).locator(`[data-key="${k}"]`).tap()
      await key('4')
      await key('7') // refused
      await expect.poll(() => typed(page)).toBe('4')
      await page.reload()
      await ready()
      // The same problem, its record started again with the page
      await expect.poll(() => typed(page)).toBe('')
      await key('4')
      await key('6')
      await expect
        .poll(async () => (await getPlan(request, playerId, body.sessionId)).results.length, {
          timeout: 15_000,
        })
        .toBe(1)
      const [stored] = (await getPlan(request, playerId, body.sessionId)).results
      expect(stored.isCorrect).toBe(true)
      expect(stored.studentAnswer).toBe(46)
      expect(stored.payload?.entry).toBeUndefined()
    } finally {
      await request.delete(`/api/players/${playerId}`).catch(() => {})
    }
  })
})

test.describe('Which numbers help was used on (A52)', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test('beads at 12, ✓ opens help on "+ 34"; help put away, the beads answer 46: the stored try says [1]', async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000)
    const created = await page.request.post(
      '/api/debug/practice-session?kind=arithmetic&presentation=abacus',
      { data: { preset: 'minimal', breaks: false, overrideProblemTerms: TERMS } }
    )
    expect(created.ok(), await created.text()).toBeTruthy()
    const body = await created.json()
    const playerId = String(body.playerId)
    try {
      await page.goto(body.redirectUrl)
      const notice = page.locator('[data-component="abacus-notice-screen"]')
      const session = page.locator('[data-component="active-session"]')
      await expect(notice.or(session).first()).toBeVisible({ timeout: 20_000 })
      if (await notice.isVisible())
        await page.locator('[data-action="continue-abacus-notice"]').click()
      await expect(pad(page)).toHaveAttribute('data-enabled', 'true', { timeout: 20_000 })
      if ((await pad(page).getAttribute('data-face')) !== 'abacus') await swap(page).tap()
      await expect(padAbacus(page)).toBeVisible({ timeout: 10_000 })

      // The running total 12 on the beads; ✓ opens help on the second number
      await setBeads(page, 12)
      await pad(page).locator('[data-key="submit"]').tap()
      await expect(pad(page)).toHaveAttribute('data-face', 'help', { timeout: 10_000 })
      await expect(page.locator('[data-element="help-area"]')).toHaveAttribute(
        'data-help-term-index',
        '1'
      )
      // ✕ puts the help abacus away (help stays on); the kid's beads answer
      await pad(page).locator('[data-key="backspace"]').tap()
      await expect(pad(page)).toHaveAttribute('data-face', 'abacus')
      await setBeads(page, 40)
      await bead(page, 0, 'heaven').tap()
      await bead(page, 0, 'earth-pos-0').tap() // 46: the answer, sent at once
      await expect
        .poll(async () => (await getPlan(request, playerId, body.sessionId)).results.length, {
          timeout: 15_000,
        })
        .toBe(1)
      const [stored] = (await getPlan(request, playerId, body.sessionId)).results
      expect(stored.studentAnswer).toBe(46)
      expect(stored.usedOnScreenAbacus).toBe(true)
      expect(stored.payload?.helpedTerms).toEqual([1])
      // set on the beads: no record of the digits (A51)
      expect(stored.payload?.entry).toBeUndefined()
    } finally {
      await request.delete(`/api/players/${playerId}`).catch(() => {})
    }
  })
})

/** The number the pad's beads show, read off the beads themselves */
const beadsValue = (page: Page) =>
  pad(page)
    .locator('[data-element="answer-pad-abacus"]')
    .evaluate((root) => {
      let v = 0
      for (const el of root.querySelectorAll('[data-testid^="bead-place-"]')) {
        if (!el.classList.contains('active')) continue
        const m = /^bead-place-(\d+)-(heaven|earth)/.exec(el.getAttribute('data-testid') ?? '')
        if (m) v += (m[2] === 'heaven' ? 5 : 1) * 10 ** Number(m[1])
      }
      return v
    })

const bead = (page: Page, place: number, which: string) =>
  padAbacus(page).locator(`[data-testid="bead-place-${place}-${which}"]`)

/** One rod's beads: the heaven bead down, and how many earth beads up */
const rodOf = (page: Page, place: number) =>
  pad(page)
    .locator('[data-element="answer-pad-abacus"]')
    .evaluate(
      (root, p) => ({
        heaven:
          root
            .querySelector(`[data-testid="bead-place-${p}-heaven"]`)
            ?.classList.contains('active') ?? false,
        earth: [...root.querySelectorAll(`[data-testid^="bead-place-${p}-earth"]`)].filter((el) =>
          el.classList.contains('active')
        ).length,
      }),
      place
    )

/**
 * Moves the beads to show `target` by touch, a bead at a time and each
 * move seen before the next, highest rod first (so no number on the way
 * reads as a finished answer)
 */
async function setBeads(page: Page, target: number) {
  const rods = await padAbacus(page).locator('[data-testid$="-heaven"]').count()
  expect(String(target).length, `${target} fits ${rods} rods`).toBeLessThanOrEqual(rods)
  for (let place = rods - 1; place >= 0; place--) {
    const digit = Math.floor(target / 10 ** place) % 10
    const want = { heaven: digit >= 5, earth: digit % 5 }
    const now = await rodOf(page, place)
    if (now.heaven !== want.heaven) {
      await bead(page, place, 'heaven').tap()
      await expect.poll(async () => (await rodOf(page, place)).heaven).toBe(want.heaven)
    }
    if (now.earth !== want.earth) {
      const pos = want.earth > now.earth ? want.earth - 1 : want.earth
      await bead(page, place, `earth-pos-${pos}`).tap()
      await expect.poll(async () => (await rodOf(page, place)).earth).toBe(want.earth)
    }
  }
  await expect.poll(() => beadsValue(page)).toBe(target)
}

async function getPlan(request: APIRequestContext, playerId: string, planId: string) {
  const r = await request.get(`/api/curriculum/${playerId}/sessions/plans/${planId}`)
  expect(r.ok()).toBeTruthy()
  return (await r.json()).plan as {
    parts: {
      kind?: string
      slots?: { problem?: { answer: number } }[]
      content?: {
        level: number
        runs: {
          chain: { shape: 'same'; step: number } | { shape: 'running' }
          direction: 'up' | 'down'
          start: number
        }[]
        items: { itemId: string; run: number; from: number; count: number }[]
      }
    }[]
    results: {
      partNumber: number
      isCorrect: boolean
      studentAnswer: number
      usedOnScreenAbacus?: boolean
      payload?: { kind: string; entry?: unknown; helpedTerms?: unknown }
    }[]
  }
}

/** Counting by's chain value after `index` additions (CB2) */
function chainValue(
  run: {
    chain: { shape: 'same'; step: number } | { shape: 'running' }
    direction: 'up' | 'down'
    start: number
  },
  index: number
) {
  const sign = run.direction === 'down' ? -1 : 1
  return run.chain.shape === 'same'
    ? run.start + sign * run.chain.step * index
    : run.start + (sign * index * (index + 1)) / 2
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

test.describe("The pad's abacus face through a session (A44)", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  test.describe.configure({ mode: 'serial' })

  test('fresh beads each item; the part transition over the pad; Counting by holds the count and answers 0', async ({
    page,
    request,
  }) => {
    test.setTimeout(180_000)
    const FLAG = 'practice_kinds.counting_by'
    const before = await setFlag(request, FLAG, true)
    let playerId: string | undefined
    try {
      // Abacus (2 + 3, then the planner's), then Counting by at level 7: Take 1 to 10 back
      const created = await request.post('/api/debug/practice-session', {
        data: { preset: 'counting-by', breaks: false, countingAt: 7, overrideProblemTerms: [2, 3] },
      })
      expect(created.ok(), await created.text()).toBeTruthy()
      const body = await created.json()
      playerId = String(body.playerId)
      const plan = await getPlan(request, playerId, body.sessionId)
      expect(plan.parts.map((p) => p.kind ?? 'arithmetic')).toEqual(['arithmetic', 'counting_by'])
      const second = plan.parts[0].slots?.[1]?.problem?.answer
      expect(second).toBeDefined()
      const counting = plan.parts[1].content!
      expect(counting.level).toBe(7)

      await page.goto(body.redirectUrl)
      const notice = page.locator('[data-component="abacus-notice-screen"]')
      const session = page.locator('[data-component="active-session"]')
      await expect(notice.or(session).first()).toBeVisible({ timeout: 20_000 })
      if (await notice.isVisible())
        await page.locator('[data-action="continue-abacus-notice"]').click()
      await expect(pad(page)).toHaveAttribute('data-enabled', 'true', { timeout: 20_000 })
      await swap(page).tap()
      await expect(padAbacus(page)).toBeVisible({ timeout: 10_000 })

      // A right answer on the beads is sent at once; the next item's beads start at 0
      await expect.poll(() => beadsValue(page)).toBe(0)
      await setBeads(page, 5)
      await expect
        .poll(async () => (await getPlan(request, playerId!, body.sessionId)).results.length, {
          timeout: 15_000,
        })
        .toBe(1)
      await expect(pad(page)).toHaveAttribute('data-enabled', 'true', { timeout: 15_000 })
      await expect.poll(() => beadsValue(page)).toBe(0)
      expect(await typed(page)).toBe('')
      await setBeads(page, second!)

      // The part transition covers the whole pad on its abacus face: its
      // Continue is the thing under a finger, and a tap where the beads are
      // reaches the transition and moves nothing
      const transition = page.locator('[data-component="part-transition-screen"]')
      await expect(transition).toBeVisible({ timeout: 20_000 })
      await expect(pad(page)).toHaveAttribute('data-face', 'abacus')
      const continueButton = transition.locator('[data-action="skip-transition"]')
      const shown = await beadsValue(page)
      const beadBox = (await bead(page, 0, 'heaven').boundingBox())!
      const at = { x: beadBox.x + beadBox.width / 2, y: beadBox.y + beadBox.height / 2 }
      const buttonBox = (await continueButton.boundingBox())!
      const go = { x: buttonBox.x + buttonBox.width / 2, y: buttonBox.y + buttonBox.height / 2 }
      const under = await page.evaluate(
        ({ at, go }) => ({
          beads:
            document
              .elementFromPoint(at.x, at.y)
              ?.closest('[data-component="part-transition-screen"]') != null,
          go:
            document.elementFromPoint(go.x, go.y)?.closest('[data-action="skip-transition"]') !=
            null,
        }),
        { at, go }
      )
      expect(under, 'the transition over the beads, Continue under its own centre').toEqual({
        beads: true,
        go: true,
      })
      await page.touchscreen.tap(at.x, at.y)
      expect(await beadsValue(page)).toBe(shown)
      await page.touchscreen.tap(go.x, go.y)
      await expect(transition).toHaveCount(0, { timeout: 10_000 })
      if (await notice.isVisible())
        await page.locator('[data-action="continue-abacus-notice"]').click()

      // Counting by: the beads start at the stretch's start, the box empty
      const item = counting.items[0]
      const run = counting.runs[item.run]
      const start = chainValue(run, item.from)
      const landing = chainValue(run, item.count)
      expect(landing).toBe(0)
      const s = page.locator('[data-component="active-session"][data-kind="counting_by"]')
      await expect(s).toHaveAttribute('data-listening', 'true', { timeout: 20_000 })
      await expect.poll(() => beadsValue(page)).toBe(start)
      await expect(s.locator('[data-element="counting-answer-digits"]')).toHaveCount(0)

      // Untouched, ✓ answers nothing (as the keys' ✓ on an empty box)
      await pad(page).locator('[data-key="submit"]').tap()
      await expect(s.locator('[data-element="counting-marker"]')).toHaveCount(0)
      expect((await getPlan(request, playerId, body.sessionId)).results.length).toBe(2)

      // A check-in on the way from the beads: the box clears, the beads stay put
      const onTheWay = chainValue(run, item.from + 1)
      await setBeads(page, onTheWay)
      await pad(page).locator('[data-key="submit"]').tap()
      await expect(s.locator('[data-element="counting-marker"]')).toHaveAttribute(
        'data-at',
        String(onTheWay)
      )
      await expect(s.locator('[data-element="counting-answer-digits"]')).toHaveCount(0)
      expect(await beadsValue(page)).toBe(onTheWay)

      // Down to 0 on the beads, and ✓: the try is 0, and right
      await setBeads(page, 0)
      const sent = page.waitForRequest(
        (r) => r.method() === 'PATCH' && (r.postData() ?? '').includes('"record_try"'),
        { timeout: 20_000 }
      )
      await pad(page).locator('[data-key="submit"]').tap()
      expect(JSON.parse((await sent).postData() ?? '{}').result?.answer).toBe(0)
      await expect
        .poll(
          async () =>
            (await getPlan(request, playerId!, body.sessionId)).results.filter(
              (r) => r.partNumber === 2
            ),
          { timeout: 15_000 }
        )
        .toMatchObject([{ isCorrect: true, studentAnswer: 0 }])

      // The next stretch: the beads at its start again
      const next = counting.items[1]
      if (next) {
        await expect(s).toHaveAttribute('data-listening', 'true', { timeout: 20_000 })
        await expect
          .poll(() => beadsValue(page), { timeout: 15_000 })
          .toBe(chainValue(counting.runs[next.run], next.from))
      }
    } finally {
      if (playerId) await request.delete(`/api/players/${playerId}`).catch(() => {})
      await setFlag(request, FLAG, before)
    }
  })

  test('Divide on the beads: two quick taps both count; quotient, ⌫ back to it, remainder; fresh beads next', async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000)
    const FLAG = 'practice_kinds.divide'
    const before = await setFlag(request, FLAG, true)
    let playerId: string | undefined
    try {
      const created = await request.post('/api/debug/practice-session', {
        data: { preset: 'divide', level: 5, rods: 4 },
      })
      expect(created.ok(), await created.text()).toBeTruthy()
      const body = await created.json()
      playerId = String(body.playerId)
      const plan = (await getPlan(request, playerId, body.sessionId)) as unknown as {
        parts: { content: { items: { itemId: string; dividend: number; divisor: number }[] } }[]
      }
      const items = new Map(plan.parts[0].content.items.map((i) => [i.itemId, i]))

      await page.goto(body.redirectUrl)
      const s = page.locator('[data-component="active-session"][data-kind="divide"]')
      await expect(s).toHaveAttribute('data-listening', 'true', { timeout: 20_000 })
      await swap(page).tap()
      await expect(padAbacus(page)).toBeVisible({ timeout: 10_000 })
      const box = (which: 'quotient' | 'remainder') =>
        s.locator(`[data-element="divide-${which}-box"]`).last()
      const itemId =
        (await s.locator('[data-element="problem-container"]').getAttribute('data-item-id')) ?? ''
      const item = items.get(itemId)!
      const quotient = Math.floor(item.dividend / item.divisor)
      const remainder = item.dividend % item.divisor

      // Two taps back to back (the heaven bead, then an earth bead): both
      // count, and the beads never step back on the way
      await page.evaluate(() => {
        const root = document.querySelector('[data-element="answer-pad-abacus"]')!
        const read = () => {
          let v = 0
          for (const el of root.querySelectorAll('[data-testid^="bead-place-"]')) {
            if (!el.classList.contains('active')) continue
            const m = /^bead-place-(\d+)-(heaven|earth)/.exec(el.getAttribute('data-testid') ?? '')
            if (m) v += (m[2] === 'heaven' ? 5 : 1) * 10 ** Number(m[1])
          }
          return v
        }
        const seen = [read()]
        new MutationObserver(() => {
          const v = read()
          if (v !== seen[seen.length - 1]) seen.push(v)
        }).observe(root, { subtree: true, attributes: true, attributeFilter: ['class'] })
        ;(window as unknown as { __beads: number[] }).__beads = seen
      })
      await bead(page, 0, 'heaven').tap()
      await bead(page, 0, 'earth-pos-0').tap()
      await expect.poll(() => beadsValue(page)).toBe(6)
      await expect(box('quotient')).toHaveText('6')
      const seen = await page.evaluate(() => (window as unknown as { __beads: number[] }).__beads)
      console.log(`beads seen on two quick taps: ${seen.join(' → ')}`)
      expect(seen).toEqual([0, 5, 6])
      // ⌫ clears it
      await pad(page).locator('[data-key="backspace"]').tap()
      await expect.poll(() => beadsValue(page)).toBe(0)
      await expect(box('quotient')).toHaveText('')

      // The quotient on the beads; ✓ moves to the remainder box, its beads at 0
      await setBeads(page, quotient)
      await expect(box('quotient')).toHaveText(String(quotient))
      await pad(page).locator('[data-key="submit"]').tap()
      await expect(box('remainder')).toHaveAttribute('data-focused', 'true')
      await expect.poll(() => beadsValue(page)).toBe(0)
      // ⌫ on the empty remainder steps back to the quotient, as the keys' ⌫ does
      await pad(page).locator('[data-key="backspace"]').tap()
      await expect(box('quotient')).toHaveAttribute('data-focused', 'true')
      await expect.poll(() => beadsValue(page)).toBe(quotient)
      await expect(box('quotient')).toHaveText(String(quotient))
      await pad(page).locator('[data-key="submit"]').tap()
      await expect(box('remainder')).toHaveAttribute('data-focused', 'true')
      // The remainder (a 0 moved down to from 1)
      if (remainder === 0) await setBeads(page, 1)
      await setBeads(page, remainder)
      await expect(box('remainder')).toHaveText(String(remainder))
      await pad(page).locator('[data-key="submit"]').tap()
      await expect
        .poll(async () => (await getPlan(request, playerId!, body.sessionId)).results, {
          timeout: 15_000,
        })
        .toMatchObject([{ isCorrect: true, studentAnswer: quotient }])

      // The next item: the beads start at 0
      await expect(s).toHaveAttribute('data-listening', 'true', { timeout: 20_000 })
      await expect(s.locator('[data-element="outgoing-problem"]')).toHaveCount(0)
      await expect.poll(() => beadsValue(page)).toBe(0)
      await expect(box('quotient')).toHaveText('')
    } finally {
      if (playerId) await request.delete(`/api/players/${playerId}`).catch(() => {})
      await setFlag(request, FLAG, before)
    }
  })
})
