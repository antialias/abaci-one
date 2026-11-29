/**
 * Friends of 5 and 10's items (A34.1 "A part"): drawn evenly over the kid's
 * facts, the same fact never twice in a row. Each pass deals every fact once
 * in a shuffled order, so no fact is drawn twice before every other has been
 * drawn once. Pure but for the random draws and the ids. Never throws.
 */

import type { FriendsFact, FriendsItem, FriendsTarget } from './content'
import { friendsFactsOf } from './facts'

const same = (a: FriendsFact | null, b: FriendsFact) =>
  a !== null && a.target === b.target && a.shown === b.shown

function shuffled<T>(list: readonly T[], random: () => number): T[] {
  const out = [...list]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/** `count` items over the targets' facts; none when the targets have none */
export function friendsItems(
  targets: readonly FriendsTarget[],
  count: number,
  random: () => number = Math.random,
  newId: () => string = () => crypto.randomUUID()
): FriendsItem[] {
  const facts = friendsFactsOf(targets)
  const items: FriendsItem[] = []
  if (facts.length === 0) return items
  let previous: FriendsFact | null = null
  while (items.length < count) {
    const deck = shuffled(facts, random)
    // A pass that would open on the fact the last one ended with swaps it
    // with another of the pass (every target has more than one fact)
    if (deck.length > 1 && same(previous, deck[0])) {
      const j = 1 + Math.floor(random() * (deck.length - 1))
      ;[deck[0], deck[j]] = [deck[j], deck[0]]
    }
    for (const fact of deck) {
      if (items.length >= count) break
      items.push({ itemId: newId(), target: fact.target, shown: fact.shown })
      previous = fact
    }
  }
  return items
}
