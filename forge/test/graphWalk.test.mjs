import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { context, findEquipment, indexGraph, powerChain, weakestProvenance } from '../src/graphWalk.js';

const graph = JSON.parse(readFileSync(new URL('../src/seed/exb-graph.json', import.meta.url), 'utf8'));
const ix = indexGraph(graph);

test('normalises tag', () => {
  assert.equal(findEquipment(ix, ' rtu 2 ').id, 'equipment:RTU-2');
  assert.equal(findEquipment(ix, 'hwb1').id, 'equipment:HWB-1');
});

test('unknown tag', () => {
  assert.throws(() => findEquipment(ix, 'XYZ-9'), /isn't in this site's graph/);
});

test('missing tag says the tag is required', () => {
  for (const t of ['', '  ', undefined, null]) assert.throws(() => findEquipment(ix, t), /^Error: Equipment tag is required/);
});

test('unknown tag lists the similar tags that do exist', () => {
  assert.throws(() => findEquipment(ix, 'RTU-12'), /Equipment RTU-12 isn't in this site's graph\. Similar tags here: RTU-1, RTU-2, RTU-3, RTU-4\./);
  assert.throws(() => findEquipment(ix, 'ZZ-1'), /Equipment tags here: CU-1, .*, EF-1 \(\+\d+ more\)\./, 'a long list is capped at 10');
});

test('RTU-1 power chain, source first', () => {
  const ids = powerChain(ix, 'RTU-1').map((n) => n.id);
  assert.deepEqual(ids, ['switchboard:MSB', 'panel:RDP-N', 'breaker:RTU-1', 'feeder:RTU-1', 'disconnect:RTU-1', 'equipment:RTU-1']);
});

test('elevator has empty chain', () => {
  assert.deepEqual(powerChain(ix, 'ELEV-1'), []);
});

test('context RTU-1', () => {
  const c = context(ix, 'RTU-1');
  assert.equal(c.equipment.id, 'equipment:RTU-1');
  assert.deepEqual(c.serves.map((n) => n.name), ['North tower, levels 2-5']);
  assert.deepEqual(c.support.map((n) => n.id), ['curb:RTU-1', 'roofzone:RZ-N']);
  assert.equal(c.powerChain.length, 6);
  assert.ok(c.provenanceSummary.asBuilt > 0);
  assert.ok(c.provenanceSummary.illustrative > 0);
  assert.equal(c.provenanceSummary.asInstalled, 0);
});

test('context of a boiler includes the heating loop and its other members', () => {
  const c = context(ix, 'HWB-1');
  assert.deepEqual(c.connects.map((n) => n.id), ['pipeloop:HHW']);
  assert.deepEqual(c.loopMembers.map((n) => n.id).sort(), ['equipment:HWB-2', 'equipment:HWP-1', 'equipment:HWP-2']);
});

test('panel siblings: what else hangs off the same panel', () => {
  const c = context(ix, 'RTU-2');
  assert.equal(c.panel.id, 'panel:RDP-N');
  assert.equal(c.panel.connectedBreakerA, 1005);
  assert.equal(c.panel.busA, 1200);
  assert.ok(c.panel.siblings.includes('RTU-1'));
  assert.ok(!c.panel.siblings.includes('RTU-2'));
});

