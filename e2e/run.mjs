/**
 * Walkdown scenario suite: real Jira, real app, fake data.
 *
 *   node run.mjs            run everything, write reports/latest.md
 *   node run.mjs --keep     keep the work orders afterwards (they're always kept; old ones are deleted at the next run)
 *
 * Needs: a browser with remote debugging on $WALKDOWN_CDP, logged in to $WALKDOWN_SITE as a site admin,
 * and the development build of Walkdown installed there (it exposes the test hook). See README.md.
 */
import fs from 'node:fs';
import path from 'node:path';
import { connect, jiraClient, openApp, sleep } from './lib/session.mjs';
import { TEST_SPACE, SITE, DECISIONS, WORK_ORDERS, adf } from './fixtures/riverside.mjs';

const results = [];
const log = (...a) => console.log(...a);
const sameSet = (a, b) => a.length === b.length && [...a].sort().join('|') === [...b].sort().join('|');

function record(group, name, level, pass, detail, evidence = '') {
  results.push({ group, name, level, pass, detail, evidence });
  log(`${pass === null ? 'SKIP' : pass ? 'PASS' : 'FAIL'} [${level}] ${group} · ${name}${detail ? ` — ${detail}` : ''}`);
}

const { ctx, page } = await connect();
const jira = jiraClient(page);
const me = await jira.get('/rest/api/3/myself');
const app = await openApp(ctx);
const call = async (name, payload) => {
  const r = await app.invoke(name, payload);
  if (!r.ok) throw new Error(`${name}: ${r.error}`);
  return r.value;
};

// ---------- Jira helpers ----------
async function readCheck(key) {
  const r = await jira.call('GET', `/rest/api/3/issue/${key}/properties/walkdown.check`);
  return r.status === 200 ? r.body.value : null;
}
/** Wait for a walkdown.check written after `since` (ISO) that satisfies `until` (default: any). */
async function waitCheck(key, { since = '', until = () => true, timeout = 45000 } = {}) {
  const start = Date.now();
  let last = null;
  while (Date.now() - start < timeout) {
    last = await readCheck(key);
    if (last && last.checkedAt > since && until(last)) return { value: last, ms: Date.now() - start };
    await sleep(1500);
  }
  return { value: last, ms: null };
}
async function walkdownComments(key) {
  const c = await jira.get(`/rest/api/3/issue/${key}/comment?maxResults=100`);
  const text = (n) => (n.type === 'text' ? n.text : n.type === 'mention' ? `@${n.attrs.id}` : (n.content ?? []).map(text).join(''));
  return c.comments.map((x) => ({ text: text(x.body), author: x.author?.accountId })).filter((x) => x.text.includes('Walkdown:'));
}

// ---------- Setup ----------
log(`\n== Setup (as ${me.displayName}) ==`);
let space = await jira.call('GET', `/rest/api/3/project/${TEST_SPACE.key}?expand=issueTypes`);
if (space.status === 404) {
  log(`creating test space ${TEST_SPACE.key}`);
  const templates = [
    ['service_desk', 'com.atlassian.servicedesk:simplified-facilities-service-desk'],
    ['service_desk', 'com.atlassian.servicedesk:simplified-general-service-desk-it'],
    ['business', 'com.atlassian.jira-core-project-templates:jira-core-simplified-task-tracking'],
  ];
  for (const [projectTypeKey, projectTemplateKey] of templates) {
    const r = await jira.call('POST', '/rest/api/3/project', { key: TEST_SPACE.key, name: TEST_SPACE.name, projectTypeKey, projectTemplateKey, leadAccountId: me.accountId });
    log(`  ${projectTemplateKey}: ${r.status}`);
    if (r.status < 300) break;
  }
  space = await jira.call('GET', `/rest/api/3/project/${TEST_SPACE.key}?expand=issueTypes`);
}
if (space.status !== 200) throw new Error(`No test space ${TEST_SPACE.key}: ${JSON.stringify(space.body).slice(0, 200)}`);
// The suite deletes work orders in its space at the start of a run: never in a space it didn't create.
if (space.body.name !== TEST_SPACE.name) throw new Error(`Space ${TEST_SPACE.key} is "${space.body.name}", not the suite's "${TEST_SPACE.name}". Set WALKDOWN_TEST_SPACE to a free key.`);
const preferred = ['Report a maintenance issue', '[System] Service request', 'Task'];
const issueType = preferred.map((n) => space.body.issueTypes.find((t) => t.name === n)).find(Boolean) ?? space.body.issueTypes.find((t) => !t.subtask);
log(`space ${space.body.key} (${space.body.projectTypeKey}), work order type "${issueType.name}"`);

