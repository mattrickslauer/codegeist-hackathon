// Dry-run (default) or apply (--apply) Walkdown's workflow enforcement on a space, using the app's own planner.
//   node try-enforce.mjs WDT            validate only
//   node try-enforce.mjs WDT --apply    validate, then update
import { connect, jiraClient } from './lib/session.mjs';
import { planEnforcement } from '../forge/src/workflowPlan.js';

const key = process.argv[2] ?? 'WDT';
const apply = process.argv.includes('--apply');
const { page } = await connect();
const jira = jiraClient(page);
const project = await jira.get(`/rest/api/3/project/${key}`);
const scheme = (await jira.get(`/rest/api/3/workflowscheme/project?projectId=${project.id}`)).values[0].workflowScheme;
const names = [...new Set([scheme.defaultWorkflow, ...Object.values(scheme.issueTypeMappings ?? {})])];
const read = await jira.post('/rest/api/3/workflows', { workflowNames: names });
const caps = await jira.get(`/rest/api/3/workflows/capabilities?workflowId=${read.workflows.find((w) => w.id !== 'jira').id}`);
const validatorId = caps.forgeRules.find((r) => r.ruleKey === 'forge:expression-validator' && /open-conflict-validator$/.test(r.id)).id;
const { report, payload } = planEnforcement(read, validatorId);
console.log(JSON.stringify(report, null, 1));
if (!payload) { console.log('nothing to change'); process.exit(0); }
const v = await jira.call('POST', '/rest/api/3/workflows/update/validation', { payload, validationOptions: { levels: ['ERROR', 'WARNING'] } });
console.log('validation', v.status, JSON.stringify(v.body).slice(0, 1500));
if (apply && v.status === 200 && !(v.body.errors ?? []).some((e) => e.level === 'ERROR')) {
  const u = await jira.call('POST', '/rest/api/3/workflows/update', payload);
  console.log('update', u.status, JSON.stringify(u.body).slice(0, 600));
}
process.exit(0);
