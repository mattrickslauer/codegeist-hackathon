/**
 * Teamwork Graph mapping: a Walkdown decision as an `atlassian:work-item` object (pure; no Forge imports, so
 * it unit-tests in plain Node). Used by src/teamworkGraph.js.
 */
export const OBJECT_TYPE = 'atlassian:work-item';
const MAX_DESCRIPTION = 4000;

const STATUS_LABEL = {
  standing: 'Standing',
  proposed: 'Awaiting approval',
  superseded: 'Superseded',
  withdrawn: 'Withdrawn',
  rejected: 'Rejected',
};

/** The site's Building view in Jira, focused on `tag` when given. */
export function decisionUrl({ baseUrl, appId, environmentId }, siteId, tag) {
  const base = `${String(baseUrl).replace(/\/$/, '')}/jira/apps/${appId}/${environmentId}/sites/${encodeURIComponent(siteId)}`;
  return tag ? `${base}?equipment=${encodeURIComponent(tag)}` : base;
}

/**
 * A decision as a Teamwork Graph work item (pure, unit-tested).
 * `workOrders`: keys of the work orders this decision currently blocks.
 */
export function decisionToObject(decision, site, { links, workOrders = [], now = Date.now() }) {
  const equipment = decision.equipment ?? [];
  const where = site.space?.key ? `${site.name} (Jira space ${site.space.key})` : site.name;
  const guards = decision.guards?.length ? decision.guards.join(', ') : 'any work on this equipment';
  const status = STATUS_LABEL[decision.status] ?? decision.status;
  const description = [
    `Walkdown decision about ${equipment.join(', ')} at ${where}.`,
    decision.reason ? `Why: ${decision.reason}` : null,
    `Guards: ${guards}.`,
    `Status: ${status}. Decided ${String(decision.decidedAt).slice(0, 10)}.`,
    workOrders.length ? `Currently blocking: ${workOrders.join(', ')}.` : null,
    decision.originIssueKey ? `Raised from work order ${decision.originIssueKey}.` : null,
    'A work order that contradicts a standing decision cannot start until someone reaffirms it, supersedes it with an approver, or withdraws the work.',
  ].filter(Boolean).join('\n').slice(0, MAX_DESCRIPTION);

  const lastUpdatedAt = decision.updatedAt ?? decision.approvedAt ?? decision.createdAt;
  const issueKeys = [...new Set([...workOrders, decision.originIssueKey].filter(Boolean))];
  const owners = [...new Set([decision.decidedBy, decision.approvedBy].filter(Boolean))].map((accountId) => ({ accountId }));

  const object = {
    schemaVersion: '2.0', // the ingestion API rejects 1.0 for work items (2026-12-16)
    id: decision.id,
    updateSequenceNumber: now,
    displayName: `${equipment.join(', ')}: ${decision.statement}`.slice(0, 255),
    description,
    url: decisionUrl(links, site.id, equipment[0]),
    createdAt: decision.createdAt,
    lastUpdatedAt,
    permissions: [{ accessControls: [{ principals: [{ type: 'ATLASSIAN_WORKSPACE' }] }] }],
    'atlassian:work-item': {
      status,
      // The SDK's types say lowercase; the ingestion API only accepts uppercase (seen 2026-12-16: "other" → 400).
      subtype: 'OTHER',
      ...(site.space?.id ? { workItemProject: { id: String(site.space.id), name: site.space.name || site.space.key } } : {}),
    },
  };
  if (decision.decidedBy) object.createdBy = { accountId: decision.decidedBy };
  if (owners.length) object.owners = owners;
  if (issueKeys.length) {
    object.associations = { lastUpdatedAt: new Date(now).toISOString(), set: [{ associationType: 'issueIdOrKeys', values: issueKeys }] };
  }
  return object;
}
