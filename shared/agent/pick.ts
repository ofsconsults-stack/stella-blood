import type { Skill, SkillInfo } from '../../contracts/skill.ts'

export type IndexedSkill = SkillInfo & { skill: Skill }

const words = (text: string) => ` ${text.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `

function score(request: string, skill: SkillInfo): number {
  const spoken = words(request)
  let total = 0
  for (const keyword of skill.keywords) {
    const wanted = words(keyword)
    // Signs such as "%" or "+" have no letters, so they are looked up in the raw text.
    if (wanted.trim() === '') total += request.includes(keyword) ? 1 : 0
    // Longer phrases say more.
    else if (spoken.includes(wanted) || spoken.includes(`${wanted.trimEnd()}s `)) total += 1 + wanted.trim().split(' ').length
  }
  return total
}

/** A small model gets lost among many tools, so it only sees those that fit the request. */
export function pickSkills(request: string, skills: IndexedSkill[], recent: string[] = [], limit = 3): IndexedSkill[] {
  return skills
    // "And in Abuja?" has no keyword. It belongs to the skill of the last question.
    .map((skill) => ({ skill, score: score(request, skill) + (recent.includes(skill.name) ? 0.5 : 0) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((entry) => entry.skill)
}
