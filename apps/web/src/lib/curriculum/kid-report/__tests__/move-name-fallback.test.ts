/**
 * A move with no card is named by its tutorial's title alone, never its id
 * (every move has a card today, so the cards are taken away here).
 */

import { describe, expect, it, vi } from 'vitest'
import { getSkillTutorialConfig } from '../../skill-tutorial-config'
import { focusWords, moveName } from '../words'

vi.mock('../cards', () => ({ moveCard: () => null }))

describe('moveName without a card', () => {
  it('falls back to the tutorial title alone', () => {
    const title = getSkillTutorialConfig('tenComplements.6=10-4')?.title
    expect(title).toBeTruthy()
    expect(moveName('tenComplements.6=10-4')).toBe(title)
  })

  it('the focus still says what to teach, by that title', () => {
    const move = {
      skillId: 'tenComplements.6=10-4',
      with: { right: 1, of: 6 },
      without: { right: 9, of: 10 },
    }
    const words = focusWords({ kind: 'move', move } as Parameters<typeof focusWords>[0])
    expect(words).toContain(
      `Practise it: ${getSkillTutorialConfig('tenComplements.6=10-4')?.title}.`
    )
    expect(words).not.toContain('tenComplements')
  })
})
