import { useMemo, useState } from 'react';
import { skillProgress } from '../data/skills';
import { supportedShopPurchases } from '../data/shop-purchases';
import { xpAtLevel, xpTableSource } from '../data/xp-table';
import { estimateGatheringProgression, gatheringShopUpgrades, gatheringSources, hasImportedFishingRaincoat, type GatheringSkill } from '../gathering-progression';
import type { Inventory } from '../resource-planner';
import type { DecodedSave } from '../schemas/save';

const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
type Duration = (seconds: number) => string;
type Options = ReturnType<typeof estimateGatheringProgression>['options'];

function Opportunities({ options, formatDuration }: { options: Options; formatDuration: Duration }) {
  return <ul className="mining-opportunities">{options.map((option) => <li key={option.id}><details>
    <summary><strong>{option.name}{option.owned ? ' (owned)' : ''}</strong> <span className="planner-note">· {option.saved > 0
      ? `${formatDuration(option.saved)} modeled savings` : `${formatDuration(-option.saved)} extra time`}</span>
      {option.blockers.length > 0 && <span className="planner-warning"> · check requirements</span>}
    </summary>
    {option.effect && <p className="planner-note">{option.effect}</p>}
    <p className="planner-note">Level {option.level}
      {option.unlockSeconds > 0 && ` · ${formatDuration(option.unlockSeconds)} to unlock`}
      {' · '}{formatDuration(option.setupSeconds)} modeled prep · {formatDuration(option.total)} total
      {option.nextAction && ` · then ${option.nextAction}`}</p>
    <ul>{option.steps.map((step, index) => <li key={index}>{step}</li>)}</ul>
    {option.blockers.length > 0 && <ul className="planner-warning">
      {option.blockers.map((blocker) => <li key={blocker}>{blocker}</li>)}
    </ul>}
    <a className="database-link" href={option.source} target="_blank" rel="noreferrer">Reference data</a>
  </details></li>)}</ul>;
}

