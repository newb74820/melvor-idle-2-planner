import { astrologyActions, astrologyObservationSeconds, minorKnowledgeThresholds, resolveAstrologyProgress, resolveAstrologyTelescopes } from './data/astrology';
import { fishingActions, type FishingAction } from './data/fishing';
import { recipeItemAmount } from './data/recipe-items';
import { resourceRecipesForCharacter } from './data/resource-recipes';
import { findSkillId, skillProgress } from './data/skills';
import { supportedShopPurchases } from './data/shop-purchases';
import { woodcuttingActions, type WoodcuttingAction } from './data/woodcutting';
import { resolveWoodcuttingRates } from './data/woodcutting-modifiers';
import { levelForXp, xpAtLevel } from './data/xp-table';
import { planLevelRoute } from './level-progression-route';
import { mergePlanningInventory, planResourceRequirements, type Inventory } from './resource-planner';
import type { DecodedSave } from './schemas/save';

export type GatheringSkill = 'Woodcutting' | 'Fishing';

export const gatheringSources = {
  Woodcutting: { shop: 'https://melvor2.wiki/w/Shop_Woodcutting/', gear: 'https://melvor2.wiki/w/Woodcutting/' },
  Fishing: { shop: 'https://melvor2.wiki/w/Shop_Fishing/', gear: 'https://melvoridle.wiki/melvor-idle-2/mechanics/fishing' },
  astrology: 'https://melvor2.wiki/w/Astrology/',
};

// Axe heads and reels share this shop cost and unlock ladder.
const attachmentTiers = [
  ['Copper', 'Copper Bar', 5, 15, 1000], ['Iron', 'Iron Bar', 10, 25, 5000],
  ['Steel', 'Steel Bar', 25, 40, 15000], ['Mithril', 'Mithril Bar', 35, 50, 30000],
  ['Adamant', 'Adamantite Bar', 45, 75, 75000], ['Rune', 'Runite Bar', 55, 125, 150000],
  ['Dawnsteel', 'Dawnsteel Bar', 70, 150, 500000], ['Dragon', 'Dragonite Bar', 85, 350, 2000000],
] as const;
const xpNodes = [[12, 1], [66, 20], [178, 50], [290, 80]] as const;

export function gatheringShopUpgrades(skill: GatheringSkill) {
  return attachmentTiers.map(([tier, bar, level, quantity, gp]) => ({
    id: `MelvorBase:${tier}${skill === 'Woodcutting' ? 'AxeHead' : 'Reel'}`,
    name: `${tier} ${skill === 'Woodcutting' ? 'Axe Head' : 'Reel'}`,
    level, ingredient: recipeItemAmount([bar, quantity]), gp,
  }));
}

export function fishingCastSeconds(action: Pick<FishingAction, 'minSeconds' | 'maxSeconds'>, reels: number, fasterPercent: number) {
  const multiplier = 1 - fasterPercent / 100;
  return (action.minSeconds + Math.max(action.minSeconds, action.maxSeconds - reels)) * multiplier / 2;
}

export function hasImportedFishingRaincoat(save: DecodedSave | null) {
  return save?.version === 32 && !save.demo &&
    save.fishingToolbelt?.['MelvorBase:FishingTorso'] === 'MelvorBase:FishermansRaincoat';
}

type Model = {
  purchases: Readonly<Record<string, number>>;
  xpNodes: readonly string[];
  equippedBoots?: string;
  equippedGloves?: string;
  raincoat: boolean;
};

