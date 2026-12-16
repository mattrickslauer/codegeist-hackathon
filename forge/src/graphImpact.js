/**
 * "What if?" over the building graph: tracing, failure impact and isolation plans.
 * Pure (no Forge imports); tested in test/graphImpact.test.mjs. docs/ARCHITECTURE.md §6.8.
 *
 * Flow follows directed links (feeds, flowsTo, serves) plus support (a unit loses its support when its curb goes).
 * Sources are components nothing flows into, and closed loops nothing of their kind flows into (chiller → coil →
 * pump → chiller). A component is supplied when some path from a source reaches it without passing a failed
 * component or a device that is currently stopping flow (closed valve, open breaker). Where the map can't tell
 * (a damaged loop that might still circulate), the answer is "unknown", never "not lost".
 *
 * These are checks to help plan work. They are not a lockout/tagout procedure or engineering sign-off.
 */
import { LINK_TYPES, NODE_TYPES, blocksFlow, systemOfLink, systemOfNode } from './graphSchema.js';

const FLOW_TYPES = new Set(Object.entries(LINK_TYPES).filter(([, t]) => t.directed).map(([k]) => k));

/** Directed flow adjacency. `supportedBy` (unit → curb) is reversed: the curb "supplies" the unit's support. */
export function flowIndex(graph) {
  const nodes = new Map(graph.nodes.map((n) => [n.id, n]));
  const down = new Map();
  const up = new Map();
  const add = (a, b, link) => {
    if (!nodes.has(a) || !nodes.has(b)) return;
    if (!down.has(a)) down.set(a, []);
    if (!up.has(b)) up.set(b, []);
    down.get(a).push({ id: b, link });
    up.get(b).push({ id: a, link });
  };
  for (const l of graph.links) {
    if (FLOW_TYPES.has(l.type)) add(l.from, l.to, l);
    else if (l.type === 'supportedBy') add(l.to, l.from, l);
  }
  return { nodes, down, up };
}

/** Strongly connected components (iterative Tarjan), emitted sinks first. `next(id)` lists successors within `ids`. */
function sccs(ids, next) {
  let counter = 0;
  const index = new Map();
  const low = new Map();
  const onStack = new Set();
  const stack = [];
  const out = [];
  const visit = (v) => {
    index.set(v, counter); low.set(v, counter); counter += 1;
    stack.push(v); onStack.add(v);
  };
  for (const root of ids) {
    if (index.has(root)) continue;
    visit(root);
    const work = [{ v: root, ns: next(root), i: 0 }];
    while (work.length) {
      const frame = work[work.length - 1];
      if (frame.i < frame.ns.length) {
        const w = frame.ns[frame.i];
        frame.i += 1;
        if (!index.has(w)) { visit(w); work.push({ v: w, ns: next(w), i: 0 }); } else if (onStack.has(w)) low.set(frame.v, Math.min(low.get(frame.v), index.get(w)));
        continue;
      }
      work.pop();
      const { v } = frame;
      if (work.length) { const p = work[work.length - 1].v; low.set(p, Math.min(low.get(p), low.get(v))); }
      if (low.get(v) === index.get(v)) {
        const comp = [];
        let w;
        do { w = stack.pop(); onStack.delete(w); comp.push(w); } while (w !== v);
        out.push(comp);
      }
    }
  }
  return out;
}

const isCyclic = (comp, out) => comp.length > 1 || (out(comp[0]) ?? []).includes(comp[0]);

/**
 * For pipes/ducts whose system is unknown: where does the flow come from? Each component gets the set of origins
 * (components or closed loops nothing flows into) that reach it. An origin with a known system is keyed by the system,
 * so two chilled-water plants merge; an untyped origin is keyed by its id, so a boiler and a chiller never count as
 * spares for each other.
 */
