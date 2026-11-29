/**
 * Friends of 5 and 10's targets and facts (A34.1 "Facts"): a target is 5 or
 * 10, opened by any complement skill the kid practises (`KidFacts`,
 * published by arithmetic; this folder reads none of arithmetic's). A
 * target brings all its facts: the friends are taught as a set. Pure.
 */

import type { FriendsFact, FriendsTarget } from './content'

const PREFIXES: readonly [string, FriendsTarget][] = [
  ['fiveComplements.', 5],
  ['fiveComplementsSub.', 5],
  ['tenComplements.', 10],
  ['tenComplementsSub.', 10],
]

/** The targets the skills in practice open, 5 before 10 */
export function friendsTargetsOf(
  practisingSkillIds: readonly string[] | undefined
): FriendsTarget[] {
  const open = new Set<FriendsTarget>()
  for (const id of practisingSkillIds ?? []) {
    for (const [prefix, target] of PREFIXES) if (id.startsWith(prefix)) open.add(target)
  }
  return ([5, 10] as const).filter((t) => open.has(t))
}

/** Every fact of the targets: 5 → shown 1 to 4; 10 → shown 1 to 9 */
export function friendsFactsOf(targets: readonly FriendsTarget[]): FriendsFact[] {
  return targets.flatMap((target) =>
    Array.from({ length: target - 1 }, (_, i) => ({ target, shown: i + 1 }))
  )
}
