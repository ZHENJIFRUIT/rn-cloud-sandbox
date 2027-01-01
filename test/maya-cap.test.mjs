// MAYA daily ceiling: 8 only for standing grants made of art kinds; every other MAYA grant stays at 4.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dutyState } from '../dispatch/duty.mjs';
import { STANDING_APPROVAL, SOCIAL_KIND } from '../dispatch/standing-duty.mjs';
import { ART_KINDS } from '../dispatch/art-duty.mjs';
import { OUTREACH_KIND } from '../dispatch/merchant-outreach.mjs';

const now = '2027-01-02T00:00:00Z';
const art = { seat: 'MAYA', approvedBy: 'NOVA', approval: STANDING_APPROVAL, activates: '2027-01-01T08:00:00Z', expires: null, mode: 'standing', generation: 'd'.repeat(32), kinds: [...ART_KINDS], dailyTasks: 8, revoked: false };

test('MAYA art-only standing grant may allow 8 a day, never 9', () => {
  assert.equal(dutyState(art, 'MAYA', now).open, true);
  assert.equal(dutyState({ ...art, kinds: ['svg-artwork', '3d-scene'] }, 'MAYA', now).open, true);
  assert.notEqual(dutyState({ ...art, dailyTasks: 9 }, 'MAYA', now).open, true);
});

test('MAYA grants with outreach or social kinds stay at 4', () => {
  for (const k of [SOCIAL_KIND, OUTREACH_KIND]) {
    const g = { ...art, kinds: [...art.kinds, k] };
    assert.notEqual(dutyState({ ...g, dailyTasks: 5 }, 'MAYA', now).open, true, k);
  }
  const social = { ...art, kinds: [SOCIAL_KIND] };
  assert.notEqual(dutyState({ ...social, dailyTasks: 5 }, 'MAYA', now).open, true);
});

test('MAYA window (non-standing) grants stay at 4', () => {
  const w = { seat: 'MAYA', approvedBy: 'NOVA', approval: '7000000001', activates: '2027-01-01T00:00:00Z', expires: '2027-01-05T00:00:00Z', kinds: ['product-research'], dailyTasks: 4, revoked: false };
  assert.equal(dutyState(w, 'MAYA', now).open, true);
  assert.notEqual(dutyState({ ...w, dailyTasks: 5 }, 'MAYA', now).open, true);
});
