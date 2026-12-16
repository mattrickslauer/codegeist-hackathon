/**
 * Pure rules for the one-click sample (no Forge imports, unit-tested in test/sampleRules.test.mjs).
 * Used by src/sampleSetup.js (the sample's Jira space and work orders) and src/samples.js (the sample site).
 */

export const SAMPLE_SPACE = { key: 'WKD', name: 'Walkdown sample – Example Office Building' };
export const SAMPLE_SITE_NAME = 'Example Office Building';
export const SAMPLE_MODEL_PATH = 'models/exb.glb';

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
