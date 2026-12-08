/**
 * The kid's report card (practice-kinds A58) on a fake server: the four
 * first-glance states, one tap (the five lines), two taps (where a line
 * comes from), Show me how, "Make it the focus" → PUT and Undo → DELETE,
 * hidden without the start-session right, and what a focus session held
 * afterwards (leaned, could not lean). Made-up kids and names only.
 */

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { KidReportResponse } from '@/hooks/useKidReport'
import { KIDS } from '@/lib/curriculum/kid-report/__tests__/made-up-kids'
import type { SessionLean } from '@/lib/curriculum/kid-report/lean'
import { kidReportAsOf } from '@/lib/curriculum/kid-report/reading'
import { KidReportCard } from '../KidReportCard'

const MOVE = 'tenComplements.7=10-3'

const server = {
  answer: null as KidReportResponse | null,
  calls: [] as { method: string; path: string; body?: unknown }[],
}

vi.mock('@/lib/queryClient', () => ({
  api: async (path: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    server.calls.push({
      method,
      path,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    })
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 })
    if (path.endsWith('/next-session-focus') && method === 'PUT') {
      const { skillId } = JSON.parse(String(init?.body))
      const focus = {
        id: 'req-new',
        skillId,
        requestedBy: 'u',
        requestedAt: new Date().toISOString(),
      }
      server.answer = { ...server.answer!, focusRequest: focus }
      return json({ focus })
    }
    if (path.endsWith('/next-session-focus') && method === 'DELETE') {
      server.answer = { ...server.answer!, focusRequest: null }
      return json({ cleared: true })
    }
    if (path.includes('/report')) return json(server.answer)
    return new Response('{}', { status: 404 })
  },
}))

function answerFor(
  kid: keyof typeof KIDS,
  extra: Partial<KidReportResponse> = {}
): KidReportResponse {
  const sessions = KIDS[kid]()
  const last = Math.max(...sessions.map((s) => s.completedAt ?? 0))
  // JSON round trip: what the route sends
  const report = JSON.parse(JSON.stringify(kidReportAsOf(sessions, last)))
  return { report, focusRequest: null, lastLean: null, timeZone: 'UTC', canStart: true, ...extra }
}

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <KidReportCard studentId="kid" studentName="Pip" />
    </QueryClientProvider>
  )
}

const headline = async () =>
  (
    await waitFor(() => {
      const h = document.querySelector('[data-element="headline"]')
      expect(h).not.toBeNull()
      return h as HTMLElement
    })
  ).textContent
const q = (sel: string) => document.querySelector(sel) as HTMLElement | null

function lean(leaned: boolean): SessionLean {
  return leaned
    ? {
        id: 'req-1',
        skillId: MOVE,
        leaned: true,
        parts: [
          { part: 'arithmetic:abacus', type: 'abacus', leaned: true },
          { part: 'arithmetic:linear', type: 'linear', leaned: false, reason: 'not-open' },
        ],
        tries: { answered: 10, neededMove: 6, neededMoveRight: 4 },
      }
    : {
        id: 'req-1',
        skillId: MOVE,
        leaned: false,
        parts: [{ part: 'arithmetic:linear', type: 'linear', leaned: false, reason: 'not-open' }],
        tries: { answered: 0, neededMove: 0, neededMoveRight: 0 },
      }
}

beforeEach(() => {
  server.calls = []
})

describe('the first glance, four states', () => {
  it('a move stands out: the headline, Practise it, its picture, Make it the focus, five marks', async () => {
    server.answer = answerFor('stuckOnOneMove')
    show()
    expect(await headline()).toBe('Pip is stuck on one move.')
    expect(q('[data-element="next-session"]')?.textContent).toContain(
      "Practise it: Adding 7 when there's no room"
    )
    expect(q('[data-element="next-picture"]')?.textContent).toContain('3 + 7:')
    expect(q('[data-action="make-it-the-focus"]')).not.toBeNull()
    expect(document.querySelectorAll('[data-mark-of]')).toHaveLength(5)
    expect([...document.querySelectorAll('[data-mark-of]')].map((m) => m.textContent)).toEqual([
      'Moves',
      'Right',
      'Steady',
      'Quick',
      'Memory',
    ])
  })

  it('a line leads: its advice and why, no Make it the focus', async () => {
    server.answer = answerFor('slow')
    show()
    expect(await headline()).toBe('Pip: one thing to watch, answering quickly.')
    expect(q('[data-element="next-session"]')?.textContent).toContain('Why: Asking a kid to hurry')
    expect(q('[data-action="make-it-the-focus"]')).toBeNull()
  })

  it('nothing to change', async () => {
    server.answer = answerFor('steadyAccurate')
    show()
    expect(await headline()).toBe('Pip is on track. Nothing to change.')
    expect(q('[data-element="next-session"]')?.textContent).toContain('Nothing to fix')
  })

  it('too soon', async () => {
    server.answer = answerFor('brandNew')
    show()
    expect(await headline()).toBe('Too soon to say. Pip has practised twice.')
    expect(q('[data-element="next-session"]')?.textContent).toContain(
      'Not enough practice yet to pick one thing.'
    )
  })
})