export default function GatheringProgressionView({ skill, save, inventoryOverrides, formatDuration }: {
  skill: GatheringSkill;
  save: DecodedSave | null;
  inventoryOverrides: Inventory;
  formatDuration: Duration;
}) {
  const [start, setStart] = useState('');
  const [target, setTarget] = useState(String(xpTableSource.levelCap));
  const [extraXp, setExtraXp] = useState('0');
  const [fishingMasteryXp, setFishingMasteryXp] = useState(0);
  const [fasterCasts, setFasterCasts] = useState('0');
  const [raincoatOverride, setRaincoat] = useState<boolean>();
  const raincoat = raincoatOverride ?? hasImportedFishingRaincoat(save);
  const [allowLifebinder, setAllowLifebinder] = useState(false);
  const [purchases, setPurchases] = useState<Record<string, number>>({});
  const progress = save && skillProgress(save.skills, skill);
  const importedPurchases = supportedShopPurchases(save);
  const startLevel = start === '' ? progress?.level ?? 1 : Number(start);
  const targetLevel = Number(target);
  const fishing = skill === 'Fishing';
  const result = useMemo(() => {
    if ([startLevel, targetLevel].some((level) => !Number.isInteger(level) || level < 1 || level > xpTableSource.levelCap)) {
      return { error: `Enter whole levels from 1 to ${xpTableSource.levelCap}.` };
    }
    if (!(Number(extraXp) >= 0 && Number(extraXp) <= 1000) || !(Number(fasterCasts) >= 0 && Number(fasterCasts) <= 90)) {
      return { error: 'Enter an XP bonus of 0–1,000% and a cast-time reduction of 0–90%.' };
    }
    try {
      return { plan: estimateGatheringProgression({
        skill, startXp: start === '' && progress ? progress.xp : xpAtLevel(startLevel), targetLevel, save, inventoryOverrides,
        purchaseOverrides: purchases, extraXp: Number(extraXp), fishingMasteryXp, fasterCasts: Number(fasterCasts), raincoat, allowLifebinder,
      }) };
    } catch (caught) {
      if (!(caught instanceof RangeError)) throw caught;
      return { error: caught.message };
    }
  }, [startLevel, targetLevel, extraXp, fasterCasts, skill, start, progress?.xp, save, inventoryOverrides,
    purchases, fishingMasteryXp, raincoat, allowLifebinder]);
  const baseline = result.plan?.baseline;
  const applied = result.plan?.applied;
  const first = baseline?.steps[0];
  const astrologyOptions = result.plan?.options.filter(({ source }) => source === gatheringSources.astrology) ?? [];
  const otherUpgrades = result.plan?.options.filter(({ source }) => source !== gatheringSources.astrology) ?? [];
  const recommended = otherUpgrades.filter(({ saved, blockers }) => saved > 0 && blockers.length === 0);
  const other = otherUpgrades.filter(({ saved, blockers }) => saved <= 0 || blockers.length > 0);

  return <>
    <section className="settings-section comparison-setup" aria-label={`${skill} goal`}>
      <div className="comparison-fields">
        <label><span className="field-label">STARTING LEVEL</span><span className="number-input-wrap">
          <input type="number" min="1" max={xpTableSource.levelCap} placeholder={String(progress?.level ?? 1)} value={start} onChange={(event) => setStart(event.target.value)} />
        </span></label>
        <label><span className="field-label">TARGET LEVEL</span><span className="number-input-wrap">
          <input type="number" min="1" max={xpTableSource.levelCap} value={target} onChange={(event) => setTarget(event.target.value)} />
        </span></label>
      </div>
      <p className="planner-note">{start === '' && progress ? `Using ${number.format(progress.xp)} imported ${skill} XP.`
        : 'Using the XP at the start of the selected level.'} Supported purchases and Astrology nodes come from your save when available.</p>
      {save && importedPurchases == null && <p className="planner-warning">Shop purchase data is unavailable in this import. Refresh or reimport your save, or mark purchases manually below.</p>}
      <details className="comparison-modifiers">
        <summary>Current setup and unlocks</summary>
        <div className="comparison-fields">
          <label><span className="field-label">ADDITIONAL XP BONUS (%)</span><span className="number-input-wrap">
            <input type="number" min="0" max="1000" step="any" value={extraXp} onChange={(event) => setExtraXp(event.target.value)} />
          </span></label>
          {fishing && <label><span className="field-label">ADDITIONAL CAST-TIME REDUCTION (%)</span><span className="number-input-wrap">
            <input type="number" min="0" max="90" step="any" value={fasterCasts} onChange={(event) => setFasterCasts(event.target.value)} />
          </span></label>}
        </div>
        {fishing && <>
          <label><span className="field-label">FISHING MASTERY XP BONUS</span><span className="select-wrap database-select">
            <select value={fishingMasteryXp} onChange={(event) => setFishingMasteryXp(Number(event.target.value))}>
              <option value={0}>No XP bonus</option>
              <option value={10}>Apprentice or above (+10%)</option>
              <option value={20}>Veteran or above (+20%)</option>
            </select>
          </span></label>
          <label className="planner-toggle"><input type="checkbox" checked={raincoat} onChange={(event) => setRaincoat(event.target.checked)} />
            Fisherman’s Raincoat equipped {hasImportedFishingRaincoat(save) && '(imported)'}
          </label>
          <label className="planner-toggle"><input type="checkbox" checked={allowLifebinder} onChange={(event) => setAllowLifebinder(event.target.checked)} /> Lifebinder Pool unlocked</label>
        </>}
        <div className="mining-flags"><fieldset>
          <legend>Purchased {fishing ? 'reels' : 'axe heads'}</legend>
          {gatheringShopUpgrades(skill).map(({ id, name }) => <label className="planner-toggle" key={id}>
            <input type="checkbox" checked={(purchases[id] ?? importedPurchases?.[id] ?? 0) > 0}
              onChange={(event) => setPurchases((current) => ({ ...current, [id]: Number(event.target.checked) }))} />
            {name}{(importedPurchases?.[id] ?? 0) > 0 ? purchases[id] === 0 ? ' (owned, excluded)' : ' (owned)' : ''}
          </label>)}
        </fieldset></div>
      </details>
    </section>
    {result.error && <p className="planner-checklist planner-warning" role="alert">{result.error}</p>}
    {baseline && <section className="planner-checklist">
      <h2>Route with your current setup</h2>
      {first ? <>
        <p className="comparison-verdict">{fishing ? 'Fish at' : 'Cut'} {first.action.name} next · {number.format(first.xpHour)} XP/h · {formatDuration(baseline.seconds)} to level {targetLevel}</p>
        <div className="planner-table-wrap"><table className="planner-table">
          <thead><tr><th scope="col">Levels</th><th scope="col">{fishing ? 'Spot' : 'Tree or bush'}</th>
            <th scope="col">{fishing ? 'Casts' : 'Cuts'}</th><th scope="col">XP/h</th><th scope="col">Time</th></tr></thead>
          <tbody>{baseline.steps.map((step) => <tr key={step.fromLevel}>
            <td>{step.fromLevel} → {step.toLevel}</td><th scope="row">{step.action.name}</th><td>{number.format(step.actions)}</td>
            <td>{number.format(step.xpHour)}</td><td>{formatDuration(step.seconds)}</td>
          </tr>)}</tbody>
        </table></div>
        <p className="planner-note">{fishing ? 'Each cast earns XP, including junk catches. The route uses average cast times.'
          : 'Cut times use tree health and supported Woodcutting bonuses, including imported Mastery rank.'} The route switches when a faster XP action unlocks.</p>
      </> : <p className="planner-note">Your starting XP already meets the goal.</p>}
      {applied && <details className="comparison-modifiers">
        <summary>Bonuses included in this estimate</summary>
        <ul className="planner-skill-totals">
          <li>{fishing ? 'Ameria' : 'Deedree'} · +{applied.astrologyXp}% {skill} XP
            {applied.weakSpots && ' · Deedree Major 2 (unlocked), +4% weak-spot chance on trees'}</li>
          {applied.reelCount > 0 && <li>Reels · −{applied.reelCount} s from maximum cast time, capped at the minimum</li>}
          {applied.raincoat && <li>Fisherman’s Raincoat (equipped) · −2% cast time</li>}
          {applied.masteryXp > 0 && <li>Mastery · +{applied.masteryXp}% {skill} XP</li>}
          {applied.gear.map((effect) => <li key={effect}>{effect} · equipped</li>)}
          {applied.upgrades.map(({ name, effect, owned, affectsTime }) => <li key={`${name}:${effect}`}>
            {name} {owned ? '(owned)' : '(manual setup)'} · {effect} · {affectsTime ? 'included in timing where applicable' : 'affects yield only'}
          </li>)}
          {Number(extraXp) > 0 && <li>Manual setup · +{number.format(Number(extraXp))}% XP</li>}
          {fishing && Number(fasterCasts) > 0 && <li>Manual setup · −{number.format(Number(fasterCasts))}% cast time</li>}
        </ul>
      </details>}
    </section>}
    {first && <section className="planner-checklist">
      <h2>What could save time?</h2>
      <p className="planner-note">Each option is evaluated separately. Gear drop time and future Mastery rank detours are outside these estimates.</p>
      {recommended.length ? <Opportunities options={recommended} formatDuration={formatDuration} />
        : <p className="planner-note">No fully budgeted shop or gear upgrade beats the current route with this setup.</p>}
      {other.length > 0 && <details><summary>Conditional options and slower routes ({other.length})</summary>
        <Opportunities options={other} formatDuration={formatDuration} />
      </details>}
      {astrologyOptions.length > 0 && <details open>
        <summary>Astrology upgrades ({astrologyOptions.length})</summary>
        <Opportunities options={astrologyOptions} formatDuration={formatDuration} />
      </details>}
    </section>}
  </>;
}
