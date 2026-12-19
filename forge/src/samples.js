/**
 * Sample data a new installation can load so there's something real to explore.
 *
 * "Example Office Building" (EXB): an anonymised real 5-storey office building (samples/bim/exb).
 * Its equipment lives in Jira Assets (schema WALK, imported from COBie); the site lists it live from Assets.
 * Three standing decisions are written from the real equipment data so the check has something to enforce.
 */
import seed from './seed/exb.json';
import { createSite, listSites } from './sites';
import { createDecision, listDecisions } from './decisions';
import { getGraph, seedGraph } from './graph';
import { SAMPLE_DECISIONS, SAMPLE_MODEL_PATH, findSampleSite, missingDecisions } from './sampleRules';

export { SAMPLE_DECISIONS };

/**
 * Create the EXB sample site linked to `space`, with its standing decisions. Idempotent: when this space already
 * has the sample site (a retry after a failed step), it's reused, and only missing decisions and graph are added.
 */
export async function loadSampleBuilding(input, accountId) {
  const space = input?.space ?? null;
  let site = space?.key ? findSampleSite(await listSites(), space.key) : null;
  const reused = Boolean(site);
  if (!site) {
    site = await createSite(
      {
        name: seed.building.name,
        description: 'Anonymised 5-storey office building with a parking structure. Equipment from its as-built COBie schedule.',
        space,
        equipmentSource: { kind: 'assets', siteName: seed.building.name },
        model: { kind: 'bundled', path: SAMPLE_MODEL_PATH },
        sample: true,
      },
      accountId,
    );
  }
  const decisions = reused ? await listDecisions(site.id) : [];
  for (const d of missingDecisions(SAMPLE_DECISIONS, decisions)) decisions.push(await createDecision({ ...d, siteId: site.id }, accountId));
  // Never overwrite a graph someone has already edited.
  const existing = reused ? await getGraph(site.id) : null;
  const graph = existing ? { nodes: existing.nodes?.length ?? 0, links: existing.links?.length ?? 0 } : await seedGraph(site.id);
  return { site, decisions, graph, reused };
}