function flowOrigins(fx) {
  const flowIn = (id) => (fx.up.get(id) ?? []).filter((e) => e.link.type === 'flowsTo');
  const flowOut = (id) => (fx.down.get(id) ?? []).filter((e) => e.link.type === 'flowsTo').map((e) => e.id);
  const comps = sccs([...fx.nodes.keys()], flowOut);
  const compOf = new Map();
  comps.forEach((c, i) => c.forEach((id) => compOf.set(id, i)));
  const origins = new Map();
  for (let i = comps.length - 1; i >= 0; i -= 1) { // upstream components first
    const keys = new Set();
    for (const id of comps[i]) for (const e of flowIn(id)) if (compOf.get(e.id) !== i) for (const k of origins.get(e.id)) keys.add(k);
    if (!keys.size) {
      const systems = new Set(comps[i].map((id) => systemOfNode(fx.nodes.get(id))));
      const [only] = systems;
      keys.add(systems.size === 1 && only && only !== 'other' ? only : [...comps[i]].sort()[0]);
    }
    for (const id of comps[i]) origins.set(id, keys);
  }
  return origins;
}

/**
 * Who needs what. A component needs every kind of supply it receives: a rooftop unit needs power *and* its curb;
 * a coil fed chilled and hot water loses heating if the hot water goes. Untyped pipes are split by origin
 * (see flowOrigins), the conservative reading: report more loss, not less.
 *
 * Self-supplied loops: a cycle of one kind with nothing of that kind entering from outside (chiller → coil → pump →
 * chiller) has no source component. Such a loop is treated as its own source while it circulates.
 */
function supplyModel(fx) {
  let origins = null;
  const kindOf = (link) => {
    if (link.type === 'feeds') return 'power';
    if (link.type === 'supportedBy') return 'support';
    if (link.type === 'serves') return 'serves';
    const sys = systemOfLink(link, fx.nodes);
    if (sys !== 'other') return `flow:${sys}`;
    origins ??= flowOrigins(fx);
    return `flow:other:${[...origins.get(link.from)].sort().join('+')}`;
  };
  const needs = new Map(); // id → Map(kind → [upstream ids])
  const outByKind = new Map(); // kind → Map(id → [downstream ids])
  for (const [id, ups] of fx.up) {
    const byKind = new Map();
    for (const { id: from, link } of ups) {
      const k = kindOf(link);
      if (!byKind.has(k)) byKind.set(k, []);
      byKind.get(k).push(from);
      if (!outByKind.has(k)) outByKind.set(k, new Map());
      const out = outByKind.get(k);
      if (!out.has(from)) out.set(from, []);
      out.get(from).push(id);
    }
    needs.set(id, byKind);
  }
  const loops = [];
  const loopOf = new Map(); // `${id}|${kind}` → loop index
  for (const [kind, out] of outByKind) {
    const ids = new Set([...out.keys(), ...[...out.values()].flat()]);
    const next = (id) => out.get(id) ?? [];
    for (const comp of sccs([...ids], next)) {
      if (!isCyclic(comp, next)) continue;
      const members = new Set(comp);
      if (comp.some((id) => needs.get(id).get(kind).some((u) => !members.has(u)))) continue; // fed from outside
      for (const id of comp) loopOf.set(`${id}|${kind}`, loops.length);
      loops.push({ members, next });
    }
  }
  return { fx, needs, loops, loopOf };
}

/**
 * Ids that have supply: least fixpoint, so a loop cut off from every source is correctly unsupplied.
 * A component is supplied when it isn't blocked and, for each kind it receives, at least one upstream component of
 * that kind is supplied, or it sits in a self-supplied loop of that kind that still circulates. Components that
 * receive nothing are sources (supplied unless blocked).
 *
 * Whether a damaged loop still circulates can't be known from the map (a bypass may keep water moving with the
 * chiller gone). `optimistic` says it circulates while any cycle of live members remains; otherwise every member
 * must be live. impact() runs both and reports the difference as unknown.
 */
function supplied(model, blocked, optimistic) {
  const { fx, needs, loops, loopOf } = model;
  const broken = new Set();
  for (;;) {
    const alive = new Set();
    const ready = (id) => [...(needs.get(id) ?? [])].every(([k, ups]) => {
      const loop = loopOf.get(`${id}|${k}`);
      return (loop !== undefined && !broken.has(loop)) || ups.some((u) => alive.has(u));
    });
    const queue = [];
    for (const id of fx.nodes.keys()) if (!blocked.has(id) && ready(id)) { alive.add(id); queue.push(id); }
    while (queue.length) {
      const id = queue.shift();
      for (const { id: next } of fx.down.get(id) ?? []) {
        if (alive.has(next) || blocked.has(next) || !ready(next)) continue;
        alive.add(next);
        queue.push(next);
      }
    }
    let changed = false;
    loops.forEach((loop, i) => {
      if (broken.has(i)) return;
      const live = [...loop.members].filter((m) => alive.has(m));
      const circulates = optimistic
        ? sccs(live, (id) => loop.next(id).filter((n) => alive.has(n) && loop.members.has(n))).some((c) => isCyclic(c, loop.next))
        : live.length === loop.members.size;
      if (!circulates) { broken.add(i); changed = true; }
    });
    if (!changed) return alive;
  }
}

