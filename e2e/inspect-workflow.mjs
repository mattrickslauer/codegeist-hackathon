// Print a space's workflows: transitions into in-progress statuses and their validators.  node inspect-workflow.mjs FAC
import { connect, jiraClient } from './lib/session.mjs';

const key = process.argv[2] ?? 'FAC';
const { page } = await connect();
const jira = jiraClient(page);
const project = await jira.get(`/rest/api/3/project/${key}`);
const scheme = await jira.get(`/rest/api/3/workflowscheme/project?projectId=${project.id}`);
const s = scheme.values[0].workflowScheme;
const names = [...new Set([s.defaultWorkflow, ...Object.values(s.issueTypeMappings ?? {})])];
console.log('scheme', s.id, s.name, 'workflows', names);
const wf = await jira.post('/rest/api/3/workflows?expand=workflows.usages,statuses.usages', { workflowNames: names });
for (const w of wf.workflows) {
  console.log(`\n${w.name} id=${w.id} version=${JSON.stringify(w.version)} scope=${JSON.stringify(w.scope)}`);
  const cat = Object.fromEntries(wf.statuses.map((st) => [st.statusReference, `${st.name}/${st.statusCategory}`]));
  for (const t of w.transitions) {
    console.log(`  ${t.id} "${t.name}" type=${t.type} → ${cat[t.toStatusReference] ?? t.toStatusReference}  validators=${JSON.stringify(t.validators)}`);
  }
}
const caps = await jira.call('GET', `/rest/api/3/workflows/capabilities?workflowId=${wf.workflows[0].id}`);
const rules = [...(caps.body?.forgeRules ?? []), ...(caps.body?.connectRules ?? [])].filter((r) => /walkdown|precedent|0fa45447/i.test(JSON.stringify(r)));
console.log('\ncapabilities', caps.status, Object.keys(caps.body ?? {}), JSON.stringify(rules, null, 1).slice(0, 1500));
process.exit(0);
