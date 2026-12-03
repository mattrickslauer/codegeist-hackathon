// Screenshot a Jira page (or the Walkdown app) as the logged-in user.  node shot.mjs <path-or-url> <out.png> [waitMs]
import { connect, SITE, sleep } from './lib/session.mjs';

const [target = '/jira', out = 'shot.png', wait = '8000'] = process.argv.slice(2);
const { ctx } = await connect();
const page = await ctx.newPage();
await page.setViewportSize({ width: 1440, height: Number(process.env.SHOT_HEIGHT ?? 1000) });
await page.goto(target.startsWith('http') ? target : `${SITE}${target}`, { waitUntil: 'domcontentloaded' });
await sleep(Number(wait));
const click = process.argv.indexOf('--click');
if (click > 0) {
  const text = process.argv[click + 1];
  // The text may be in Jira's page or inside an app iframe: click it in the last frame that has it.
  let target = null;
  for (const f of page.frames()) if (await f.getByText(text, { exact: true }).count().catch(() => 0)) target = f;
  if (!target) throw new Error(`"${text}" not found on the page or in any frame`);
  await target.getByText(text, { exact: true }).last().click();
  await sleep(Number(process.argv[click + 2] ?? 8000));
  const scroll = process.argv.indexOf('--scroll-to');
  if (scroll > 0) await page.getByText(process.argv[scroll + 1], { exact: true }).last().scrollIntoViewIfNeeded();
  await sleep(1500);
}
await page.screenshot({ path: out });
console.log('saved', out, 'frames:', page.frames().map((f) => f.url().slice(0, 70)).filter((u) => u.includes('forge') || u.includes('atlassian-dev')).join(' | '));
await page.close();
process.exit(0);
