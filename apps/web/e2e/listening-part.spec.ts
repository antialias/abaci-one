/**
 * Listening (practice-kinds K10, A36) in a real session: Abacus, the game
 * break, then Listening at level 3 (three numbers, slowly) built directly
 * by the dev route. The one-tap card first; then each number said on the
 * page's own audio clock (the clips answered here with a generated tone
 * padded with silence, as the real clips are laid out), the ear and its
 * dots on screen and never a number; the answer only after the last word;
 * one wrong total, fixed in the retry round, which says it again; a pause
 * mid-speech, after which the item is said again from its first number
 * (one replay). The server judges every try and stores the part's level
 * and pacing, and the screen's replays and `spoke: 'clips'`; the summary
 * names the part.
 *
 * A Listening item reaches 'done' only through its sources' `ended`
 * events, so reaching it at all shows headless Chromium's audio clock runs.
 *
 * Turns `practice_kinds.listening` on for the run and puts it back after
 * (off when it had no row: none is left enabled).
 *
 *   BASE_URL=http://localhost:3032 npx playwright test listening-part --workers=1
 */
import { type APIRequestContext, expect, type Page, test } from '@playwright/test'

const FLAG = 'practice_kinds.listening'

interface Slot {
  problem: { terms: number[]; answer: number }
}
interface Part {
  kind?: string
  presentation?: string
  level?: number
  pacing?: { gapMs: number; perTermMs: number }
  slots?: Slot[]
}
interface Result {
  partNumber: number
  isCorrect: boolean
  studentAnswer: number
  problem: { terms: number[]; answer: number }
  kind?: 'first' | 'retry' | 'do_over'
  payload?: {
    kind?: string
    presentation?: string
    level?: number
    pacing?: { gapMs: number; perTermMs: number }
    replays?: number
    spoke?: string
  }
}
interface Plan {
  id: string
  status: string
  parts: Part[]
  results: Result[]
  breaks?: { afterPartIndex: number }[]
}

/** What the item showed, one entry each time it changed */
interface Seen {
  step: string | null
  said: string | null
  /** The item's own text while a number was being said */
  text: string | null
  covered: boolean
}

let flagBefore: { exists: boolean; enabled: boolean } = { exists: false, enabled: false }

async function setFlag(request: APIRequestContext, enabled: boolean) {
  const list = await request.get('/api/admin/feature-flags')
  expect(list.ok(), await list.text()).toBeTruthy()
  const { flags } = (await list.json()) as { flags: { key: string; enabled: boolean }[] }
  const existing = flags.find((f) => f.key === FLAG)
  const r = existing
    ? await request.patch(`/api/admin/feature-flags/${FLAG}`, { data: { enabled } })
    : await request.post('/api/admin/feature-flags', { data: { key: FLAG, enabled } })
  expect(r.ok(), await r.text()).toBeTruthy()
  return existing ? { exists: true, enabled: existing.enabled } : { exists: false, enabled: false }
}

/**
 * Put the flag back as it was: off when no row was there. Migration 0151
 * seeds every practice-kind flag's row (off), so a run never deletes one;
 * no practice-kind flag is left enabled that was not before.
 */
async function restoreFlag(request: APIRequestContext) {
  const r = await request.patch(`/api/admin/feature-flags/${FLAG}`, {
    data: { enabled: flagBefore.enabled },
  })
  expect(r.ok(), await r.text()).toBeTruthy()
}

async function getPlan(request: APIRequestContext, playerId: string, planId: string) {
  const r = await request.get(`/api/curriculum/${playerId}/sessions/plans/${planId}`)
  expect(r.ok()).toBeTruthy()
  return (await r.json()).plan as Plan
}

/** A mono 16-bit WAV: `before` s of silence, `word` s of a 330 Hz tone, `after` s of silence */
function toneWav(before = 0.3, word = 0.5, after = 1.0, rate = 22050): Buffer {
  const n = (s: number) => Math.round(s * rate)
  const samples = n(before) + n(word) + n(after)
  const out = Buffer.alloc(44 + samples * 2)
  out.write('RIFF', 0)
  out.writeUInt32LE(36 + samples * 2, 4)
  out.write('WAVE', 8)
  out.write('fmt ', 12)
  out.writeUInt32LE(16, 16)
  out.writeUInt16LE(1, 20)
  out.writeUInt16LE(1, 22)
  out.writeUInt32LE(rate, 24)
  out.writeUInt32LE(rate * 2, 28)
  out.writeUInt16LE(2, 32)
  out.writeUInt16LE(16, 34)
  out.write('data', 36)
  out.writeUInt32LE(samples * 2, 40)
  for (let i = 0; i < n(word); i++) {
    const v = Math.round(0.5 * 32767 * Math.sin((2 * Math.PI * 330 * i) / rate))
    out.writeInt16LE(v, 44 + (n(before) + i) * 2)
  }
  return out
}

