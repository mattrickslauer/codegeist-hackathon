import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { context, indexGraph } from '../src/graphWalk.js';
import { contextForAgent, noGraphMessage, siteCandidates, siteForAction } from '../src/graphKeys.js';

const graph = JSON.parse(readFileSync(new URL('../src/seed/exb-graph.json', import.meta.url), 'utf8'));
const out = contextForAgent(context(indexGraph(graph), 'rtu 2'));

test('RTU-2 for the agent: power chain from the source, every hop says where it came from', () => {
  const chain = out.powerChainFromSource;
  assert.deepEqual(chain.map((h) => h.id), ['switchboard:MSB', 'panel:RDP-N', 'breaker:RTU-2', 'feeder:RTU-2', 'disconnect:RTU-2', 'equipment:RTU-2']);
  assert.equal(chain[0].via, null);
  for (const hop of chain.slice(1)) assert.equal(hop.via.provenance, 'illustrative', `${hop.name} is fed by an illustrative link`);
});

test('RTU-2 for the agent: as-built facts stay as-built', () => {
  assert.equal(out.equipment.facts.mopA.provenance, 'as-built');
  assert.equal(out.equipment.facts.weightLb.provenance, 'as-built');
  assert.equal(out.powerChainFromSource.at(-1).facts.mopA.provenance, 'as-built');
  assert.deepEqual(out.serves, [{ name: 'North tower, level 1', via: { provenance: 'as-built', source: 'E3.06A; mech schedule p10' } }]);
});

test('RTU-2 for the agent: panel load and siblings are illustrative, with values', () => {
  const p = out.panel;
  assert.deepEqual(p.busA, { value: 1200, provenance: 'illustrative', source: 'samples/bim/exb/illustrative.json' });
  assert.equal(p.connectedBreakerA.value, 1005);
  assert.equal(p.connectedBreakerA.provenance, 'illustrative');
  assert.deepEqual(p.loadPercent, { value: 84, provenance: 'illustrative' });
  assert.ok(p.alsoOnPanel.some((e) => e.name === 'RTU-1' && e.provenance === 'illustrative'));
  assert.ok(!p.alsoOnPanel.some((e) => e.name === 'RTU-2'));
  assert.equal(p.alsoOnPanelProvenance, 'illustrative');
});

test('RTU-2 for the agent: support and connections carry link provenance', () => {
  assert.deepEqual(out.supportedBy.map((s) => s.via.provenance), ['illustrative', 'illustrative']);
  for (const c of out.connectedTo) assert.ok(c.via && 'provenance' in c.via);
  assert.ok(out.connectionProvenanceSummary.illustrative > 0);
  assert.ok(out.connectionProvenanceSummary.asBuilt > 0);
});

test('loop members carry provenance', () => {
  const hwb = contextForAgent(context(indexGraph(graph), 'HWB-1'));
  assert.equal(hwb.sharesLoopWith.length, 3);
  for (const m of hwb.sharesLoopWith) assert.ok('provenance' in m && m.name);
});

const mapped = { id: 'm', name: 'Head Office', space: { key: 'HO' } };
const empty = { id: 'e', name: 'Warehouse', space: { key: 'WH' } };

test('site resolution sees every site, mapped or not', () => {
  assert.deepEqual(siteCandidates([mapped, empty], undefined, 'warehouse'), [empty]);
  assert.deepEqual(siteCandidates([mapped, empty], 'WH'), [empty]);
  assert.deepEqual(siteCandidates([mapped, empty]), [mapped, empty]);
  assert.throws(() => siteCandidates([mapped, empty], undefined, 'nowhere'), /Sites: Head Office \(HO\), Warehouse \(WH\)\./);
  assert.equal(siteForAction([empty], undefined), empty, 'one site without a graph is still the site: no sample fallback');
  assert.equal(siteForAction([], undefined), null, 'only no sites at all falls back to the sample');
});

test('no-graph message says where to map systems', () => {
  assert.match(noGraphMessage(empty), /^Site Warehouse \(WH\) has no systems mapped yet.*Walkdown → Building → Edit systems/);
});
