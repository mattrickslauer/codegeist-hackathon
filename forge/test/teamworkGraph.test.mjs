// Unit tests for the Teamwork Graph mapping (decision → atlassian:work-item). Run: npm test (in forge/)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decisionToObject, decisionUrl, OBJECT_TYPE } from '../src/twgMapping.js';

const links = { baseUrl: 'https://example.atlassian.net/', appId: 'app-1', environmentId: 'env-1' };
const site = { id: 'site 1', name: 'Example Office Building', space: { id: '10001', key: 'WKD', name: 'Walkdown sample' } };
const decision = (over = {}) => ({
  id: 'd1', siteId: 'site 1', status: 'standing', statement: 'No weekday shutdown 06:00–19:00',
  reason: 'Only air supply for four floors', equipment: ['RTU-1'], guards: ['shut down', 'isolate'],
  decidedBy: 'acc-1', approvedBy: null, decidedAt: '2026-09-01T10:00:00.000Z', createdAt: '2026-09-01T10:00:00.000Z', ...over,
});

test('object type is a Teamwork Graph work item', () => {
  assert.equal(OBJECT_TYPE, 'atlassian:work-item');
});

test('decisionUrl opens the site focused on the equipment, without a double slash', () => {
  assert.equal(decisionUrl(links, 'site 1', 'RTU-1'), 'https://example.atlassian.net/jira/apps/app-1/env-1/sites/site%201?equipment=RTU-1');
  assert.equal(decisionUrl(links, 's2'), 'https://example.atlassian.net/jira/apps/app-1/env-1/sites/s2');
});

test('a standing decision maps to a work item with every required field', () => {
  const o = decisionToObject(decision(), site, { links, now: 1_800_000_000_000 });
  for (const f of ['schemaVersion', 'id', 'updateSequenceNumber', 'displayName', 'description', 'url', 'createdAt', 'lastUpdatedAt', 'permissions']) {
    assert.ok(o[f] !== undefined && o[f] !== '', `missing ${f}`);
  }
  assert.equal(o.id, 'd1');
  assert.equal(o.updateSequenceNumber, 1_800_000_000_000);
  assert.equal(o.displayName, 'RTU-1: No weekday shutdown 06:00–19:00');
  assert.match(o.description, /Why: Only air supply for four floors/);
  assert.match(o.description, /Guards: shut down, isolate\./);
  assert.match(o.description, /Example Office Building \(Jira space WKD\)/);
  assert.deepEqual(o['atlassian:work-item'], { status: 'Standing', subtype: 'OTHER', workItemProject: { id: '10001', name: 'Walkdown sample' } });
  assert.deepEqual(o.permissions, [{ accessControls: [{ principals: [{ type: 'ATLASSIAN_WORKSPACE' }] }] }]);
  assert.deepEqual(o.createdBy, { accountId: 'acc-1' });
  assert.equal(o.associations, undefined, 'no work orders, no associations');
});

test('blocked work orders and the originating work order become Jira issue associations, once each', () => {
  const o = decisionToObject(decision({ originIssueKey: 'WKD-2' }), site, { links, workOrders: ['WKD-1', 'WKD-2'], now: 0 });
  assert.deepEqual(o.associations.set, [{ associationType: 'issueIdOrKeys', values: ['WKD-1', 'WKD-2'] }]);
  assert.match(o.description, /Currently blocking: WKD-1, WKD-2\./);
});

test('a decision guarding no actions says any work needs review; statuses get readable labels', () => {
  const o = decisionToObject(decision({ guards: [], status: 'proposed' }), site, { links, now: 0 });
  assert.match(o.description, /Guards: any work on this equipment\./);
  assert.equal(o['atlassian:work-item'].status, 'Awaiting approval');
});

test('lastUpdatedAt follows the latest change; owners are the decider and approver', () => {
  const o = decisionToObject(decision({ approvedBy: 'acc-2', approvedAt: '2026-10-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z' }), site, { links, now: 0 });
  assert.equal(o.lastUpdatedAt, '2026-11-01T00:00:00.000Z');
  assert.deepEqual(o.owners, [{ accountId: 'acc-1' }, { accountId: 'acc-2' }]);
});

test('a site with no linked space omits workItemProject; long statements are cut to 255', () => {
  const o = decisionToObject(decision({ statement: 'x'.repeat(400) }), { id: 's', name: 'Plant' }, { links, now: 0 });
  assert.equal(o['atlassian:work-item'].workItemProject, undefined);
  assert.equal(o.displayName.length, 255);
});
