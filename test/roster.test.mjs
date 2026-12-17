import test from 'node:test';
import assert from 'node:assert/strict';
import { ROSTER, byRole, countByRole } from '../src/roster.mjs';

test('roster is fictional and frozen', () => {
  assert.equal(ROSTER.length, 3);
  assert.ok(Object.isFrozen(ROSTER));
});

test('byRole finds names', () => {
  assert.deepEqual(byRole('librarian'), ['Quill']);
  assert.deepEqual(byRole('pilot'), []);
});

test('countByRole counts members per role', () => {
  assert.deepEqual(countByRole(), { gardener: 1, librarian: 1, mechanic: 1 });
});

test('countByRole returns a fresh object each call', () => {
  const a = countByRole();
  a.gardener = 99;
  a.extra = 1;
  assert.deepEqual(countByRole(), { gardener: 1, librarian: 1, mechanic: 1 });
  assert.notEqual(countByRole(), countByRole());
});
