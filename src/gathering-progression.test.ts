import { expect, it } from 'vitest';
import { xpAtLevel } from './data/xp-table';
import { estimateGatheringProgression, fishingCastSeconds } from './gathering-progression';
import { decodedSaveSchema } from './schemas/save';

const save = decodedSaveSchema.parse({
  version: 32, demo: false, name: 'Gatherer', mode: 'Normal',
  uuid: '00000000-0000-4000-8000-000000000001', savedAt: '2026-12-07T12:00:00Z',
  gp: '1000', slayerCoins: '0', totalLevel: 38, activity: { kind: null, target: null },
  skills: [{ name: 'Fishing', level: null, xp: xpAtLevel(10) }, { name: 'Astrology', level: null, xp: xpAtLevel(25) }],
  bank: { stacks: 1, tabs: 1, items: { CopperBar: 15 }, unknownTrailingBytes: 0 }, wallet: {}, unknownComponents: [],
  shopPurchases: {}, astrologyConstellations: { Ameria: { knowledge: 8, minorNodes: [], majorNodes: [] } },
});

it('recommends available repeatable actions and switches to better unlocked Woodcutting rates', () => {
  const route = estimateGatheringProgression({
    skill: 'Woodcutting', startXp: xpAtLevel(10), targetLevel: 35, save: null, inventoryOverrides: {},
  }).baseline;
  expect(route.steps.map(({ action }) => action.id)).toEqual(['oak-tree', 'willow-tree']);
  expect(route.endXp).toBeGreaterThanOrEqual(xpAtLevel(35));
});

it('applies Fishing reels to the maximum without shortening the minimum and budgets banked bars', () => {
  expect(fishingCastSeconds({ minSeconds: 4, maxSeconds: 8 }, 1, 0)).toBe(5.5);
  expect(fishingCastSeconds({ minSeconds: 4, maxSeconds: 8 }, 6, 0)).toBe(4);
  const input = { skill: 'Fishing' as const, startXp: xpAtLevel(10), targetLevel: 30, save, inventoryOverrides: {} };
  const plan = estimateGatheringProgression(input);
  const copper = plan.options.find(({ id }) => id === 'MelvorBase:CopperReel')!;
  expect(copper).toMatchObject({ setupSeconds: 0, blockers: [] });
  expect(copper.saved).toBeGreaterThan(0);
  expect(estimateGatheringProgression({ ...input, purchaseOverrides: { 'MelvorBase:CopperReel': 1 } }).baseline.seconds)
    .toBeCloseTo(copper.total);
  expect(plan.options.find(({ name }) => name === 'Ameria A1')).toMatchObject({ setupSeconds: 12, blockers: [] });
});

it('marks owned shop upgrades and equipped gear as applied and omits them from upgrade suggestions', () => {
  const input = { skill: 'Fishing' as const, startXp: xpAtLevel(10), targetLevel: 30, save, inventoryOverrides: {} };
  const current = estimateGatheringProgression({
    ...input, save: {
      ...save, shopPurchases: { 'MelvorBase:CopperReel': 1 },
      fishingToolbelt: { 'MelvorBase:FishingTorso': 'MelvorBase:FishermansRaincoat' },
      astrologyConstellations: { Ameria: { knowledge: 12, minorNodes: ['MelvorBase:AmeriaA1'], majorNodes: [] } },
    },
  });
  expect(current.applied).toMatchObject({ astrologyXp: 2, raincoat: true, reelCount: 1,
    upgrades: [{ name: 'Copper Reel', owned: true, affectsTime: true }] });
  expect(current.options.map(({ id }) => id)).not.toContain('MelvorBase:CopperReel');
  expect(current.baseline.seconds).toBeLessThan(estimateGatheringProgression(input).baseline.seconds);
});

it('compares a claimable weak-spot node and counts it in Woodcutting timing once unlocked', () => {
  const minorNodes = ['A1', 'A2', 'A3', 'A4', 'B1', 'B2', 'B3', 'B4'].map((node) => `MelvorBase:Deedree${node}`);
  const input = {
    skill: 'Woodcutting' as const, startXp: xpAtLevel(80), targetLevel: 99, inventoryOverrides: {},
    save: { ...save, astrologyConstellations: { Deedree: { knowledge: 3554, minorNodes, majorNodes: [] } } },
  };
  const pending = estimateGatheringProgression(input);
  const weakSpot = pending.options.find(({ id }) => id === 'MelvorBase:DeedreeMajor2');
  expect(weakSpot).toMatchObject({ setupSeconds: 0, blockers: [] });
  expect(weakSpot?.saved).toBeGreaterThan(0);
  const active = estimateGatheringProgression({
    ...input, save: { ...input.save, deedreeNodes: [...minorNodes, 'MelvorBase:DeedreeMajor2'] },
  });
  expect(active.applied).toMatchObject({ astrologyXp: 8, weakSpots: true });
  expect(active.baseline.seconds).toBe(weakSpot?.total);
});

it('uses version-33 shop purchases for ownership and timing in both gathering planners', () => {
  const input = {
    startXp: xpAtLevel(10), targetLevel: 30, inventoryOverrides: {},
    save: { ...save, version: 33, shopPurchases: { 'MelvorBase:CopperAxeHead': 1, 'MelvorBase:CopperReel': 1 } },
  };
  for (const [skill, id] of [['Woodcutting', 'CopperAxeHead'], ['Fishing', 'CopperReel']] as const) {
    const owned = estimateGatheringProgression({ ...input, skill });
    const base = estimateGatheringProgression({ ...input, skill, purchaseOverrides: { [`MelvorBase:${id}`]: 0 } });
    expect(owned.applied.upgrades).toMatchObject([{ owned: true, affectsTime: true }]);
    expect(owned.baseline.seconds).toBeLessThan(base.baseline.seconds);
    expect(owned.options.some((option) => option.id === `MelvorBase:${id}`)).toBe(false);
  }
});
