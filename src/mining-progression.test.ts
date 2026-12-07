import { expect, it } from 'vitest';
import { xpAtLevel } from './data/xp-table';
import { miningMasteryDetour, miningRoute, planMiningProgression, readMiningSetup } from './mining-progression';
import { decodedSaveSchema } from './schemas/save';

const setup = {
  purchases: [], equipment: {}, nodes: [], masteryPoints: 0,
  extraXp: 0, extraBreakChance: 0, secondsPerHit: 1.5,
};
const save = decodedSaveSchema.parse({
  version: 32, demo: false, name: 'Miner', mode: 'Normal',
  uuid: '00000000-0000-4000-8000-000000000001', savedAt: '2026-12-07T12:00:00Z',
  gp: '1000', slayerCoins: '0', totalLevel: 25, activity: { kind: null, target: null },
  skills: [
    { name: 'Astrology', level: null, xp: 0 },
    { name: 'Woodcutting', level: null, xp: xpAtLevel(8) },
    { name: 'Smithing', level: null, xp: xpAtLevel(5) },
  ],
  bank: { stacks: 1, tabs: 1, items: { CopperBar: 15 }, unknownTrailingBytes: 0 }, wallet: {}, unknownComponents: [],
  shopPurchases: {}, astrologyConstellations: { Terra: { knowledge: 0, minorNodes: [], majorNodes: [] } },
});

it('switches only to better unlocked rates and reaches the goal in whole breaks', () => {
  const route = miningRoute(0, xpAtLevel(10), setup);
  expect(route.steps.map(({ action, toLevel }) => [action.id, toLevel])).toEqual([
    ['Stone', 3], ['Clay', 5], ['CopperOre', 10],
  ]);
  expect(route.endXp).toBeGreaterThanOrEqual(xpAtLevel(10));
  const improved = miningRoute(0, xpAtLevel(10), { ...setup, purchases: ['CopperPickaxeHead'] });
  expect(improved.seconds).toBeLessThan(route.seconds);
});

it('uses banked bars for an affordable shop upgrade and models Astrology prerequisite training', () => {
  const plan = planMiningProgression({
    startXp: xpAtLevel(5), targetLevel: 90, setup, save,
    inventoryOverrides: {}, allowedRocks: [], masteryProgress: {},
  });
  const copper = plan.upgrades.find(({ id }) => id === 'CopperPickaxeHead')!;
  expect(copper).toMatchObject({ setupSeconds: 0, blockers: [] });
  expect(copper.saved).toBeGreaterThan(0);
  expect(plan.upgrades.find(({ id }) => id === 'TerraA1')).toMatchObject({
    requiredLevel: 8, setupSeconds: (Math.ceil(xpAtLevel(10) / 4) + 12) * 3, blockers: [],
  });
});

it('finds the quickest modeled rank tasks from entered progress, crediting overlapping tiers once', () => {
  const onePoint = miningMasteryDetour(xpAtLevel(25), { ...setup, masteryPoints: 17 }, 18, { Stone: 249, Clay: 0 });
  expect(onePoint?.steps).toMatchObject([{ action: { id: 'Stone' }, breaks: 1, points: 1, xp: 3 }]);
  const threePoints = miningMasteryDetour(xpAtLevel(25), { ...setup, masteryPoints: 15 }, 18, { Stone: 0 });
  expect(threePoints?.steps).toMatchObject([{ action: { id: 'Stone' }, breaks: 2500, points: 3 }]);
  expect(miningMasteryDetour(xpAtLevel(1), { ...setup, masteryPoints: 17 }, 18, { Coal: 249 })).toBeNull();
});

it('recognizes equipped Mining gear without treating an unequipped bank item as active', () => {
  const current = readMiningSetup({
    ...save, miningToolbelt: { 'MelvorBase:MiningUtility1': 'MelvorBase:AncientStoneSplint' },
    astrologyConstellations: { Terra: { knowledge: 1194, minorNodes: ['MelvorBase:TerraB1'], majorNodes: [] } },
  });
  expect(current).toMatchObject({ equipment: { Utility1: 'AncientStoneSplint' }, nodes: ['TerraB1'], terraKnowledge: 1194 });
});
