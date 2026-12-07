import { BookOpen, ChevronDown } from 'lucide-react';
import type { ComponentProps } from 'react';
import { progressionSkills, type ProgressionSkill } from '../data/progression-skills';
import MiningProgressionView from './MiningProgressionView';
import GatheringProgressionView from './GatheringProgressionView';

type Props = ComponentProps<typeof MiningProgressionView> & {
  selectedSkill: ProgressionSkill;
  onSelectSkill: (skill: ProgressionSkill) => void;
};

export default function ProgressionPlansView({ selectedSkill, onSelectSkill, ...plannerProps }: Props) {
  return <div className="content-wrap">
    <section className="page-heading dashboard-heading">
      <div className="heading-icon"><BookOpen size={21} /></div>
      <div><h1>Progression plans</h1><p className="heading-subtitle">Plan your route to a skill level goal.</p></div>
      <label className="calculator-skill-picker">
        <span className="field-label">SKILL</span>
        <span className="select-wrap target-select">
          <select value={selectedSkill} onChange={(event) => {
            const skill = progressionSkills.find((option) => option === event.target.value);
            if (skill) onSelectSkill(skill);
          }}>
            {progressionSkills.map((skill) => <option key={skill}>{skill}</option>)}
          </select>
          <ChevronDown size={16} aria-hidden="true" />
        </span>
      </label>
    </section>
    {selectedSkill === 'Mining' ? <MiningProgressionView {...plannerProps} />
      : <GatheringProgressionView key={selectedSkill} skill={selectedSkill} {...plannerProps} />}
  </div>;
}
