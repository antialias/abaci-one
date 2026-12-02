// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { parseTrialLogBody } from '../trialLogBody'

const ok = {
  trial: 'abc-123_X',
  side: 'phone',
  lines: [{ ev: 'det', n: 3 }],
  frames: [{ name: 'p-1700000000000-n3', jpeg: '/9j/4AAQSkZJRg==' }],
}

describe('parseTrialLogBody', () => {
  it('accepts a well-formed body', () => {
    expect(parseTrialLogBody(ok)).toEqual(ok)
  })

  it('defaults missing lines and frames to empty', () => {
    expect(parseTrialLogBody({ trial: 't', side: 'desk' })).toEqual({
      trial: 't',
      side: 'desk',
      lines: [],
      frames: [],
    })
  })

  it.each([
    ['a trial name with a path in it', { ...ok, trial: '../etc' }],
    ['a trial name with a slash', { ...ok, trial: 'a/b' }],
    ['an empty trial name', { ...ok, trial: '' }],
    ['an unknown side', { ...ok, side: 'tablet' }],
    ['a frame name with a dot', { ...ok, frames: [{ name: 'x.jpg', jpeg: 'AAAA' }] }],
    ['a frame that is not base64', { ...ok, frames: [{ name: 'x', jpeg: 'not base64!' }] }],
    ['a line that is not an object', { ...ok, lines: ['text'] }],
    ['a line that is an array', { ...ok, lines: [[1, 2]] }],
    ['no body', null],
  ])('refuses %s', (_label, body) => {
    expect(parseTrialLogBody(body)).toBeNull()
  })
})