export function estimateGatheringProgression({
  skill, startXp, targetLevel, save, inventoryOverrides, purchaseOverrides = {}, extraXp = 0,
  fishingMasteryXp = 0, fasterCasts = 0, raincoat = hasImportedFishingRaincoat(save), allowLifebinder = false,
}: {
  skill: GatheringSkill; startXp: number; targetLevel: number; save: DecodedSave | null;
  inventoryOverrides: Inventory; purchaseOverrides?: Readonly<Record<string, number>>; extraXp?: number;
  fishingMasteryXp?: number; fasterCasts?: number; raincoat?: boolean; allowLifebinder?: boolean;
}) {
  const targetXp = xpAtLevel(targetLevel);
  const level = levelForXp(startXp);
  const supported = save?.version === 32 && !save.demo ? save : null;
  const importedPurchases = supportedShopPurchases(save);
  const constellation = astrologyActions.find(({ id }) => id === (skill === 'Woodcutting' ? 'Deedree' : 'Ameria'))!;
  const astrology = resolveAstrologyProgress(constellation, supported);
  const shop = gatheringShopUpgrades(skill);
  const model: Model = {
    purchases: { ...importedPurchases, ...purchaseOverrides },
    xpNodes: skill === 'Woodcutting' ? [...new Set([...(supported?.deedreeNodes ?? []), ...(astrology?.minorNodes ?? []), ...(astrology?.majorNodes ?? [])])]
      : astrology?.minorNodes ?? [],
    equippedBoots: supported?.woodcuttingToolbelt?.['MelvorBase:WoodcuttingBoots'],
    equippedGloves: supported?.woodcuttingToolbelt?.['MelvorBase:WoodcuttingGloves'],
    raincoat,
  };
  function woodcuttingSave(current: Model) {
    return {
      ...supported, version: 32, demo: false, skills: supported?.skills ?? [],
      shopPurchases: current.purchases, deedreeNodes: [...current.xpNodes],
      woodcuttingToolbelt: {
        ...supported?.woodcuttingToolbelt,
        ...(current.equippedBoots ? { 'MelvorBase:WoodcuttingBoots': current.equippedBoots } : {}),
        ...(current.equippedGloves ? { 'MelvorBase:WoodcuttingGloves': current.equippedGloves } : {}),
      },
    };
  }
  const xpNodeCount = (current: Model) => xpNodes.filter((_, index) =>
    current.xpNodes.includes(`MelvorBase:${constellation.id}A${index + 1}`)).length;
  const ownedReels = (current: Model) => shop.filter(({ id }) => (current.purchases[id] ?? 0) > 0);
  function route(fromXp: number, toXp: number, current: Model) {
    const adjustedSave = woodcuttingSave(current);
    const reels = ownedReels(current).length;
    const rates = skill === 'Woodcutting'
      ? woodcuttingActions.filter(({ prerequisiteNote, category }) => !prerequisiteNote && category !== 'quest').map((action) => {
        const rate = resolveWoodcuttingRates(action, adjustedSave, true);
        return { action, xpPerAction: action.baseXp * (1 + (rate.xpPercentage + extraXp) / 100), secondsPerAction: rate.intervalSeconds };
      })
      : fishingActions.filter(({ prerequisiteNote }) => !prerequisiteNote || allowLifebinder).map((action) => ({
        action, xpPerAction: action.baseXp * (1 + (xpNodeCount(current) * 2 + fishingMasteryXp + extraXp) / 100),
        secondsPerAction: fishingCastSeconds(action, reels, fasterCasts + (current.raincoat ? 2 : 0)),
      }));
    return planLevelRoute<WoodcuttingAction | FishingAction>(fromXp, toXp, rates);
  }
  const baseline = route(startXp, targetXp, model);
  const woodcuttingRates = skill === 'Woodcutting' ? resolveWoodcuttingRates(woodcuttingActions[0], woodcuttingSave(model), true) : null;
  const upgradesApplied = woodcuttingRates
    ? (woodcuttingRates.shopBonuses ?? []).map(({ id, name, effect, percentage }) => ({
        name, effect: `+${percentage}% ${effect}`, owned: (importedPurchases?.[`MelvorBase:${id}`] ?? 0) > 0,
        affectsTime: effect === 'double damage chance' || effect === 'instant cut chance',
      }))
    : ownedReels(model).map(({ id, name }) => ({
        name, effect: '−1 s maximum cast time', owned: (importedPurchases?.[id] ?? 0) > 0, affectsTime: true,
      }));
  if (woodcuttingRates && model.purchases['MelvorBase:IronsteelAxeHeadCoating'] > 0) {
    upgradesApplied.push({ name: 'Ironsteel Axe Head Coating', effect: '−1 HP on Teak, Maple, and Mahogany', owned: true, affectsTime: true });
  }
  const applied = {
    astrologyXp: xpNodeCount(model) * 2,
    weakSpots: woodcuttingRates?.deedree?.hasWeakSpotBonus ?? false,
    upgrades: upgradesApplied,
    reelCount: skill === 'Fishing' ? ownedReels(model).length : 0,
    raincoat: skill === 'Fishing' && model.raincoat,
    gear: [
      ...(woodcuttingRates?.importedBonuses ?? []).map(({ name, percentage }) => `${name} (+${percentage}% XP)`),
      ...(woodcuttingRates?.activeEffects ?? []).filter((entry) => !('id' in entry) &&
        (entry.effect === 'double damage chance' || entry.effect === 'instant cut chance'))
        .map(({ name, effect, percentage }) => `${name} (+${percentage}% ${effect})`),
    ],
    masteryXp: woodcuttingRates?.mastery?.xpPercentage ?? fishingMasteryXp,
  };
  const inventory = mergePlanningInventory(save?.bank.items, inventoryOverrides);
  const recipes = resourceRecipesForCharacter(save);
  const skillLevels = Object.fromEntries((save?.skills ?? []).flatMap((entry) => {
    const id = findSkillId(entry.name);
    return id ? [[id, entry.level ?? levelForXp(entry.xp)]] : [];
  }));

  type Option = {
    id: string; name: string; source: string; level: number; setupSeconds: number; unlockSeconds: number;
    total: number; saved: number; nextAction?: string; steps: string[]; blockers: string[];
    effect?: string; owned?: boolean;
  };
  const options: Option[] = [];
  function estimate(
    id: string, name: string, source: string, requiredLevel: number, setupSeconds: number,
    changes: Partial<Model>, steps: string[], blockers: string[], preparationXp = 0,
    details: Pick<Option, 'effect' | 'owned'> = {},
  ) {
    const prefix = route(startXp, Math.min(targetXp, xpAtLevel(requiredLevel)), model);
    if (prefix.endXp >= targetXp) return;
    const finish = route(prefix.endXp + preparationXp, targetXp, { ...model, ...changes });
    const total = prefix.seconds + setupSeconds + finish.seconds;
    options.push({ id, name, source, level: requiredLevel, setupSeconds, unlockSeconds: prefix.seconds,
      total, saved: baseline.seconds - total, nextAction: finish.steps[0]?.action.name, steps, blockers, ...details });
  }

  if (targetXp <= startXp) return { baseline, options, applied };
  for (const [index, upgrade] of shop.entries()) {
    if (upgrade.level >= targetLevel || (model.purchases[upgrade.id] ?? 0) > 0) continue;
    const chain = shop.slice(0, index + 1).filter(({ id }) => (model.purchases[id] ?? 0) <= 0);
    const prep = planResourceRequirements({
      targets: chain.map(({ ingredient }) => ingredient), recipes, inventory,
      skillLevels: { ...skillLevels, [skill]: Math.max(level, upgrade.level) },
    });
    const gp = chain.reduce((sum, entry) => sum + entry.gp, 0);
    const blockers = [...prep.prerequisites, ...prep.external.map(({ itemName, external }) => `Source ${external.toLocaleString()} ${itemName} separately.`)];
    if (!save) blockers.push('Import a save to check your wallet and bank.');
    else if (BigInt(save.gp) < gp) blockers.push(`Need ${(BigInt(gp) - BigInt(save.gp)).toLocaleString()} more GP.`);
    estimate(upgrade.id, upgrade.name, gatheringSources[skill].shop, upgrade.level, prep.activeSeconds, {
      purchases: { ...model.purchases, ...Object.fromEntries(chain.map(({ id }) => [id, 1])) },
    }, [
      `Buy ${chain.map(({ name }) => name).join(' → ')} for ${gp.toLocaleString()} GP and ${chain.map(({ ingredient }) => `${ingredient.quantity} ${ingredient.itemName}`).join(', ')}.`,
      ...prep.steps.map(({ recipe, batches }) => `${recipe.name} × ${batches.toLocaleString()}`),
    ], blockers, prep.skills.find((entry) => entry.skill === skill)?.xp);
  }

  const astrologyProgress = save && skillProgress(save.skills, 'Astrology');
  const telescopes = resolveAstrologyTelescopes(save);
  const astrologyInterval = astrologyObservationSeconds(constellation.intervalSeconds, telescopes.intervalReduction);
  for (const [index, [knowledge, unlockLevel]] of xpNodes.entries()) {
    const id = `MelvorBase:${constellation.id}A${index + 1}`;
    if (model.xpNodes.includes(id)) continue;
    const alternative = constellation.requirements[1];
    const alternativeMet = save && (skillProgress(save.skills, alternative[0])?.level ?? 1) >= alternative[1];
    const requiredLevel = Math.max(unlockLevel, alternativeMet ? 1 : constellation.requirements[0][1]);
    const blockers = [];
    const startingAstrologyXp = astrologyProgress?.xp ?? 0;
    const requiredAstrologyXp = xpAtLevel(constellation.requiredLevel);
    const trainingRates = astrologyActions.filter((study) => study.requirements.some(([requirement, minimum]) =>
      (requirement === skill ? Math.max(level, requiredLevel) : skillLevels[requirement] ?? 1) >= minimum))
      .map((action) => ({ action, xpPerAction: action.baseXp * (1 + telescopes.xp / 100),
        secondsPerAction: astrologyObservationSeconds(action.intervalSeconds, telescopes.intervalReduction) }));
    const training = startingAstrologyXp < requiredAstrologyXp &&
      trainingRates.some(({ action }) => action.requiredLevel <= levelForXp(startingAstrologyXp))
      ? planLevelRoute(startingAstrologyXp, requiredAstrologyXp, trainingRates) : undefined;
    if (startingAstrologyXp < requiredAstrologyXp && !training) {
      blockers.push(`Reach Astrology level ${constellation.requiredLevel} first. No supported constellation is available to start that training.`);
    }
    if (astrology?.knowledge == null) blockers.push('Confirm current constellation Knowledge. Estimate starts at zero.');
    const observations = Math.ceil(Math.max(0, knowledge - (astrology?.knowledge ?? 0)) / (1 + telescopes.knowledge / 100));
    const nodes = xpNodes.slice(0, index + 1).filter(([, nodeLevel]) => nodeLevel <= Math.max(level, requiredLevel))
      .map((_, nodeIndex) => `MelvorBase:${constellation.id}A${nodeIndex + 1}`);
    estimate(id, `${constellation.id} A${index + 1}`, gatheringSources.astrology, requiredLevel,
      (training?.seconds ?? 0) + observations * astrologyInterval, { xpNodes: [...new Set([...model.xpNodes, ...nodes])] },
      [
        ...(training?.steps.map(({ action, actions, toLevel }) => `Study ${action.name} ${actions.toLocaleString()} times to reach Astrology level ${toLevel}.`) ?? []),
        `Study ${constellation.id} ${observations.toLocaleString()} times and claim eligible XP nodes through ${knowledge.toLocaleString()} Knowledge.`,
      ], blockers, 0, { effect: `+${(nodes.filter((node) => !model.xpNodes.includes(node)).length) * 2}% ${skill} XP by claiming these nodes` });
  }

  const weakSpotId = 'MelvorBase:DeedreeMajor2';
  if (skill === 'Woodcutting' && !model.xpNodes.includes(weakSpotId)) {
    const farming = skillLevels.Farming ?? 1;
    const unlocked = new Set(model.xpNodes.filter((node) => /^MelvorBase:Deedree[A-D][1-4]$/.test(node)));
    const choices: Option[] = [];
    for (const requiredLevel of new Set([Math.max(level, farming >= 6 ? 1 : 8), 20, 50, 80])) {
      if (requiredLevel < level || requiredLevel >= targetLevel) continue;
      const eligible = minorKnowledgeThresholds.flatMap((knowledge, index) => {
        const group = 'ABCD'[Math.floor(index / 4)];
        const tier = index % 4;
        const id = `MelvorBase:Deedree${group}${tier + 1}`;
        const eligibleAtLevel = index < 8 ? requiredLevel >= [1, 20, 50, 80][tier] : farming >= [1, 15, 40, 70][tier];
        return eligibleAtLevel && !unlocked.has(id) ? [{ id, knowledge }] : [];
      });
      const remaining = Math.max(0, 8 - unlocked.size);
      if (eligible.length < remaining) continue;
      const needed = eligible.slice(0, remaining);
      const knowledgeGoal = needed.at(-1)?.knowledge ?? 0;
      const casts = Math.ceil(Math.max(0, knowledgeGoal - (astrology?.knowledge ?? 0)) / (1 + telescopes.knowledge / 100));
      const before = options.length;
      estimate(weakSpotId, 'Deedree Major 2', gatheringSources.astrology, requiredLevel, casts * astrologyInterval,
        { xpNodes: [...model.xpNodes, ...needed.map(({ id }) => id), weakSpotId] },
        [casts > 0 ? `Study Deedree ${casts.toLocaleString()} times to reach ${knowledgeGoal.toLocaleString()} Knowledge.` : 'Use your existing Deedree Knowledge.',
          'Claim eight eligible minor nodes in total, then unlock Deedree Major 2.'],
        casts > 0 && astrology?.knowledge == null ? ['Confirm current Deedree Knowledge. Estimate starts at zero.'] : [],
        0, { effect: '+4% weak-spot chance when cutting trees' });
      if (options.length > before) choices.push(options.pop()!);
    }
    const best = choices.sort((a, b) => b.saved - a.saved)[0];
    if (best) options.push(best);
  }

  const gear = skill === 'Woodcutting' ? [
    { id: 'TreesproutBoots', name: 'Treesprout Boots', already: model.equippedBoots === 'MelvorBase:TreesproutBoots',
      changes: { equippedBoots: 'MelvorBase:TreesproutBoots' } },
    { id: 'WoodcuttersGloves', name: 'Woodcutter’s Gloves', already: model.equippedGloves === 'MelvorBase:WoodcuttersGloves',
      changes: { equippedGloves: 'MelvorBase:WoodcuttersGloves' } },
  ] : [{ id: 'FishermansRaincoat', name: 'Fisherman’s Raincoat', already: model.raincoat, changes: { raincoat: true } }];
  for (const item of gear) {
    if (item.already) continue;
    const owned = (inventory[item.id] ?? 0) > 0;
    estimate(item.id, item.name, gatheringSources[skill].gear, 1, 0, item.changes,
      [owned ? `Equip ${item.name} from your bank.` : `Obtain and equip ${item.name}.`],
      owned ? [] : ['Item acquisition time is outside this estimate.'], 0, { owned });
  }
  return { baseline, applied, options: options.sort((a, b) => Number(a.blockers.length > 0) - Number(b.blockers.length > 0) || b.saved - a.saved) };
}
