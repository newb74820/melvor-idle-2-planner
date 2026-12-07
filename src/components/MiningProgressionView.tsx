import { useMemo, useState } from 'react';
import { miningActions } from '../data/mining';
import { miningGear, miningMasteryBreaks, miningSources, pickaxeCoating, pickaxeHeads, terraNodes } from '../data/mining-upgrades';
import { skillProgress } from '../data/skills';
import { xpAtLevel, xpTableSource } from '../data/xp-table';
import { planMiningProgression, readMiningSetup } from '../mining-progression';
import type { Inventory } from '../resource-planner';
import type { DecodedSave } from '../schemas/save';

const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
const maxLevel = xpTableSource.levelCap;
const gearSlots = ['Helmet', 'Torso', 'Legs', 'Boots', 'Utility1', 'Utility2'];
const repeatableUnlocks = miningActions.filter(({ id, prerequisiteNote }) => prerequisiteNote &&
  !['StoneDebris', 'Sulfur', 'IcyDoorway'].includes(id));
type Estimate = ReturnType<typeof planMiningProgression>;
type FormatDuration = (seconds: number) => string;

function UpgradeList({ options, formatDuration }: { options: Estimate['upgrades']; formatDuration: FormatDuration }) {
  return <ul className="mining-opportunities">
    {options.map((option) => <li key={option.id}><details>
      <summary><strong>{option.name}</strong> <span className="planner-note">· {option.category} · {option.saved > 0
        ? `${formatDuration(option.saved)} modeled savings` : `${formatDuration(-option.saved)} extra time`}</span>
        {option.blockers.length > 0 && <span className="planner-warning"> · check requirements</span>}
      </summary>
      <p className="planner-note">Mining level {option.requiredLevel}
        {option.unlockSeconds > 0 && ` · ${formatDuration(option.unlockSeconds)} to reach that level`}
        {' · '}{formatDuration(option.setupSeconds)} modeled prep · {formatDuration(option.total)} total
        {option.nextRock && ` · then mine ${option.nextRock}`}</p>
      <ul>{option.steps.map((step, index) => <li key={index}>{step}</li>)}</ul>
      {option.blockers.length > 0 && <ul className="planner-warning">{option.blockers.map((blocker) => <li key={blocker}>{blocker}</li>)}</ul>}
      <a className="database-link" href={option.source} target="_blank" rel="noreferrer">Reference data</a>
    </details></li>)}
  </ul>;
}

