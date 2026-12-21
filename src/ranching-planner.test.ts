import { describe, expect, it } from 'vitest';
import { ranchAnimals, ranchEnclosures, ranchLandLevels } from './data/ranching';
import { hasSkillCalculator } from './data/skill-calculators';
import { importRanch } from './ranching-import';
import { calculateRanchingPlan, type RanchCohort } from './ranching-planner';
import type { DecodedSave } from './schemas/save';

const sheep = ranchAnimals.find(({ id }) => id === 'Sheep')!;
const chicken = ranchAnimals.find(({ id }) => id === 'Chicken')!;
const pasture = ranchEnclosures.find(({ id }) => id === 'CowSheepEnclosureI')!;
const coop = ranchEnclosures.find(({ id }) => id === 'ChickenCoopI')!;
const sheepGroup: RanchCohort = { animal: sheep, count: 1, ageHours: null, happinessPercent: 96 };

describe('passive Ranching', () => {
  it('registers the calculator with all animals, enclosures, and land', () => {
    expect(hasSkillCalculator('Ranching')).toBe(true);
    expect([ranchAnimals.length, ranchEnclosures.length, ranchLandLevels.length]).toEqual([20, 53, 15]);
  });

  it('adds purchase XP immediately and reaches the next target at a whole hourly tick', () => {
    const plan = calculateRanchingPlan({
      pens: [{ enclosure: pasture, cohorts: [sheepGroup] }],
      currentXp: 0, goal: { targetXp: 83 }, replace: false,
    });
    expect(plan).toMatchObject({ elapsedSeconds: 4 * 3600, goalReached: true, animalsPurchased: 1, gold: 13000, resources: [] });
    expect(plan.xpGained).toBeCloseTo(34 + 4 * 34 * 0.5 * 0.96);
    expect(plan.products.find(({ itemId }) => itemId === 'Wool')?.quantity).toBe(4);
  });

  it('switches output from young to adult at maturity without rebuying an existing animal', () => {
    const plan = calculateRanchingPlan({
      pens: [{ enclosure: pasture, cohorts: [{ ...sheepGroup, ageHours: 11, happinessPercent: 100 }] }],
      currentXp: 100, goal: { hours: 2 }, replace: false,
    });
    expect(plan).toMatchObject({ projectedXp: 151, animalsPurchased: 0, gold: 0 });
    expect(plan.products.find(({ itemId }) => itemId === 'Wool')?.quantity).toBe(6);
  });

  it('rounds products after combining animals and budgets feed across concurrent enclosures', () => {
    const cohorts = [{ animal: chicken, count: 1, ageHours: null, happinessPercent: 100 }];
    const plan = calculateRanchingPlan({
      pens: [{ enclosure: coop, cohorts }, { enclosure: coop, cohorts }],
      currentXp: 0, goal: { hours: 2.5 }, replace: false, inventory: { Grain: 25 },
    });
    expect(plan.elapsedSeconds).toBe(9000);
    expect(plan.resources).toMatchObject([{ itemId: 'Grain', required: 40, owned: 25, missing: 15 }]);
    expect(plan.products.find(({ itemId }) => itemId === 'RawChicken')?.quantity).toBe(2);
  });

  it('stops after expiry or pays for a new young animal when replacements are on', () => {
    const pens = [{ enclosure: pasture, cohorts: [{ ...sheepGroup, ageHours: 127, happinessPercent: 100 }] }];
    expect(calculateRanchingPlan({ pens, currentXp: 0, goal: { targetXp: 83 }, replace: false })).toMatchObject({
      elapsedSeconds: 3600, goalReached: false, xpGained: 0,
    });
    expect(calculateRanchingPlan({ pens, currentXp: 0, goal: { hours: 2 }, replace: true })).toMatchObject({
      animalsPurchased: 1, gold: 13000, xpGained: 68,
    });
  });

  it('replaces only the animals set to be bought again', () => {
    const old = { ...sheepGroup, ageHours: 127, happinessPercent: 100 };
    const plan = calculateRanchingPlan({
      pens: [{ enclosure: pasture, cohorts: [{ ...old, replace: true }, { ...old, replace: false }] }],
      currentXp: 0, goal: { hours: 2 }, replace: false,
    });
    expect(plan).toMatchObject({ animalsPurchased: 1, xpGained: 34 + 2 * 34 * 0.5 });
  });

  it('budgets daily treats and doubles the products of double-yield variants until they are replaced', () => {
    const treats = [{ itemId: 'Apple', itemName: 'Apple', quantity: 1 }];
    const plan = calculateRanchingPlan({
      pens: [{ enclosure: pasture, cohorts: [{ ...sheepGroup, count: 2, ageHours: 20, happinessPercent: 100, treats, doubleYield: true }] }],
      currentXp: 0, goal: { hours: 49 }, replace: false,
    });
    expect(plan.resources).toMatchObject([{ itemId: 'Apple', required: 4 }]);
    expect(plan.products.find(({ itemId }) => itemId === 'Wool')?.quantity).toBe(49 * 4 * 2 * 2);
  });

  it('imports the saved ranch with ages, happiness, treats and replacement choices', () => {
    const state = { animal: 'Sheep', variant: 'SheepAdult', hunger: 1, safety: 0.87, satisfaction: 1.08, treats: ['Apple'], minutesLeft: 54, minutesToAdult: -6858 };
    const save = {
      ranching: [
        { land: 'Land1', enclosure: 'CowSheepEnclosureI', autoBuy: ['Sheep'], animals: [state, state] },
        { land: 'Land2', enclosure: 'ChickenCoopI', autoBuy: [], animals: [] },
        { land: 'Land3', enclosure: 'NewBarn', autoBuy: [], animals: [state] },
      ],
    } as unknown as DecodedSave;
    const ranch = importRanch(save)!;
    expect(ranch).toMatchObject({ empty: 1, unknown: ['NewBarn'] });
    expect(ranch.pens).toHaveLength(1);
    expect(ranch.pens[0].cohorts).toMatchObject([{ count: 2, happinessPercent: 103.2, replace: true, treats: [{ itemId: 'Apple' }] }]);
    expect(ranch.pens[0].cohorts[0].ageHours).toBeCloseTo(127.1);
    // 54 minutes left: both are replaced before the first production tick.
    expect(calculateRanchingPlan({ pens: ranch.pens, currentXp: 0, goal: { hours: 1 }, replace: false }).animalsPurchased).toBe(2);
    expect(importRanch({} as DecodedSave)).toBeNull();
  });

  it('shares capacity between animal groups in the same enclosure', () => {
    expect(() => calculateRanchingPlan({
      pens: [{ enclosure: pasture, cohorts: [{ ...sheepGroup, count: 2 }, sheepGroup] }],
      currentXp: 0, goal: { hours: 4 }, replace: false,
    })).toThrow('holds up to 2 animals');
  });
});
