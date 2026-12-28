import { ChevronDown } from 'lucide-react';
import { useMemo } from 'react';
import { agilityTechniqueLevel, techniqueLevelCap, techniqueXpAtLevel } from '../data/agility';
import { agilityTechniques, type AgilityAction, type AgilityTechniqueProgress } from '../data/agility-courses';
import { planTechniqueRoute, techniqueGuildLevels, techniqueXpPerHour, techniqueXpPerRun, type PathBonuses } from '../data/agility-route';
import { levelForXp } from '../data/xp-table';
import { startingAgilityXp, type AgilitySettings } from './AgilityFields';
import { ProgressBar } from './progress-ui';
import { TrainingDamageSummary } from './TrainingFood';

const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

/** Which courses take a technique to a level, and how long they take. */
export default function AgilityRankPlanner({ actions, settings, importedXp, agilityXp, bonusesFor, fromSave, inventory, formatDuration, onUpdate }: {
  actions: readonly AgilityAction[];
  settings: AgilitySettings;
  importedXp?: AgilityTechniqueProgress | null;
  agilityXp: number;
  bonusesFor: (action: AgilityAction) => PathBonuses;
  /** Whether bonuses were read from the save. */
  fromSave: boolean;
  inventory: Readonly<Record<string, number>>;
  formatDuration: (seconds: number) => string;
  onUpdate: (patch: AgilitySettings) => void;
}) {
  const xp = useMemo(() => startingAgilityXp(settings, importedXp), [settings, importedXp]);
  const technique = settings.planTechnique ?? agilityTechniques[0];
  const level = agilityTechniqueLevel(xp[technique] ?? 0);
  const atCap = level >= techniqueLevelCap;
  const defaultTarget = techniqueGuildLevels.find((goal) => goal > level) ?? techniqueLevelCap;
  const chosenTarget = settings.planTargets?.[technique];
  const target = chosenTarget !== undefined && chosenTarget > level ? chosenTarget : defaultTarget;
  const agilityLevel = levelForXp(agilityXp);
  const courses = useMemo(() => actions.filter((action) => techniqueXpPerRun(action, technique) > 0)
    .sort((a, b) => a.requiredLevel - b.requiredLevel)
    .map((action) => ({ action, perHour: techniqueXpPerHour(action, technique, xp, bonusesFor(action).modifiers) })), [actions, technique, xp, bonusesFor]);
  const pathId = courses.some(({ action }) => action.id === settings.planPathId) ? settings.planPathId : undefined;
  const route = useMemo(() => (atCap ? null : planTechniqueRoute({ actions, technique, targetLevel: target, techniqueXp: xp, agilityXp, bonusesFor, pathId })),
    [atCap, actions, technique, target, xp, agilityXp, bonusesFor, pathId]);
  // Expected times are averages, so seconds only matter on short plans.
  const time = (seconds: number) => formatDuration(seconds < 600 ? Math.round(seconds) : Math.round(seconds / 60) * 60);
  const others = agilityTechniques.flatMap((name) => {
    const before = agilityTechniqueLevel(xp[name] ?? 0);
    const after = route?.endingLevels[name] ?? before;
    return name !== technique && after > before ? [`${name} ${before} → ${after}`] : [];
  });

  return <section className="cbt-panel agility-planner" aria-labelledby="agility-planner-title">
    <div className="cbt-panel-head"><div>
      <h2 id="agility-planner-title">Plan a technique level</h2>
      <p>Pick a technique and the level you want. The plan starts from {importedXp ? 'your save' : 'level 1 until you load a save'}.</p>
    </div></div>
    <div className="agility-techniques" role="group" aria-label="Technique">
      {agilityTechniques.map((name) => {
        const have = xp[name] ?? 0;
        const current = agilityTechniqueLevel(have);
        const floor = techniqueXpAtLevel(current);
        return <button key={name} type="button" className={`ss-slot${name === technique ? ' selected' : ''}`} aria-pressed={name === technique}
          onClick={() => onUpdate({ planTechnique: name })}>
          <span>{name}</span>
          <strong>Level {current}</strong>
          <ProgressBar value={current >= techniqueLevelCap ? 1 : have - floor} max={current >= techniqueLevelCap ? 1 : techniqueXpAtLevel(current + 1) - floor}
            label={`${name} progress to the next level`} />
        </button>;
      })}
    </div>
    <div className="field-grid agility-plan-fields">
      <label>
        <span className="field-label">CURRENT LEVEL</span>
        <span className="number-input-wrap"><input type="number" min="1" max={techniqueLevelCap} step="1"
          value={settings.techniqueLevels?.[technique] ?? ''} placeholder={String(level)}
          onChange={(event) => {
            const levels = { ...settings.techniqueLevels };
            const value = event.target.valueAsNumber;
            if (event.target.value === '') delete levels[technique];
            else if (Number.isInteger(value) && value >= 1 && value <= techniqueLevelCap) levels[technique] = value;
            onUpdate({ techniqueLevels: levels });
          }} /><span>LEVEL</span></span>
        <span className="field-note">{settings.techniqueLevels?.[technique] !== undefined ? 'MANUAL · CLEAR TO USE YOUR SAVE' : `${whole.format(xp[technique] ?? 0)} XP`}</span>
      </label>
      <label>
        <span className="field-label">TARGET LEVEL</span>
        <span className="select-wrap target-select">
          <select value={atCap ? techniqueLevelCap : target} disabled={atCap}
            onChange={(event) => onUpdate({ planTargets: { ...settings.planTargets, [technique]: Number(event.target.value) } })}>
            {atCap ? <option value={techniqueLevelCap}>Level {techniqueLevelCap} (maximum)</option>
              : Array.from({ length: techniqueLevelCap - level }, (_, index) => level + 1 + index).map((option) => <option key={option} value={option}>
                Level {option}{techniqueGuildLevels.includes(option) ? ' · Mastery Guild task' : ''}
              </option>)}
          </select>
          <ChevronDown size={16} aria-hidden="true" />
        </span>
        <span className="field-note">{whole.format(techniqueXpAtLevel(atCap ? techniqueLevelCap : target))} XP TOTAL</span>
      </label>
      <label>
        <span className="field-label">COURSE</span>
        <span className="select-wrap target-select">
          <select value={pathId ?? ''} onChange={(event) => onUpdate({ planPathId: event.target.value || undefined })}>
            <option value="">Fastest route</option>
            {courses.map(({ action, perHour }) => <option key={action.id} value={action.id}>
              {action.name} · {action.requiredLevel > agilityLevel ? `opens at Agility ${action.requiredLevel}` : `${whole.format(perHour)} XP/h now`}
            </option>)}
          </select>
          <ChevronDown size={16} aria-hidden="true" />
        </span>
        <span className="field-note">{technique.toUpperCase()} XP PER HOUR</span>
      </label>
    </div>

    {!route ? <p className="ss-quickest">{technique} is at level {techniqueLevelCap}, the highest it goes.</p> : <>
      <p className="ss-quickest">{route.reached
        ? <>{technique} <strong>{target}</strong> in about <strong>{time(route.seconds)}</strong>: {whole.format(route.runs)} completed runs for {whole.format(route.techniqueXp)} {technique} XP.</>
        : <>No course can take {technique} to level {target}.</>}
        {' '}You also gain {whole.format(route.agilityXp)} Agility XP{route.endingAgilityLevel > agilityLevel && ` (level ${agilityLevel} → ${route.endingAgilityLevel})`}
        {others.length > 0 && <> and {others.join(', ')}</>}.</p>
      <ol className="ss-route-steps">
        {route.steps.map((step, index) => <li key={index}>
          <span className="ss-route-levels">{step.kind === 'unlock' ? `Agility ${step.fromAgilityLevel} → ${step.toAgilityLevel}`
            : step.toLevel > step.fromLevel ? `Lv ${step.fromLevel} → ${step.toLevel}` : `Part of Lv ${step.fromLevel}`}</span>
          <strong>{step.action.name}</strong>
          <span className="ss-gain">{whole.format(3600 * (step.kind === 'unlock' ? step.agilityXp : step.techniqueXp) / step.seconds)} XP/h</span>
          <span className="ss-task-time">{time(step.seconds)}</span>
          <small>{step.kind === 'unlock' && `Trains Agility until a ${technique} course opens · `}
            {whole.format(step.runs)} completed runs at {(step.seconds / step.runs).toFixed(1)}s each
            {' · '}{step.expectedFailures < 0.5 ? 'no failures expected' : `about ${whole.format(step.expectedFailures)} failed obstacles`}</small>
        </li>)}
      </ol>
      <TrainingDamageSummary skill="Agility technique plan" plan={route} settings={settings} inventory={inventory} />
      <p className="adv-note">{fromSave ? 'Uses the gear, guild and star map bonuses in your save, plus anything typed under Modifiers.' : 'Uses the modifiers typed below.'}
        {' '}“Fastest route” takes the best {technique} XP per hour among open courses and looks again at every level. Times are averages for continuous training with your current gear. XP bonuses raise Agility XP, not technique XP.</p>
    </>}
  </section>;
}
