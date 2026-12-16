import test from 'node:test';
import assert from 'node:assert/strict';
import { ROSTER, byRole } from '../src/roster.mjs';

test('roster is fictional and frozen', () => {
  assert.equal(ROSTER.length, 3);
  assert.ok(Object.isFrozen(ROSTER));
});

test('byRole finds names', () => {
  assert.deepEqual(byRole('librarian'), ['Quill']);
  assert.deepEqual(byRole('pilot'), []);
});
