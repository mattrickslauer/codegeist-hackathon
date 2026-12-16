/**
 * Pure building-graph queries (no Forge imports; tested in test/graphWalk.test.mjs).
 * Graph shape: docs/ARCHITECTURE.md §5.2 ("Building context graph seed").
 */
import { normaliseTagInput } from './tags.js';

/** Maps for fast lookups: nodes by id, links by (from|to, type). */
export function indexGraph(graph) {
  const nodes = new Map(graph.nodes.map((n) => [n.id, n]));
  const out = new Map();
  const into = new Map();
  for (const l of graph.links) {
    const o = `${l.from}|${l.type}`;
    const i = `${l.to}|${l.type}`;
    if (!out.has(o)) out.set(o, []);
    if (!into.has(i)) into.set(i, []);
    out.get(o).push(l);
    into.get(i).push(l);
  }
  return { nodes, out, into };
}

const outLinks = (ix, id, type) => ix.out.get(`${id}|${type}`) ?? [];
const inLinks = (ix, id, type) => ix.into.get(`${id}|${type}`) ?? [];
const outgoing = (ix, id, type) => outLinks(ix, id, type).map((l) => ix.nodes.get(l.to));
const incoming = (ix, id, type) => inLinks(ix, id, type).map((l) => ix.nodes.get(l.from));
const value = (node, attr) => node?.attrs?.[attr]?.value;

/** A link in the compact form callers need to say where a connection comes from. */
const linkFacts = (l) => (l ? { from: l.from, to: l.to, type: l.type, provenance: l.provenance ?? null, source: l.source ?? null } : null);

/**
 * The weakest provenance among the inputs of a derived fact: any illustrative input makes it illustrative;
 * otherwise a missing provenance makes it unknown (null); otherwise the least direct of as-entered < as-built <
 * as-installed. No inputs → null.
 */
const STRENGTH = { 'as-entered': 1, 'as-built': 2, 'as-installed': 3 };
export function weakestProvenance(list) {
  const ps = [...list];
  if (!ps.length) return null;
  if (ps.includes('illustrative')) return 'illustrative';
  if (ps.some((p) => !STRENGTH[p])) return null;
  return ps.reduce((a, b) => (STRENGTH[b] < STRENGTH[a] ? b : a));
}

/** Loose key for matching names typed differently: "AHU 1.2" and "ahu-1-2" → "AHU12". */
const looseKey = (s) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const MAX_HINT = 10;
const listHint = (names) => (names.length > MAX_HINT ? `${names.slice(0, MAX_HINT).join(', ')} (+${names.length - MAX_HINT} more)` : names.join(', '));

/** The equipment node for a loosely typed tag ("rtu 2" → equipment:RTU-2), or a clear error. */
export function findEquipment(ix, tag) {
  const t = normaliseTagInput(tag);
  if (!t) throw new Error('Equipment tag is required (for example RTU-2).');
  const byId = ix.nodes.get(`equipment:${t}`);
  if (byId?.type === 'Equipment') return byId;
  // Ids are fixed at creation, so a renamed or punctuated tag is found by its name instead.
  const equipment = [...ix.nodes.values()].filter((n) => n.type === 'Equipment');
  const exact = equipment.filter((n) => normaliseTagInput(n.name) === t);
  if (exact.length === 1) return exact[0];
  const loose = equipment.filter((n) => looseKey(n.name) === looseKey(t));
  if (loose.length === 1) return loose[0];
  // Name the tags that do exist, so an agent can offer real alternatives instead of guessing.
  const all = equipment.map((n) => n.name).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const prefix = t.split('-')[0];
  const similar = all.filter((name) => prefix && name.split('-')[0].toUpperCase() === prefix);
  const hint = similar.length ? `Similar tags here: ${listHint(similar)}.` : `Equipment tags here: ${listHint(all)}.`;
  throw new Error(`Equipment ${t} isn't in this site's graph. ${hint}`);
}

/** The feed path up from a node: nodes source first, and links[i] is the `feeds` link nodes[i] → nodes[i + 1]. */
function feedPath(ix, eq) {
  const nodes = [eq];
  const links = [];
  const seen = new Set([eq.id]);
  for (;;) {
    const [l] = inLinks(ix, nodes[0].id, 'feeds');
    const up = l && ix.nodes.get(l.from);
    if (!up || seen.has(up.id)) break;
    seen.add(up.id);
    nodes.unshift(up);
    links.unshift(l);
  }
  return nodes.length > 1 ? { nodes, links } : { nodes: [], links: [] };
}

/** Nodes from the power source down to the equipment (empty when nothing feeds it). */
export function powerChain(ix, tag) {
  return feedPath(ix, findEquipment(ix, tag)).nodes;
}

/** Follow `supportedBy` to the end: curb, then roof zone. Links[i] leads to path[i]. */
function supportPath(ix, id) {
  const path = [];
  const links = [];
  let [l] = outLinks(ix, id, 'supportedBy');
  let next = l && ix.nodes.get(l.to);
  while (next && !path.includes(next)) {
    path.push(next);
    links.push(l);
    [l] = outLinks(ix, next.id, 'supportedBy');
    next = l && ix.nodes.get(l.to);
  }
  return { path, links };
}

