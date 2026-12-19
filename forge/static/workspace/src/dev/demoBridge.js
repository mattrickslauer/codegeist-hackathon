/**
 * Guest demo (`npm run build:demo`): stands in for @forge/bridge so the workspace runs on the product page, in a
 * plain browser, with no Jira and no account. Never bundled into the Forge build.
 *
 * What a guest can do is real: the sample building's graph, its three standing decisions and four work orders,
 * checked by the same pure modules the backend runs (match.js, graphEdit.js, graphWalk.js). Recording or
 * withdrawing a decision re-checks the work orders in memory. Nothing leaves the page and nothing is saved.
 *
 * Whatever needs Jira itself (enforcement, opening a work order, creating sites, uploads, Teamwork Graph)
 * opens an "Install on Jira" prompt instead.
 */
import seed from '../../../../src/seed/exb-graph.json';
import register from '../../../../src/seed/exb.json';
import { applyOps } from '../../../../src/graphEdit.js';
import { context, indexGraph } from '../../../../src/graphWalk.js';
import { evaluate } from '../../../../src/match.js';
import { SAMPLE_DECISIONS, SAMPLE_MODEL_PATH, SAMPLE_SPACE, SAMPLE_WORK_ORDERS } from '../../../../src/sampleRules.js';

const GUEST = 'guest';
const SITE_ID = 'sample';
const FALLBACK_INSTALL_URL = 'https://walkdown.mattrickslauer.com/#try';
const now = () => new Date().toISOString();

const site = {
  id: SITE_ID, name: register.building.name,
  description: 'Anonymised 5-storey office building with a parking structure. Equipment from its as-built COBie schedule.',
  space: { id: '1', key: SAMPLE_SPACE.key, name: SAMPLE_SPACE.name, projectTypeKey: 'service_desk' },
  model: { kind: 'bundled', path: SAMPLE_MODEL_PATH }, equipmentSource: { kind: 'assets', siteName: register.building.name },
  scans: [], approvers: [GUEST], createdBy: GUEST, sample: true, createdAt: '2026-03-03T15:00:00.000Z',
};
let graph = { ...structuredClone(seed), rev: 0 };
const log = [];
const decisions = SAMPLE_DECISIONS.map((d, i) => ({
  id: `d${i + 1}`, siteId: SITE_ID, status: 'standing', pin: null, supersedes: null, supersededBy: null, originIssueKey: null,
  decidedBy: GUEST, createdAt: d.decidedAt, updatedAt: d.decidedAt, ...d,
}));
const issues = SAMPLE_WORK_ORDERS.map((wo, i) => ({
  key: `${SAMPLE_SPACE.key}-${i + 1}`, summary: wo.summary, text: wo.text, status: 'Open', cat: 'new',
  updated: new Date(Date.now() - (i + 1) * 36e5).toISOString(),
}));

/** The same result the backend writes to `walkdown.check`, from the same pure `evaluate`. */
function check(issue) {
  const { touched, conflicts, acknowledged } = evaluate({ text: `${issue.summary}\n${issue.text}`, manualTags: [], decisions, resolutions: {} });
  return {
    version: 1, status: conflicts.length ? 'conflict' : 'clear', siteId: SITE_ID, summary: conflicts[0]?.statement ?? null,
    touched, conflicts, acknowledged, notified: conflicts.map((c) => c.decisionId), checkedAt: now(),
  };
}
const checkOf = (key) => { const issue = issues.find((i) => i.key === key); return issue ? check(issue) : null; };

// ---------- The "this needs Jira" prompt ----------
const NEEDS_JIRA = {
  enforce: ['Enforcement happens in Jira', 'Walkdown adds its check to your space’s workflows, so Jira itself refuses to start a conflicting work order and quotes the decision.'],
  workOrder: ['Work orders live in Jira', 'On a real site this opens the work order, where Walkdown shows “Can’t start”, the decision and why, and lets you reaffirm, supersede or withdraw.'],
  site: ['Your own building needs Jira', 'Install Walkdown to create sites, link each one to the Jira space its work orders live in, and record decisions on your own equipment.'],
  scan: ['Scans are stored in your Atlassian site', 'Install Walkdown to upload a LiDAR scan (GLB) as a site’s 3D model.'],
  graph: ['Teamwork Graph needs your Atlassian organisation', 'Once an organization admin connects it, Walkdown writes every decision into Teamwork Graph, linked to the work orders it blocks.'],
  approve: ['Approvals need real people', 'On a real site, a proposed decision is approved or rejected by the site’s approvers, and the work order that raised it is re-checked.'],
};

function installUrl() {
  try {
    const link = window.top.document.querySelector('a[href*="developer.atlassian.com/console/install"]');
    if (link) return link.href;
  } catch { /* cross-origin parent: use the fallback */ }
  return FALLBACK_INSTALL_URL;
}

function countInstallClick() {
  try { window.top.tally?.capture('install_click', { where: 'demo', page: window.top.location.pathname }); } catch { /* not embedded */ }
}

