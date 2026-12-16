/**
 * Teamwork Graph connector: every Walkdown decision becomes an `atlassian:work-item` in Teamwork Graph,
 * linked to the Jira work orders it blocks and the work order it came from, so Rovo Search, Rovo Chat and
 * Rovo agents can answer "why can't we shut down RTU-1?" without opening Walkdown.
 *
 * Nothing happens until an org admin connects the app (Atlassian Administration → Apps → Sites → <site> →
 * Connected apps → Walkdown → Connections → Connect). With no connection, no graph call is ever made.
 *
 * Sync runs on the `walkdown-recheck` queue (event body `{ twgSync: { siteId? } }`): after a decision is
 * recorded, approved or withdrawn, after a new conflict is announced, on connect, and hourly.
 * Design: docs/superpowers/specs/2026-12-16-teamwork-graph-connector-design.md. Contract: docs/ARCHITECTURE.md.
 */
import api, { route, getAppContext } from '@forge/api';
import { kvs, WhereConditions } from '@forge/kvs';
import { Queue } from '@forge/events';
import { graph } from '@forge/teamwork-graph';
import { listDecisions } from './decisions';
import { getSite, listSites } from './sites';
import { CHECK_PROPERTY } from './check';
import { OBJECT_TYPE, decisionToObject } from './twgMapping';

export { OBJECT_TYPE };

const CONNECTION_PREFIX = 'twg:connection:';
const STATUS_KEY = 'twg:status';
const BATCH = 100; // setObjects / deleteObjectsByExternalId accept at most 100 per call

const queue = new Queue({ key: 'walkdown-recheck' });

// ── Connections ────────────────────────────────────────────────────────────────────────────────

export async function listConnections() {
  const page = await kvs.query().where('key', WhereConditions.beginsWith(CONNECTION_PREFIX)).limit(20).getMany();
  return page.results.map((r) => r.value);
}

/**
 * `graph:connector` datasource.onConnectionChange: an org admin connected, updated or disconnected Walkdown.
 * On disconnect Atlassian deletes the connection's data itself; we only forget the connection.
 */
export async function onConnectionChange(event) {
  const req = event?.body ?? event ?? {};
  const { action, connectionId, name } = req;
  if (!connectionId) {
    console.error('twg: connection change without connectionId', JSON.stringify(Object.keys(req)));
    return { success: false };
  }
  if (action === 'DELETED') {
    await kvs.delete(`${CONNECTION_PREFIX}${connectionId}`);
    console.log(`twg: disconnected ${connectionId}`);
  } else {
    await kvs.set(`${CONNECTION_PREFIX}${connectionId}`, { connectionId, name: name ?? null, at: new Date().toISOString() });
    console.log(`twg: ${action ?? 'connected'} ${connectionId}; full sync queued`);
    await queue.push({ body: { twgSync: {}, reason: 'Teamwork Graph connected' } });
  }
  return { success: true };
}

// ── Sync ───────────────────────────────────────────────────────────────────────────────────────

async function appLinks() {
  const res = await api.asApp().requestJira(route`/rest/api/3/serverInfo`, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`serverInfo failed: ${res.status}`);
  const { baseUrl } = await res.json();
  const ctx = getAppContext();
  return { baseUrl, appId: ctx.appAri.appId, environmentId: ctx.environmentAri.environmentId };
}

/** decisionId → keys of the site's work orders it currently blocks (from the indexed check property). */
async function blockedWorkOrders(siteId) {
  const out = new Map();
  let nextPageToken;
  let pages = 0;
  do {
    const res = await api.asApp().requestJira(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        jql: `walkdownSite = "${siteId}" AND walkdownStatus = conflict`,
        fields: ['summary'],
        properties: [CHECK_PROPERTY],
        maxResults: 100,
        ...(nextPageToken ? { nextPageToken } : {}),
      }),
    });
    if (!res.ok) throw new Error(`Searching blocked work orders failed: ${res.status}`);
    const page = await res.json();
    for (const issue of page.issues ?? []) {
      for (const c of issue.properties?.[CHECK_PROPERTY]?.conflicts ?? []) {
        if (!out.has(c.decisionId)) out.set(c.decisionId, []);
        out.get(c.decisionId).push(issue.key);
      }
    }
    nextPageToken = page.nextPageToken;
  } while (nextPageToken && ++pages < 10);
  return out;
}