/**
 * The site's voice chain is onyx then the browser's speech, onyx has every
 * number clip, and each clip is the tone. Returns the clips asked for.
 */
async function serveClips(page: Page) {
  const asked: string[] = []
  const wav = toneWav()
  await page.route('**/api/settings/voice-chain', (route) =>
    route.fulfill({
      json: { voiceChain: [{ type: 'pregenerated', name: 'onyx' }, { type: 'browser-tts' }] },
    })
  )
  const ids = [
    ...Array.from({ length: 21 }, (_, i) => `number-${i}`),
    ...[30, 40, 50, 60, 70, 80, 90].map((t) => `number-${t}`),
    'number-hundred',
    'operator-minus',
  ]
  await page.route('**/api/audio/collected-clips/manifest**', (route) =>
    route.fulfill({ json: { clipIdsByVoice: { onyx: ids } } })
  )
  await page.route('**/api/audio/clips/**', (route) => {
    asked.push(new URL(route.request().url()).pathname)
    return route.fulfill({ body: wav, contentType: 'audio/wav' })
  })
  return asked
}

/** Records every change of the item, before the page's own code runs */
async function watchListening(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __heard: Seen[] }
    w.__heard = []
    const read = (): Seen => {
      const root = document.querySelector(
        '[data-component="active-session"][data-presentation="listening"]'
      )
      const step = root?.getAttribute('data-listening') ?? null
      return {
        step,
        said: root?.getAttribute('data-said') ?? null,
        text:
          step === 'speaking' || step === 'between' || step === 'lead'
            ? (root?.querySelector('[data-element="problem-container"]')?.textContent ?? '')
            : null,
        covered: !!document.querySelector(
          '[data-component="part-transition-screen"], [data-component="abacus-notice-screen"], [data-component="game-break-screen"], [data-component="session-paused-modal"]'
        ),
      }
    }
    const note = () => {
      const now = read()
      const last = w.__heard[w.__heard.length - 1]
      if (
        !last ||
        last.step !== now.step ||
        last.said !== now.said ||
        last.text !== now.text ||
        last.covered !== now.covered
      )
        w.__heard.push(now)
    }
    new MutationObserver(note).observe(document, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    })
  })
}

const seenSoFar = (page: Page) =>
  page.evaluate(() => (window as unknown as { __heard: Seen[] }).__heard.slice())

/** The record of the next try, from the page's own request */
function nextTry(page: Page, planId: string) {
  return page.waitForResponse(
    (r) =>
      r.request().method() === 'PATCH' &&
      r.url().endsWith(`/sessions/plans/${planId}`) &&
      (r.request().postData() ?? '').includes('"record_try"'),
    { timeout: 20_000 }
  )
}

/** Types the shown arithmetic problem's answer and waits for the server to store the try */
async function answerArithmetic(page: Page, planId: string) {
  const problem = page.locator('[data-component="vertical-problem"][data-status="active"]')
  await expect(problem).toBeVisible({ timeout: 20000 })
  const value = await problem.getAttribute('data-correct-answer')
  if (!value) throw new Error('No data-correct-answer on vertical problem')
  await expect(page.locator('[data-element="outgoing-problem"]')).toHaveCount(0)
  const stored = nextTry(page, planId)
  const cells = problem.locator('[data-element="answer-cell"]')
  await expect(async () => {
    if ((await cells.count()) === 0) await page.keyboard.press(value[0])
    await expect(cells).not.toHaveCount(0, { timeout: 1000 })
  }).toPass({ timeout: 10000 })
  for (const digit of value.slice(1)) await page.keyboard.press(digit)
  if (await problem.isVisible()) await page.keyboard.press('Enter')
  expect((await stored).ok()).toBeTruthy()
}

const session = (page: Page) =>
  page.locator('[data-component="active-session"][data-presentation="listening"]')