// A small graph: MSB → P1 → SP (sub-panel) → breaker → unit A (no feeder or disconnect), plus B on SP via a
// feeder, C straight on P1, and a renamed, punctuated unit whose id no longer matches its name.
const f = (value, provenance = 'as-entered') => ({ value, provenance, source: 'test' });
const L = (from, to, type = 'feeds', provenance = 'as-entered') => ({ from, to, type, provenance, source: 'test' });
const small = indexGraph({
  nodes: [
    { id: 'switchboard:MSB', type: 'Switchboard', name: 'MSB', attrs: {} },
    { id: 'panel:P1', type: 'Panel', name: 'P1', attrs: { busA: f(800, 'as-built') } },
    { id: 'breaker:SP', type: 'Breaker', name: 'SP breaker', attrs: { ratingA: f(200, 'as-built') } },
    { id: 'panel:SP', type: 'Panel', name: 'SP', attrs: { busA: f(225, 'as-built') } },
    { id: 'breaker:A', type: 'Breaker', name: 'A breaker', attrs: { ratingA: f(60, 'as-built') } },
    { id: 'breaker:B', type: 'Breaker', name: 'B breaker', attrs: { ratingA: f(40, 'illustrative') } },
    { id: 'feeder:B', type: 'Feeder', name: 'B feeder', attrs: {} },
    { id: 'breaker:C', type: 'Breaker', name: 'C breaker', attrs: { ratingA: f(30, 'as-built') } },
    { id: 'equipment:A-1', type: 'Equipment', name: 'A-1', attrs: { mopA: f(60, 'as-built') } },
    { id: 'equipment:B-1', type: 'Equipment', name: 'B-1', attrs: {} },
    { id: 'equipment:C-1', type: 'Equipment', name: 'C-1', attrs: {} },
    { id: 'equipment:OLD-1', type: 'Equipment', name: 'AHU-1.2', attrs: {} },
  ],
  links: [
    L('switchboard:MSB', 'panel:P1', 'feeds', 'as-built'), L('panel:P1', 'breaker:SP', 'feeds', 'as-built'),
    L('breaker:SP', 'panel:SP', 'feeds', 'as-built'), L('panel:SP', 'breaker:A', 'feeds', 'as-built'),
    L('breaker:A', 'equipment:A-1', 'feeds', 'as-built'), L('panel:SP', 'breaker:B', 'feeds', 'as-built'),
    L('breaker:B', 'feeder:B'), L('feeder:B', 'equipment:B-1', 'feeds', 'illustrative'),
    L('panel:P1', 'breaker:C', 'feeds', 'as-built'), L('breaker:C', 'equipment:C-1', 'feeds', 'as-built'),
  ],
});

test('panel loading is the nearest panel (the sub-panel), not the one upstream', () => {
  const c = context(small, 'A-1');
  assert.deepEqual(c.powerChain.map((n) => n.id), ['switchboard:MSB', 'panel:P1', 'breaker:SP', 'panel:SP', 'breaker:A', 'equipment:A-1']);
  assert.equal(c.panel.id, 'panel:SP');
  assert.equal(c.panel.busA, 225);
  assert.equal(c.panel.connectedBreakerA, 100);
});

test('panel siblings are found however deep the feed (breaker → unit, or via a feeder)', () => {
  assert.deepEqual(context(small, 'A-1').panel.siblings, ['B-1']);
  assert.deepEqual(context(small, 'B-1').panel.siblings, ['A-1']);
  assert.deepEqual(context(small, 'C-1').panel.siblings.sort(), ['A-1', 'B-1'], 'units on a sub-panel are on its parent too');
});

test('derived panel facts take the weakest provenance of their inputs', () => {
  const p = context(small, 'A-1').panel;
  assert.equal(p.provenance, 'as-built', 'kept: the bus rating\'s own provenance');
  assert.equal(p.connectedBreakerAProvenance, 'illustrative', 'B breaker rating is illustrative');
  assert.equal(p.loadProvenance, 'illustrative');
  assert.equal(p.loadPercent, 44);
  assert.deepEqual(p.siblingDetail, [{ id: 'equipment:B-1', name: 'B-1', provenance: 'illustrative' }]);
  assert.equal(context(small, 'B-1').panel.siblingDetail[0].provenance, 'as-built');
});

test('each power-chain hop carries its link provenance', () => {
  const c = context(small, 'B-1');
  assert.equal(c.links.powerChain.length, c.powerChain.length - 1);
  assert.deepEqual(c.links.powerChain.map((l) => l.provenance), ['as-built', 'as-built', 'as-built', 'as-built', 'as-entered', 'illustrative']);
  assert.equal(c.links.powerChain.at(-1).to, 'equipment:B-1');
});

test('renamed or punctuated equipment is found by its name', () => {
  assert.equal(findEquipment(small, 'AHU-1.2').id, 'equipment:OLD-1');
  assert.equal(findEquipment(small, 'ahu 1.2').id, 'equipment:OLD-1');
  assert.equal(findEquipment(small, 'AHU1-2').id, 'equipment:OLD-1');
});

test('weakestProvenance', () => {
  assert.equal(weakestProvenance(['as-built', 'illustrative', 'as-installed']), 'illustrative');
  assert.equal(weakestProvenance(['as-built', undefined]), null);
  assert.equal(weakestProvenance(['as-installed', 'as-built']), 'as-built');
  assert.equal(weakestProvenance(['as-built', 'as-entered']), 'as-entered');
  assert.equal(weakestProvenance([]), null);
});
