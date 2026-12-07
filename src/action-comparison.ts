import { calculateActionPlan } from './calculator';
import { expectedArtisanSteps, type ArtisanAction } from './data/artisan';
import type { MiningAction } from './data/mining';
import type { WoodcuttingAction } from './data/woodcutting';
import { resolveWoodcuttingRates } from './data/woodcutting-modifiers';
import { planResourceRequirements, type Inventory, type ResourceRecipe } from './resource-planner';
import type { DecodedSave } from './schemas/save';

export function compareGatheringAction({
  action, save, useImportedBonuses, currentLevel, currentXp, targetXp, xpBonusPercent,
}: {
  action: WoodcuttingAction | MiningAction;
  save: DecodedSave | null;
  useImportedBonuses: boolean;
  currentLevel: number;
  currentXp: number;
  targetXp: number;
  xpBonusPercent: number;
}) {
  const woodcutting = 'health' in action;
  const rates = woodcutting ? resolveWoodcuttingRates(action, save, useImportedBonuses) : null;
  const intervalSeconds = rates?.intervalSeconds ?? action.intervalSeconds;
  const outputs = action.outputs.map((item, index) => ({
    ...item, quantity: item.quantity + (index === 0 ? rates?.primaryQuantityBonus ?? 0 : 0),
  }));
  const plan = calculateActionPlan({
    action: { ...action, outputs },
    currentXp,
    targetXp,
    percentageXpBonus: (xpBonusPercent + (rates?.xpPercentage ?? 0)) / 100,
    outputDoublingChance: (rates?.doublingPercentage ?? 0) / 100,
    effectiveIntervalSeconds: intervalSeconds,
  });
  const secondsPerHit = woodcutting ? action.hitIntervalSeconds : action.hitTiming.secondsPerHit;
  const prerequisites = [
    ...(action.requiredLevel > currentLevel ? [`${action.name} requires level ${action.requiredLevel} to start.`] : []),
    ...(action.prerequisiteNote ? [action.prerequisiteNote] : []),
  ];
  return { action, plan, intervalSeconds, secondsPerHit, expectedHits: intervalSeconds / secondsPerHit, prerequisites };
}

type ComparisonInput = {
  skill: string;
  action: ArtisanAction;
  skillActions: readonly ArtisanAction[];
  currentXp: number;
  targetXp: number;
  recipes: readonly ResourceRecipe[];
  inventory: Inventory;
  skillLevels: Inventory;
  currencyBalances?: Readonly<Record<string, bigint>>;
  xpBonusPercent: number;
  stepSkipPercent: number;
  creditPreparationXp: boolean;
};

export function compareTrainingAction({
  skill, action, skillActions, currentXp, targetXp, recipes, inventory, skillLevels, currencyBalances,
  xpBonusPercent, stepSkipPercent, creditPreparationXp,
}: ComparisonInput) {
  const xpMultiplier = 1 + xpBonusPercent / 100;
  const secondsPerBatch = (recipe: ArtisanAction) =>
    recipe.secondsPerStep * expectedArtisanSteps(recipe.steps, stepSkipPercent / 100);
  const craftSecondsPerBatch = secondsPerBatch(action);
  const stocked = calculateActionPlan({
    action, currentXp, targetXp, inventory, percentageXpBonus: xpMultiplier - 1,
    effectiveIntervalSeconds: craftSecondsPerBatch,
  });
  const actionBySource = new Map(skillActions.map((recipe) => [recipe.source, recipe]));
  const preparationRecipes = recipes.map((recipe) => {
    if (recipe.skill !== skill) return recipe;
    const artisan = actionBySource.get(recipe.source);
    return {
      ...recipe,
      baseXp: recipe.baseXp * xpMultiplier,
      intervalSeconds: artisan ? secondsPerBatch(artisan) : recipe.intervalSeconds,
    };
  });

  function prepare(batches: number) {
    const targets = batches > 0 ? action.inputs.map((input) => ({ ...input, quantity: input.quantity * batches })) : [];
    const plan = planResourceRequirements({ targets, recipes: preparationRecipes, inventory, skillLevels, currencyBalances });
    const preparationXp = plan.skills.find((row) => row.skill === skill)?.xp ?? 0;
    return { plan, preparationXp };
  }

  let batches = stocked.actions;
  if (creditPreparationXp && batches > 0 && action.inputs.length) {
    // Known ingredient recipes have fixed sources and whole batches. With a larger goal,
    // the bank covers the same or a smaller share and modeled preparation XP cannot fall.
    let low = 0;
    let high = batches;
    while (low < high) {
      const middle = low + Math.floor((high - low) / 2);
      const { preparationXp } = prepare(middle);
      if (middle * stocked.effectiveXpPerAction + preparationXp >= stocked.remainingXp) high = middle;
      else low = middle + 1;
    }
    batches = low;
  }

  const { plan, preparationXp } = prepare(batches);
  const gatheringSeconds = plan.steps.filter(({ recipe }) => recipe.kind === 'gathering')
    .reduce((total, step) => total + step.seconds, 0);
  const prepCraftSeconds = plan.activeSeconds - gatheringSeconds;
  const craftSeconds = batches * craftSecondsPerBatch;
  const actionRequirements = batches === 0 ? [] : [
    ...(action.requiredLevel > (skillLevels[skill] ?? 1)
      ? [`${action.name} requires ${skill} level ${action.requiredLevel} to start.`] : []),
    ...(action.prerequisiteNote ? [action.prerequisiteNote] : []),
  ];
  return {
    action, stocked, batches, plan, preparationXp, gatheringSeconds, prepCraftSeconds, craftSeconds,
    totalSeconds: plan.activeSeconds + craftSeconds,
    products: action.outputs.map((product) => ({ ...product, quantity: product.quantity * batches })),
    prerequisites: [...new Set([...actionRequirements, ...plan.prerequisites])],
  };
}
