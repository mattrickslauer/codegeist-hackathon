// Quick check that the CDP browser is logged in to Jira; lists spaces and issue types.
import { chromium } from 'playwright-core';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages().find((pg) => pg.url().includes('atlassian.net'));
const r = await p.evaluate(async () => {
  const me = await (await fetch('/rest/api/3/myself')).json();
  const pr = await (await fetch('/rest/api/3/project/search?maxResults=50&expand=issueTypes')).json();
  return [`me: ${me.displayName ?? JSON.stringify(me).slice(0, 120)}`, ...(pr.values ?? []).map((v) => `${v.key} ${v.projectTypeKey} ${v.style} [${v.issueTypes.map((t) => `${t.name}:${t.id}`).join(', ')}]`)];
});
console.log(r.join('\n'));
process.exit(0);
