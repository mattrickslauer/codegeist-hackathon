// The one-click sample's pure rules: which space key/name to try, why a create failed, which site to reuse.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAMPLE_SPACE, classifyCreateFailure, findSampleSite, isSampleSpaceName, missingDecisions, sampleSpaceCandidates,
} from '../src/sampleRules.js';

test('space candidates: WKD, WKD2, WKD3, each with its own name', () => {
  const c = sampleSpaceCandidates();
  assert.deepEqual(c.map((x) => x.key), ['WKD', 'WKD2', 'WKD3']);
  assert.equal(c[0].name, SAMPLE_SPACE.name);
  assert.equal(c[1].name, `${SAMPLE_SPACE.name} 2`);
  assert.equal(new Set(c.map((x) => x.name)).size, 3);
  assert.ok(c.every((x) => x.name.length <= 80));
});

test('isSampleSpaceName recognises every candidate name only', () => {
  assert.equal(isSampleSpaceName(SAMPLE_SPACE.name), true);
  assert.equal(isSampleSpaceName(`${SAMPLE_SPACE.name} 3`), true);
  assert.equal(isSampleSpaceName('Facilities'), false);
  assert.equal(isSampleSpaceName(undefined), false);
});

test('classifyCreateFailure: permission, taken (also by a trashed space), other', () => {
  assert.equal(classifyCreateFailure(403, ''), 'permission');
  assert.equal(classifyCreateFailure(401), 'permission');
  assert.equal(classifyCreateFailure(400, '{"errorMessages":[],"errors":{"projectKey":"A project with that project key already exists."}}'), 'taken');
  assert.equal(classifyCreateFailure(400, '{"errors":{"projectName":"A project with that name already exists."}}'), 'taken');
  assert.equal(classifyCreateFailure(400, '{"errors":{"projectKey":"Project \'Walkdown sample\' uses this project key."}}'), 'taken');
  assert.equal(classifyCreateFailure(400, '{"errors":{"projectKey":"This key is in use by a space in the trash."}}'), 'taken');
  assert.equal(classifyCreateFailure(400, '{"errors":{"projectTemplateKey":"Invalid template"}}'), 'other');
  assert.equal(classifyCreateFailure(500, 'already exists key'), 'other');
});

test('findSampleSite: the flagged sample on this space, else a legacy one by name and model', () => {
  const flagged = { id: 'a', name: 'Renamed', sample: true, space: { key: 'WKD' } };
  const legacy = { id: 'b', name: 'Example Office Building', model: { path: 'models/exb.glb' }, space: { key: 'WKD' } };
  const other = { id: 'c', name: 'Example Office Building', model: { path: 'models/exb.glb' }, space: { key: 'FAC' } };
  const own = { id: 'd', name: 'North Plant Room', space: { key: 'WKD' } };
  assert.equal(findSampleSite([own, legacy, flagged, other], 'WKD').id, 'a');
  assert.equal(findSampleSite([own, legacy, other], 'WKD').id, 'b');
  assert.equal(findSampleSite([own, other], 'WKD'), null);
  assert.equal(findSampleSite([flagged], null), null);
  assert.equal(findSampleSite(undefined, 'WKD'), null);
});

test('missingDecisions: only the statements not yet recorded (withdrawn ones count as recorded)', () => {
  const wanted = [{ statement: 'A' }, { statement: 'B' }, { statement: 'C' }];
  assert.deepEqual(missingDecisions(wanted, [{ statement: 'B', status: 'withdrawn' }]).map((d) => d.statement), ['A', 'C']);
  assert.deepEqual(missingDecisions(wanted, []).length, 3);
});

// The sample's promise ("three blocked, one clear") from the data itself. The guest demo on the product page
// runs exactly this in the browser, so it can't drift from what a real install shows.
test('the sample work orders: three conflict with the sample decisions, one is clear', async () => {
  const { evaluate } = await import('../src/match.js');
  const { SAMPLE_DECISIONS, SAMPLE_WORK_ORDERS } = await import('../src/sampleRules.js');
  const decisions = SAMPLE_DECISIONS.map((d, i) => ({ ...d, id: `d${i + 1}`, siteId: 's', status: 'standing' }));
  const statuses = SAMPLE_WORK_ORDERS.map((wo) => (
    evaluate({ text: `${wo.summary}\n${wo.text}`, manualTags: [], decisions, resolutions: {} }).conflicts.length ? 'conflict' : 'clear'
  ));
  assert.deepEqual(statuses, ['conflict', 'conflict', 'conflict', 'clear']);
});
