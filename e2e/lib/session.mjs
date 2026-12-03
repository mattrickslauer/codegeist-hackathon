/**
 * A logged-in Jira session driven over the Chrome DevTools protocol.
 *
 * Start a browser once with a profile that's logged in to the site (see e2e/README.md), then every
 * Jira call runs as that user (fetch with the page's cookies) and every Walkdown call goes through the
 * app's own resolver via the development-only hook `window.__walkdownTest` (static/workspace/src/App.jsx).
 */
import { chromium } from 'playwright-core';

export const SITE = process.env.WALKDOWN_SITE ?? 'https://one-atlas-uyqa.atlassian.net';
export const APP_ID = '0fa45447-08dc-430d-93a1-8501bd630d9d';
export const ENV_ID = process.env.WALKDOWN_ENV_ID ?? '27ecd14d-e533-4e81-bc50-2b949858eb13'; // development
export const CDP = process.env.WALKDOWN_CDP ?? 'http://127.0.0.1:9333';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function connect() {
  const browser = await chromium.connectOverCDP(CDP);
  const ctx = browser.contexts()[0];
  const page = ctx.pages().find((p) => p.url().startsWith(SITE)) ?? (await ctx.newPage());
  if (!page.url().startsWith(SITE)) await page.goto(`${SITE}/jira`, { waitUntil: 'domcontentloaded' });
  return { browser, ctx, page };
}

/** Jira REST as the logged-in user. Returns { status, body }. */
export function jiraClient(page) {
  async function call(method, path, body) {
    return page.evaluate(async ({ method, path, body }) => {
      const res = await fetch(path, {
        method,
        headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-Atlassian-Token': 'no-check' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await res.text();
      let parsed = null;
      try { parsed = text ? JSON.parse(text) : null; } catch { parsed = text; }
      return { status: res.status, body: parsed };
    }, { method, path, body });
  }
  const ok = async (method, path, body) => {
    const r = await call(method, path, body);
    if (r.status >= 400) throw new Error(`${method} ${path} → ${r.status}: ${JSON.stringify(r.body).slice(0, 300)}`);
    return r.body;
  };
  return {
    call,
    get: (p) => ok('GET', p),
    post: (p, b) => ok('POST', p, b),
    put: (p, b) => ok('PUT', p, b),
    del: (p) => ok('DELETE', p),
  };
}

/** Open Walkdown's global page and return a handle whose invoke() calls the app's resolver. */
export async function openApp(ctx) {
  const page = await ctx.newPage();
  await page.goto(`${SITE}/jira/apps/${APP_ID}/${ENV_ID}`, { waitUntil: 'domcontentloaded' });
  const start = Date.now();
  while (Date.now() - start < 60000) {
    for (const f of page.frames()) {
      if (f === page.mainFrame()) continue;
      try {
        if (await f.evaluate(() => Boolean(window.__walkdownTest))) {
          return {
            page,
            frame: f,
            invoke: (name, payload) => f.evaluate(async ({ name, payload }) => {
              try { return { ok: true, value: await window.__walkdownTest.invoke(name, payload) }; } catch (err) { return { ok: false, error: String(err?.message ?? err) }; }
            }, { name, payload }),
          };
        }
      } catch { /* frame navigating */ }
    }
    await sleep(500);
  }
  throw new Error('Walkdown test hook not found: is the development build deployed and is this the development environment?');
}
