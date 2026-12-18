// Feature stills at true 2x, cropped to the Building viewer, a Settings card or the whole app frame.
// node shoot7.mjs <name> [steps...]   steps: a button text to click, "fill:Placeholder=value", "wait:ms".
// MODE=viewer (default) | card:<Heading> | frame. Writes out/<name>.png. Used for the Dec 2026 page redesign.
import { attach, appFrame } from './lib.mjs';
const [name, ...steps] = process.argv.slice(2);
const MODE = process.env.MODE ?? 'viewer';
const VH = +(process.env.VH ?? 1000);
const { browser, ctx: base } = await attach();
const ctx = await browser.newContext({ storageState: await base.storageState(), deviceScaleFactor: 2, viewport: { width: 1600, height: VH } });
const page = await ctx.newPage();
await page.goto('https://one-atlas-uyqa.atlassian.net/jira/apps/0fa45447-08dc-430d-93a1-8501bd630d9d/27ecd14d-e533-4e81-bc50-2b949858eb13', { waitUntil: 'domcontentloaded' });
const f = await appFrame(page, 40000);
await f.getByText('Example Office Building').first().waitFor({ timeout: 40000 });
await f.getByText('Example Office Building').first().click();
await page.waitForTimeout(9000);
await f.getByText('×', { exact: true }).first().click({ timeout: 1500 }).catch(() => {});
const toCanvas = () => f.locator('body').evaluate(() => { const c = document.querySelector('canvas'); if (c) window.scrollBy(0, c.getBoundingClientRect().top - 8); }).catch(()=>{});
if (MODE === 'viewer') { await toCanvas(); await page.waitForTimeout(1000); }
for (const s of steps) {
  if (s.startsWith('wait:')) { await page.waitForTimeout(+s.slice(5)); continue; }
  if (s.startsWith('fill:')) { const [ph, v] = s.slice(5).split('='); await f.getByPlaceholder(ph).first().fill(v); await page.keyboard.press('Enter'); await page.waitForTimeout(4500); continue; }
  if (s.startsWith('drag:')) { const [dx, dy] = s.slice(5).split(',').map(Number); const vb = await f.locator('canvas').first().boundingBox(); const x = vb.x + vb.width*0.55, y = vb.y + vb.height*0.5; await page.mouse.move(x, y); await page.mouse.down(); for (let i=1;i<=30;i++){ await page.mouse.move(x+dx*i/30, y+dy*i/30); await page.waitForTimeout(16);} await page.mouse.up(); await page.waitForTimeout(1500); continue; }
  if (s.startsWith('wheel:')) { const vb = await f.locator('canvas').first().boundingBox(); await page.mouse.move(vb.x + vb.width*0.55, vb.y + vb.height*0.5); await page.mouse.wheel(0, +s.slice(6)); await page.waitForTimeout(1500); continue; }
  const exact = !s.startsWith('~'); const t = exact ? s : s.slice(1);
  await f.getByText(t, { exact }).first().click();
  await page.waitForTimeout(5000);
}
if (MODE === 'viewer') await toCanvas();
await page.waitForTimeout(1500);
const fb = await (await page.$('iframe')).boundingBox();
let r;
if (MODE === 'viewer') r = await f.locator('body').evaluate(() => { let e = document.querySelector('canvas'); if (!e) return { x: 84.5, y: 45, width: 1336, height: 654, fixed: true }; while (e && e.getBoundingClientRect().width < 1200) e = e.parentElement; const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width, height: b.height }; });
else if (MODE.startsWith('card:')) {
  const t = MODE.slice(5);
  const h = f.getByText(t, { exact: true }).first();
  await h.scrollIntoViewIfNeeded(); await f.locator('body').evaluate(() => window.scrollBy(0, 200)).catch(()=>{});
  await h.evaluate((el) => { let e = el; while (e && !(getComputedStyle(e).borderTopWidth !== '0px' && e.getBoundingClientRect().height > 80)) e = e.parentElement; e.scrollIntoView({ block: 'start' }); window.scrollBy(0, -12); });
  await page.waitForTimeout(800);
  r = await h.evaluate((el) => { let e = el; while (e && !(getComputedStyle(e).borderTopWidth !== '0px' && e.getBoundingClientRect().height > 80)) e = e.parentElement; const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width, height: b.height }; });
} else r = { x: 0, y: 0, width: fb.width, height: fb.height };
const pad = +(process.env.PAD ?? 0);
const clip = { x: fb.x + r.x - pad, y: fb.y + r.y - pad, width: r.width + 2*pad, height: Math.min(r.height + 2*pad, VH - fb.y - r.y + pad) };
await page.screenshot({ path: `out/${name}.png`, clip });
console.log(name, JSON.stringify(clip));
if (process.env.TEXT) console.log((await f.locator('body').innerText()).slice(-(+process.env.TEXT)));
await page.close(); process.exit(0);
