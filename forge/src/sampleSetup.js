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
import { getSite } from './sites';
import { checkWorkOrder } from './check';

export const SAMPLE_SPACE = { key: 'WKD', name: 'Walkdown sample – Example Office Building' };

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

/** The sample's own space: reuse it if it exists (by key and name), otherwise create it. */
export async function ensureSampleSpace(accountId) {
  const asUser = api.asUser();
  for (const key of [SAMPLE_SPACE.key, `${SAMPLE_SPACE.key}2`, `${SAMPLE_SPACE.key}3`]) {
    const res = await asUser.requestJira(route`/rest/api/3/project/${key}`);
    if (res.ok) {
      const p = await res.json();
      if (p.name === SAMPLE_SPACE.name) return { space: spaceLink(p), created: false };
      continue; // that key belongs to someone else's space
    }
    if (res.status !== 404) await body(res, 'look up the sample space');
    const errors = [];
    for (const [projectTypeKey, projectTemplateKey] of TEMPLATES) {
      const c = await asUser.requestJira(route`/rest/api/3/project`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key, name: SAMPLE_SPACE.name, projectTypeKey, projectTemplateKey, leadAccountId: accountId }),
      });
      if (c.ok) {
        const p = await body(await asUser.requestJira(route`/rest/api/3/project/${key}`), 'read the sample space');
        return { space: spaceLink(p), created: true };
      }
      errors.push(`${projectTypeKey} ${c.status}`);
      if (c.status === 401 || c.status === 403) break;
    }
    throw new Error(`Couldn't create the sample space (${errors.join(', ')}). You need to be a Jira admin; or create a space yourself and pick it in "Set up your own site".`);
  }
  throw new Error(`The keys ${SAMPLE_SPACE.key}, ${SAMPLE_SPACE.key}2 and ${SAMPLE_SPACE.key}3 are all taken by other spaces.`);
}

/** File the sample work orders in the site's space, once. Walkdown's trigger checks each as it's created. */
export async function seedSampleWorkOrders(siteId) {
  const site = await getSite(siteId);
  if (!site.space?.key) throw new Error('The sample site has no Jira space');
  const doneKey = `sample-orders:${siteId}`;
  const done = await kvs.get(doneKey);
  if (done) return done;
  const asUser = api.asUser();
  const meta = await body(await asUser.requestJira(route`/rest/api/3/project/${site.space.key}?expand=issueTypes`), 'read the sample space');
  const types = meta.issueTypes ?? [];
  const type = ['Report a maintenance issue', '[System] Service request', 'Task'].map((n) => types.find((t) => t.name === n)).find(Boolean)
    ?? types.find((t) => !t.subtask);
  if (!type) throw new Error(`Space ${site.space.key} has no work type to file work orders with`);
  const keys = [];
  for (const wo of SAMPLE_WORK_ORDERS) {
    const created = await body(await asUser.requestJira(route`/rest/api/3/issue`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: { project: { key: site.space.key }, issuetype: { id: type.id }, summary: wo.summary, description: adf(wo.text) } }),
    }), 'file the sample work orders');
    keys.push(created.key);
  }
  // The trigger ignores events the app itself causes (manifest `ignoreSelf`), and work orders filed here
  // asUser count as the app's own, so check them directly (found by e2e/judge-path.mjs).
  const statuses = [];
  for (const key of keys) statuses.push((await checkWorkOrder(key)).status);
  const result = { keys, statuses, at: new Date().toISOString() };
  await kvs.set(doneKey, result);
  return result;
}
