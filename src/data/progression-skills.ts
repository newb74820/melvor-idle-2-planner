import type { SkillId } from './skills';

export const progressionSkills = ['Woodcutting', 'Fishing', 'Mining'] as const satisfies readonly SkillId[];
export type ProgressionSkill = (typeof progressionSkills)[number];
