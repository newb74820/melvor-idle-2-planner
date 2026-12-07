import { recipeItemAmount } from './recipe-items';

export const miningSources = {
  mechanics: 'https://melvoridle.wiki/melvor-idle-2/mechanics/mining',
  shop: 'https://melvor2.wiki/w/Shop_Mining/',
  astrology: 'https://melvor2.wiki/w/Astrology/#Terra_nodes',
  gear: 'https://melvor2wiki.github.io/skill-mining/',
  mastery: 'https://db.melvor.aevv.net/entity/Mining',
};

export type MiningModifiers = {
  ore?: number;
  essence?: number;
  gem?: number;
  all?: number;
  xp?: number;
  shatter?: number;
  prospecting?: number;
  secondsOff?: number;
};

export const pickaxeHeads = ([
  ['Copper', 'Copper Bar', 5, 15, 1000, { ore: 25 }],
  ['Iron', 'Iron Bar', 10, 25, 5000, { essence: 25 }],
  ['Steel', 'Steel Bar', 25, 40, 15000, { ore: 25 }],
  ['Mithril', 'Mithril Bar', 35, 50, 30000, { gem: 25 }],
  ['Adamant', 'Adamantite Bar', 45, 75, 75000, { ore: 50, essence: 25 }],
  ['Rune', 'Runite Bar', 55, 125, 150000, { gem: 50 }],
  ['Dawnsteel', 'Dawnsteel Bar', 70, 150, 500000, { ore: 50, essence: 50 }],
  ['Dragon', 'Dragonite Bar', 85, 350, 2000000, { ore: 50 }],
] as const satisfies readonly [string, string, number, number, number, MiningModifiers][])
  .map(([tier, bar, level, amount, gp, modifiers]) => ({
    id: `${tier}PickaxeHead`, name: `${tier} Pickaxe Head`, level,
    ingredient: recipeItemAmount([bar, amount]), gp, modifiers,
  }));

export const pickaxeCoating = {
  id: 'IronsteelPickaxeHeadCoating', name: 'Ironsteel Pickaxe Head Coating', level: 50,
  ingredient: recipeItemAmount(['Ironsteel Bar', 100]), gp: 100000,
  rocks: ['IronOre', 'MithrilOre', 'AdamantiteOre', 'RuniteOre'],
};

export const miningGear = [
  ...([
    ['Novice', 30, 50, { ore: 4 }],
    ['Intermediate', 60, 350, { ore: 6, gem: 4 }],
    ['Elite', 90, 7000, { ore: 8, gem: 6 }],
  ] as const satisfies readonly [string, number, number, MiningModifiers][]).flatMap(([tier, level, marks, modifiers]) =>
    ([['Hat', 'Helmet'], ['Body', 'Torso'], ['Pants', 'Legs'], ['Boots', 'Boots']] as const).map(([piece, slot]) => ({
      id: `${tier}Mining${piece}`, name: `${tier} Mining ${piece}`, slot, level, marks, modifiers,
    }))),
  { id: 'MinersBoots', name: 'Miner’s Boots', slot: 'Boots', level: 1, marks: null, modifiers: { all: 15, prospecting: 3 } },
  { id: 'GemVeinLantern', name: 'Gem Vein Lantern', slot: 'Utility', level: 1, marks: null, modifiers: { gem: 25 } },
  { id: 'AncientStoneSplint', name: 'Ancient Stone Splint', slot: 'Utility', level: 1, marks: null, modifiers: { secondsOff: 0.1 } },
  { id: 'ThornbackSpikedNails', name: 'Thornback Spiked Nails', slot: 'Utility', level: 1, marks: null, modifiers: { prospecting: 3 } },
] satisfies readonly { id: string; name: string; slot: string; level: number; marks: number | null; modifiers: MiningModifiers }[];

export const terraNodes = [
  ...([
    ['A', [12, 66, 178, 290], { essence: 10 }],
    ['B', [582, 1194, 2374, 3554], { gem: 5 }],
    ['D', [27842, 38640, 52268, 65896], { xp: 2 }],
  ] as const).flatMap(([group, thresholds, modifiers]) => thresholds.map((knowledge, index) => ({
    id: `Terra${group}${index + 1}`, name: `Terra ${group}${index + 1}`, knowledge, level: [1, 20, 50, 80][index], modifiers,
  }))),
  { id: 'TerraMajor1', name: 'Terra Major 1', knowledge: 290, level: 20, modifiers: { shatter: 3 } },
  { id: 'TerraMajor2', name: 'Terra Major 2', knowledge: 3554, level: 20, modifiers: { all: 0.4 } },
] satisfies readonly { id: string; name: string; knowledge: number; level: number; modifiers: MiningModifiers }[];

// Rock-break tasks only. Value, early-break, geode, pet and skill-level tasks can
// contribute to the player's entered points but are outside the detour search.
const common = [[250, 1], [2500, 2], [20000, 3]] as const;
const highOre = [[250, 1], [2500, 2], [10000, 3], [25000, 5]] as const;
const earlyGem = [[150, 1], [1500, 2], [10000, 3]] as const;
const lateGem = [[150, 1], [1500, 2], [5000, 3], [10000, 5]] as const;
export const miningMasteryBreaks: Readonly<Record<string, readonly (readonly [breaks: number, points: number])[]>> = {
  Stone: common, Clay: common, CopperOre: common, IronOre: common, SilverOre: common,
  GoldOre: common, MithrilOre: common, AdamantiteOre: common,
  RuneEssence: [...common, [50000, 5]], PureEssence: [...common, [50000, 5]],
  Coal: [...common, [50000, 5], [100000, 8]],
  RuniteOre: highOre, DawnsteelOre: highOre, DragoniteOre: [...highOre, [60000, 8]],
  Topaz: earlyGem, Sapphire: earlyGem, Ruby: lateGem, Emerald: lateGem, Diamond: lateGem,
  Jadestone: [[100, 2], [1500, 3], [5000, 5], [10000, 8], [30000, 12]],
};

export const miningXpRanks = [
  { name: 'Apprentice Miner', points: 18 },
  { name: 'Veteran Miner', points: 137 },
] as const;
