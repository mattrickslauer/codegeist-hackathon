/**
 * Walkdown backend: the resolver behind every Custom UI `invoke` call.
 * Function inventory and contracts live in docs/ARCHITECTURE.md (the canonical doc).
 */
import Resolver from '@forge/resolver';
import objectStore from '@forge/object-store';
import { addScanToSite, createSite, deleteSite, getSite, listSites, updateSite } from './sites';
import api, { route } from '@forge/api';
import { ensureAssetsModel, exbImportPlan, importExbStep, listSiteEquipment, probeAssets } from './assets';
import { approveDecision, createDecision, getDecision, listDecisions, proposeSupersession, withdrawDecision } from './decisions';
import { acknowledgeForIssue, checkWorkOrder, reaffirm, setWorkOrderEquipment } from './check';
import { queueRecheck, queueSpaceRelease } from './recheck';
import { graphStatus, listConnections, queueGraphSync, removeFromGraph, syncToGraph } from './teamworkGraph';
import { enforceInWorkflows, enforcementStatus } from './workflows';
import { ensureSampleSpace, seedSampleWorkOrders } from './sampleSetup';
import { loadSampleBuilding } from './samples';
import { deleteGraph, editSiteGraph, equipmentContextForSite, getSiteGraph, graphHistory, startSiteGraph, undoSiteGraph } from './graph';

/** Throws unless the signed-in user can see this work order (the check itself runs asApp). */
async function assertCanView(issueKey) {
  if (typeof issueKey !== 'string' || !/^[A-Z][A-Z0-9_]+-\d+$/.test(issueKey)) throw new Error('Invalid work order key');
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}?fields=summary`);
  if (!res.ok) throw new Error(res.status === 404 ? 'Work order not found' : `You can't view ${issueKey}`);
}

/** Largest scan we accept (bytes). Object Store allows 1 GB; real phone scans are ~15–25 MB. */
export const MAX_SCAN_BYTES = 200 * 1024 * 1024;

/** Every scan lives under this prefix; download requests for any other key are refused. */
const SCAN_PREFIX = 'scans/';

const resolver = new Resolver();

/** base64 → base64url (no '+', '/', '='), so a checksum can be used safely inside an object key. */
export const base64ToBase64Url = (b64) => b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** Content-addressed key under a prefix: the same bytes always map to the same key. */
const contentKey = (prefix, sha256Base64) => `${prefix}sha256-${base64ToBase64Url(sha256Base64)}`;
export const scanKeyFor = (sha256Base64) => contentKey(SCAN_PREFIX, sha256Base64);

/**
 * Upload signing for the `objectStore.upload` bridge (functionKey).
 * Bridge contract: payload `{ allObjectMetadata: [{ length, checksum, checksumType }] }`
 * → returns `{ [presignedPutUrl]: { key, length, checksum, checksumType } }`.
 * The browser then PUTs each file straight to its URL; file bytes never pass through this function.
 */
async function signUploads(prefix, payload) {
  const items = payload?.allObjectMetadata;
  if (!Array.isArray(items) || items.length === 0) throw new Error('allObjectMetadata is required');

  const mapping = {};
  for (const { length, checksum, checksumType } of items) {
    if (checksumType !== 'SHA256') throw new Error(`Unsupported checksum type: ${checksumType}`);
    if (!Number.isInteger(length) || length <= 0 || length > MAX_SCAN_BYTES) {
      throw new Error(`File size ${length} bytes is outside the allowed range (1 B – ${MAX_SCAN_BYTES} B)`);
    }
    const key = contentKey(prefix, checksum);
    const res = await objectStore.createUploadUrl({ key, length, checksum, checksumType, overwrite: true });
    if (!res?.url) throw new Error(`Object Store returned no upload URL for ${key}`);
    console.log(`upload url host=${new URL(res.url).host} key=${key} length=${length}`);
    mapping[res.url] = { key, length, checksum, checksumType };
  }
  return mapping;
}

/**
 * Download signing for the `objectStore.download` bridge (functionKey).
 * Bridge contract: payload `{ keys: string[] }` → returns `{ [presignedGetUrl]: key }`. Only keys under `prefix`.
 */
async function signDownloads(prefix, payload) {
  const keys = payload?.keys;
  if (!Array.isArray(keys) || keys.length === 0) throw new Error('keys is required');

  const mapping = {};
  for (const key of keys) {
    if (typeof key !== 'string' || !key.startsWith(prefix)) throw new Error(`Refusing to sign key outside ${prefix}`);
    const res = await objectStore.createDownloadUrl(key);
    if (!res?.url) throw new Error(`No object found for ${key}`);
    mapping[res.url] = key;
  }
  return mapping;
}

