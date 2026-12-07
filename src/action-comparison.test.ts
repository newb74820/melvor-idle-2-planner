import { expect, it } from 'vitest';
import { compareGatheringAction, compareTrainingAction } from './action-comparison';
import { fletchingActions } from './data/fletching';
import { miningActions } from './data/mining';
import { resourceRecipesForCharacter } from './data/resource-recipes';
import { smithingActions } from './data/smithing';
import { woodcuttingActions } from './data/woodcutting';
import { xpAtLevel } from './data/xp-table';
import { decodedSaveSchema } from './schemas/save';

const inventory = Object.freeze({ CopperBar: 10, SteelBar: 5, Coal: 100 });
const input = {
  skill: 'Smithing',
  skillActions: smithingActions,
  currentXp: xpAtLevel(35),
  targetXp: xpAtLevel(35) + 9000,
  recipes: resourceRecipesForCharacter(null),
  inventory,
  skillLevels: { Smithing: 35, Mining: 35 },
  xpBonusPercent: 0,
  stepSkipPercent: 0,
  creditPreparationXp: true,
};
const recipe = (id: string) => smithingActions.find((action) => action.id === id)!;

it('compares copper and steel routes independently and credits only the bars they need to smelt', () => {
  const copper = compareTrainingAction({ ...input, action: recipe('CopperPlatebody') });
  const steel = compareTrainingAction({ ...input, action: recipe('SteelPlatebody') });

  expect(copper).toMatchObject({ batches: 201, preparationXp: 2985, prepCraftSeconds: 2487.5, craftSeconds: 2412 });
  expect(steel).toMatchObject({ batches: 67, preparationXp: 2310, prepCraftSeconds: 825, craftSeconds: 938 });
  expect(steel.plan.steps.map(({ recipe, batches }) => [recipe.id, batches])).toEqual([
    ['mining-IronOre', 330], ['mining-Coal', 230], ['smithing-steel-bar', 330],
  ]);
  expect(steel.plan.external).toEqual([]);
  expect(steel.prerequisites).toEqual([]);
  expect(steel.stocked).toMatchObject({ actions: 90, trainingSeconds: 1260 });
  expect(steel.totalSeconds).toBeCloseTo(steel.gatheringSeconds + 825 + 938);
  expect(inventory).toEqual({ CopperBar: 10, SteelBar: 5, Coal: 100 });
});

it('warns about locked routes, supports craft-only XP counting, and skips prep for a finished goal', () => {
  const action = recipe('SteelPlatebody');
  const locked = compareTrainingAction({ ...input, action, creditPreparationXp: false, skillLevels: { Smithing: 20, Mining: 10 } });
  expect(locked.batches).toBe(90);
  expect(locked.prerequisites).toEqual(expect.arrayContaining([
    'Steel Platebody requires Smithing level 35 to start.',
    'Steel Bar requires Smithing level 25 (current level 20).',
  ]));
  const complete = compareTrainingAction({ ...input, action, targetXp: input.currentXp });
  expect(complete).toMatchObject({ batches: 0, totalSeconds: 0, prerequisites: [], plan: { steps: [] } });
});

it('classifies gathering separately from making intermediate ingredients', () => {
  const plan = compareTrainingAction({
    ...input,
    action: fletchingActions.find(({ id }) => id === 'NormalBow')!,
    skill: 'Fletching',
    skillActions: fletchingActions,
    currentXp: 0,
    targetXp: 100,
    skillLevels: { Fletching: 1, Crafting: 5, Woodcutting: 5 },
  });
  expect(plan.gatheringSeconds).toBeGreaterThan(0);
  expect(plan.prepCraftSeconds).toBeGreaterThan(0);
  expect(plan.plan.steps.filter(({ recipe }) => recipe.kind === 'gathering').map(({ recipe }) => recipe.skill))
    .toEqual(['Woodcutting', 'Woodcutting']);
});

const gatheringInput = {
  save: null, useImportedBonuses: true, currentLevel: 25, currentXp: xpAtLevel(25),
  targetXp: xpAtLevel(25) + 800, xpBonusPercent: 0,
};

it('ranks Oak and Willow using their health and applies imported Woodcutting bonuses when enabled', () => {
  const oak = woodcuttingActions.find(({ id }) => id === 'oak-tree')!;
  const willow = woodcuttingActions.find(({ id }) => id === 'willow-tree')!;
  const save = decodedSaveSchema.parse({
    version: 32, demo: false, name: 'Cutter', mode: 'Normal',
    uuid: '00000000-0000-4000-8000-000000000001', savedAt: '2026-12-07T12:00:00Z',
    totalLevel: 25, gp: '0', slayerCoins: '0', wallet: {}, unknownComponents: [],
    activity: { kind: null, target: null }, skills: [],
    bank: { stacks: 0, tabs: 1, items: {}, unknownTrailingBytes: 0 },
    shopPurchases: { 'MelvorBase:CopperAxeHead': 1 },
    deedreeNodes: ['MelvorBase:DeedreeA1'],
  });
  const baseOak = compareGatheringAction({ ...gatheringInput, action: oak, save, useImportedBonuses: false });
  const boostedOak = compareGatheringAction({ ...gatheringInput, action: oak, save });
  const baseWillow = compareGatheringAction({ ...gatheringInput, action: willow });
  expect(baseOak).toMatchObject({ expectedHits: 4, plan: { xpPerHour: 7200, trainingSeconds: 400 } });
  expect(baseWillow).toMatchObject({ expectedHits: 5, plan: { xpPerHour: 12_240 } });
  expect(boostedOak.intervalSeconds).toBeLessThan(baseOak.intervalSeconds);
  expect(boostedOak.plan.xpPerHour).toBeGreaterThan(baseOak.plan.xpPerHour);
});

it('uses expected rock breaks for Mining XP rates and flags an unavailable rock', () => {
  const ore = miningActions.find(({ id }) => id === 'CopperOre')!;
  const route = compareGatheringAction({ ...gatheringInput, action: ore, currentLevel: 4, xpBonusPercent: 10 });
  expect(route.expectedHits).toBeCloseTo(2.533);
  expect(route.plan.effectiveXpPerAction).toBeCloseTo(6.6);
  expect(route.plan.xpPerHour).toBeCloseTo(6.6 * 3600 / (2.533 * 1.5));
  expect(route.prerequisites).toEqual(['Copper Ore requires level 5 to start.']);
});
