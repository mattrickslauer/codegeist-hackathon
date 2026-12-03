/**
 * Enforcement: attach Walkdown's workflow validator to the site's Jira space, so a work order with an open
 * conflict can't move into a work status ("In Progress"). Which transitions: src/workflowPlan.js.
 *
 * Runs asUser: changing workflows needs a Jira admin (the person clicking), never the app on its own.
 * The validator's id differs per environment, so it's read from the workflow capabilities at run time.
 * Verified against Jira's dry-run endpoint on the dev site (2026-12-03, space WDT: 6 transitions, 0 errors).
 */
import api, { route } from '@forge/api';
import { getSite } from './sites';
import { planEnforcement, VALIDATOR_RULE_KEY } from './workflowPlan';

async function json(res, what) {
  if (res.status === 403 || res.status === 401) throw new Error(`Only a Jira admin can ${what}.`);
  if (!res.ok) throw new Error(`Jira ${res.status} while trying to ${what}: ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

async function readSpaceWorkflows(spaceKey) {
  const asUser = api.asUser();
  const project = await json(await asUser.requestJira(route`/rest/api/3/project/${spaceKey}`), 'read the space');
  const schemes = await json(await asUser.requestJira(route`/rest/api/3/workflowscheme/project?projectId=${project.id}`), 'read the space’s workflows');
  const scheme = schemes.values?.[0]?.workflowScheme;
  if (!scheme) throw new Error(`Space ${spaceKey} uses a team-managed workflow; open its workflow in Jira and add the "Walkdown: no unresolved decision conflict" validator to its In Progress transition.`);
  const names = [...new Set([scheme.defaultWorkflow, ...Object.values(scheme.issueTypeMappings ?? {})])].filter(Boolean);
  const read = await json(await asUser.requestJira(route`/rest/api/3/workflows`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ workflowNames: names }),
  }), 'read the space’s workflows');
  return { project, scheme, read };
}

async function validatorId(read) {
  const editable = (read.workflows ?? []).find((w) => w.id !== 'jira');
  if (!editable) return null;
  const caps = await json(await api.asUser().requestJira(route`/rest/api/3/workflows/capabilities?workflowId=${editable.id}`), 'read workflow capabilities');
  return (caps.forgeRules ?? []).find((r) => r.ruleKey === VALIDATOR_RULE_KEY && /open-conflict-validator$/.test(r.id))?.id ?? null;
}

/** What enforcement would change (or has changed) on the site's space. Read-only. */
export async function enforcementStatus(siteId) {
  const site = await getSite(siteId);
  if (!site.space?.key) return { state: 'no-space', report: [] };
  const { read } = await readSpaceWorkflows(site.space.key);
  const id = await validatorId(read);
  if (!id) return { state: 'unavailable', report: [], message: 'Walkdown’s validator isn’t offered for this space’s workflows.' };
  const { report, payload } = planEnforcement(read, id);
  const guardable = report.some((r) => r.guarded.length || r.already.length);
  return { state: !guardable ? 'nothing-to-guard' : payload ? 'off' : 'on', report };
}

/** Attach the validator to every work transition in the site's space. Idempotent. */
export async function enforceInWorkflows(siteId) {
  const site = await getSite(siteId);
  if (!site.space?.key) throw new Error('Link a Jira space to this site first.');
  const { read } = await readSpaceWorkflows(site.space.key);
  const id = await validatorId(read);
  if (!id) throw new Error('Walkdown’s validator isn’t offered for this space’s workflows.');
  const { report, payload } = planEnforcement(read, id);
  if (!payload) return { state: 'on', report, changed: 0 };
  const asUser = api.asUser();
  const check = await json(await asUser.requestJira(route`/rest/api/3/workflows/update/validation`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ payload, validationOptions: { levels: ['ERROR'] } }),
  }), 'check the workflow change');
  const errors = (check.errors ?? []).filter((e) => e.level === 'ERROR');
  if (errors.length) throw new Error(`Jira rejected the workflow change: ${errors.map((e) => e.message).join('; ').slice(0, 300)}`);
  await json(await asUser.requestJira(route`/rest/api/3/workflows/update`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
  }), 'update the workflows');
  const changed = report.reduce((n, r) => n + r.guarded.length, 0);
  console.log(`enforcement on ${site.space.key}: ${changed} transition(s) guarded`);
  return { state: 'on', report, changed };
}