resolver.define('getScanUploadUrls', ({ payload }) => signUploads(SCAN_PREFIX, payload));
resolver.define('getScanDownloadUrls', ({ payload }) => signDownloads(SCAN_PREFIX, payload));

// Sites (KVS). The caller's account ID always comes from the Forge context, never the payload.
resolver.define('listSites', () => listSites());
resolver.define('getSite', ({ payload }) => getSite(payload?.id));
resolver.define('createSite', ({ payload, context }) => createSite(payload, context.accountId));
resolver.define('updateSite', async ({ payload }) => {
  const oldKey = (await getSite(payload?.id)).space?.key ?? null;
  const site = await updateSite(payload);
  const newKey = site.space?.key ?? null;
  if (oldKey !== newKey) {
    // Release what the site blocked in its old space; check the new space's open work orders against its decisions.
    await queueSpaceRelease(oldKey, `site ${site.id} moved off ${oldKey}`);
    const tags = (await listDecisions(site.id)).filter((d) => d.status === 'standing').flatMap((d) => d.equipment);
    if (newKey && tags.length) await queueRecheck(site.id, tags, `site linked to ${newKey}`);
  }
  return site;
});
resolver.define('deleteSite', async ({ payload }) => {
  const spaceKey = (await getSite(payload?.id)).space?.key ?? null;
  const decisionIds = (await listConnections()).length ? (await listDecisions(payload?.id)).map((d) => d.id) : [];
  const result = await deleteSite(payload?.id);
  await queueSpaceRelease(spaceKey, `site ${payload.id} deleted`); // its blocked work orders are released
  await removeFromGraph(decisionIds); // Teamwork Graph: the site's decisions go too (no-op when not connected)
  await deleteGraph(payload.id); // the site's building graph goes with it
  return result;
});
resolver.define('addScanToSite', ({ payload, context }) => addScanToSite(payload, context.accountId));

// Jira Assets: mirror the sample building's equipment register into the Walkdown schema. Each call is one small idempotent step.
resolver.define('assetsProbe', () => probeAssets());
resolver.define('assetsSetup', () => ensureAssetsModel());
resolver.define('assetsImportPlan', () => exbImportPlan());
resolver.define('assetsImportStep', ({ payload }) => importExbStep(payload ?? {}));

// Building context graph: one piece of equipment's power chain, served areas, connections and support.
resolver.define('getEquipmentContext', ({ payload }) => equipmentContextForSite(payload?.siteId, payload?.tag));

// Systems editor (§6.8): the whole site graph, edits with undo, history. The editor's account comes from the context.
resolver.define('getSiteGraph', ({ payload }) => getSiteGraph(payload?.siteId));
resolver.define('startSiteGraph', ({ payload, context }) => startSiteGraph(payload?.siteId, context.accountId));
resolver.define('editSiteGraph', ({ payload, context }) => editSiteGraph(payload ?? {}, context.accountId));
resolver.define('undoSiteGraph', ({ payload, context }) => undoSiteGraph(payload ?? {}, context.accountId));
resolver.define('graphHistory', ({ payload }) => graphHistory(payload?.siteId));

// Site equipment (live from Assets, seed fallback).
resolver.define('getSiteEquipment', async ({ payload }) => {
  const site = await getSite(payload?.siteId);
  if (site.equipmentSource?.kind !== 'assets') return { source: 'none', equipment: [] };
  return listSiteEquipment(site.equipmentSource.siteName);
});

