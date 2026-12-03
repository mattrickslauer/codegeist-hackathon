/**
 * Which workflow transitions Walkdown's validator should guard, and the update payload that adds it.
 * Pure (no Forge imports), so it's unit-tested in test/workflowPlan.test.mjs; src/workflows.js does the I/O.
 *
 * Rule: guard every transition into a *work* status (category In Progress and named like "In Progress",
 * "Work in progress", "Doing", "Implementing"). Holding states in the same category ("Pending",
 * "Waiting for customer", "Escalated") are left alone: blocking them would stop a coordinator replying
 * to a customer, which is not "starting the work".
 */
export const VALIDATOR_RULE_KEY = 'forge:expression-validator';
export const WORK_STATUS = /progress|doing|implement|\bwork\b/i;

const isSystemWorkflow = (w) => w.id === 'jira' || /^0{8}-0{4}-0{4}-0{4}-0{12}$/.test(w.version?.id ?? '');
const hasValidator = (t, validatorId) => (t.validators ?? []).some((v) => v.ruleKey === VALIDATOR_RULE_KEY && v.parameters?.key === validatorId);

/**
 * @param read       response of POST /rest/api/3/workflows ({ workflows, statuses })
 * @param validatorId the validator's extension id from GET /rest/api/3/workflows/capabilities (per environment)
 * @returns { report: [{ workflow, guarded: [..], already: [..], skipped? }], payload: update body or null }
 */
export function planEnforcement(read, validatorId) {
  const statusInfo = Object.fromEntries((read.statuses ?? []).map((s) => [s.statusReference, s]));
  const report = [];
  const updates = [];
  for (const w of read.workflows ?? []) {
    if (isSystemWorkflow(w)) {
      report.push({ workflow: w.name, guarded: [], already: [], skipped: 'Jira’s built-in workflow is read-only' });
      continue;
    }
    const guarded = [];
    const already = [];
    const transitions = (w.transitions ?? []).map((t) => {
      const to = statusInfo[t.toStatusReference];
      if (t.type === 'INITIAL' || !to || to.statusCategory !== 'IN_PROGRESS' || !WORK_STATUS.test(to.name)) return t;
      const label = `${t.name} → ${to.name}`;
      if (hasValidator(t, validatorId)) { already.push(label); return t; }
      guarded.push(label);
      return { ...t, validators: [...(t.validators ?? []), { ruleKey: VALIDATOR_RULE_KEY, parameters: { key: validatorId } }] };
    });
    report.push({ workflow: w.name, guarded, already, ...(guarded.length || already.length ? {} : { skipped: 'no work status (like “In Progress”) to guard' }) });
    if (guarded.length) {
      updates.push({
        id: w.id,
        version: w.version,
        description: w.description ?? '',
        statuses: w.statuses,
        transitions,
        ...(w.startPointLayout ? { startPointLayout: w.startPointLayout } : {}),
        ...(w.loopedTransitionContainerLayout ? { loopedTransitionContainerLayout: w.loopedTransitionContainerLayout } : {}),
      });
    }
  }
  const referenced = new Set(updates.flatMap((u) => u.statuses.map((s) => s.statusReference)));
  const payload = updates.length
    ? {
      statuses: (read.statuses ?? []).filter((s) => referenced.has(s.statusReference))
        .map(({ id, name, statusCategory, statusReference, description }) => ({ id, name, statusCategory, statusReference, description: description ?? '' })),
      workflows: updates,
    }
    : null;
  return { report, payload };
}
