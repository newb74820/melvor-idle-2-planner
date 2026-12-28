// The way to a technique level: which course to run at each point, for how long.

import { evaluateAgilityPath, agilityTechniqueLevel, techniqueLevelCap, techniqueXpAtLevel, type AgilityModifiers } from './agility';
import type { AgilityAction, AgilityTechnique, AgilityTechniqueProgress } from './agility-courses';
import { levelForXp, xpAtLevel } from './xp-table';

/** Technique levels the Agility Mastery Guild asks for in each technique. */
export const techniqueGuildLevels = [5, 15, 25, 35, 40];

export interface PathBonuses {
  modifiers: AgilityModifiers;
  /** Agility XP multiplier; technique XP is not affected by XP bonuses. */
  xpMultiplier: number;
}

export interface TechniqueRouteInput {
  actions: readonly AgilityAction[];
  technique: AgilityTechnique;
  targetLevel: number;
  techniqueXp: AgilityTechniqueProgress;
  agilityXp: number;
  bonusesFor: (action: AgilityAction) => PathBonuses;
  /** Stay on this path instead of the fastest one at each point. */
  pathId?: string;
}

interface RouteTotals {
  runs: number;
  seconds: number;
  expectedStarts: number;
  expectedAttempts: number;
  expectedFailures: number;
  expectedDamage: number;
  maxFailureHit: number;
  agilityXp: number;
}

export interface TechniqueRouteStep extends RouteTotals {
  /** `unlock` trains the Agility skill until a course for the technique opens. */
  kind: 'train' | 'unlock';
  action: AgilityAction;
  fromLevel: number;
  toLevel: number;
  fromAgilityLevel: number;
  toAgilityLevel: number;
  techniqueXp: number;
}

export interface TechniqueRoute extends RouteTotals {
  steps: TechniqueRouteStep[];
  techniqueXp: number;
  endingLevels: AgilityTechniqueProgress;
  endingAgilityLevel: number;
  /** False when no course can take the technique to the target. */
  reached: boolean;
}

/** Technique XP for completing a path: full for its primary technique, a quarter (at least 1) for the others on it. */
export function techniqueXpPerRun(action: AgilityAction, technique: AgilityTechnique): number {
  if (action.primaryTechnique === null || !action.obstacles.some(([used]) => used === technique)) return 0;
  return technique === action.primaryTechnique ? action.techniqueXp : Math.max(1, action.techniqueXp / 4);
}

const techniqueLevels = (xp: AgilityTechniqueProgress): AgilityTechniqueProgress =>
  Object.fromEntries(Object.entries(xp).map(([technique, value]) => [technique, agilityTechniqueLevel(value ?? 0)]));

/** Technique XP per hour on one path at these levels, counting failed runs. */
export function techniqueXpPerHour(action: AgilityAction, technique: AgilityTechnique, xp: AgilityTechniqueProgress, modifiers: AgilityModifiers): number {
  const path = evaluateAgilityPath(action, techniqueLevels(xp), modifiers);
  return 3600 * techniqueXpPerRun(action, technique) * path.chance / path.seconds;
}

const emptyTotals = (): RouteTotals => ({
  runs: 0, seconds: 0, expectedStarts: 0, expectedAttempts: 0, expectedFailures: 0, expectedDamage: 0, maxFailureHit: 0, agilityXp: 0,
});

function addTotals(totals: RouteTotals, more: RouteTotals) {
  for (const key of ['runs', 'seconds', 'expectedStarts', 'expectedAttempts', 'expectedFailures', 'expectedDamage', 'agilityXp'] as const) totals[key] += more[key];
  totals.maxFailureHit = Math.max(totals.maxFailureHit, more.maxFailureHit);
}

/**
 * Runs the path with the best technique XP per hour among those open, and looks
 * again whenever a technique levels up or a new course opens. If no course for
 * the technique is open yet, it first trains Agility on the open training course
 * with the best Agility XP per hour.
 */
