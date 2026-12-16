import assert from 'node:assert/strict';
import test from 'node:test';
import { isTestScene, productionSalons, assetHallRestriction, hallRestrictionSalonScopes, objectHallRestriction, hangingSetbackMeters, squareHangingSignSize } from '../src/backofficeProduction.js';

test('test email matching is exact and excludes only those scenes from salon statistics', () => {
  const members = new Set(['test@example.com']);
  const fixture = [{ id: 'real', client_email: 'other-test@example.com' }, { id: 'test', client_email: 'Name <TEST@example.com>; test2@example.com' }];
  assert.equal(isTestScene({}, members, 'Test@example.com'), true);
  assert.deepEqual(productionSalons([{ scenes: fixture }], members)[0].scenes, [fixture[0]]);
  assert.equal(fixture.length, 2);
});

test('hall restrictions match normalized hall identifiers but not other numbers', () => {
  const entry = { dimensions: { hallRestriction: { mode: 'block', halls: '1; Hall 7.2', message: 'Impossible ici' } } };
  assert.deepEqual(assetHallRestriction(entry, 'Hall 1'), { mode: 'block', message: 'Impossible ici' });
  assert.equal(assetHallRestriction(entry, '7.2')?.mode, 'block');
  assert.equal(assetHallRestriction(entry, '11'), null);
  const scoped = { dimensions: { hallRestriction: { ...entry.dimensions.hallRestriction, salons: 'SIAE' } } };
  assert.equal(assetHallRestriction(scoped, '1', 'SIAE 2027')?.mode, 'block');
  assert.equal(assetHallRestriction(scoped, '1', 'SITL 2027'), null);
  assert.equal(assetHallRestriction(entry, ''), null);
  assert.equal(assetHallRestriction({ dimensions: { hallRestriction: { mode: 'hide', halls: '1' } } }, '1')?.mode, 'hide');
});

test('nominal full square footprint and configurable setback, including zero', () => {
  assert.equal(squareHangingSignSize({ label: 'Enseigne Haute 2m + Kit Tournette' }), 2);
  assert.equal(squareHangingSignSize({ type: 'asset-enseigne-haute-aluminium-1000x1000x1000mm' }), 1);
  assert.equal(squareHangingSignSize({ label: 'Enseigne haute hexagonale' }), 0);
  assert.equal(hangingSetbackMeters(undefined), .5);
  assert.equal(hangingSetbackMeters(0), 0);
  assert.equal(hangingSetbackMeters(750), .75);
});

test('selected salons scope objects by stable ID and preserve legacy name rules', () => {
  const name = 'SIAE 2027, Paris';
  const restriction = { mode: 'block', halls: '1', salonScopes: [{ id: 'siae', name }], message: 'Indisponible' };
  const entry = { type: 'chair', label: 'Chaise', dimensions: { hallRestriction: restriction } };
  assert.equal(assetHallRestriction(entry, 'Hall 1', { id: 'siae', name: 'SIAE renommé' })?.message, 'Indisponible');
  assert.equal(assetHallRestriction(entry, '1', { id: 'different', name }), null);
  assert.equal(assetHallRestriction(entry, 'Hall 1', { name })?.mode, 'block');
  assert.equal(assetHallRestriction(entry, 'Hall 1', name + ' édition suivante'), null);
  assert.equal(assetHallRestriction(entry, 'Hall 11', { id: 'siae', name }), null);
  assert.deepEqual(hallRestrictionSalonScopes({ salons: 'SIAE; SITL' }), [{ name: 'SIAE', legacy: true }, { name: 'SITL', legacy: true }]);
  assert.equal(assetHallRestriction({ dimensions: { hallRestriction: { ...restriction, salons: 'Old name', salonScopes: [] } } }, '1', 'A different salon')?.mode, 'block');
});

test('composed objects inherit restrictions from required objects, not selectable variants', () => {
  const old = { type: 'fridge', dimensions: { hallRestriction: { mode: 'hide', halls: '1' } } };
  const updated = { type: 'fridge', dimensions: { hallRestriction: { mode: 'block', halls: '1', message: 'Pas de frigo' } } };
  const group = { type: 'kitchen', children: [old] };
  const alternatives = { type: 'variant-group-kitchen', dimensions: { variantAssets: [old, { type: 'other' }] } };
  assert.equal(objectHallRestriction(group, '1')?.mode, 'hide');
  assert.equal(objectHallRestriction(group, '1', '', new Map([[old.type, updated]]))?.message, 'Pas de frigo');
  assert.equal(objectHallRestriction(group, '1', '', new Map([[old.type, { type: old.type }]])), null);
  assert.equal(objectHallRestriction(alternatives, '1'), null);
  assert.equal(objectHallRestriction(group, '2'), null);
});
