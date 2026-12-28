import { expect, it } from 'vitest';
import { techniqueXpAtLevel } from '../data/agility';
import type { DecodedSave } from '../schemas/save';
import type { GameDataPackage } from './game-data';
import { recipeAccess, skillRecipes } from './skill-rates';
import { itemIndex } from './item-sources';
import { ProgressContext } from './requirements';
import { skillSetup, slotOptions } from './skill-setup';

const M = (id: string) => `MelvorBase:${id}`;
const AG = M('Agility');
const interval = (value: number) => ({ Stat: { StatsType: AG, Name: 'PercentInterval' }, Value: value, LocalContext: { Component: { Entity: AG, Component: 'Action' } } });
const slots = ['Head', 'Torso', 'Legs'];
const piece = (set: string, slot: string, bonuses: unknown[] = []) => ({
  Id: `${set}${slot}`, DisplayName: `${set} ${slot}`, Capabilities: { 'MelvorBase:Toolbelt': { FitsInSlot: M(`${slot}Type`), Bonuses: { Component: bonuses } } },
});
const set = (id: string, value: number) => ({
  Id: `${id}Set`, DisplayName: `${id} Set`, Items: slots.map((slot) => M(`${id}${slot}`)), Bonuses: [{ ItemCount: 3, Modifiers: { Component: [interval(value)] } }],
});
const data = {
  Namespace: 'MelvorBase',
  EntityConfig: { [AG]: { Courses: [{ Id: M('Climb1'), Priority: 0 }], ToolbeltSlots: slots.map((slot) => ({ Id: M(slot) })) } },
  Objects: {
    Item: [...slots.map((slot) => piece('Swift', slot)), ...slots.map((slot) => piece('Grace', slot)), piece('Lone', 'Head', [interval(-0.05)])],
    ToolbeltSlot: slots.map((slot, x) => ({ Id: slot, DisplayName: slot, FitsType: M(`${slot}Type`), GridPosition: { X: x, Y: 0 } })),
    EquipmentSetBonus: [set('Swift', -0.1), set('Grace', -0.2)],
    AgilityCourse: [{ Id: 'Climb1', DisplayName: 'Climb 1', Paths: [M('Path')], Requirements: [] }],
    AgilityCoursePath: [{ Id: 'Path', DisplayName: 'Simple Path', Obstacles: [M('Wall')], BaseExperience: 50 }],
    AgilityObstacle: [{ Id: 'Wall', Technique: M('Climbing'), Difficulty: 5, BaseInterval: 10_000, Damage: 0, IsTrap: false }],
  },
} as unknown as GameDataPackage;
const wearing = (items: string[], evading = 1) => new ProgressContext({
  version: 34, activity: { kind: null, target: null }, skills: [{ name: 'Agility', level: 1, xp: 0 }], bank: { items: {} }, wallet: {}, quests: {}, statistics: {}, pets: {},
  agilityTechniqueXp: { Climbing: techniqueXpAtLevel(10), Evading: techniqueXpAtLevel(evading) },
  toolbelts: { [AG]: Object.fromEntries(items.map((item, index) => [M(slots[index]), { item: M(item), quantity: 1 }])) },
} as unknown as DecodedSave, data);
const options = (context: ProgressContext) => {
  const setup = skillSetup(context, AG);
  return { setup, option: (id: string) => slotOptions(context, setup, setup.slots[0], itemIndex(data)).find((entry) => entry.item === id)! };
};

it('counts the worn set in the rate, and its loss when a piece is swapped out', () => {
  const { setup, option } = options(wearing(['SwiftHead', 'SwiftTorso', 'SwiftLegs']));
  expect(setup.reference!.rate!.seconds).toBeCloseTo(9);
  expect(option('SwiftHead')).toMatchObject({ equipped: true, xpGain: 0, setsGained: [], setsLost: [] });
  // 5% faster on its own, but it costs the set's 10%.
  expect(option('LoneHead').xpGain).toBeCloseTo(0.9 / 0.95 - 1, 5);
  expect(option('LoneHead').setsLost).toEqual(['Swift Set']);
});

it('credits an item with the set it completes', () => {
  const { setup, option } = options(wearing(['SwiftHead', 'GraceTorso', 'GraceLegs']));
  expect(setup.reference!.rate!.seconds).toBeCloseTo(10);
  expect(option('GraceHead').xpGain).toBeCloseTo(1 / 0.8 - 1, 5);
  expect(option('GraceHead').setsGained.map((bonus) => bonus.source.name)).toEqual(['Grace Set']);
});

it('counts technique bonuses on obstacles the levels meet', () => {
  expect(options(wearing([], 4)).setup.reference!.rate!.seconds).toBeCloseTo(10);
  expect(options(wearing([], 5)).setup.reference!.rate!.seconds).toBeCloseTo(9.2);
});

it('keeps courses closed until their location opens', () => {
  const context = wearing([]);
  const access = (location: Record<string, unknown>) => {
    const placed = { ...data, Objects: { ...data.Objects, AgilityLocation: [{ Id: 'Tower', ...location }],
      AgilityCourse: [{ ...data.Objects.AgilityCourse[0], Location: M('Tower') }] } } as GameDataPackage;
    const at = new ProgressContext(context.save, placed);
    return recipeAccess(at, skillRecipes(at, AG)[0]).status;
  };
  const level = [{ Type: M('Level'), Data: { Level: 50, Component: { Entity: AG } } }];
  expect(access({})).toBe('met');
  expect(access({ Requirements: level })).toBe('unmet');
  expect(access({ DisplayRequirements: level })).toBe('unmet');
});
