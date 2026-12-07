import { astrologyActions, astrologyObservationSeconds, resolveAstrologyProgress, resolveAstrologyTelescopes } from './data/astrology';
import { miningActions, rockBreakTiming, type MiningAction } from './data/mining';
import { miningGear, miningMasteryBreaks, miningSources, miningXpRanks, pickaxeCoating, pickaxeHeads, terraNodes, type MiningModifiers } from './data/mining-upgrades';
import { skillProgress } from './data/skills';
import { supportedShopPurchases } from './data/shop-purchases';
import { levelForXp, xpAtLevel } from './data/xp-table';
import { planLevelRoute } from './level-progression-route';
import { mergePlanningInventory, planResourceRequirements, type Inventory, type ResourceRecipe } from './resource-planner';
import { resourceRecipesForCharacter } from './data/resource-recipes';
import type { DecodedSave } from './schemas/save';

type Setup = {
  purchases: readonly string[];
  equipment: Readonly<Record<string, string>>;
  nodes: readonly string[];
  masteryPoints: number;
  extraXp: number;
  extraBreakChance: number;
  secondsPerHit: number;
};

const shortId = (id: string) => id.replace(/^MelvorBase:/, '');

export function readMiningSetup(save: DecodedSave | null) {
  const supported = save?.version === 32 && !save.demo ? save : null;
  const terra = resolveAstrologyProgress(astrologyActions.find(({ id }) => id === 'Terra')!, supported);
  return {
    purchases: Object.entries(supportedShopPurchases(save) ?? {}).filter(([, count]) => count > 0).map(([id]) => shortId(id)),
    equipment: Object.fromEntries(Object.entries(supported?.miningToolbelt ?? {})
      .map(([slot, id]) => [shortId(slot).replace(/^Mining/, ''), shortId(id)])),
    nodes: [...(terra?.minorNodes ?? []), ...(terra?.majorNodes ?? [])].map(shortId),
    terraKnowledge: terra?.knowledge ?? null,
  };
}

function miningRates(action: MiningAction, setup: Setup) {
  const category = action.id.endsWith('Essence') ? 'essence' : action.name.endsWith('Vein') ? 'gem' : 'ore';
  const effects: MiningModifiers[] = [
    ...pickaxeHeads.filter(({ id }) => setup.purchases.includes(id)).map(({ modifiers }) => modifiers),
    ...terraNodes.filter(({ id }) => setup.nodes.includes(id)).map(({ modifiers }) => modifiers),
    ...miningGear.filter(({ id }) => Object.values(setup.equipment).includes(id)).map(({ modifiers }) => modifiers),
  ];
  if (setup.purchases.includes(pickaxeCoating.id) && pickaxeCoating.rocks.includes(action.id)) effects.push({ all: 10 });
  const sum = (key: keyof MiningModifiers) => effects.reduce((total, effect) => total + (effect[key] ?? 0), 0);
  const breakChance = Math.min(1, action.breakChance * (1 + (sum(category) + sum('all') + setup.extraBreakChance) / 100));
  const timing = rockBreakTiming(breakChance, Math.max(0.001, setup.secondsPerHit - sum('secondsOff')), Math.min(1, sum('prospecting') / 100));
  const masteryXp = miningXpRanks.filter(({ points }) => setup.masteryPoints >= points).length * 10;
  const xpPerBreak = action.baseXp * (1 + (setup.extraXp + masteryXp + sum('xp')) / 100) * (1 + sum('shatter') / 100);
  const seconds = timing.expectedHits * timing.secondsPerHit;
  return { xpPerBreak, seconds, xpHour: xpPerBreak * 3600 / seconds };
}

export function miningRoute(startXp: number, targetXp: number, setup: Setup, allowedRocks: readonly string[] = []) {
  const rocks = miningActions.filter(({ id, prerequisiteNote }) => !prerequisiteNote || allowedRocks.includes(id));
  const route = planLevelRoute(startXp, targetXp, rocks.map((action) => {
    const rate = miningRates(action, setup);
    return { action, xpPerAction: rate.xpPerBreak, secondsPerAction: rate.seconds };
  }));
  return { ...route, steps: route.steps.map(({ actions, ...step }) => ({ ...step, breaks: actions })) };
}