/** Waits for this item's numbers to be said, then types its total (right, or one more) */
async function answerListening(page: Page, planId: string, right: boolean, last = false) {
  const s = session(page)
  await expect(s.locator('[data-element="outgoing-problem"]')).toHaveCount(0, { timeout: 15000 })
  await expect(s).not.toHaveAttribute('data-listening', 'done', { timeout: 15000 })
  // Keys while it speaks are ignored: no answer box yet
  await expect(s).toHaveAttribute('data-listening', /lead|speaking|between/, { timeout: 15000 })
  await page.keyboard.press('9')
  await expect(s.locator('[data-element="listening-answer"]')).toHaveCount(0)
  // Done only from the audio clock's ended events
  await expect(s).toHaveAttribute('data-listening', 'done', { timeout: 30000 })
  const item = s.locator('[data-element="problem-container"]')
  const value = Number(await item.getAttribute('data-correct-answer'))
  const answer = item.locator('[data-element="listening-answer"]')
  await expect(answer).toHaveText('')
  const typed = String(right ? value : value + 1)
  await expect(async () => {
    if (((await answer.textContent()) ?? '').trim() === '') await page.keyboard.press(typed[0])
    await expect(answer).toHaveText(typed[0], { timeout: 1000 })
  }).toPass({ timeout: 10000 })
  for (const digit of typed.slice(1)) await page.keyboard.press(digit)
  await expect(answer).toHaveText(typed)
  const stored = nextTry(page, planId)
  await page.keyboard.press('Enter')
  expect((await stored).ok()).toBeTruthy()
  if (!last) {
    await expect(
      s
        .locator(
          `[data-element="listening-answer"][data-verdict="${right ? 'correct' : 'incorrect'}"]`
        )
        .first()
    ).toBeVisible({ timeout: 15000 })
  }
  return value
}

