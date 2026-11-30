/**
 * The three allowed-skill sets the number-size work measures the generator
 * with (`docs/practice-kinds/drafts/number-size.md`, N4): all six `basic.*`;
 * basic plus the five complements, adding and subtracting; everything,
 * ten complements included.
 */

import { createBasicSkillSet, type SkillSet } from '@/types/tutorial'

function allOn<T extends Record<string, boolean>>(group: T): T {
  return Object.fromEntries(Object.keys(group).map((key) => [key, true])) as T
}

export function wideTermSkillSets(): Array<{ name: string; skills: SkillSet }> {
  const base = createBasicSkillSet()
  const basics: SkillSet = { ...base, basic: allOn(base.basic) }
  const basicAndFive: SkillSet = {
    ...basics,
    fiveComplements: allOn(base.fiveComplements),
    fiveComplementsSub: allOn(base.fiveComplementsSub),
  }
  const everything: SkillSet = {
    basic: allOn(base.basic),
    fiveComplements: allOn(base.fiveComplements),
    tenComplements: allOn(base.tenComplements),
    fiveComplementsSub: allOn(base.fiveComplementsSub),
    tenComplementsSub: allOn(base.tenComplementsSub),
    advanced: allOn(base.advanced),
  }
  return [
    { name: 'basics', skills: basics },
    { name: 'basic+five', skills: basicAndFive },
    { name: 'everything', skills: everything },
  ]
}

/** Whether `skillPath` (e.g. `fiveComplements.4=5-1`) is on in `skills` */
export function isAllowed(skillPath: string, skills: SkillSet): boolean {
  const dot = skillPath.indexOf('.')
  const group = skillPath.slice(0, dot) as keyof SkillSet
  const skill = skillPath.slice(dot + 1)
  return (skills[group] as Record<string, boolean> | undefined)?.[skill] === true
}