/**
 * Equipment reached by following `feeds` down from a link (breaker → [feeder → disconnect →] unit, or through a
 * sub-panel), each with the weakest provenance of the links walked to reach it.
 */
function equipmentBelow(ix, link, upstream = [], seen = new Set()) {
  const n = ix.nodes.get(link.to);
  if (!n || seen.has(n.id)) return [];
  seen.add(n.id);
  const path = [...upstream, link.provenance];
  if (n.type === 'Equipment') return [{ node: n, provenance: weakestProvenance(path) }];
  return outLinks(ix, n.id, 'feeds').flatMap((l) => equipmentBelow(ix, l, path, seen));
}

/** Everything a contractor needs about one piece of equipment, straight from the graph. */
export function context(ix, tag) {
  const equipment = findEquipment(ix, tag);
  const { nodes: chain, links: chainLinks } = feedPath(ix, equipment);
  const servesL = outLinks(ix, equipment.id, 'serves');
  const connectsL = outLinks(ix, equipment.id, 'connects');
  const serves = servesL.map((l) => ix.nodes.get(l.to));
  const connects = connectsL.map((l) => ix.nodes.get(l.to));
  const loop = connectsL
    .filter((l) => ix.nodes.get(l.to)?.type === 'PipeLoop')
    .flatMap((toLoop) => inLinks(ix, toLoop.to, 'connects')
      .filter((l) => l.from !== equipment.id)
      .map((l) => ({ node: ix.nodes.get(l.from), provenance: weakestProvenance([toLoop.provenance, l.provenance]) })));
  const loopMembers = loop.map((m) => m.node);
  const { path: support, links: supportLinks } = supportPath(ix, equipment.id);

  let panel = null;
  // The chain runs source first, so the panel nearest the equipment is the last one (a sub-panel, not its parent).
  const panelNode = [...chain].reverse().find((n) => n.type === 'Panel');
  if (panelNode) {
    const breakerLinks = outLinks(ix, panelNode.id, 'feeds').filter((l) => ix.nodes.get(l.to)?.type === 'Breaker');
    const breakers = breakerLinks.map((l) => ix.nodes.get(l.to));
    const busFact = panelNode.attrs?.busA;
    const busA = value(panelNode, 'busA');
    const connectedBreakerA = breakers.reduce((sum, b) => sum + (value(b, 'ratingA') ?? 0), 0);
    const connectedProvenance = weakestProvenance([
      ...breakerLinks.map((l) => l.provenance),
      ...breakers.map((b) => b.attrs?.ratingA?.provenance),
    ]);
    const below = new Map();
    for (const l of breakerLinks) {
      for (const e of equipmentBelow(ix, l)) {
        if (e.node.id === equipment.id) continue;
        const prev = below.get(e.node.id);
        below.set(e.node.id, prev ? { ...prev, provenance: weakestProvenance([prev.provenance, e.provenance]) } : e);
      }
    }
    const siblingDetail = [...below.values()].map((e) => ({ id: e.node.id, name: e.node.name, provenance: e.provenance }));
    panel = {
      id: panelNode.id,
      name: panelNode.name,
      busA,
      connectedBreakerA,
      siblings: siblingDetail.map((e) => e.name),
      provenance: busFact?.provenance ?? null,
      // Added: where each panel fact comes from. Derived facts take the weakest provenance of their inputs.
      busASource: busFact?.source ?? null,
      connectedBreakerAProvenance: connectedProvenance,
      loadPercent: busA ? Math.round((100 * connectedBreakerA) / busA) : null,
      loadProvenance: weakestProvenance([busFact?.provenance, connectedProvenance]),
      siblingDetail,
      siblingsProvenance: siblingDetail.length ? weakestProvenance(siblingDetail.map((e) => e.provenance)) : connectedProvenance,
    };
  }

  const involved = [equipment, ...chain, ...serves, ...connects, ...support];
  const provenanceSummary = { asBuilt: 0, illustrative: 0, asInstalled: 0, asEntered: 0 };
  const seen = new Set();
  for (const n of involved) {
    if (seen.has(n.id)) continue;
    seen.add(n.id);
    for (const a of Object.values(n.attrs ?? {})) {
      if (a.provenance === 'as-built') provenanceSummary.asBuilt += 1;
      else if (a.provenance === 'illustrative') provenanceSummary.illustrative += 1;
      else if (a.provenance === 'as-installed') provenanceSummary.asInstalled += 1;
      else if (a.provenance === 'as-entered') provenanceSummary.asEntered += 1;
    }
  }

  // Added: the provenance of each connection, aligned with the node arrays above. links.powerChain[i] is the
  // `feeds` link from powerChain[i] to powerChain[i + 1]; loopMembers[i] is reached with links.loopMembers[i].
  const links = {
    powerChain: chainLinks.map(linkFacts),
    serves: servesL.map(linkFacts),
    connects: connectsL.map(linkFacts),
    support: supportLinks.map(linkFacts),
    loopMembers: loop.map((m) => ({ provenance: m.provenance })),
  };

  return { equipment, powerChain: chain, serves, connects, loopMembers, support, panel, provenanceSummary, links };
}
