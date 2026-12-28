import { expect, it } from 'vitest';
import { agilityTechniqueLevel, calculateAgilityPlan, combineAgilityModifiers, evaluateAgilityPath, techniqueXpAtLevel, type AgilityModifiers } from './agility';
import { agilityActions, agilityTechniques, type AgilityTechnique } from './agility-courses';
import { planTechniqueRoute, techniqueXpPerRun } from './agility-route';
import { levelForXp, xpAtLevel } from './xp-table';

const path = (id: string) => agilityActions.find((action) => action.id === id)!;
const plain = () => ({ modifiers: {}, xpMultiplier: 1 });
const route = (technique: AgilityTechnique, targetLevel: number, more: Partial<Parameters<typeof planTechniqueRoute>[0]> = {}) =>
  planTechniqueRoute({ actions: agilityActions, technique, targetLevel, techniqueXp: {}, agilityXp: 0, bonusesFor: plain, ...more });

it('matches a recorded session: 1,038 Rappell 2 runs in 31,237 seconds of Agility time', () => {
  // Game statistics between two saves, with 5% obstacle skip and the 4% Swift Set interval bonus.
  const action = path('Rappell2AdvancedPath');
  const xp = { Climbing: 592_624, Jumping: 702_969, Evading: 457_541, Balancing: 654_312, Rappelling: 264_588 };
  const modifiers = combineAgilityModifiers({}, { skipChance: 0.05, intervalReduction: 0.04 });
  const session = (options: AgilityModifiers) => calculateAgilityPlan({ action, currentXp: 0, targetXp: 1038 * action.baseXp }, xp, options).trainingSeconds;
  expect(Math.abs(session(modifiers) / 31_237 - 1)).toBeLessThan(0.005);
  // Without the technique bonuses the same session would look far longer.
  expect(session({ ...modifiers, techniqueBonuses: false })).toBeGreaterThan(36_000);
});

it('compares each technique bonus with any obstacle, traps included', () => {
  const arena = path('Arena1AdvancedPath');
  const trap = arena.obstacles.findIndex(([technique]) => technique === null);
  const at = (levels: Partial<Record<AgilityTechnique, number>>) => evaluateAgilityPath(arena, levels, { techniqueBonuses: true }).obstacles[trap];
  expect(at({ Balancing: 9 }).successChance).toBeCloseTo(0.8);
  expect(at({ Balancing: 10 }).successChance).toBeCloseTo(0.95);
  expect(at({ Evading: 10 }).seconds).toBeCloseTo(6 * 0.92);
  expect(at({ Climbing: 10 }).retryChance).toBeCloseTo(0.2);
  expect(at({ Rappelling: 10 }).skipChance).toBeCloseTo(0.1);
});

it('applies flat interval and one-technique difficulty bonuses', () => {
  const [first, second] = evaluateAgilityPath(path('Climb1SimplePath'), { Climbing: 2 }, {
    flatIntervalSeconds: -0.1, intervalReduction: 0.1, techniqueDifficultyReduction: { Climbing: 1, Jumping: 5 },
  }).obstacles;
  expect(first).toMatchObject({ difficulty: 1, successChance: 1 });
  expect(first.seconds).toBeCloseTo(1.71);
  expect(second.difficulty).toBe(2);
});

it('gives full technique XP to the primary technique and a quarter to the others', () => {
  const action = path('Rappell2AdvancedPath');
  expect(techniqueXpPerRun(action, 'Rappelling')).toBe(369);
  expect(techniqueXpPerRun(action, 'Climbing')).toBe(92.25);
  expect(techniqueXpPerRun(action, 'Evading')).toBe(0);
  expect(techniqueXpPerRun(path('Arena1AdvancedPath'), 'Climbing')).toBe(0);
});

it('reaches every technique cap from a new character, and its steps add up', () => {
  for (const technique of agilityTechniques) {
    const plan = route(technique, 40);
    expect(plan.reached).toBe(true);
    expect(plan.endingLevels[technique]).toBe(40);
    expect(plan.steps.reduce((sum, step) => sum + step.seconds, 0)).toBeCloseTo(plan.seconds, 3);
    expect(plan.steps.at(-1)!.toLevel).toBe(40);
    for (const step of plan.steps) expect(step.action.requiredLevel).toBeLessThanOrEqual(step.toAgilityLevel);
    expect(plan.endingAgilityLevel).toBe(levelForXp(plan.agilityXp));
  }
});

it('trains Agility first when no course for the technique is open', () => {
  const plan = route('Jumping', 5);
  expect(plan.steps[0]).toMatchObject({ kind: 'unlock', fromAgilityLevel: 1 });
  const first = plan.steps.find((step) => step.kind === 'train')!;
  expect(first.fromAgilityLevel).toBeGreaterThanOrEqual(10);
  expect(route('Jumping', 5, { agilityXp: xpAtLevel(10) }).steps.every((step) => step.kind === 'train')).toBe(true);
});

it('is never slower than staying on one open path, and can be told to stay on one', () => {
  const start = { agilityXp: xpAtLevel(95), techniqueXp: Object.fromEntries(agilityTechniques.map((name) => [name, techniqueXpAtLevel(30)])) };
  const fastest = route('Climbing', 40, start);
  for (const action of agilityActions.filter((entry) => techniqueXpPerRun(entry, 'Climbing') > 0)) {
    const single = route('Climbing', 40, { ...start, pathId: action.id });
    expect(single.steps.map((step) => step.action.id)).toEqual([action.id]);
    expect(fastest.seconds).toBeLessThanOrEqual(single.seconds * 1.001);
  }
});

it('needs nothing when the technique is already there', () => {
  const plan = route('Evading', 20, { techniqueXp: { Evading: techniqueXpAtLevel(20) } });
  expect(plan).toMatchObject({ seconds: 0, runs: 0, reached: true, steps: [] });
  expect(agilityTechniqueLevel(techniqueXpAtLevel(20))).toBe(20);
});
