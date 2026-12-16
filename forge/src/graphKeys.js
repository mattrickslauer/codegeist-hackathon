/** Pure helpers for graph storage and site selection (no Forge imports; tested in test/graphStore.test.mjs). */

/** KVS key holding a site's whole building graph. */
export const graphKey = (siteId) => `graph:${siteId}`;

/** KVS key holding a site's recent graph edits (newest first, with inverses for undo). */
export const graphLogKey = (siteId) => `graphlog:${siteId}`;

/**
 * Is this site the bundled sample building? Newer sites record the bundled model; sites created before models
 * existed are recognised by their Assets equipment source (same rule as SitePage.modelSourceFor).
 */
export const isSampleBuilding = (site) =>
  site?.model?.path === 'models/exb.glb' || site?.equipmentSource?.siteName === 'Example Office Building';

export const siteLabel = (s) => `${s.name}${s.space?.key ? ` (${s.space.key})` : ''}`;

/**
 * The sites an agent question could be about, narrowed by the "site" input (name or Jira space key), then by the
 * Jira space the agent was opened from. `sites`: every Walkdown site, mapped or not. Throws when a named site
 * doesn't exist, listing the sites that do.
 */
export function siteCandidates(sites, projectKey, siteName) {
  const wanted = String(siteName ?? '').trim().toLowerCase();
  if (wanted) {
    const exactKey = sites.filter((s) => s.space?.key?.toLowerCase() === wanted);
    const byName = sites.filter((s) => s.name.toLowerCase().includes(wanted));
    const matches = exactKey.length ? exactKey : byName;
    if (matches.length === 1) return matches;
    if (!matches.length) throw new Error(`No Walkdown site matches "${siteName}". Sites: ${sites.map(siteLabel).join(', ') || 'none'}.`);
    sites = matches; // still several: narrow by the space context
  }
  if (projectKey) {
    const linked = sites.find((s) => s.space?.key === projectKey);
    if (linked) return [linked];
  }
  return sites;
}

/** "Which site?" for several candidates, naming each with its space. */
export const whichSiteError = (sites) =>
  new Error(`Which site? Walkdown has several: ${sites.map(siteLabel).join(', ')}. Name the site or its Jira space (the "site" input), or ask from a work order in that space.`);

/**
 * Which site an agent question is about. `sites`: every Walkdown site. Returns the site, null when there are no
 * sites at all (the caller falls back to the bundled sample), or throws when nothing says which of several.
 */
export function siteForAction(sites, projectKey, siteName) {
  const candidates = siteCandidates(sites, projectKey, siteName);
  if (candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0];
  throw whichSiteError(candidates);
}

/** The answer when the chosen site has no building graph yet. */
export const noGraphMessage = (site) =>
  `Site ${siteLabel(site)} has no systems mapped yet, so Walkdown has no equipment facts for it. Map them in Walkdown → Building → Edit systems, then ask again.`;

/** A node in the compact, model-friendly form actions return: every fact keeps its provenance and source. */
export const factsOf = (node) => (node ? { id: node.id, type: node.type, name: node.name, facts: node.attrs } : null);

/** A connection's provenance, in the form the action returns next to each connected item. */
const via = (l) => (l ? { provenance: l.provenance ?? null, source: l.source ?? null } : null);

/** How many connections of each provenance an answer rests on. */
function countProvenance(list) {
  const out = { asBuilt: 0, illustrative: 0, asInstalled: 0, asEntered: 0, unknown: 0 };
  const key = { 'as-built': 'asBuilt', illustrative: 'illustrative', 'as-installed': 'asInstalled', 'as-entered': 'asEntered' };
  for (const p of list) out[key[p] ?? 'unknown'] += 1;
  return out;
}

export const PROVENANCE_NOTE = 'Each fact has a provenance: as-built (from the record drawings; source = sheet), illustrative (sample data written for the demo, NOT the real building), as-installed (from a completed job), or as-entered (typed in by the site team in Walkdown; enteredBy/enteredAt say who and when). Node values are in "facts". A connection between two items (X is fed from Y, serves, connects to, is supported by, shares a loop with) has its own provenance in "via" or "provenance", and is illustrative when that says so, even if both items are as-built. Derived values (panel load, what else is on the panel) carry the weakest provenance of their inputs. A provenance of null means unknown: say so.';

/**
 * The agent's view of graphWalk.context(): compact facts where every value, connection and derived figure says
 * where it came from. Contract: docs/ARCHITECTURE.md §5.3.
 */
export function contextForAgent(c) {
  const p = c.panel;
  return {
    note: PROVENANCE_NOTE,
    equipment: factsOf(c.equipment),
    // Source first. Each hop's `via` is the `feeds` link from the previous item into this one (null for the source).
    powerChainFromSource: c.powerChain.map((n, i) => ({ ...factsOf(n), via: i ? via(c.links.powerChain[i - 1]) : null })),
    panel: p && {
      id: p.id,
      name: p.name,
      busA: { value: p.busA, provenance: p.provenance, source: p.busASource },
      connectedBreakerA: { value: p.connectedBreakerA, provenance: p.connectedBreakerAProvenance, note: 'Sum of the ratings of the breakers this panel feeds.' },
      loadPercent: { value: p.loadPercent, provenance: p.loadProvenance },
      alsoOnPanel: p.siblingDetail.map((e) => ({ name: e.name, provenance: e.provenance })),
      alsoOnPanelProvenance: p.siblingsProvenance,
    },
    serves: c.serves.map((n, i) => ({ name: n.name, via: via(c.links.serves[i]) })),
    connectedTo: c.connects.map((n, i) => ({ ...factsOf(n), via: via(c.links.connects[i]) })),
    sharesLoopWith: c.loopMembers.map((n, i) => ({ name: n.name, provenance: c.links.loopMembers[i].provenance })),
    supportedBy: c.support.map((n, i) => ({ ...factsOf(n), via: via(c.links.support[i]) })),
    provenanceSummary: c.provenanceSummary,
    connectionProvenanceSummary: countProvenance(Object.values(c.links).flat().map((l) => l.provenance)),
  };
}
