import { describe, expect, it } from 'vitest'
import { firstSentence, lowerFirst } from '../plan-view'

describe('the offer card body (C11, A30)', () => {
  it('keeps the first sentence only', () => {
    const sentence = 'Numbers flash one at a time. Add them in your head, then type the total.'
    expect(`A new kind of practice: ${lowerFirst(firstSentence(sentence))}`).toBe(
      'A new kind of practice: numbers flash one at a time.'
    )
  })

  it('keeps a sentence with no full stop whole, and a stop inside a number', () => {
    expect(firstSentence('Number sentences, like 45 + 27 = ?')).toBe(
      'Number sentences, like 45 + 27 = ?'
    )
    expect(firstSentence('Add 1.5 and 2. Then more.')).toBe('Add 1.5 and 2.')
  })
})