export default function MiningProgressionView({ save, inventoryOverrides, formatDuration }: {
  save: DecodedSave | null;
  inventoryOverrides: Inventory;
  formatDuration: FormatDuration;
}) {
  const [target, setTarget] = useState('99');
  const [start, setStart] = useState('');
  const [masteryPoints, setMasteryPoints] = useState('');
  const [hitSeconds, setHitSeconds] = useState('1.5');
  const [extraXp, setExtraXp] = useState('0');
  const [extraBreakChance, setExtraBreakChance] = useState('0');
  const [equipment, setEquipment] = useState<Record<string, string>>({});
  const [purchaseFlags, setPurchaseFlags] = useState<Record<string, boolean>>({});
  const [nodeFlags, setNodeFlags] = useState<Record<string, boolean>>({});
  const [allowedRocks, setAllowedRocks] = useState<string[]>([]);
  const [breakCounts, setBreakCounts] = useState<Inventory>({});
  const [zeroCounts, setZeroCounts] = useState(false);
  const imported = useMemo(() => readMiningSetup(save), [save]);
  const progress = save && skillProgress(save.skills, 'Mining');
  const startingLevel = start === '' ? (progress?.level ?? 1) : Number(start);
  const targetLevel = Number(target);
  const points = Number(masteryPoints);
  const activeGear = { ...imported.equipment, ...equipment };
  const activePurchases = [...pickaxeHeads, pickaxeCoating].filter(({ id }) => purchaseFlags[id] ?? imported.purchases.includes(id)).map(({ id }) => id);
  const activeNodes = terraNodes.filter(({ id }) => nodeFlags[id] ?? imported.nodes.includes(id)).map(({ id }) => id);
  // Keep other known minor nodes for eligibility when estimating major unlocks.
  activeNodes.push(...imported.nodes.filter((id) => !terraNodes.some((node) => node.id === id)));

  let comparison: Estimate | undefined;
  let error: string | undefined;
  try {
    if ([startingLevel, targetLevel].some((level) => !Number.isInteger(level) || level < 1 || level > maxLevel)) {
      throw new RangeError(`Enter whole Mining levels from 1 to ${maxLevel}.`);
    }
    if (!Number.isInteger(points) || points < 0 || points > 341) throw new RangeError('Enter 0–341 Mastery points.');
    if (!(Number(hitSeconds) >= 0.1 && Number(hitSeconds) <= 60) ||
      [extraXp, extraBreakChance].some((value) => !(Number(value) >= 0 && Number(value) <= 1000))) {
      throw new RangeError('Enter a base swing interval from 0.1 to 60 seconds and extra bonuses from 0 to 1,000%.');
    }
    comparison = planMiningProgression({
      startXp: start === '' && progress ? progress.xp : xpAtLevel(startingLevel), targetLevel,
      setup: {
        purchases: activePurchases, equipment: activeGear, nodes: activeNodes, masteryPoints: points,
        extraXp: Number(extraXp), extraBreakChance: Number(extraBreakChance), secondsPerHit: Number(hitSeconds),
      },
      save, inventoryOverrides, allowedRocks,
      masteryProgress: masteryPoints === '' ? {} : {
        ...(zeroCounts ? Object.fromEntries(Object.keys(miningMasteryBreaks).map((id) => [id, 0])) : {}),
        ...breakCounts,
      },
    });
  } catch (caught) {
    if (!(caught instanceof RangeError)) throw caught;
    error = caught.message;
  }

  const recommended = comparison?.upgrades.filter(({ saved, blockers }) => saved > 0 && blockers.length === 0) ?? [];
  const otherOptions = comparison?.upgrades.filter(({ saved, blockers }) => saved <= 0 || blockers.length > 0) ?? [];
  const next = comparison?.baseline.steps[0];
  return <>
    <section className="settings-section comparison-setup" aria-label="Mining goal">
      <div className="comparison-fields">
        <label><span className="field-label">STARTING MINING LEVEL</span><span className="number-input-wrap">
          <input type="number" min="1" max={maxLevel} placeholder={String(startingLevel)} value={start} onChange={(event) => setStart(event.target.value)} />
        </span></label>
        <label><span className="field-label">TARGET MINING LEVEL</span><span className="number-input-wrap">
          <input type="number" min="1" max={maxLevel} value={target} onChange={(event) => setTarget(event.target.value)} />
        </span></label>
      </div>
      <p className="planner-note">{start === '' && progress
        ? `Using ${save?.name}’s exact Mining XP (${number.format(progress.xp)}).`
        : 'Using the XP at the start of the selected level.'}
        {' '}Supported shop, Terra, equipment, and bank data are taken from the imported save when present. Enter your current Mastery points below.</p>
      <details className="comparison-modifiers">
        <summary>Current setup and rock unlocks</summary>
        <div className="comparison-fields">
          <label><span className="field-label">BASE SWING INTERVAL (SECONDS)</span><span className="number-input-wrap">
            <input type="number" min="0.1" max="60" step="any" value={hitSeconds} onChange={(event) => setHitSeconds(event.target.value)} />
          </span></label>
          <label><span className="field-label">ADDITIONAL MINING XP (%)</span><span className="number-input-wrap">
            <input type="number" min="0" max="1000" step="any" value={extraXp} onChange={(event) => setExtraXp(event.target.value)} />
          </span></label>
          <label><span className="field-label">ADDITIONAL ROCK BREAK BONUS (%)</span><span className="number-input-wrap">
            <input type="number" min="0" max="1000" step="any" value={extraBreakChance} onChange={(event) => setExtraBreakChance(event.target.value)} />
          </span></label>
        </div>
        <p className="planner-note">Use additional bonuses for effects outside the supported list. Enter the swing interval before any equipped Ancient Stone Splint reduction.</p>
        <div className="comparison-fields">
          {gearSlots.map((slot) => {
            const gear = miningGear.filter((item) => item.slot === slot || (slot.startsWith('Utility') && item.slot === 'Utility'));
            const selected = activeGear[slot] ?? '';
            return <label key={slot}><span className="field-label">{slot.toUpperCase()}</span><span className="select-wrap database-select">
              <select value={selected} onChange={(event) => setEquipment((current) => ({ ...current, [slot]: event.target.value }))}>
                <option value="">None</option>
                {selected && !gear.some(({ id }) => id === selected) && <option value={selected}>{selected} (effect unmodeled)</option>}
                {gear.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
              </select>
            </span></label>;
          })}
        </div>
        <div className="comparison-fields mining-flags">
          <fieldset><legend>Purchased upgrades</legend>
            {[...pickaxeHeads, pickaxeCoating].map(({ id, name }) => <label key={id} className="planner-toggle">
              <input type="checkbox" checked={activePurchases.includes(id)} onChange={(event) => setPurchaseFlags((current) => ({ ...current, [id]: event.target.checked }))} />
              {name}{imported.purchases.includes(id) ? activePurchases.includes(id) ? ' (owned)' : ' (owned, excluded)' : ''}
            </label>)}
          </fieldset>
          <fieldset><legend>Unlocked Terra nodes</legend>
            {terraNodes.map(({ id, name }) => <label key={id} className="planner-toggle">
              <input type="checkbox" checked={activeNodes.includes(id)} onChange={(event) => setNodeFlags((current) => ({ ...current, [id]: event.target.checked }))} />{name}
            </label>)}
          </fieldset>
          <fieldset><legend>Other rocks you can mine</legend>
            {repeatableUnlocks.map(({ id, name, prerequisiteNote }) => <label key={id} className="planner-toggle" title={prerequisiteNote}>
              <input type="checkbox" checked={allowedRocks.includes(id)} onChange={(event) => {
                setAllowedRocks((current) => event.target.checked ? [...current, id] : current.filter((rock) => rock !== id));
              }} />{name}
            </label>)}
          </fieldset>
        </div>
      </details>
      <details className="comparison-modifiers">
        <summary>Mastery points and task progress</summary>
        <div className="comparison-fields">
          <label><span className="field-label">CURRENT MINING MASTERY POINTS</span><span className="number-input-wrap">
            <input type="number" min="0" max="341" placeholder="Enter points" value={masteryPoints} onChange={(event) => setMasteryPoints(event.target.value)} />
          </span></label>
        </div>
        <p className="planner-note">Enter the guild total and your cumulative breaks for each rock you want considered. Blank counts are skipped. The planner compares the quickest combinations of entered rock tasks you can start now.</p>
        <label className="planner-toggle"><input type="checkbox" checked={zeroCounts} onChange={(event) => setZeroCounts(event.target.checked)} /> My blank rock counters start at zero</label>
        <div className="mining-counters">
          {miningActions.filter(({ id }) => miningMasteryBreaks[id]).map(({ id, name }) => <label key={id}>
            <span className="field-label">{name}</span><span className="number-input-wrap"><input type="number" min="0" step="1"
              value={breakCounts[id] ?? ''} onChange={(event) => {
                const value = event.target.valueAsNumber;
                if (event.target.value === '') {
                  setBreakCounts(({ [id]: omitted, ...current }) => current);
                } else if (Number.isSafeInteger(value) && value >= 0) {
                  setBreakCounts((current) => ({ ...current, [id]: value }));
                }
              }} /></span>
          </label>)}
        </div>
      </details>
    </section>
    {error && <p className="planner-checklist planner-warning" role="alert">{error}</p>}
    {comparison && <section className="planner-checklist">
      <h2>Route with your current setup</h2>
      {next ? <>
        <p className="comparison-verdict">Mine {next.action.name} next · {number.format(next.xpHour)} XP/h · {formatDuration(comparison.baseline.seconds)} to level {targetLevel}</p>
        <div className="planner-table-wrap"><table className="planner-table">
          <thead><tr><th scope="col">Levels</th><th scope="col">Rock</th><th scope="col">Breaks</th><th scope="col">XP/h</th><th scope="col">Time</th></tr></thead>
          <tbody>{comparison.baseline.steps.map((step) => <tr key={step.fromLevel}>
            <td>{step.fromLevel} → {step.toLevel}</td><th scope="row">{step.action.name}</th><td>{number.format(step.breaks)}</td>
            <td>{number.format(step.xpHour)}</td><td>{formatDuration(step.seconds)}</td>
          </tr>)}</tbody>
        </table></div>
        <p className="planner-note">The route switches when a repeatable rock offers better modeled XP/h. It assumes active mining time and keeps your entered Mastery rank fixed.</p>
      </> : <p className="planner-note">Your starting XP already meets the goal.</p>}
      <details className="comparison-modifiers"><summary>Bonuses included in this estimate</summary>
        <ul className="planner-skill-totals">
          {[...pickaxeHeads, pickaxeCoating].filter(({ id }) => activePurchases.includes(id)).map(({ id, name }) =>
            <li key={id}>{name} {imported.purchases.includes(id) ? '(owned)' : '(manual setup)'} · included in break timing where applicable</li>)}
          {miningGear.filter(({ id }) => Object.values(activeGear).includes(id)).map(({ id, name }) =>
            <li key={id}>{name} (equipped) · included in timing</li>)}
          <li>Terra · +{activeNodes.filter((id) => /^TerraD[1-4]$/.test(id)).length * 2}% Mining XP
            {activeNodes.includes('TerraMajor1') && ' · +3% shatter chance'}
            {activeNodes.includes('TerraMajor2') && ' · +0.4% increased break chance'}</li>
          {activeNodes.some((id) => /^Terra[AB][1-4]$/.test(id)) && <li>
            Terra · +{activeNodes.filter((id) => /^TerraA[1-4]$/.test(id)).length * 10}% essence break chance and
            {' '}+{activeNodes.filter((id) => /^TerraB[1-4]$/.test(id)).length * 5}% gem break chance (relative bonuses)
          </li>}
        </ul>
      </details>
    </section>}
    {comparison && next && <section className="planner-checklist">
      <h2>What could save time?</h2>
      <p className="planner-note">Each option is compared on its own. Prep uses supported recipes and your bank. Options with missing unlocks or unmodeled acquisition time are conditional.</p>
      {recommended.length > 0 ? <UpgradeList options={recommended} formatDuration={formatDuration} />
        : <p className="planner-note">No fully budgeted upgrade beats the current route with this setup.</p>}
      {otherOptions.length > 0 && <details><summary>Conditional options and slower routes ({otherOptions.length})</summary>
        <UpgradeList options={otherOptions} formatDuration={formatDuration} />
      </details>}
      {masteryPoints === '' ? <p className="planner-note">Enter Mastery points and rock counters to check Apprentice and Veteran detours.</p>
        : comparison.masteryChecks.filter(({ available }) => !available).map(({ name, points: needed }) => <p key={name} className="planner-note">
          {name} needs {needed - points} more points. The entered, currently unlocked rock tasks do not cover the gap.
        </p>)}
      <p className="planner-note"><a className="database-link" href={miningSources.mechanics} target="_blank" rel="noreferrer">Mining timing reference</a>
        {' · '}<a className="database-link" href={miningSources.mastery} target="_blank" rel="noreferrer">Mastery task data</a></p>
    </section>}
  </>;
}