describe('one tap and two taps', () => {
  it('the marks open the five lines, "Read from…" at the top; a line opens where it comes from', async () => {
    server.answer = answerFor('stuckOnOneMove')
    show()
    await headline()
    fireEvent.click(q('[data-action="open-lines"]')!)
    expect(q('[data-element="read-from"]')?.textContent).toMatch(/^Read from this kid's last/)
    const lines = [...document.querySelectorAll('[data-line]')].map((l) =>
      l.getAttribute('data-line')
    )
    expect(lines).toEqual(['knowsTheMoves', 'getsItRight', 'steady', 'quick', 'holdsNumbers'])

    fireEvent.click(q('[data-line="knowsTheMoves"] [data-action="where-from"]')!)
    expect(q('[data-component="kid-report"]')?.dataset.depth).toBe('from')
    const row = q('[data-element="gaps"] [data-stands-out="true"]')
    expect(row?.textContent).toContain("Adding 7 when there's no room")
    const m = server.answer.report.knowsTheMoves.standingOut[0]
    expect(row?.textContent).toContain(`${m.with.right} of ${m.with.of}`)
    expect(q('[data-element="halves"]')?.textContent).toContain('Newer 10 sessions')

    fireEvent.click(q('[data-action="back-to-lines"]')!)
    fireEvent.click(q('[data-action="back-to-glance"]')!)
    expect(await headline()).toBe('Pip is stuck on one move.')
  })

  it('Steady names its off days', async () => {
    server.answer = answerFor('offDays')
    show()
    await headline()
    fireEvent.click(q('[data-action="open-lines"]')!)
    fireEvent.click(q('[data-line="steady"] [data-action="where-from"]')!)
    expect(document.querySelectorAll('[data-element="off-day"]')).toHaveLength(5)
  })

  it('Show me how opens the move card', async () => {
    server.answer = answerFor('stuckOnOneMove')
    show()
    await headline()
    expect(q('[data-component="move-card"]')).toBeNull()
    fireEvent.click(q('[data-action="show-me-how"]')!)
    const card = q('[data-component="move-card"]')
    expect(card?.textContent).toContain("Adding when there's no room")
    expect(card?.textContent).toContain('No room for 7? Ten on, 3 off.')
    expect(card?.querySelectorAll('[data-testid="abacus-static"]').length).toBeGreaterThan(1)
  })
})

describe('Make it the focus', () => {
  it('the press sends PUT with the move; Undo sends DELETE', async () => {
    server.answer = answerFor('stuckOnOneMove')
    show()
    await headline()
    await act(async () => {
      fireEvent.click(q('[data-action="make-it-the-focus"]')!)
    })
    await waitFor(() => expect(q('[data-element="focus-pending"]')).not.toBeNull())
    expect(q('[data-element="focus-pending"]')?.textContent).toContain(
      'The next session will lean on this'
    )
    expect(server.calls.find((c) => c.method === 'PUT')?.body).toEqual({ skillId: MOVE })

    await act(async () => {
      fireEvent.click(q('[data-action="undo-focus"]')!)
    })
    await waitFor(() => expect(q('[data-action="make-it-the-focus"]')).not.toBeNull())
    expect(server.calls.filter((c) => c.method === 'DELETE')).toHaveLength(1)
  })

  it('hidden without the start-session right (and no Undo either)', async () => {
    server.answer = answerFor('stuckOnOneMove', { canStart: false })
    show()
    await headline()
    expect(q('[data-action="make-it-the-focus"]')).toBeNull()
    expect(screen.getByText('Show me how ›')).toBeTruthy()
  })

  it('afterwards, leaned: the counts, the part that could not, Make it the focus again', async () => {
    server.answer = answerFor('stuckOnOneMove', {
      lastLean: { sessionId: 's', completedAt: 1, isLastSession: true, lean: lean(true) },
    })
    show()
    await headline()
    const card = q('[data-element="next-session"]')!
    expect(card.dataset.lean).toBe('leaned')
    expect(card.textContent).toContain('Last session leaned on it')
    expect(card.textContent).toContain(
      '6 of 10 Abacus sums needed the move. 4 of those 6 came out right.'
    )
    expect(card.textContent).toContain('Linear did not lean: this move is not open there yet.')
    expect(q('[data-action="make-it-the-focus"]')?.textContent).toBe('Make it the focus again')
  })

  it('afterwards, could not lean: its reason in plain words', async () => {
    server.answer = answerFor('stuckOnOneMove', {
      lastLean: { sessionId: 's', completedAt: 1, isLastSession: true, lean: lean(false) },
    })
    show()
    await headline()
    const card = q('[data-element="next-session"]')!
    expect(card.dataset.lean).toBe('could-not')
    expect(card.textContent).toContain('Last session could not lean on it')
    expect(card.textContent).toContain('This move is not open in Linear yet.')
  })

  it('a lean that is not the last session is not shown as "Last session"', async () => {
    server.answer = answerFor('stuckOnOneMove', {
      lastLean: { sessionId: 's', completedAt: 1, isLastSession: false, lean: lean(true) },
    })
    show()
    await headline()
    expect(document.body.textContent).not.toContain('Last session')
    expect(q('[data-action="make-it-the-focus"]')?.textContent).toBe('Make it the focus')
  })
})