// Fresh slate: delete last run's work orders in the test space and the suite's old sites.
const old = await jira.post('/rest/api/3/search/jql', { jql: `project = ${TEST_SPACE.key}`, fields: ['summary'], maxResults: 200 });
for (const i of old.issues ?? []) await jira.call('DELETE', `/rest/api/3/issue/${i.key}?deleteSubtasks=true`);
log(`deleted ${old.issues?.length ?? 0} old work orders`);
for (const s of await call('listSites')) if (s.name.startsWith('E2E ')) await call('deleteSite', { id: s.id });

const site = await call('createSite', { ...SITE, space: { id: space.body.id, key: space.body.key, name: space.body.name, projectTypeKey: space.body.projectTypeKey } });
const decisionIds = {};
for (const d of DECISIONS) {
  const { id, ...input } = d;
  decisionIds[id] = (await call('createDecision', { ...input, siteId: site.id })).id;
}
const handleOf = Object.fromEntries(Object.entries(decisionIds).map(([h, id]) => [id, h]));
log(`site ${site.id} with ${DECISIONS.length} decisions`);

async function createWorkOrder(summary, description, projectKey = TEST_SPACE.key, typeId = issueType.id) {
  const created = await jira.post('/rest/api/3/issue', { fields: { project: { key: projectKey }, issuetype: { id: typeId }, summary, description } });
  return created.key;
}

// ---------- A. Detection: every work order is checked on create ----------
log('\n== A. Work orders checked on create ==');
const keys = {};
const t0 = new Date(Date.now() - 5000).toISOString();
for (const wo of WORK_ORDERS) keys[wo.id] = await createWorkOrder(wo.summary, wo.description);
const latencies = [];
for (const wo of WORK_ORDERS) {
  const key = keys[wo.id];
  const { value, ms } = await waitCheck(key, { since: t0 });
  if (!value) { record('A. Detection', `${key} "${wo.summary}"`, wo.level, false, 'no walkdown.check written within 45 s'); continue; }
  if (ms !== null) latencies.push(ms);
  const got = { status: value.status, conflicts: value.conflicts.map((c) => handleOf[c.decisionId] ?? c.decisionId), touched: value.touched };
  const pass = got.status === wo.expect.status && sameSet(got.conflicts, wo.expect.conflicts) && sameSet(got.touched, wo.expect.touched);
  record('A. Detection', `${key} "${wo.summary}"`, wo.level, pass,
    pass ? `${got.status}${got.conflicts.length ? ` (${got.conflicts.join(', ')})` : ''}` : `expected ${JSON.stringify(wo.expect)}, got ${JSON.stringify(got)}`);
}
if (latencies.length) {
  const sorted = [...latencies].sort((a, b) => a - b);
  log(`check latency after create (polling 1.5 s): median ${sorted[Math.floor(sorted.length / 2)]} ms, max ${sorted.at(-1)} ms`);
}

