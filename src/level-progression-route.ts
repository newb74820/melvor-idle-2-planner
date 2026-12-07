import { levelForXp, xpAtLevel } from './data/xp-table';

type Rate<Action> = { action: Action; xpPerAction: number; secondsPerAction: number };

export function planLevelRoute<Action extends { requiredLevel: number }>(
  startXp: number,
  targetXp: number,
  rates: readonly Rate<Action>[],
) {
  const ranked = rates.map((rate) => ({ ...rate, xpHour: rate.xpPerAction * 3600 / rate.secondsPerAction }))
    .sort((a, b) => b.xpHour - a.xpHour);
  const steps: { action: Action; fromLevel: number; toLevel: number; actions: number; seconds: number; xpHour: number }[] = [];
  let xp = startXp;
  while (xp < targetXp) {
    const fromLevel = levelForXp(xp);
    const current = ranked.find(({ action }) => action.requiredLevel <= fromLevel);
    if (!current) throw new RangeError('No supported action is available at the starting level.');
    const next = ranked.filter(({ action, xpHour }) => xpHour > current.xpHour && action.requiredLevel > fromLevel)
      .reduce((level, { action }) => Math.min(level, action.requiredLevel), Infinity);
    const stopXp = Number.isFinite(next) ? Math.min(targetXp, xpAtLevel(next)) : targetXp;
    const actions = Math.max(1, Math.ceil((stopXp - xp) / current.xpPerAction - 1e-10));
    xp = Math.max(stopXp, xp + actions * current.xpPerAction);
    steps.push({ action: current.action, fromLevel, toLevel: levelForXp(xp), actions,
      seconds: actions * current.secondsPerAction, xpHour: current.xpHour });
  }
  return { steps, endXp: xp, seconds: steps.reduce((total, step) => total + step.seconds, 0) };
}