/** Devices in the graph that are stopping flow right now. */
const currentlyBlocking = (fx) => new Set([...fx.nodes.values()].filter(blocksFlow).map((n) => n.id));

/** Everything upstream and downstream of a component, with the links on the way (for highlighting a path). */
export function trace(graph, id) {
  const fx = flowIndex(graph);
  if (!fx.nodes.has(id)) throw new Error(`${id} isn't in this graph`);
  const walk = (start, dir) => {
    const ids = new Set();
    const links = [];
    const queue = [start];
    while (queue.length) {
      const cur = queue.shift();
      for (const { id: next, link } of fx[dir].get(cur) ?? []) {
        links.push(link);
        if (ids.has(next) || next === start) continue;
        ids.add(next);
        queue.push(next);
      }
    }
    return { ids: [...ids], links };
  };
  const upstream = walk(id, 'up');
  const downstream = walk(id, 'down');
  return { upstream: upstream.ids, downstream: downstream.ids, links: [...upstream.links, ...downstream.links] };
}

/**
 * What loses supply if `failedIds` fail (or are isolated)? Respects redundancy: a component fed two ways keeps
 * its supply while one way remains. Returns { failed, lost: [{ id, depth }], unknown: [{ id, depth }], lostByType }
 * where depth is the number of hops from the nearest failed component (for the animated wave). `unknown` lists
 * components that may lose supply but the map can't say (a closed loop that may or may not still circulate):
 * callers must not present those as safe. Components already without supply (behind a valve that is closed today)
 * are not counted as lost.
 */
export function impact(graph, failedIds) {
  const fx = flowIndex(graph);
  const model = supplyModel(fx);
  const failed = new Set(failedIds.filter((id) => fx.nodes.has(id)));
  const blockedNow = currentlyBlocking(fx);
  const blockedAfter = new Set([...blockedNow, ...failed]);
  const beforeSure = supplied(model, blockedNow, false);
  const beforeMaybe = supplied(model, blockedNow, true);
  const afterMaybe = supplied(model, blockedAfter, true);
  const afterSure = supplied(model, blockedAfter, false);

  // Lost: certainly supplied before, certainly not after. Failed components count as lost themselves (depth 0).
  const lostSet = new Set([...beforeSure].filter((id) => !afterMaybe.has(id)));
  for (const id of failed) if (!blockedNow.has(id)) lostSet.add(id);
  // Unknown: might have been supplied before and might not be after.
  const unknownSet = new Set([...beforeMaybe].filter((id) => !afterSure.has(id) && !lostSet.has(id) && !failed.has(id)));

  // Depth: BFS downstream from the failed components, through affected components only.
  const depth = new Map([...failed].filter((id) => lostSet.has(id)).map((id) => [id, 0]));
  const queue = [...depth.keys()];
  while (queue.length) {
    const id = queue.shift();
    for (const { id: next } of fx.down.get(id) ?? []) {
      if ((!lostSet.has(next) && !unknownSet.has(next)) || depth.has(next)) continue;
      depth.set(next, depth.get(id) + 1);
      queue.push(next);
    }
  }
  const listed = (set) => [...set].map((id) => ({ id, depth: depth.get(id) ?? 1 })).sort((a, b) => a.depth - b.depth);
  const lost = listed(lostSet);
  const lostByType = {};
  for (const { id } of lost) {
    const t = fx.nodes.get(id).type;
    lostByType[t] = (lostByType[t] ?? 0) + 1;
  }
  return { failed: [...failed], lost, unknown: listed(unknownSet), lostByType };
}

