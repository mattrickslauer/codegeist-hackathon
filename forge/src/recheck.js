/**
 * Re-check open work orders when the decisions about their equipment change.
 *
 * A new standing decision must block open work orders that now conflict with it, and a withdrawn or
 * superseded one must release the work orders it blocked, without anyone editing them. Finding them is
 * one JQL search (asApp) over the site's space; the checks themselves run on the `walkdown-recheck`
 * queue (async events), because a busy space can have hundreds of open work orders.
 */
import api, { route } from '@forge/api';
import { Queue } from '@forge/events';
import { getSite } from './sites';
import { normaliseTag } from './decisions';
import { CHECK_PROPERTY, EQUIPMENT_PROPERTY, checkWorkOrder } from './check';
import { touchesAny } from './match';
import { syncToGraph } from './teamworkGraph';

const queue = new Queue({ key: 'walkdown-recheck' });
const KEYS_PER_EVENT = 20;
const EVENTS_PER_PUSH = 50;
const MAX_SCANNED = 1000;

/** Keys of the open work orders in the site's space that touch `tags`. */
export async function affectedWorkOrders(site, tags) {
  const want = [...new Set(tags.map(normaliseTag))];
  if (!site.space?.key || !want.length) return [];
  const keys = [];
  let nextPageToken;
  let scanned = 0;
  do {
    const res = await api.asApp().requestJira(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        jql: `project = "${site.space.key}" AND statusCategory != Done ORDER BY updated DESC`,
        fields: ['summary', 'description'],
        properties: [CHECK_PROPERTY, EQUIPMENT_PROPERTY],
        maxResults: 100,
        ...(nextPageToken ? { nextPageToken } : {}),
      }),
    });
    if (!res.ok) throw new Error(`Searching ${site.space.key} failed: ${res.status} ${(await res.text()).slice(0, 200)}`);
    const page = await res.json();
    for (const issue of page.issues ?? []) if (touchesAny(issue, want)) keys.push(issue.key);
    scanned += page.issues?.length ?? 0;
    nextPageToken = page.nextPageToken;
  } while (nextPageToken && scanned < MAX_SCANNED);
  return keys;
}

/** Jira's search index lags new work orders by a few seconds, so a second search runs this much later. */
const SWEEP_DELAY_SECONDS = 30;

async function pushKeys(keys, reason) {
  const events = [];
  for (let i = 0; i < keys.length; i += KEYS_PER_EVENT) events.push({ body: { keys: keys.slice(i, i + KEYS_PER_EVENT), reason } });
  for (let i = 0; i < events.length; i += EVENTS_PER_PUSH) await queue.push(events.slice(i, i + EVENTS_PER_PUSH));
}

/**
 * Queue re-checks for a site's open work orders touching `tags`, now and again in 30 s: a work order filed
 * seconds before the decision changed isn't in Jira's search yet (seen in e2e: found 0, 2 s after creation).
 * Re-checking twice is harmless: the check is idempotent and notifications are claimed once.
 * Never throws: the decision change already happened.
 */
export async function queueRecheck(siteId, tags, reason) {
  try {
    const site = await getSite(siteId);
    const keys = await affectedWorkOrders(site, tags);
    await pushKeys(keys, reason);
    await queue.push({ body: { sweep: { siteId, tags }, reason: `${reason}, second pass` }, delayInSeconds: SWEEP_DELAY_SECONDS });
    console.log(`recheck (${reason}): ${keys.length} open work order(s) in ${site.space?.key ?? 'no space'} queued, second pass in ${SWEEP_DELAY_SECONDS} s`);
    return { queued: keys.length };
  } catch (err) {
    console.error(`recheck (${reason}) failed: ${err.message}`);
    return { queued: 0, error: err.message };
  }
}

/** Queue consumer: check each work order in the batch, or (second pass) search again and queue what it finds. */
export async function onRecheck(event) {
  const twg = event?.body?.twgSync;
  if (twg) {
    const r = await syncToGraph(twg.siteId ?? null);
    console.log(`twg sync (${event.body.reason}): ${JSON.stringify(r)}`);
    return;
  }
  const sweep = event?.body?.sweep;
  if (sweep) {
    try {
      const keys = await affectedWorkOrders(await getSite(sweep.siteId), sweep.tags ?? []);
      await pushKeys(keys, event.body.reason);
      console.log(`recheck (${event.body.reason}): ${keys.length} open work order(s) queued`);
    } catch (err) {
      console.error(`recheck sweep failed: ${err.message}`);
    }
    return;
  }
  const keys = event?.body?.keys ?? [];
  for (const key of keys) {
    try {
      const r = await checkWorkOrder(key);
      console.log(`recheck ${key}: ${r.status}`);
    } catch (err) {
      console.error(`recheck ${key} failed: ${err.message}`);
    }
  }
}

/** Keys of the work orders in a space that Walkdown has marked blocked (`walkdownStatus = conflict`). */
export async function blockedWorkOrders(spaceKey) {
  if (!/^[A-Z][A-Z0-9_]+$/.test(spaceKey ?? '')) return [];
  const keys = [];
  let nextPageToken;
  do {
    const res = await api.asApp().requestJira(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        jql: `project = "${spaceKey}" AND walkdownStatus = conflict`,
        fields: ['summary'],
        maxResults: 100,
        ...(nextPageToken ? { nextPageToken } : {}),
      }),
    });
    if (!res.ok) throw new Error(`Searching ${spaceKey} failed: ${res.status} ${(await res.text()).slice(0, 200)}`);
    const page = await res.json();
    keys.push(...(page.issues ?? []).map((i) => i.key));
    nextPageToken = page.nextPageToken;
  } while (nextPageToken && keys.length < MAX_SCANNED);
  return keys;
}

/**
 * A space lost its site (the site was deleted, or relinked to another space): queue a re-check of the work
 * orders Walkdown blocked there, so each one's `walkdown.check` is cleared (or recomputed against any other
 * site still linked to that space) and the workflow validator releases it. Never throws.
 */
export async function queueSpaceRelease(spaceKey, reason) {
  if (!spaceKey) return { queued: 0 };
  try {
    const keys = await blockedWorkOrders(spaceKey);
    await pushKeys(keys, reason);
    console.log(`recheck (${reason}): ${keys.length} blocked work order(s) in ${spaceKey} queued`);
    return { queued: keys.length };
  } catch (err) {
    console.error(`recheck (${reason}) failed: ${err.message}`);
    return { queued: 0, error: err.message };
  }
}