// ---------- B. Notification ----------
log('\n== B. Notification ==');
{
  const key = keys['wo-classic'];
  let comments = await walkdownComments(key);
  record('B. Notification', `${key}: one Walkdown comment on conflict`, 'core', comments.length === 1, `${comments.length} comment(s)`);
  record('B. Notification', `${key}: comment @mentions the decision's author`, 'core', comments[0]?.text.includes(`@${me.accountId}`) ?? false, comments[0]?.text.slice(0, 160));
  const before = (await readCheck(key)).checkedAt;
  await jira.put(`/rest/api/3/issue/${key}`, { fields: { description: adf('Belts on AHU-1 are glazed. Unit off for about two hours. Parts on site.') } });
  await waitCheck(key, { since: before });
  comments = await walkdownComments(key);
  record('B. Notification', `${key}: editing a still-conflicting work order doesn't comment again`, 'core', comments.length === 1, `${comments.length} comment(s)`);
}

// ---------- C. Resolving a conflict ----------
log('\n== C. Resolution ==');
{
  // Withdraw = change the work order.
  const key = keys['wo-classic'];
  const before = (await readCheck(key)).checkedAt;
  await jira.put(`/rest/api/3/issue/${key}`, { fields: { summary: 'Inspect AHU-1 belts while it runs', description: adf('Visual inspection only; the unit keeps running.') } });
  const { value } = await waitCheck(key, { since: before });
  record('C. Resolution', `${key}: withdraw by editing the work order → clear`, 'core', value?.status === 'clear', value?.status);
}
{
  // Reaffirm.
  const key = keys['wo-any-work'];
  try {
    const v = await call('reaffirmConflict', { issueKey: key, siteId: site.id, decisionId: decisionIds['gen1-any'], reason: 'Facilities manager signed off the monthly test (FM-2231).' });
    record('C. Resolution', `${key}: reaffirm → clear, decision kept as acknowledged`, 'core', v.status === 'clear' && v.acknowledged.length === 1, `${v.status}, ${v.acknowledged.length} acknowledged`);
  } catch (err) { record('C. Resolution', `${key}: reaffirm`, 'core', false, err.message); }
}
{
  // Supersede with approval.
  const key = keys['wo-one-of-pair'];
  try {
    const { proposal } = await call('proposeSupersession', {
      siteId: site.id, decisionId: decisionIds.chillers, issueKey: key,
      statement: 'Never take both chillers offline at the same time, except during the annual winter tube test with a rental chiller connected.',
      reason: 'A rental chiller covers the load during the winter test (agreed with pharmacy and imaging).',
    });
    const mid = await readCheck(key);
    record('C. Resolution', `${key}: proposing a supersession alone doesn't release the work order`, 'core', mid.status === 'conflict', mid.status);
    const approved = await call('approveDecision', { siteId: site.id, decisionId: proposal.id });
    const decisions = await call('listDecisions', { siteId: site.id });
    const oldD = decisions.find((d) => d.id === decisionIds.chillers);
    record('C. Resolution', `${key}: approval supersedes the old decision`, 'core', oldD?.status === 'superseded', oldD?.status);
    record('C. Resolution', `${key}: approval releases the work order that raised it`, 'core', approved.recheck?.status === 'clear', approved.recheck?.status);
    decisionIds.chillersV2 = proposal.id;
    handleOf[proposal.id] = 'chillersV2';
  } catch (err) { record('C. Resolution', `${key}: supersede with approval`, 'core', false, err.message); }
}

