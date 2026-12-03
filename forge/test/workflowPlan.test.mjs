import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planEnforcement, VALIDATOR_RULE_KEY } from '../src/workflowPlan.js';

const V = 'ari:cloud:ecosystem::extension/app/env/static/validator';
const statuses = [
  { id: '1', name: 'To Do', statusCategory: 'TODO', statusReference: 's-todo', scope: { type: 'GLOBAL' }, usages: [] },
  { id: '3', name: 'In Progress', statusCategory: 'IN_PROGRESS', statusReference: 's-prog' },
  { id: '4', name: 'Pending', statusCategory: 'IN_PROGRESS', statusReference: 's-pend' },
  { id: '5', name: 'Work in progress', statusCategory: 'IN_PROGRESS', statusReference: 's-wip' },
  { id: '6', name: 'Done', statusCategory: 'DONE', statusReference: 's-done' },
];
const wf = (over) => ({
  id: 'w1', name: 'WDT: Simple', version: { id: 'v1', versionNumber: 0 }, description: 'x',
  statuses: [{ statusReference: 's-todo' }, { statusReference: 's-prog' }, { statusReference: 's-pend' }, { statusReference: 's-done' }],
  transitions: [
    { id: '1', name: 'Create', type: 'INITIAL', toStatusReference: 's-todo', validators: [] },
    { id: '81', name: 'Start', type: 'DIRECTED', toStatusReference: 's-prog', validators: [] },
    { id: '91', name: 'Hold', type: 'DIRECTED', toStatusReference: 's-pend', validators: [] },
    { id: '131', name: 'Reopened', type: 'DIRECTED', toStatusReference: 's-prog', validators: [{ ruleKey: 'system:x', parameters: {} }] },
    { id: '121', name: 'Resolve', type: 'DIRECTED', toStatusReference: 's-done', validators: [] },
  ],
  ...over,
});

test('guards every transition into a work status, keeps existing validators, leaves holding states alone', () => {
  const { report, payload } = planEnforcement({ workflows: [wf()], statuses }, V);
  assert.deepEqual(report[0].guarded, ['Start → In Progress', 'Reopened → In Progress']);
  const t = Object.fromEntries(payload.workflows[0].transitions.map((x) => [x.id, x]));
  assert.deepEqual(t['81'].validators, [{ ruleKey: VALIDATOR_RULE_KEY, parameters: { key: V } }]);
  assert.equal(t['131'].validators.length, 2);
  assert.equal(t['91'].validators.length, 0, 'Pending is not starting the work');
  assert.equal(t['121'].validators.length, 0);
  assert.deepEqual(payload.workflows[0].version, { id: 'v1', versionNumber: 0 });
});

test('payload statuses are the referenced ones, without read-only fields', () => {
  const { payload } = planEnforcement({ workflows: [wf()], statuses }, V);
  assert.deepEqual(payload.statuses.map((s) => s.statusReference).sort(), ['s-done', 's-pend', 's-prog', 's-todo']);
  assert.equal('scope' in payload.statuses[0], false);
  assert.equal('usages' in payload.statuses[0], false);
});

test('idempotent: already-guarded transitions are reported, and nothing is sent', () => {
  const guardedOnce = planEnforcement({ workflows: [wf()], statuses }, V).payload.workflows[0];
  const { report, payload } = planEnforcement({ workflows: [{ ...wf(), transitions: guardedOnce.transitions }], statuses }, V);
  assert.equal(payload, null);
  assert.deepEqual(report[0].already, ['Start → In Progress', 'Reopened → In Progress']);
});

test("Jira's built-in workflow is skipped and says why", () => {
  const { report, payload } = planEnforcement({ workflows: [wf({ id: 'jira', name: 'jira', version: { id: '00000000-0000-0000-0000-000000000000', versionNumber: 0 } })], statuses }, V);
  assert.equal(payload, null);
  assert.match(report[0].skipped, /read-only/);
});

test('a workflow with no work status is reported, not changed', () => {
  const only = wf({ transitions: [{ id: '91', name: 'Hold', type: 'DIRECTED', toStatusReference: 's-pend', validators: [] }] });
  const { report, payload } = planEnforcement({ workflows: [only], statuses }, V);
  assert.equal(payload, null);
  assert.match(report[0].skipped, /no work status/);
});
