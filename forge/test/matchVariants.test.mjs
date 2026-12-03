// How people actually write equipment tags and actions in work orders (found by the e2e scenario suite, 2026-12-03).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectTags, detectGuards, guardPhrases, evaluate, touchesAny } from '../src/match.js';

test('touchesAny finds a work order by its text, its hand-set equipment or its last check', () => {
  const issue = (summary, properties = {}) => ({ fields: { summary, description: null }, properties });
  assert.equal(touchesAny(issue('Isolate BLR 1 for inspection'), ['BLR-1']), true);
  assert.equal(touchesAny(issue('Pump work', { 'walkdown.equipment': { tags: ['blr-1'] } }), ['BLR-1']), true);
  assert.equal(touchesAny(issue('Was about BLR-1, since edited', { 'walkdown.check': { touched: ['BLR-1'] } }), ['BLR-1']), true);
  assert.equal(touchesAny(issue('Isolate BLR-10'), ['BLR-1']), false);
});

test('a tag matches when written with a space, no separator, an underscore or a leading zero', () => {
  for (const text of ['Shut down AHU 1 today', 'Power off AHU1', 'ahu_1 coil clean', 'AHU-01 belts', 'ahu-1']) {
    assert.deepEqual(detectTags(text, ['AHU-1']), ['AHU-1'], text);
  }
});

test('tag variants never reach a different unit (AHU10, AHU-1A, AHU 12, XAHU1)', () => {
  for (const text of ['Power off AHU10', 'Service AHU-1A', 'Shut down AHU 12', 'XAHU1 filters', 'AHU-1-2 sensor']) {
    assert.deepEqual(detectTags(text, ['AHU-1']), [], text);
  }
});

test('words that merely contain the letters do not match a short tag', () => {
  assert.deepEqual(detectTags('Step 1: open the panel. Page 1 of 3.', ['P-1']), []);
  assert.deepEqual(detectTags('Pump P 1 is noisy', ['P-1']), ['P-1']);
});

test('tags without a number match whole words only', () => {
  assert.deepEqual(detectTags('Trip MSB at 22:00', ['MSB']), ['MSB']);
  assert.deepEqual(detectTags('MSBX panel', ['MSB']), []);
});

test('a guard matches its inflections: shutting down, shuts down, isolated, isolating, drained, replacing', () => {
  const cases = [
    ['Shutting down AHU-1 at 11:00', 'shut down'],
    ['It shuts down at noon', 'shut down'],
    ['FP-2 isolated for the tie-in', 'isolate'],
    ['Isolating FP-2', 'isolate'],
    ['CH-2 drained for tube cleaning', 'drain'],
    ['Replacing the VFD on CH-1', 'replace'],
  ];
  for (const [text, guard] of cases) assert.deepEqual(detectGuards(text, [guard]), [guard], text);
});

test('a two-word guard matches with the equipment in between (shut AHU-1 down, turn it off)', () => {
  assert.deepEqual(detectGuards('Shut AHU-1 down for belts', ['shut down']), ['shut down']);
  assert.deepEqual(detectGuards('Please turn it off at noon', ['shut down']), ['shut down']);
});

test('a guard matches its built-in synonyms: turn off / switch off / power down count as shut down', () => {
  for (const text of ['Turn off AHU-1 at noon', 'Switch off AHU-1', 'Power down AHU-1', 'De-energize AHU-1', 'deenergise AHU-1']) {
    assert.deepEqual(detectGuards(text, ['shut down']), ['shut down'], text);
  }
  assert.deepEqual(detectGuards('Lock out and tag out FP-2', ['isolate']), ['isolate']);
  assert.deepEqual(detectGuards('Isolation of FP-2 for 4 hours', ['isolate']), ['isolate']);
});

test('synonyms stay within their meaning: inspecting, cleaning or a "turnover" are not a shutdown', () => {
  for (const text of ['Inspect AHU-1 while it runs', 'Clean the AHU-1 coil', 'Shift turnover notes for AHU-1', 'Shutter repair near AHU-1']) {
    assert.deepEqual(detectGuards(text, ['shut down', 'isolate', 'drain', 'replace']), [], text);
  }
});

test('guardPhrases reports the words the work order actually used, for the panel', () => {
  assert.deepEqual(guardPhrases('Turn off AHU-1 at noon', ['shut down']), [{ guard: 'shut down', text: 'Turn off' }]);
});

test('evaluate: a variant tag and a synonym together still conflict, and say what matched', () => {
  const decisions = [{ id: 'd1', siteId: 's', status: 'standing', statement: 'No weekday shutdowns', equipment: ['AHU-1'], guards: ['shut down'] }];
  const { touched, conflicts } = evaluate({ text: 'Switch off AHU1 Tuesday', manualTags: [], decisions, resolutions: {} });
  assert.deepEqual(touched, ['AHU-1']);
  assert.equal(conflicts.length, 1);
  assert.deepEqual(conflicts[0].guardsMatched, ['shut down']);
  assert.deepEqual(conflicts[0].phrasesMatched, [{ guard: 'shut down', text: 'Switch off' }]);
});
