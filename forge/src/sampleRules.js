/**
 * Pure rules for the one-click sample (no Forge imports, unit-tested in test/sampleRules.test.mjs).
 * Used by src/sampleSetup.js (the sample's Jira space and work orders) and src/samples.js (the sample site).
 */

export const SAMPLE_SPACE = { key: 'WKD', name: 'Walkdown sample – Example Office Building' };
export const SAMPLE_SITE_NAME = 'Example Office Building';
export const SAMPLE_MODEL_PATH = 'models/exb.glb';

/** The sample building's three standing decisions, written from its real equipment data. */
export const SAMPLE_DECISIONS = [
  {
    statement: 'RTU-1 must not be shut down on weekdays between 06:00 and 19:00.',
    reason: 'RTU-1 is the only air supply for the North tower, levels 2–5 (67,000 CFM). A weekday outage leaves four occupied floors without ventilation. Schedule shutdowns for weekends.',
    equipment: ['RTU-1'],
    guards: ['shut down', 'shutdown', 'power off', 'de-energize', 'lock out', 'lockout', 'isolate', 'disconnect'],
    decidedAt: '2026-03-03T15:00:00.000Z',
  },
  {
    statement: 'Never take both boilers (HWB-1 and HWB-2) out of service at the same time.',
    reason: 'The two boilers are the building\'s only heating hot-water source. One must stay online so the heating loop (HWP-1/HWP-2) keeps running.',
    equipment: ['HWB-1', 'HWB-2'],
    guards: ['out of service', 'offline', 'shut down', 'shutdown', 'drain', 'isolate', 'replace'],
    decidedAt: '2026-01-20T16:30:00.000Z',
  },
  {
    statement: 'Before any work on CU-2, set up temporary cooling for the main electrical room.',
    reason: 'CU-2 serves FCU-1201 in the main electrical room. Without cooling, the switchgear room overheats within hours.',
    equipment: ['CU-2'],
    guards: [],
    decidedAt: '2026-05-12T14:00:00.000Z',
  },
];

/** Work orders for the sample building. Three conflict with its standing decisions (above), one is clear. */
export const SAMPLE_WORK_ORDERS = [
  { summary: 'Shut down RTU-1 Tuesday 10:00 for coil cleaning', text: 'Quarterly coil cleaning on RTU-1. Unit off for about three hours from 10:00.' },
  { summary: 'Take HWB-1 and HWB-2 offline Saturday to replace the flue liners', text: 'Contractor quote attached. Both boilers off from 07:00 to 15:00.' },
  { summary: 'Check refrigerant charge on CU-2', text: 'Unit short-cycling since Monday. Gauges on, about an hour.' },
  { summary: 'Replace the filters on RTU-2', text: 'Quarterly filter change. The unit keeps running.' },
];

/** Keys and names to try for the sample's space, in order: WKD, then WKD2 / "… 2", then WKD3 / "… 3". */
export function sampleSpaceCandidates(base = SAMPLE_SPACE) {
  return [1, 2, 3].map((n) => (n === 1 ? { ...base } : { key: `${base.key}${n}`, name: `${base.name} ${n}` }));
}

/** Is this existing space one the sample made earlier (any candidate's name, so a retry reuses it)? */
export const isSampleSpaceName = (name, base = SAMPLE_SPACE) =>
  sampleSpaceCandidates(base).some((c) => c.name === name);

/**
 * Why creating a space failed: 'permission' (the user isn't a Jira admin), 'taken' (the key or name is already
 * used, e.g. by a space in the trash the user can't see), or 'other' (try the next template).
 */
export function classifyCreateFailure(status, text = '') {
  if (status === 401 || status === 403) return 'permission';
  const t = String(text);
  if ((status === 400 || status === 409)
    && /(key|name)/i.test(t)
    && /(exist|in use|uses|already|taken|trash|bin|reserved|unique)/i.test(t)) return 'taken';
  return 'other';
}

/**
 * The sample site already made for this space, if any: flagged `sample: true`, or (older records) the sample
 * building's name and bundled model on that space. A retry of the one-click sample reuses it.
 */
export function findSampleSite(sites, spaceKey) {
  if (!spaceKey) return null;
  const onSpace = (sites ?? []).filter((s) => s?.space?.key === spaceKey);
  return onSpace.find((s) => s.sample === true)
    ?? onSpace.find((s) => s.name === SAMPLE_SITE_NAME && s.model?.path === SAMPLE_MODEL_PATH)
    ?? null;
}

/** Sample decisions not yet recorded on the site (matched by statement), so a retry adds only the missing ones. */
export function missingDecisions(wanted, existing) {
  const have = new Set((existing ?? []).map((d) => d?.statement));
  return wanted.filter((d) => !have.has(d.statement));
}
