import { ranchAnimals, ranchEnclosures, ranchTreatNames } from './data/ranching';
import type { RanchCohort, RanchPen } from './ranching-planner';
import type { DecodedSave } from './schemas/save';

/** Variants that give twice the products of a standard adult. */
const doubleYieldVariants = new Set([
  'ElkChonky', 'ChickenChonky', 'ChickenRainbow', 'CowChonky', 'CowBrown', 'SheepChonky', 'SheepWoolie', 'PigChonky',
  'SilkwormSilky', 'MealwormTasty',
]);
/** Equipped Ranching items that raise happiness. */
const happinessItems: Readonly<Record<string, number>> = { SuperRanchingPotionP2B: 0.1, FirefliesinaJarRanching: 0.02 };

export interface ImportedRanch {
  pens: RanchPen[];
  /** Built enclosures with no animals in them. */
  empty: number;
  /** Animals or enclosures the planner has no data for, from a newer game build. */
  unknown: string[];
}

const bareId = (id: string) => id.slice(id.lastIndexOf(':') + 1);

function flatHappiness(save: DecodedSave): number {
  let bonus = save.astrologyConstellations?.Qimican?.majorNodes.some((id) => bareId(id) === 'QimicanMajor4') ? 0.05 : 0;
  for (const { item } of Object.values(save.toolbelts?.['MelvorBase:Ranching'] ?? {})) bonus += happinessItems[bareId(item)] ?? 0;
  return bonus;
}

/** Turns the save's ranch into planner enclosures, grouping animals that will behave the same. Null when it holds none. */
export function importRanch(save: DecodedSave | null | undefined): ImportedRanch | null {
  if (!save?.ranching?.length) return null;
  const bonus = flatHappiness(save);
  const result: ImportedRanch = { pens: [], empty: 0, unknown: [] };
  const unknown = new Set<string>();
  for (const land of save.ranching) {
    const enclosure = ranchEnclosures.find(({ id }) => id === land.enclosure);
    if (!enclosure) {
      unknown.add(land.enclosure);
      continue;
    }
    if (!land.animals.length) {
      result.empty++;
      continue;
    }
    const groups = new Map<string, RanchCohort>();
    for (const state of land.animals) {
      const animal = ranchAnimals.find(({ id }) => id === state.animal);
      if (!animal || !enclosure.animalIds.includes(animal.id)) {
        unknown.add(state.animal);
        continue;
      }
      // The game counts an enclosure as fully safe until its condition falls below 75%.
      const safety = state.safety >= 0.75 ? 1 : state.safety;
      const happiness = Math.max(0, 0.3 * state.hunger + 0.3 * safety + 0.4 * state.satisfaction + bonus);
      const age = Math.min(animal.lifespanMinutes - 1, Math.max(0, animal.lifespanMinutes - Math.round(state.minutesLeft)));
      const cohort: RanchCohort = {
        animal, count: 1, ageHours: age / 60,
        happinessPercent: Math.round(happiness * 1000) / 10,
        replace: land.autoBuy.includes(animal.id),
        doubleYield: doubleYieldVariants.has(state.variant),
        treats: state.treats.map((itemId) => ({ itemId, itemName: ranchTreatNames[itemId] ?? itemId, quantity: 1 })),
      };
      const key = JSON.stringify([animal.id, age, cohort.happinessPercent, cohort.doubleYield, state.treats]);
      const existing = groups.get(key);
      if (existing) existing.count++;
      else groups.set(key, cohort);
    }
    if (groups.size) result.pens.push({ enclosure, cohorts: [...groups.values()] });
  }
  result.unknown = [...unknown];
  return result.pens.length || result.empty || result.unknown.length ? result : null;
}
