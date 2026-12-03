/**
 * The judge's first five minutes: "Explore the sample building" on a site, exactly the calls the button makes
 * (SitesPage.jsx loadSample), then checks what a judge would see. Cleans up its own sample site afterwards
 * (keeps the WKD space and its work orders, which a re-run reuses); never touches other sites.
 *
 *   node judge-path.mjs [--keep]   --keep leaves the sample site in place (to look at it, or film it)
 */
import { connect, jiraClient, openApp, sleep } from './lib/session.mjs';

const keep = process.argv.includes('--keep');
const results = [];
const record = (name, pass, detail = '') => { results.push({ name, pass }); console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`); };

const { ctx, page } = await connect();
const jira = jiraClient(page);
const app = await openApp(ctx);
const call = async (name, payload) => {
  const r = await app.invoke(name, payload);
  if (!r.ok) throw new Error(`${name}: ${r.error}`);
  return r.value;
};
const readCheck = async (key) => {
  const r = await jira.call('GET', `/rest/api/3/issue/${key}/properties/walkdown.check`);
  return r.status === 200 ? r.body.value : null;
};

// A clean slate for the sample: remove sample sites linked to WKD (from an earlier run) and the "seeded" marker goes with the site id.
for (const s of await call('listSites')) {
  const strayedSample = !s.space && s.name === 'Example Office Building'; // a sample left without a space by an aborted run
  if (s.space?.key?.startsWith('WKD') || strayedSample) await call('deleteSite', { id: s.id });
}
const old = await jira.call('POST', '/rest/api/3/search/jql', { jql: 'project = WKD', fields: ['summary'], maxResults: 100 });
if (old.status === 200) for (const i of old.body.issues ?? []) await jira.call('DELETE', `/rest/api/3/issue/${i.key}`);

const t0 = Date.now();
const { space, created } = await call('ensureSampleSpace');
record(`sample space ${space.key} ${created ? 'created' : 'reused'}`, Boolean(space.key), `${space.name} (${space.projectTypeKey})`);
const { site, decisions } = await call('loadSampleBuilding', { space }); // as api.loadSampleBuilding(space) sends it
record('sample building with its standing decisions', decisions.length === 3, `${decisions.length} decisions, site ${site.id}`);
const { keys } = await call('seedSampleWorkOrders', { siteId: site.id });
record('sample work orders filed', keys.length === 4, keys.join(', '));
const enf = await app.invoke('enforceInWorkflows', { siteId: site.id });
record('enforcement turned on', enf.ok && enf.value.state === 'on', enf.ok ? `${enf.value.changed} transition(s) guarded` : enf.error);
console.log(`one-click setup took ${((Date.now() - t0) / 1000).toFixed(1)} s`);

// What the judge sees: three blocked, one clear.
const expected = ['conflict', 'conflict', 'conflict', 'clear'];
for (const [i, key] of keys.entries()) {
  let v = null;
  for (let n = 0; n < 30 && !v; n++) { v = await readCheck(key); if (!v) await sleep(1000); }
  record(`${key} is ${expected[i]}`, v?.status === expected[i], v ? `${v.status}${v.conflicts?.length ? `: "${v.conflicts[0].statement}"` : ''}` : 'never checked');
}
const tr = (await jira.get(`/rest/api/3/issue/${keys[0]}/transitions`)).transitions.find((t) => /progress|doing|implement|\bwork\b/i.test(t.to?.name ?? ''));
if (tr) {
  const r = await jira.call('POST', `/rest/api/3/issue/${keys[0]}/transitions`, { transition: { id: tr.id } });
  record(`${keys[0]} can't "${tr.name}"`, r.status === 400, `HTTP ${r.status}`);
}
const st = await call('enforcementStatus', { siteId: site.id });
record('Settings shows enforcement On', st.state === 'on', st.state);

if (!keep) await call('deleteSite', { id: site.id });
console.log(`\n${results.filter((r) => r.pass).length}/${results.length} pass${keep ? `; sample site kept: ${site.id}` : ''}`);
await app.page.close();
process.exit(results.every((r) => r.pass) ? 0 : 1);