const el = (tag, style, text) => { const n = document.createElement(tag); n.style.cssText = style; if (text) n.textContent = text; return n; };

function needsJira(kind) {
  const [title, body] = NEEDS_JIRA[kind] ?? NEEDS_JIRA.site;
  document.getElementById('walkdown-demo-gate')?.remove();
  const veil = el('div', 'position:fixed;inset:0;z-index:10000;background:rgba(5,7,11,.62);display:grid;place-items:center;padding:16px;font:14px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif');
  veil.id = 'walkdown-demo-gate';
  const card = el('div', 'max-width:440px;background:#fff;color:#172b4d;border-radius:12px;padding:24px 24px 20px;box-shadow:0 24px 60px rgba(0,0,0,.45)');
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-modal', 'true');
  card.setAttribute('aria-label', title);
  card.append(
    el('div', 'font-size:12px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#0c66e4;margin-bottom:6px', 'This needs Jira'),
    el('h2', 'font-size:20px;line-height:1.25;margin:0 0 8px', title),
    el('p', 'margin:0 0 18px;color:#44546f', `${body} This is a guest demo running in your browser.`),
  );
  const row = el('div', 'display:flex;gap:10px;flex-wrap:wrap;align-items:center');
  const install = el('a', 'background:#0c66e4;color:#fff;text-decoration:none;font-weight:600;padding:9px 16px;border-radius:6px', 'Install on Jira');
  install.href = installUrl();
  install.target = '_top';
  install.rel = 'noopener';
  install.addEventListener('click', countInstallClick);
  const close = el('button', 'background:none;border:0;color:#44546f;font:inherit;font-weight:600;padding:9px 12px;border-radius:6px;cursor:pointer', 'Keep exploring');
  close.type = 'button';
  const dismiss = () => { veil.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') dismiss(); };
  close.addEventListener('click', dismiss);
  veil.addEventListener('click', (e) => { if (e.target === veil) dismiss(); });
  document.addEventListener('keydown', onKey);
  row.append(install, close, el('span', 'color:#626f86;font-size:12px', 'Free. Jira Cloud.'));
  card.append(row);
  veil.append(card);
  document.body.append(veil);
  close.focus();
}

/** A resolver that only exists on a real site: show the prompt, and fail with a message the UI can print. */
const jiraOnly = (kind) => () => {
  needsJira(kind);
  throw new Error('That needs Walkdown installed on your Jira site. This is a guest demo.');
};

// A slim bar so nobody mistakes the demo for a live site.
function demoBar() {
  const bar = el('div', 'position:sticky;top:0;z-index:9000;display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap;padding:7px 14px;background:#05070b;color:#c7d1db;font:13px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif');
  bar.append(el('span', '', 'Guest demo: the sample building, running in your browser. Nothing is saved.'));
  const install = el('a', 'color:#fff;font-weight:600;text-decoration:none;background:#0c66e4;padding:4px 12px;border-radius:5px;white-space:nowrap', 'Install on Jira');
  install.href = installUrl();
  install.target = '_top';
  install.rel = 'noopener';
  install.addEventListener('click', countInstallClick);
  bar.append(install);
  document.body.prepend(bar);
  // Embedded in the product page there's less height than in Jira: tighten the page chrome so the building shows.
  const tight = document.createElement('style');
  tight.textContent = '.page{padding-top:10px}.breadcrumbs{display:none}.page-header{margin-bottom:8px}.tabs{margin-bottom:10px}';
  document.head.append(tight);
}
if (document.body) demoBar(); else document.addEventListener('DOMContentLoaded', demoBar);

// ---------- Resolver ----------
const handlers = {
  listSites: () => [site],
  getSite: () => site,
  createSite: jiraOnly('site'),
  updateSite: jiraOnly('site'),
  deleteSite: jiraOnly('site'),
  addScanToSite: jiraOnly('scan'),
  ensureSampleSpace: jiraOnly('site'),
  loadSampleBuilding: () => ({ site, decisions, graph }),
  seedSampleWorkOrders: jiraOnly('site'),

  listDecisions: () => [...decisions].sort((a, b) => String(b.decidedAt).localeCompare(String(a.decidedAt))),
  getDecision: ({ decisionId }) => decisions.find((d) => d.id === decisionId),
  createDecision: (input) => {
    const equipment = (input.equipment ?? []).map((t) => String(t).trim().toUpperCase()).filter(Boolean);
    if (!String(input.statement ?? '').trim()) throw new Error('Say what was decided');
    if (!equipment.length) throw new Error('Choose at least one piece of equipment');
    const at = now();
    const d = {
      id: `d${decisions.length + 1}`, siteId: SITE_ID, status: 'standing', statement: String(input.statement).trim(), reason: String(input.reason ?? '').trim(),
      equipment, guards: input.guards ?? [], pin: input.pin ?? null, supersedes: null, supersededBy: null, originIssueKey: null,
      decidedBy: GUEST, decidedAt: input.decidedAt ?? at, createdAt: at, updatedAt: at,
    };
    decisions.push(d);
    return d;
  },
  withdrawDecision: ({ decisionId }) => {
    const d = decisions.find((x) => x.id === decisionId);
    if (!d) throw new Error('Decision not found');
    d.status = d.status === 'proposed' ? 'rejected' : 'withdrawn';
    d.updatedAt = now();
    return d;
  },
  proposeSupersession: jiraOnly('approve'),
  approveDecision: jiraOnly('approve'),

  checkWorkOrder: ({ issueKey }) => checkOf(issueKey) ?? { status: 'unlinked' },
  reaffirmConflict: jiraOnly('workOrder'),
  setWorkOrderEquipment: jiraOnly('workOrder'),

  // Off, with the transition Walkdown would guard, so the Settings card reads as it does before an admin turns it on.
  enforcementStatus: () => ({ state: 'off', report: [{ workflow: `${SAMPLE_SPACE.key}: Service request workflow`, guarded: ['Start (Open → In Progress)'], already: [] }] }),
  enforceInWorkflows: jiraOnly('enforce'),
  graphStatus: () => ({ connected: false, connections: 0 }),
  syncToGraph: jiraOnly('graph'),

  getSiteEquipment: () => ({
    source: 'seed',
    equipment: register.equipment.map((e) => ({ tag: e.tag, objectKey: null, category: e.category, level: e.level, serves: e.serves, manufacturer: e.manufacturer, model: e.model, specs: e.specs, sourceSheet: e.sourceSheet, ifcGuid: e.ifcGuid })),
  }),
  getEquipmentContext: ({ tag }) => {
    const found = context(indexGraph(graph), tag);
    return found ? { source: 'graph', context: found } : { source: 'none' };
  },
  getSiteGraph: () => ({ graph }),
  startSiteGraph: () => ({ graph }),
  editSiteGraph: ({ rev, ops, label }) => {
    if (rev !== graph.rev) throw new Error('Someone else just changed this site’s connections.');
    const r = applyOps(graph, ops, GUEST, now());
    graph = r.graph;
    log.unshift({ rev: graph.rev, at: now(), by: GUEST, label: label ?? 'Edit', count: ops.length, inverse: r.inverse });
    return { graph, touched: r.touched };
  },
  undoSiteGraph: () => {
    const e = log.find((x) => x.inverse && !x.undone);
    if (!e) throw new Error('Nothing to undo');
    graph = applyOps(graph, e.inverse, GUEST, now()).graph;
    e.undone = true;
    log.unshift({ rev: graph.rev, at: now(), by: GUEST, label: `Undo: ${e.label}`, count: e.inverse.length, inverse: null });
    return { graph };
  },
  graphHistory: () => log.map(({ inverse, ...e }) => ({ ...e, undoable: Boolean(inverse) && !e.undone })),
};

const delay = (ms) => new Promise((r) => setTimeout(r, ms));
export async function invoke(name, payload) {
  await delay(120);
  const fn = handlers[name];
  if (!fn) throw new Error(`Not available in the guest demo: ${name}`);
  return structuredClone(fn(payload ?? {}));
}

// ---------- The rest of @forge/bridge ----------
export const view = {
  getContext: async () => ({ extension: { type: 'jira:globalPage' }, accountId: GUEST, environmentType: 'DEMO' }),
  theme: { enable: () => {} },
  createHistory: async () => { throw new Error('no Jira history in the guest demo'); },
};

const json = (body) => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) });
const jqlOf = (options) => { try { return JSON.parse(options?.body ?? '{}').jql ?? ''; } catch { return ''; } };
export const requestJira = async (path, options) => {
  if (path.startsWith('/rest/api/3/project/search')) return json({ values: [site.space] });
  const rows = issues.map((i) => ({ issue: i, check: check(i) }));
  const wanted = /walkdownStatus\s*=\s*conflict/.test(jqlOf(options)) ? rows.filter((r) => r.check.status === 'conflict') : rows;
  if (path.startsWith('/rest/api/3/search/approximate-count')) return json({ count: wanted.length });
  if (path.startsWith('/rest/api/3/search/jql')) {
    return json({
      issues: wanted.map(({ issue: i, check: c }) => ({
        key: i.key,
        fields: { summary: i.summary, status: { name: i.status, statusCategory: { key: i.cat } }, issuetype: { name: 'Service request' }, updated: i.updated },
        properties: { 'walkdown.check': c },
      })),
    });
  }
  return json({ values: [], issues: [] });
};

// Every link into Jira (a work order, a space, a search) is a Jira page the demo doesn't have.
export const router = { navigate: async () => needsJira('workOrder'), open: async () => needsJira('workOrder') };
export const objectStore = {
  upload: async () => { needsJira('scan'); return [{ success: false, status: 'guest demo', error: 'Uploads need Walkdown installed on your Jira site.' }]; },
  download: async () => [],
};
export const showFlag = () => {};