type MasteryStep = { action: MiningAction; breaks: number; points: number; seconds: number; xp: number };

export function miningMasteryDetour(startXp: number, setup: Setup, goalPoints: number, progress: Inventory) {
  const gap = goalPoints - setup.masteryPoints;
  if (gap <= 0) return null;
  // One option per rock. Higher tiers also complete its unfinished lower tiers.
  let plans = new Map<number, { steps: MasteryStep[]; seconds: number; xp: number; points: number }>(
    [[0, { steps: [], seconds: 0, xp: 0, points: 0 }]],
  );
  for (const action of miningActions) {
    const count = progress[action.id];
    if (count === undefined || action.requiredLevel > levelForXp(startXp)) continue;
    const tiers = (miningMasteryBreaks[action.id] ?? []).filter(([required]) => required > count);
    const rate = miningRates(action, setup);
    const next = new Map(plans);
    let points = 0;
    for (const [required, earned] of tiers) {
      points += earned;
      const breaks = required - count;
      const step = { action, breaks, points, seconds: breaks * rate.seconds, xp: breaks * rate.xpPerBreak };
      for (const plan of plans.values()) {
        const key = Math.min(gap, plan.points + step.points);
        const seconds = plan.seconds + step.seconds;
        if (seconds < (next.get(key)?.seconds ?? Infinity)) {
          next.set(key, { steps: [...plan.steps, step], seconds, xp: plan.xp + step.xp, points: plan.points + step.points });
        }
      }
    }
    plans = next;
  }
  return plans.get(gap) ?? null;
}

type Candidate = {
  id: string;
  name: string;
  category: string;
  source: string;
  requiredLevel: number;
  changes: Partial<Setup>;
  setupSeconds: number;
  xp?: number;
  steps: string[];
  blockers: string[];
};