async function setStatus(update) {
  const prev = (await kvs.get(STATUS_KEY)) ?? {};
  await kvs.set(STATUS_KEY, { ...prev, ...update });
}

/** Write one site's decisions (or every site's) to every connection. Returns counts; never throws. */
export async function syncToGraph(siteId = null) {
  const connections = await listConnections();
  if (!connections.length) return { skipped: 'not connected' };
  try {
    const links = await appLinks();
    const sites = siteId ? [await getSite(siteId)] : await listSites();
    const now = Date.now();
    const objects = [];
    for (const site of sites) {
      const [decisions, blocked] = await Promise.all([listDecisions(site.id), blockedWorkOrders(site.id).catch(() => new Map())]);
      for (const d of decisions) objects.push(decisionToObject(d, site, { links, workOrders: blocked.get(d.id) ?? [], now }));
    }
    let accepted = 0;
    const rejected = [];
    for (const { connectionId } of connections) {
      for (let i = 0; i < objects.length; i += BATCH) {
        const r = await graph.setObjects({ objects: objects.slice(i, i + BATCH), connectionId });
        if (!r.success) throw new Error(r.error ?? 'setObjects failed');
        accepted += r.results?.accepted?.length ?? 0;
        for (const x of r.results?.rejected ?? []) rejected.push(x.errors?.map((e) => `${e.key}: ${e.message}`).join('; '));
      }
    }
    if (rejected.length) console.error(`twg: ${rejected.length} rejected: ${rejected.slice(0, 3).join(' | ')}`);
    console.log(`twg: synced ${accepted} decision(s) from ${sites.length} site(s) to ${connections.length} connection(s)`);
    await setStatus({ lastSyncAt: new Date().toISOString(), accepted, rejected: rejected.slice(0, 5), error: null });
    return { accepted, rejected: rejected.length };
  } catch (err) {
    console.error(`twg: sync failed: ${err.message}`);
    await setStatus({ lastErrorAt: new Date().toISOString(), error: err.message.slice(0, 300) });
    return { error: err.message };
  }
}

/** Remove a deleted site's decisions from the graph. Never throws. */
export async function removeFromGraph(decisionIds) {
  if (!decisionIds.length) return;
  try {
    for (const { connectionId } of await listConnections()) {
      for (let i = 0; i < decisionIds.length; i += BATCH) {
        await graph.deleteObjectsByExternalId({ objectType: OBJECT_TYPE, externalIds: decisionIds.slice(i, i + BATCH), connectionId });
      }
    }
  } catch (err) {
    console.error(`twg: delete failed: ${err.message}`);
  }
}

/** Queue a sync (no-op without a connection, so it costs nothing on sites that never connect). */
export async function queueGraphSync(siteId, reason, delayInSeconds) {
  try {
    if (!(await listConnections()).length) return;
    await queue.push({ body: { twgSync: { siteId }, reason }, ...(delayInSeconds ? { delayInSeconds } : {}) });
  } catch (err) {
    console.error(`twg: queueing sync failed: ${err.message}`);
  }
}

/** For Settings: connected or not, and the last sync. */
export async function graphStatus() {
  const [connections, status] = await Promise.all([listConnections(), kvs.get(STATUS_KEY)]);
  return { connected: connections.length > 0, connections: connections.length, ...(status ?? {}) };
}

/** scheduledTrigger: hourly full sync, so blocked/released work orders stay current in the graph. */
export async function onScheduledSync() {
  await syncToGraph();
}