export function planTechniqueRoute({ actions, technique, targetLevel, techniqueXp, agilityXp, bonusesFor, pathId }: TechniqueRouteInput): TechniqueRoute {
  const xp: AgilityTechniqueProgress = { ...techniqueXp };
  const target = techniqueXpAtLevel(Math.min(techniqueLevelCap, targetLevel));
  const training = actions.filter((action) => action.primaryTechnique !== null && action.techniqueXp > 0
    && action.inputs.length === 0 && !action.prerequisiteNote);
  const courses = training.filter((action) => techniqueXpPerRun(action, technique) > 0 && (pathId === undefined || action.id === pathId));
  const bonuses = new Map(training.map((action) => [action.id, bonusesFor(action)]));
  const steps: TechniqueRouteStep[] = [];
  const totals = emptyTotals();
  let skillXp = agilityXp;

  while ((xp[technique] ?? 0) < target) {
    const skillLevel = levelForXp(skillXp);
    const levels = techniqueLevels(xp);
    const open = courses.filter((action) => action.requiredLevel <= skillLevel);
    const kind = open.length > 0 ? 'train' : 'unlock';
    const candidates = kind === 'train' ? open : courses.length > 0 ? training.filter((action) => action.requiredLevel <= skillLevel) : [];
    let best: { action: AgilityAction; path: ReturnType<typeof evaluateAgilityPath>; rate: number } | null = null;
    for (const action of candidates) {
      const { modifiers, xpMultiplier } = bonuses.get(action.id)!;
      const path = evaluateAgilityPath(action, levels, modifiers);
      const rate = (kind === 'train' ? techniqueXpPerRun(action, technique) : action.baseXp * xpMultiplier) * path.chance / path.seconds;
      if (rate > 0 && (!best || rate > best.rate)) best = { action, path, rate };
    }
    if (!best) break;

    const { action, path } = best;
    const skillXpPerRun = action.baseXp * bonuses.get(action.id)!.xpMultiplier;
    const trained = [...new Set(action.obstacles.flatMap(([used]) => (used ? [used] : [])))];
    // Run until something changes: a level on this path, a course opening, or the target.
    let runs = Infinity;
    const until = (goal: number, have: number, perRun: number) => { if (perRun > 0 && goal > have) runs = Math.min(runs, Math.ceil((goal - have) / perRun)); };
    for (const used of trained) {
      const level = levels[used] ?? 1;
      if (level < techniqueLevelCap) until(techniqueXpAtLevel(level + 1), xp[used] ?? 0, techniqueXpPerRun(action, used));
    }
    if (kind === 'train') until(target, xp[technique] ?? 0, techniqueXpPerRun(action, technique));
    const nextCourse = Math.min(...training.filter((item) => item.requiredLevel > skillLevel).map((item) => item.requiredLevel));
    if (Number.isFinite(nextCourse)) until(xpAtLevel(nextCourse), skillXp, skillXpPerRun);
    if (!Number.isFinite(runs)) break;

    const starts = runs / path.chance;
    const leg: RouteTotals = {
      runs, seconds: path.seconds * starts, expectedStarts: starts, expectedAttempts: path.attempts * starts,
      expectedFailures: path.failures * starts, expectedDamage: path.damage * starts, maxFailureHit: path.maxHit, agilityXp: runs * skillXpPerRun,
    };
    let step = steps.at(-1);
    if (!step || step.action !== action || step.kind !== kind) {
      step = { ...emptyTotals(), kind, action, fromLevel: levels[technique] ?? 1, toLevel: 1, fromAgilityLevel: skillLevel, toAgilityLevel: skillLevel, techniqueXp: 0 };
      steps.push(step);
    }
    for (const used of trained) xp[used] = (xp[used] ?? 0) + runs * techniqueXpPerRun(action, used);
    skillXp += leg.agilityXp;
    addTotals(step, leg);
    addTotals(totals, leg);
    step.techniqueXp += runs * techniqueXpPerRun(action, technique);
    step.toLevel = agilityTechniqueLevel(xp[technique] ?? 0);
    step.toAgilityLevel = levelForXp(skillXp);
  }

  return {
    ...totals, steps, techniqueXp: (xp[technique] ?? 0) - (techniqueXp[technique] ?? 0), endingLevels: techniqueLevels(xp),
    endingAgilityLevel: levelForXp(skillXp), reached: (xp[technique] ?? 0) >= target,
  };
}
