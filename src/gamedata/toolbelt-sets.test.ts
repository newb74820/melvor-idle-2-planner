import { expect, it } from 'vitest';
import type { DecodedSave } from '../schemas/save';
import { toolbeltSetBonuses } from './bonuses';
import type { GameDataPackage } from './game-data';
import { ProgressContext } from './requirements';

const M = (id: string) => `MelvorBase:${id}`;
const data = {
  Namespace: 'MelvorBase', EntityConfig: {},
  Objects: {
    EquipmentSetBonus: [{
      Id: 'SwiftSet', DisplayName: 'Swift Set', Items: ['SwiftHeadwear', 'SwiftBody', 'SwiftPants', 'SwiftBoots'].map(M),
      Bonuses: [{ ItemCount: 3, Modifiers: { Global: [], Component: [{
        Stat: { StatsType: M('Agility'), Name: 'PercentInterval' }, Value: -0.04, LocalContext: { Component: { Entity: M('Agility'), Component: 'Action' } },
      }] } }],
    }],
  },
} as unknown as GameDataPackage;
const wearing = (...items: string[]) => toolbeltSetBonuses(new ProgressContext({
  skills: [], bank: { items: {} }, toolbelts: { [M('Agility')]: Object.fromEntries(items.map((item, slot) => [M(`Slot${slot}`), { item: M(item), quantity: 1 }])) },
} as unknown as DecodedSave, data));

it('counts a toolbelt set bonus once enough pieces are worn', () => {
  expect(wearing('SwiftHeadwear', 'SwiftBody')).toEqual([]);
  expect(wearing('SwiftHeadwear', 'SwiftBody', 'SwiftPants')).toMatchObject([
    { stat: 'Agility.PercentInterval', value: -0.04, entity: M('Agility'), source: { kind: 'gear', name: 'Swift Set' } },
  ]);
});

it('works out sets again when one slot is swapped', () => {
  const context = new ProgressContext({
    skills: [], bank: { items: {} }, toolbelts: { [M('Agility')]: {
      [M('Head')]: { item: M('SwiftHeadwear'), quantity: 1 }, [M('Torso')]: { item: M('SwiftBody'), quantity: 1 }, [M('Legs')]: { item: M('SwiftPants'), quantity: 1 },
    } },
  } as unknown as DecodedSave, data);
  const swap = (slot: string, item: string) => toolbeltSetBonuses(context, { entity: M('Agility'), slot, item }).length;
  expect(swap('Head', 'LightHeadwear')).toBe(0);
  expect(swap('Head', 'SwiftHeadwear')).toBe(1);
  // A fourth piece adds nothing more, and frees any one slot.
  expect(swap('Boots', 'SwiftBoots')).toBe(1);
  // The same piece twice counts once.
  expect(swap('Legs', 'SwiftBody')).toBe(0);
});