/** Which medium an isolation device stops: valves and dampers stop flow, breakers/disconnects/transfer switches power. */
const deviceMedium = (node) => {
  const blocks = NODE_TYPES[node?.type]?.isolation?.blocks;
  if (blocks === 'closed') return 'flow';
  if (blocks === 'open') return 'power';
  return null;
};

/**
 * How to isolate a component for work: walk upstream from it; on each path the first isolation device is a point
 * to close/open. Power paths start only at the target's own feeds (its disconnect, breaker, panel) and are cut only
 * by a breaker, disconnect or transfer switch. Pipe/duct paths follow pipes only and are cut only by a valve or
 * damper: a boiler's breaker doesn't drain the pipe. A path that reaches a source, or loops back on itself, with no
 * device on the way is reported as `unisolated` (the planner must find another way, e.g. a shutdown upstream).
 * Downstream devices are listed too (back-flow from the other side), and the side effects: what else loses supply
 * when those points are operated (`possibleSideEffects`: may lose supply, the map can't tell).
 */
export function isolationPlan(graph, id) {
  const fx = flowIndex(graph);
  const target = fx.nodes.get(id);
  if (!target) throw new Error(`${id} isn't in this graph`);

  /**
   * Walk from the target to the first isolation device on every path. Downstream follows pipes and ducts only
   * (back-flow; electrical loads don't backfeed in this model), and stops at a merge point fed from elsewhere:
   * a valve beyond it would cut other users off, so that path is unisolated.
   */
  const firstDevices = (dir) => {
    const points = new Set();
    const unisolated = [];
    const seen = new Set([`power|${id}`, `flow|${id}`]);
    const queue = [];
    const start = (fx[dir].get(id) ?? []).filter((e) => e.link.type === 'flowsTo' || (dir === 'up' && e.link.type === 'feeds'));
    for (const e of start) queue.push({ id: e.id, medium: e.link.type === 'feeds' ? 'power' : 'flow', path: [e.id], via: [id] });
    while (queue.length) {
      const cur = queue.shift();
      const key = `${cur.medium}|${cur.id}`;
      if (seen.has(key)) {
        // Reached again: on its own path (or back at the target) it's a loop with no device, else another branch has it.
        if (cur.via.includes(cur.id)) unisolated.push(cur.path);
        continue;
      }
      seen.add(key);
      const node = fx.nodes.get(cur.id);
      if (deviceMedium(node) === cur.medium) { points.add(cur.id); continue; }
      if (dir === 'down' && (fx.up.get(cur.id) ?? []).length > 1) { unisolated.push(cur.path); continue; }
      const linkType = cur.medium === 'power' ? 'feeds' : 'flowsTo';
      const nexts = (fx[dir].get(cur.id) ?? []).filter((e) => e.link.type === linkType);
      if (!nexts.length && dir === 'up') unisolated.push(cur.path); // a source with nothing to close on the way
      for (const e of nexts) queue.push({ id: e.id, medium: cur.medium, path: [...cur.path, e.id], via: [...cur.via, cur.id] });
    }
    return { points: [...points], unisolated };
  };

  const upstream = firstDevices('up');
  const downstream = firstDevices('down');
  const downPoints = downstream.points.filter((p) => !upstream.points.includes(p));

  const points = [...upstream.points, ...downPoints];
  const effect = impact(graph, points);
  // Losing the target's own downstream is expected; side effects are what else goes down with the points.
  const own = impact(graph, [id]);
  const expected = new Set([id, ...points, ...own.lost.map((l) => l.id), ...own.unknown.map((l) => l.id)]);
  const sideEffects = effect.lost.filter((l) => !expected.has(l.id));
  const possibleSideEffects = effect.unknown.filter((l) => !expected.has(l.id));
  const names = (path) => path.map((p) => fx.nodes.get(p).name);

  return {
    target: id,
    operate: points.map((p) => {
      const valveLike = deviceMedium(fx.nodes.get(p)) === 'flow';
      return { id: p, action: valveLike ? 'close' : 'open (off)', side: upstream.points.includes(p) ? 'upstream' : 'downstream' };
    }),
    unisolatedPaths: upstream.unisolated.map(names),
    // Pipes leaving the target that join flow from elsewhere, or loop back, with no valve first (back-flow risk).
    unisolatedDownstream: downstream.unisolated.map(names),
    sideEffects,
    possibleSideEffects,
  };
}
