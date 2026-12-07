import { expect, it } from 'vitest';
import { databaseActions, databaseItems } from './game-database';

it('indexes known item sources and uses and identifies supported planning targets', () => {
  const bar = databaseItems.find(({ id }) => id === 'DawnsteelBar');
  const coal = databaseItems.find(({ id }) => id === 'Coal');
  expect(bar?.canPlan).toBe(true);
  expect(bar?.sources.map(({ key }) => key)).toContain('Smithing:DawnsteelBar');
  expect(bar?.uses.map(({ key }) => key)).toContain('Smithing:DawnsteelDagger');
  expect(coal?.uses.find(({ key }) => key === 'Smithing:DawnsteelBar')?.inputs)
    .toContainEqual({ itemId: 'Coal', itemName: 'Coal', quantity: 8 });
  expect(coal?.sources.map(({ key }) => key)).toEqual(expect.arrayContaining(['Mining:Coal', 'Mining:DenseCoal']));
  expect(databaseItems.find(({ id }) => id === 'Feathers')?.canPlan).toBe(false);
});

it('keeps action keys unique and indexes chance-based drops without duplicate source rows', () => {
  expect(new Set(databaseActions.map(({ key }) => key)).size).toBe(databaseActions.length);
  const rope = databaseItems.find(({ id }) => id === 'Rope');
  const quietBend = rope?.sources.filter(({ key }) => key === 'Fishing:QuietBend');
  expect(quietBend).toHaveLength(1);
  expect(quietBend?.[0].outputs.find(({ itemId }) => itemId === 'Rope'))
    .toMatchObject({ quantity: 0.09, note: 'average bonus yield' });
});