// Decisions.
resolver.define('listDecisions', ({ payload }) => listDecisions(payload?.siteId));
resolver.define('createDecision', async ({ payload, context }) => {
  const decision = await createDecision(payload, context.accountId);
  await queueRecheck(decision.siteId, decision.equipment, 'decision recorded');
  await syncDecisionsSoon(decision.siteId, 'decision recorded');
  return decision;
});
resolver.define('withdrawDecision', async ({ payload, context }) => {
  const withdrawn = await withdrawDecision(payload, context.accountId);
  if (withdrawn.status === 'withdrawn') await queueRecheck(withdrawn.siteId, withdrawn.equipment, 'decision withdrawn');
  await syncDecisionsSoon(withdrawn.siteId, `decision ${withdrawn.status}`);
  return withdrawn;
});
resolver.define('proposeSupersession', async ({ payload, context }) => {
  if (payload?.issueKey) await assertCanView(payload.issueKey);
  const result = await proposeSupersession(payload, context.accountId);
  await queueGraphSync(result.proposal.siteId, 'supersession proposed');
  return result;
});
resolver.define('approveDecision', async ({ payload, context }) => {
  const result = await approveDecision(payload, context.accountId);
  // The approved replacement was agreed for the work order that raised it: release that work order.
  const origin = result.approved.originIssueKey;
  if (origin) {
    await acknowledgeForIssue(origin, result.approved.id, context.accountId, 'Approved supersession raised from this work order');
    result.recheck = await checkWorkOrder(origin);
  }
  // Everything else touching the old or new decision's equipment: blocked by the new one, or released from the old.
  const tags = [...result.approved.equipment, ...(result.superseded?.equipment ?? [])];
  await queueRecheck(result.approved.siteId, tags, 'supersession approved');
  await syncDecisionsSoon(result.approved.siteId, 'supersession approved');
  return result;
});
// Teamwork Graph connector (src/teamworkGraph.js): status for Settings, and a manual "Sync now".
resolver.define('graphStatus', () => graphStatus());
resolver.define('syncToGraph', () => syncToGraph());
// Enforcement: the workflow validator on the site's space (asUser; needs a Jira admin).
resolver.define('enforcementStatus', ({ payload }) => enforcementStatus(payload?.siteId));
resolver.define('enforceInWorkflows', ({ payload }) => enforceInWorkflows(payload?.siteId));
// One-click sample (asUser): its own space, then the building (below), then work orders.
resolver.define('ensureSampleSpace', ({ context }) => ensureSampleSpace(context.accountId));
resolver.define('seedSampleWorkOrders', ({ payload }) => seedSampleWorkOrders(payload?.siteId));
resolver.define('loadSampleBuilding', ({ payload, context }) => loadSampleBuilding(payload, context.accountId));

// Work orders (issue panel).
resolver.define('checkWorkOrder', async ({ payload }) => {
  await assertCanView(payload?.issueKey);
  return checkWorkOrder(payload.issueKey);
});
resolver.define('reaffirmConflict', ({ payload, context }) => reaffirm(payload ?? {}, context.accountId));
resolver.define('setWorkOrderEquipment', ({ payload }) => setWorkOrderEquipment(payload ?? {}));
resolver.define('getDecision', ({ payload }) => getDecision(payload?.siteId, payload?.decisionId));

export const handler = resolver.getDefinitions();

/**
 * dynamicProperties of the issue context module: the lozenge next to "Walkdown" on every work order.
 * Reads the check the trigger wrote (asApp); no lozenge for work orders no site guards.
 */
export async function contextStatus(payload) {
  const issueKey = payload?.extension?.issue?.key ?? payload?.issue?.key;
  const base = { label: 'Walkdown' };
  if (!issueKey) return base;
  try {
    const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/properties/walkdown.check`);
    if (!res.ok) return base;
    const check = (await res.json()).value;
    if (check?.status === 'conflict') {
      const n = check.conflicts?.length ?? 1;
      return { ...base, status: { type: 'lozenge', value: { label: n > 1 ? `Can't start · ${n} decisions` : "Can't start", type: 'removed' } } };
    }
    if (check?.status === 'clear') return { ...base, status: { type: 'lozenge', value: { label: 'Clear to start', type: 'success' } } };
  } catch (err) {
    console.error(`contextStatus ${issueKey}: ${err.message}`);
  }
  return base;
}

/**
 * After a decision changes: write it to Teamwork Graph now, and again once the re-checks (now and +30 s)
 * have settled which work orders it blocks. No-op when the graph isn't connected.
 */
async function syncDecisionsSoon(siteId, reason) {
  await queueGraphSync(siteId, reason);
  await queueGraphSync(siteId, `${reason}, after re-checks`, 60);
}

/** Teamwork Graph: connection changes and the hourly sync (src/teamworkGraph.js). */
export { onConnectionChange, onScheduledSync } from './teamworkGraph';

/** Queue consumer `walkdown-recheck`: re-check work orders after a decision changed (src/recheck.js). */
export { onRecheck } from './recheck';

/**
 * Product trigger: a work order was created or updated → run the check (asApp).
 * Self-generated events are filtered in the manifest (ignoreSelf), so our own property writes don't loop.
 */
export async function onWorkOrderEvent(event) {
  const issueKey = event?.issue?.key;
  if (!issueKey) return;
  try {
    const result = await checkWorkOrder(issueKey);
    console.log(`check ${issueKey}: ${result.status}${result.conflicts ? ` (${result.conflicts.length} conflicts)` : ''}`);
  } catch (err) {
    console.error(`check ${issueKey} failed: ${err.message}`);
  }
}
