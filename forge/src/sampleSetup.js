/**
 * One-click sample for a fresh site (a judge's, or anyone trying Walkdown): a dedicated Jira space for the
 * sample building, and a few realistic work orders filed in it so the check, the panel and enforcement have
 * something to show at once. Runs asUser (the admin clicking), in steps the UI calls one by one (see
 * SitesPage.jsx), so no call nears the resolver time limit.
 *
 * The sample never touches the site's other spaces: it creates (or reuses) its own.
 */
import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { getSite, markSampleSeeded } from './sites';
import { checkWorkOrder } from './check';
import { SAMPLE_SPACE, classifyCreateFailure, isSampleSpaceName, sampleSpaceCandidates } from './sampleRules';

export { SAMPLE_SPACE };

// JSM's facilities template first (work orders look like a facilities team's), then plain Jira.
const TEMPLATES = [
  ['service_desk', 'com.atlassian.servicedesk:simplified-facilities-service-desk'],
  ['business', 'com.atlassian.jira-core-project-templates:jira-core-simplified-task-tracking'],
  ['software', 'com.pyxis.greenhopper.jira:gh-simplified-kanban-classic'],
];

/** Work orders for the sample building. Three conflict with its standing decisions (src/samples.js), one is clear. */
export const SAMPLE_WORK_ORDERS = [
  { summary: 'Shut down RTU-1 Tuesday 10:00 for coil cleaning', text: 'Quarterly coil cleaning on RTU-1. Unit off for about three hours from 10:00.' },
  { summary: 'Take HWB-1 and HWB-2 offline Saturday to replace the flue liners', text: 'Contractor quote attached. Both boilers off from 07:00 to 15:00.' },
  { summary: 'Check refrigerant charge on CU-2', text: 'Unit short-cycling since Monday. Gauges on, about an hour.' },
  { summary: 'Replace the filters on RTU-2', text: 'Quarterly filter change. The unit keeps running.' },
];

const adf = (text) => ({ type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });

async function body(res, what) {
  if (res.status === 401 || res.status === 403) throw new Error(`Only a Jira admin can ${what}.`);
  if (!res.ok) throw new Error(`Jira ${res.status} while trying to ${what}: ${(await res.text()).slice(0, 200)}`);
  return res.status === 204 ? null : res.json();
}

const spaceLink = (p) => ({ id: String(p.id), key: p.key, name: p.name, projectTypeKey: p.projectTypeKey });

/**
 * The sample's own space: reuse it if it exists (by key and name), otherwise create it. A key or name that is
 * taken (also by a space the user can't see, e.g. one in the trash: the lookup 404s but the create fails) moves
 * on to the next candidate: WKD, WKD2 ("… 2"), WKD3 ("… 3"). Only a permission failure stops it.
 */
export async function ensureSampleSpace(accountId) {
  const asUser = api.asUser();
  const tried = [];
  for (const { key, name } of sampleSpaceCandidates()) {
    const res = await asUser.requestJira(route`/rest/api/3/project/${key}`);
    if (res.ok) {
      const p = await res.json();
      if (isSampleSpaceName(p.name)) return { space: spaceLink(p), created: false };
      tried.push(`${key} is another space`);
      continue; // that key belongs to someone else's space
    }
    if (res.status !== 404) await body(res, 'look up the sample space');
    const errors = [];
    let taken = false;
    for (const [projectTypeKey, projectTemplateKey] of TEMPLATES) {
      const c = await asUser.requestJira(route`/rest/api/3/project`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key, name, projectTypeKey, projectTemplateKey, leadAccountId: accountId }),
      });
      if (c.ok) {
        const p = await body(await asUser.requestJira(route`/rest/api/3/project/${key}`), 'read the sample space');
        return { space: spaceLink(p), created: true };
      }
      const text = (await c.text().catch(() => '')).slice(0, 300);
      const kind = classifyCreateFailure(c.status, text);
      if (kind === 'permission') {
        throw new Error(`Couldn't create the sample space (Jira ${c.status}). You need to be a Jira admin; or create a space yourself and pick it in "Set up your own site".`);
      }
      errors.push(`${projectTypeKey} ${c.status}${text ? `: ${text.slice(0, 120)}` : ''}`);
      if (kind === 'taken') { taken = true; break; } // every template would fail the same way: next key
    }
    // Not recognisably "taken" either: Jira's wording varies, so still try the next key before giving up.
    tried.push(taken ? `${key} is taken (perhaps by a space in the trash)` : `${key}: ${errors.join('; ')}`);
  }
  throw new Error(`Couldn't create the sample space: ${tried.join('; ')}. If a sample space is in the trash, restore it or empty the trash in Jira; or create a space yourself and pick it in "Set up your own site".`);
}

/**
 * File the sample work orders in the site's space, once. Each created work order is recorded as it's filed,
 * so a retry after a failure files only the missing ones (never a second copy). The site is then marked
 * `sampleSeededAt`, which the Sites page reads to offer "Finish setting up the sample" for a half-made one.
 */
export async function seedSampleWorkOrders(siteId) {
  const site = await getSite(siteId);
  if (!site.space?.key) throw new Error('The sample site has no Jira space');
  const doneKey = `sample-orders:${siteId}`;
  const done = await kvs.get(doneKey);
  if (done) return done;
  const progressKey = `sample-orders-progress:${siteId}`;
  const filed = (await kvs.get(progressKey))?.keys ?? {}; // summary → issue key
  const asUser = api.asUser();
  const missing = SAMPLE_WORK_ORDERS.filter((wo) => !filed[wo.summary]);
  if (missing.length) {
    const meta = await body(await asUser.requestJira(route`/rest/api/3/project/${site.space.key}?expand=issueTypes`), 'read the sample space');
    const types = meta.issueTypes ?? [];
    const type = ['Report a maintenance issue', '[System] Service request', 'Task'].map((n) => types.find((t) => t.name === n)).find(Boolean)
      ?? types.find((t) => !t.subtask);
    if (!type) throw new Error(`Space ${site.space.key} has no work type to file work orders with`);
    for (const wo of missing) {
      const created = await body(await asUser.requestJira(route`/rest/api/3/issue`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields: { project: { key: site.space.key }, issuetype: { id: type.id }, summary: wo.summary, description: adf(wo.text) } }),
      }), 'file the sample work orders');
      filed[wo.summary] = created.key;
      await kvs.set(progressKey, { keys: filed });
    }
  }
  const keys = SAMPLE_WORK_ORDERS.map((wo) => filed[wo.summary]);
  // The trigger ignores events the app itself causes (manifest `ignoreSelf`), and work orders filed here
  // asUser count as the app's own, so check them directly (found by e2e/judge-path.mjs).
  const statuses = [];
  for (const key of keys) statuses.push((await checkWorkOrder(key)).status);
  const result = { keys, statuses, at: new Date().toISOString() };
  await kvs.set(doneKey, result);
  await kvs.delete(progressKey);
  await markSampleSeeded(siteId, result.at);
  return result;
}