// ---------- D. Decisions changing under open work orders ----------
log('\n== D. Decisions change while work orders are open ==');
{
  const key = await createWorkOrder('Isolate BLR-1 for its annual inspection', adf('Insurer inspection, boiler off for a day.'));
  const first = await waitCheck(key, { since: t0 });
  record('D. Decision changes', `${key}: before any decision on BLR-1 → clear`, 'core', first.value?.status === 'clear', first.value?.status);
  const created = await call('createDecision', {
    siteId: site.id, statement: 'BLR-1 must not be isolated between October and April.',
    reason: 'BLR-1 is the only heating boiler; the clinic has no backup heat.', equipment: ['BLR-1'], guards: ['isolate', 'shut down'],
  });
  decisionIds.blr = created.id; handleOf[created.id] = 'blr';
  const after = await waitCheck(key, { since: first.value?.checkedAt ?? t0, until: (v) => v.status === 'conflict', timeout: 60000 });
  record('D. Decision changes', `${key}: a new decision re-checks open work orders it affects (no edit needed)`, 'desired', after.value?.status === 'conflict', after.value?.status ?? 'no re-check');
}
{
  const key = keys['wo-two-decisions'];
  const before = await readCheck(key);
  await call('withdrawDecision', { siteId: site.id, decisionId: decisionIds['fp2-firewatch'] });
  const after = await waitCheck(key, { since: before.checkedAt, until: (v) => !v.conflicts.some((c) => c.decisionId === decisionIds['fp2-firewatch']), timeout: 60000 });
  record('D. Decision changes', `${key}: withdrawing a decision releases the work orders it blocked`, 'desired', Boolean(after.value) && after.ms !== null, after.ms !== null ? `${after.value.conflicts.length} conflict(s) left` : 'still blocked until someone edits it');
}

// ---------- E. Manual equipment ----------
log('\n== E. Equipment set by hand ==');
{
  const key = keys['wo-no-equipment'];
  try {
    const v = await call('setWorkOrderEquipment', { issueKey: key, tags: ['gen-1'] });
    record('E. Manual equipment', `${key}: tagging GEN-1 by hand applies GEN-1's decision`, 'core', v.status === 'conflict' && v.touched.includes('GEN-1'), `${v.status}, touched ${v.touched.join(', ')}`);
  } catch (err) { record('E. Manual equipment', `${key}: set equipment`, 'core', false, err.message); }
}

// ---------- F. Scope ----------
log('\n== F. Scope ==');
{
  const other = (await jira.get('/rest/api/3/project/search?maxResults=50&expand=issueTypes')).values.find((p) => p.key !== TEST_SPACE.key && p.projectTypeKey === 'software');
  if (!other) record('F. Scope', 'work order in an unlinked space is ignored', 'core', null, 'no other software space to test with');
  else {
    const typeId = other.issueTypes.find((t) => t.name === 'Task')?.id ?? other.issueTypes.find((t) => !t.subtask).id;
    const key = await createWorkOrder('E2E: Shut down AHU-1 (unlinked space, delete me)', adf('Walkdown scenario suite.'), other.key, typeId);
    await sleep(20000);
    const v = await readCheck(key);
    record('F. Scope', `${key}: work order in a space no site is linked to is left alone`, 'core', v === null, v ? `property written: ${v.status}` : 'no property, no comment');
    await jira.call('DELETE', `/rest/api/3/issue/${key}`);
  }
}

// ---------- G. JQL ----------
log('\n== G. JQL ==');
{
  await sleep(5000); // index catch-up
  const res = await jira.post('/rest/api/3/search/jql', { jql: `project = ${TEST_SPACE.key} AND walkdownStatus = conflict`, fields: ['summary'], maxResults: 100 });
  const viaJql = (res.issues ?? []).map((i) => i.key);
  const all = await jira.post('/rest/api/3/search/jql', { jql: `project = ${TEST_SPACE.key}`, fields: ['summary'], maxResults: 100 });
  const truth = [];
  for (const i of all.issues ?? []) if ((await readCheck(i.key))?.status === 'conflict') truth.push(i.key);
  record('G. JQL', '`walkdownStatus = conflict` finds exactly the blocked work orders', 'core', sameSet(viaJql, truth), `JQL ${viaJql.length}, actual ${truth.length}${sameSet(viaJql, truth) ? '' : ` (JQL: ${viaJql.join(',')}; actual: ${truth.join(',')})`}`);
}