export function planMiningProgression({ startXp, targetLevel, setup, save, inventoryOverrides, allowedRocks, masteryProgress }: {
  startXp: number;
  targetLevel: number;
  setup: Setup;
  save: DecodedSave | null;
  inventoryOverrides: Inventory;
  allowedRocks: readonly string[];
  masteryProgress: Inventory;
}) {
  const targetXp = xpAtLevel(targetLevel);
  const baseline = miningRoute(startXp, targetXp, setup, allowedRocks);
  const level = levelForXp(startXp);
  const inventory = mergePlanningInventory(save?.bank.items, inventoryOverrides);
  const candidates: Candidate[] = [];
  const routeTo = (required: number) => miningRoute(startXp, Math.min(targetXp, xpAtLevel(required)), setup, allowedRocks);
  const resourceRecipes = resourceRecipesForCharacter(save);
  const recipes: ResourceRecipe[] = resourceRecipes.map((recipe) => {
    const rock = miningActions.find((action) => recipe.id === `mining-${action.id}`);
    if (!rock) return recipe;
    const rate = miningRates(rock, setup);
    return { ...recipe, intervalSeconds: rate.seconds, baseXp: rate.xpPerBreak,
      prerequisiteNote: allowedRocks.includes(rock.id) ? undefined : recipe.prerequisiteNote };
  });
  const skillLevels = Object.fromEntries((['Woodcutting', 'Mining', 'Smithing', 'Crafting', 'Beastcrafting'] as const)
    .flatMap((skill) => {
      const progress = save && skillProgress(save.skills, skill);
      return progress ? [[skill, progress.level]] : [];
    }));
  const shopOptions = [...pickaxeHeads, pickaxeCoating];
  for (const upgrade of shopOptions) {
    if (upgrade.level >= targetLevel || setup.purchases.includes(upgrade.id)) continue;
    const prefix = routeTo(upgrade.level);
    const stock = { ...inventory };
    for (const step of prefix.steps) {
      for (const output of step.action.outputs) stock[output.itemId] = (stock[output.itemId] ?? 0) + step.breaks * output.quantity;
    }
    const chain = (upgrade === pickaxeCoating ? [upgrade] : pickaxeHeads.slice(0, pickaxeHeads.indexOf(upgrade as typeof pickaxeHeads[number]) + 1))
      .filter(({ id }) => !setup.purchases.includes(id));
    const prep = planResourceRequirements({
      targets: chain.map(({ ingredient }) => ingredient), recipes, inventory: stock,
      skillLevels: { ...skillLevels, Mining: Math.max(level, upgrade.level) },
    });
    const gp = chain.reduce((sum, purchase) => sum + purchase.gp, 0);
    const blockers = [...prep.prerequisites, ...prep.external.map(({ external, itemName }) => `Source ${external.toLocaleString()} ${itemName} separately.`)];
    if (!save) blockers.push(`Verify ${gp.toLocaleString()} GP in your wallet.`);
    else if (BigInt(save.gp) < BigInt(gp)) blockers.push(`Need ${(BigInt(gp) - BigInt(save.gp)).toLocaleString()} more GP.`);
    candidates.push({
      id: upgrade.id, name: upgrade.name, category: 'Shop', source: miningSources.shop, requiredLevel: upgrade.level,
      changes: { purchases: [...setup.purchases, ...chain.map(({ id }) => id)] }, setupSeconds: prep.activeSeconds,
      xp: prep.skills.find(({ skill }) => skill === 'Mining')?.xp,
      steps: [
        `Buy ${chain.map(({ name }) => name).join(' → ')} for ${gp.toLocaleString()} GP and ${chain.map(({ ingredient }) => `${ingredient.quantity} ${ingredient.itemName}`).join(', ')}.`,
        ...prep.steps.map(({ recipe, batches }) => `${recipe.name} × ${batches.toLocaleString()}`),
      ],
      blockers,
    });
  }

  for (const gear of miningGear) {
    if (gear.level >= targetLevel || Object.values(setup.equipment).includes(gear.id)) continue;
    const owned = (inventory[gear.id] ?? 0) > 0;
    const marks = save ? BigInt(save.wallet.AgilityMark ?? '0') : 0n;
    const utilitySlots = Object.entries(setup.equipment)
      .filter(([slot, item]) => item && /^Utility[12]$/.test(slot)).map(([slot]) => slot);
    const slot = gear.slot !== 'Utility' ? gear.slot
      : !utilitySlots.includes('Utility1') ? 'Utility1' : setup.masteryPoints >= 137 && !utilitySlots.includes('Utility2') ? 'Utility2' : 'Utility1';
    const blockers = owned ? [] : gear.marks === null ? ['Obtain the item first. Drop acquisition time is unmodeled.']
      : !save || marks < BigInt(gear.marks) ? [`Budget ${gear.marks.toLocaleString()} Agility Marks. Earning time is unmodeled.`] : [];
    candidates.push({
      id: gear.id, name: gear.name, category: 'Gear', source: miningSources.gear, requiredLevel: gear.level,
      changes: { equipment: { ...setup.equipment, [slot]: gear.id } }, setupSeconds: 0,
      steps: [owned ? `Equip from bank in ${slot}.` : gear.marks === null ? `Obtain and equip in ${slot}.`
        : `Buy for ${gear.marks.toLocaleString()} Agility Marks and equip in ${slot}.`],
      blockers,
    });
  }

  const imported = readMiningSetup(save);
  const astrology = save && skillProgress(save.skills, 'Astrology');
  const strength = save && skillProgress(save.skills, 'Strength');
  const telescopes = resolveAstrologyTelescopes(save);
  const woodcutting = save && skillProgress(save.skills, 'Woodcutting');
  const farming = save && skillProgress(save.skills, 'Farming');
  const canTrainDeedree = (woodcutting?.level ?? 1) >= 8 || (farming?.level ?? 1) >= 6;
  const astrologyInterval = astrologyObservationSeconds(3, telescopes.intervalReduction);
  const trainingObservations = canTrainDeedree
    ? Math.ceil(Math.max(0, xpAtLevel(10) - (astrology?.xp ?? 0)) / (4 * (1 + telescopes.xp / 100))) : 0;
  const minorNodes = terraNodes.filter(({ id }) => !id.startsWith('TerraMajor'));
  for (const node of terraNodes) {
    if (node.level >= targetLevel || setup.nodes.includes(node.id)) continue;
    const major = node.id.startsWith('TerraMajor');
    const requiredLevel = Math.max(node.level, (strength?.level ?? 1) >= 8 ? 1 : 8);
    const blockers = [];
    if ((astrology?.level ?? 1) < 10 && !canTrainDeedree) {
      blockers.push('Reach Astrology 10. Deedree needs Woodcutting 8 or Farming 6 before that training can be timed.');
    }
    if (imported.terraKnowledge === null) blockers.push('Confirm your current Terra Knowledge. Estimate starts at zero.');
    const eligibleNodes = minorNodes.filter((minor) => minor.level <= Math.max(level, requiredLevel));
    const existingMinorCount = setup.nodes.filter((id) => !id.startsWith('TerraMajor')).length;
    const newMinorCount = Math.max(0, (node.id === 'TerraMajor1' ? 4 : 8) - existingMinorCount);
    const requiredMinor = major && newMinorCount > 0 ? eligibleNodes.filter(({ id }) => !setup.nodes.includes(id))
      .sort((a, b) => a.knowledge - b.knowledge)[newMinorCount - 1] : undefined;
    const knowledgeGoal = Math.max(node.knowledge, requiredMinor?.knowledge ?? 0);
    const nodesToClaim = eligibleNodes.filter(({ knowledge }) => knowledge <= knowledgeGoal);
    if (major) {
      const earned = new Set([...setup.nodes.filter((id) => !id.startsWith('TerraMajor')), ...nodesToClaim.map(({ id }) => id)]).size;
      if (earned < (node.id === 'TerraMajor1' ? 4 : 8)) blockers.push('Unlock more Terra minor nodes to qualify for this major node.');
    }
    const observations = Math.ceil(Math.max(0, knowledgeGoal - (imported.terraKnowledge ?? 0)) / (1 + telescopes.knowledge / 100));
    candidates.push({
      id: node.id, name: node.name, category: 'Astrology', source: miningSources.astrology, requiredLevel,
      changes: { nodes: [...new Set([...setup.nodes, ...nodesToClaim.map(({ id }) => id), node.id])] },
      setupSeconds: (trainingObservations + observations) * astrologyInterval,
      steps: [
        ...(trainingObservations > 0 ? [`Train Astrology to level 10 with ${trainingObservations.toLocaleString()} Deedree observations.`] : []),
        `Observe Terra ${observations.toLocaleString()} times and claim eligible minor nodes through ${knowledgeGoal.toLocaleString()} Knowledge${major ? `, then claim ${node.name}` : ''}.`,
      ],
      blockers,
    });
  }

  const masteryChecks: { name: string; points: number; available: boolean }[] = [];
  for (const rank of miningXpRanks) {
    if (setup.masteryPoints >= rank.points) continue;
    const detour = miningMasteryDetour(startXp, setup, rank.points, masteryProgress);
    masteryChecks.push({ ...rank, available: detour !== null });
    if (!detour) continue;
    candidates.push({
      id: rank.name, name: rank.name, category: 'Mastery', source: miningSources.mastery, requiredLevel: level,
      changes: { masteryPoints: setup.masteryPoints + detour.points }, setupSeconds: detour.seconds, xp: detour.xp,
      steps: detour.steps.map(({ action, breaks, points }) => `Break ${breaks.toLocaleString()} more ${action.name} (+${points} points).`),
      blockers: [],
    });
  }

  const upgrades = startXp >= targetXp ? [] : candidates.flatMap((candidate) => {
    const prefix = routeTo(candidate.requiredLevel);
    if (prefix.endXp >= targetXp) return [];
    const finish = miningRoute(prefix.endXp + (candidate.xp ?? 0), targetXp, { ...setup, ...candidate.changes }, allowedRocks);
    const total = prefix.seconds + candidate.setupSeconds + finish.seconds;
    return [{ ...candidate, total, unlockSeconds: prefix.seconds, saved: baseline.seconds - total, nextRock: finish.steps[0]?.action.name }];
  }).sort((a, b) => Number(a.blockers.length > 0) - Number(b.blockers.length > 0) || b.saved - a.saved);
  return { baseline, upgrades, masteryChecks };
}