test.describe('Listening in a session (K10)', () => {
  test.describe.configure({ mode: 'serial' })
  test.setTimeout(240_000)
  let playerId = ''

  test.beforeAll(async ({ request }) => {
    flagBefore = await setFlag(request, true)
  })
  test.afterAll(async ({ request }) => {
    await restoreFlag(request)
    if (playerId) await request.delete(`/api/players/${playerId}`).catch(() => {})
  })

  test('abacus → break → card → Listening at level 3, one wrong, a pause → summary', async ({
    page,
    request,
  }) => {
    const asked = await serveClips(page)
    await watchListening(page)
    const created = await request.post('/api/debug/practice-session', {
      data: { preset: 'listening' },
    })
    expect(created.ok(), await created.text()).toBeTruthy()
    const { sessionId, redirectUrl, playerId: kid } = await created.json()
    playerId = kid

    const plan = await getPlan(request, playerId, sessionId)
    expect(plan.parts.map((p) => p.presentation)).toEqual(['abacus', 'listening'])
    const listening = plan.parts[1]
    expect(listening).toMatchObject({ level: 3, pacing: { gapMs: 1200, perTermMs: 2100 } })
    expect(listening.slots).toHaveLength(2)
    for (const s of listening.slots ?? []) expect(s.problem.terms).toHaveLength(3)

    await page.goto(redirectUrl)
    await page.waitForLoadState('networkidle')
    for (let i = 0; i < (plan.parts[0].slots?.length ?? 0); i++) {
      await answerArithmetic(page, sessionId)
    }

    await expect(page.locator('[data-component="part-transition-screen"]')).toBeVisible({
      timeout: 15000,
    })
    await page.locator('[data-action="skip-transition"]').click()
    await expect(page.locator('[data-component="game-break-screen"]')).toBeVisible({
      timeout: 15000,
    })
    await page.locator('[data-action="skip-break"]').click()
    const notice = page.locator('[data-component="abacus-notice-screen"]')
    await expect(notice).toBeVisible({ timeout: 15000 })
    await page.locator('[data-action="continue-abacus-notice"]').click()

    // The card (C60); nothing said until the tap
    const card = page.locator('[data-element="listening-card"]')
    await expect(card).toHaveAttribute('data-status', 'card', { timeout: 15000 })
    await expect(card).toContainText('Ready to listen?')
    await expect(card).toContainText('Turn the sound up, then tap.')
    expect(asked).toEqual([])
    await page.locator('[data-action="listening-start"]').click()
    await expect(card).toHaveCount(0, { timeout: 15000 })
    // Each clip fetched once, from onyx
    expect(asked.length).toBeGreaterThan(0)
    for (const path of asked) expect(path).toMatch(/^\/api\/audio\/clips\/onyx\//)
    expect(new Set(asked).size).toBe(asked.length)

    // Item 1 wrong; item 2 paused mid-speech, then right; item 1 again in the retry round
    const first = await answerListening(page, sessionId, false)

    const s = session(page)
    await expect(s).not.toHaveAttribute('data-listening', 'done', { timeout: 15000 })
    // Mid-speech: a number said and the last not yet (on the page's own mutations)
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const midSpeech = () => {
            const step = document
              .querySelector('[data-component="active-session"][data-presentation="listening"]')
              ?.getAttribute('data-listening')
            return step === 'speaking' || step === 'between'
          }
          if (midSpeech()) return resolve()
          const watch = new MutationObserver(() => {
            if (!midSpeech()) return
            watch.disconnect()
            resolve()
          })
          watch.observe(document, { subtree: true, attributes: true, childList: true })
        })
    )
    await page.locator('[data-element="session-controls"]').click()
    await page.getByRole('menuitem', { name: /Pause/ }).click()
    const paused = page.locator('[data-component="session-paused-modal"]')
    await expect(paused).toBeVisible({ timeout: 10000 })
    await expect(s).toHaveAttribute('data-listening', 'idle')
    await paused.getByText('Keep Going!').click()
    await expect(paused).toHaveCount(0)
    await expect(s).toHaveAttribute('data-said', '0')
    const second = await answerListening(page, sessionId, true)

    await expect(page.locator('[data-element="retry-indicator"]')).toBeVisible({
      timeout: 15000,
    })
    const again = await answerListening(page, sessionId, true, true)
    expect(again).toBe(first)

    // Never a digit in the item while its numbers were said; nothing said under a cover
    const seen = await seenSoFar(page)
    const spoken = seen.filter((e) => e.text !== null)
    expect(spoken.length).toBeGreaterThan(0)
    for (const e of spoken) expect(e.text).not.toMatch(/\d/)
    expect(seen.filter((e) => e.covered && e.step === 'speaking')).toEqual([])
    // The pause stopped it at once and it started again from the first number
    const pausedAt = seen.findIndex((e) => e.covered && e.step === 'idle')
    expect(pausedAt).toBeGreaterThan(0)
    expect(seen.slice(pausedAt).find((e) => !e.covered && e.step !== 'idle')).toMatchObject({
      step: 'lead',
      said: '0',
    })

    await expect(page.locator('[data-component="practice-summary-page"]')).toBeVisible({
      timeout: 30_000,
    })
    const server = await getPlan(request, playerId, sessionId)
    expect(server.status).toBe('completed')

    const tries = server.results.filter((r) => r.partNumber === 2)
    expect(tries.map((t) => [t.kind, t.isCorrect])).toEqual([
      ['first', false],
      ['first', true],
      ['retry', true],
    ])
    for (const t of tries) {
      expect(t.payload).toMatchObject({
        kind: 'arithmetic',
        presentation: 'listening',
        level: 3,
        pacing: { gapMs: 1200, perTermMs: 2100 },
        spoke: 'clips',
      })
      expect(t.isCorrect).toBe(t.studentAnswer === t.problem.answer)
    }
    expect(tries.map((t) => t.payload?.replays)).toEqual([0, 1, 0])
    expect(tries[0].studentAnswer).toBe(first + 1)
    expect(tries[1].problem.answer).toBe(second)

    const report = await request.get(
      `/api/curriculum/${playerId}/sessions/plans/${sessionId}/report`
    )
    expect(report.ok()).toBeTruthy()
    const { parts } = (await report.json()).report as { parts: Record<string, unknown>[] }
    expect(parts[1]).toMatchObject({
      kind: 'arithmetic',
      presentation: 'listening',
      problems: 2,
      tries: 3,
      firstTryCorrect: 1,
      fixedInRetries: 1,
      unresolved: 0,
    })
    const summary = page.locator('[data-component="practice-summary-page"]')
    await expect(summary).toContainText('Listening')
    await summary.getByText(/All Session Problems/).click()
    const section = summary.locator('[data-section="part-2"]')
    await expect(section.locator('h3')).toContainText('Listening')
    await expect(section.locator('h3')).toContainText('(2 problems)')
  })
})