// ---------- H. The workflow validator ----------
log('\n== H. Workflow validator ==');
{
  // Turn enforcement on the way an admin does it in Settings (same resolver as the button).
  let status = await app.invoke('enforcementStatus', { siteId: site.id });
  if (!status.ok) record('H. Validator', 'read enforcement status', 'core', false, status.error);
  else {
    log(`enforcement before: ${status.value.state}`);
    if (status.value.state === 'off') {
      const on = await app.invoke('enforceInWorkflows', { siteId: site.id });
      record('H. Validator', 'Settings → "Block conflicting work from starting" updates the workflows', 'core', on.ok && on.value.state === 'on',
        on.ok ? `${on.value.changed} transition(s) guarded` : on.error);
      status = await app.invoke('enforcementStatus', { siteId: site.id });
    }
    record('H. Validator', 'enforcement reports On for the space', 'core', status.ok && status.value.state === 'on', status.ok ? status.value.state : status.error);
  }
  const workTransition = async (key) => (await jira.get(`/rest/api/3/issue/${key}/transitions`)).transitions
    .find((t) => t.to?.statusCategory?.key === 'indeterminate' && /progress|doing|implement|\bwork\b/i.test(t.to.name));
  const blockedKey = keys['wo-lowercase'];
  const check = await readCheck(blockedKey);
  const toStart = await workTransition(blockedKey);
  if (check?.status !== 'conflict') record('H. Validator', `${blockedKey}: blocked from starting`, 'core', false, `precondition: work order is ${check?.status}`);
  else if (!toStart) record('H. Validator', `${blockedKey}: blocked from starting`, 'core', null, 'no transition into a work status in this workflow');
  else {
    const r = await jira.call('POST', `/rest/api/3/issue/${blockedKey}/transitions`, { transition: { id: toStart.id } });
    const blocked = r.status === 400 && JSON.stringify(r.body).includes('Walkdown');
    record('H. Validator', `${blockedKey}: "${toStart.name}" refused while the conflict is open`, 'core', blocked,
      blocked ? `HTTP 400: ${JSON.stringify(r.body.errorMessages ?? r.body).slice(0, 140)}` : `HTTP ${r.status}: the work order STARTED`);
  }
  const clearKey = keys['wo-unguarded-action'];
  const clearStart = await workTransition(clearKey);
  if (clearStart) {
    const r = await jira.call('POST', `/rest/api/3/issue/${clearKey}/transitions`, { transition: { id: clearStart.id } });
    record('H. Validator', `${clearKey}: a clear work order still starts (no false blocks)`, 'core', r.status === 204, `HTTP ${r.status}`);
  }
}

// ---------- Report ----------
const fails = results.filter((r) => r.pass === false);
const by = (lvl) => results.filter((r) => r.level === lvl);
const summary = ['core', 'desired'].map((lvl) => `${lvl}: ${by(lvl).filter((r) => r.pass).length}/${by(lvl).filter((r) => r.pass !== null).length} pass`).join(' · ');
log(`\n== ${summary} ==`);
const md = [
  '# Walkdown scenario run', '',
  `- When: ${new Date().toISOString()}`, `- Site: ${new URL(page.url()).host}, environment ${process.env.WALKDOWN_ENV_ID ? 'custom' : 'development'}, test space ${TEST_SPACE.key}`,
  `- Result: ${summary}`, '',
  '| | Level | Group | Scenario | Detail |', '|---|---|---|---|---|',
  ...results.map((r) => `| ${r.pass === null ? '⏭' : r.pass ? '✅' : '❌'} | ${r.level} | ${r.group} | ${r.name.replace(/\|/g, '/')} | ${String(r.detail ?? '').replace(/\|/g, '/').replace(/\n/g, ' ')} |`),
  '',
].join('\n');
const out = path.resolve(path.dirname(new URL(import.meta.url).pathname), 'reports');
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'latest.md'), md);
log(`report: ${path.join(out, 'latest.md')}`);
await app.page.close();
process.exit(fails.some((f) => f.level === 'core') ? 1 : 0);
