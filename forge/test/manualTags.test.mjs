// Hand-set equipment tags compare like text detection does, and the cleared check for unlinked work orders.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, tagKey, touchesAny, unlinkedCheck } from '../src/match.js';

const decision = (over = {}) => ({
  id: 'd1', siteId: 's1', status: 'standing', statement: 'Do not shut down RTU-1', reason: 'r',
  equipment: ['RTU-1'], guards: [], decidedBy: 'acc-1', decidedAt: '2026-03-03', ...over,
});

test('tagKey: spellings of one unit agree; other units differ', () => {
  for (const t of ['RTU-1', 'RTU1', 'rtu 1', 'RTU_01', ' rtu-001 ']) assert.equal(tagKey(t), 'RTU-1', t);
  assert.notEqual(tagKey('RTU-10'), tagKey('RTU-1'));
  assert.notEqual(tagKey('RTU-1A'), tagKey('RTU-1'));
  assert.equal(tagKey('AHU-1A'), tagKey('AHU 1 A'));
  assert.equal(tagKey(''), '');
});

test('a hand-set "RTU1" conflicts with a decision about "RTU-1", reported in the decision\'s spelling', () => {
  const r = evaluate({ text: 'Routine visit', manualTags: ['RTU1'], decisions: [decision()], resolutions: {} });
  assert.deepEqual(r.touched, ['RTU-1']);
  assert.equal(r.conflicts.length, 1);
  assert.deepEqual(r.conflicts[0].matched, ['RTU-1']);
});

test('a decision stored as "rtu1" still matches a hand-set "RTU-01"', () => {
  const r = evaluate({ text: '', manualTags: ['RTU-01'], decisions: [decision({ equipment: ['RTU1'] })], resolutions: {} });
  assert.equal(r.conflicts.length, 1);
});

test('hand-set tags never match another unit', () => {
  const r = evaluate({ text: '', manualTags: ['RTU-10', 'RTU-1A'], decisions: [decision()], resolutions: {} });
  assert.equal(r.conflicts.length, 0);
  assert.deepEqual(r.touched, ['RTU-10', 'RTU-1A']);
});

test('touchesAny compares hand-set and previously touched tags canonically', () => {
  assert.equal(touchesAny({ fields: { summary: 'x' }, properties: { 'walkdown.equipment': { tags: ['RTU1'] } } }, ['RTU-1']), true);
  assert.equal(touchesAny({ fields: { summary: 'x' }, properties: { 'walkdown.check': { touched: ['HWB-02'] } } }, ['hwb2']), true);
  assert.equal(touchesAny({ fields: { summary: 'x' }, properties: { 'walkdown.equipment': { tags: ['RTU-10'] } } }, ['RTU-1']), false);
});

test('unlinkedCheck clears a stale conflict, keeping the check shape', () => {
  const v = unlinkedCheck({ status: 'conflict', siteId: 's1', summary: 'x', conflicts: [{ decisionId: 'd1' }], notified: ['d1'] }, '2026-12-16T00:00:00.000Z');
  assert.equal(v.status, 'clear');
  assert.deepEqual(v.conflicts, []);
  assert.deepEqual(v.acknowledged, []);
  assert.deepEqual(v.touched, []);
  assert.equal(v.summary, null);
  assert.equal(v.siteId, null);
  assert.deepEqual(v.notified, ['d1']);
  assert.equal(v.unlinked, true);
});

test('unlinkedCheck: nothing to write for a never-checked or already cleared work order', () => {
  assert.equal(unlinkedCheck(null, 't'), null);
  assert.equal(unlinkedCheck(unlinkedCheck({ status: 'conflict' }, 't'), 't2'), null);
  assert.ok(unlinkedCheck({ status: 'clear', siteId: 's1', conflicts: [] }, 't'), 'a linked clear result is marked unlinked');
});
