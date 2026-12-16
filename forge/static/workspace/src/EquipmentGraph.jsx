import { useEffect, useState } from 'react';
import { api } from './api.js';
import { Lozenge, Spinner } from './ui.jsx';

const PROVENANCE_LABEL = { 'as-built': 'As-built', illustrative: 'Illustrative', 'as-installed': 'As-installed', 'as-entered': 'Entered' };
const PROVENANCE_HINT = {
  'as-built': 'From the as-built record',
  'as-installed': 'Confirmed as installed',
  'as-entered': 'Entered by a person in Walkdown',
  illustrative: 'Illustrative value, not from a real record',
};

/** Provenance tag shown next to every graph fact (docs/ARCHITECTURE.md §6.7). */
export function ProvenanceTag({ fact }) {
  if (!fact?.provenance) return null;
  const label = PROVENANCE_LABEL[fact.provenance] ?? fact.provenance;
  const tone = { 'as-built': 'success', 'as-installed': 'info' }[fact.provenance] ?? 'default';
  return <span title={fact.source || PROVENANCE_HINT[fact.provenance] || ''}><Lozenge tone={tone}>{label}</Lozenge></span>;
}

/** How much to trust a value, strongest first. A figure derived from two values is only as good as the weaker one. */
const PROVENANCE_RANK = { 'as-built': 3, 'as-installed': 2, 'as-entered': 1, illustrative: 0 };
export function weakerProvenance(...facts) {
  let weakest = null;
  for (const f of facts) {
    if (!f?.provenance) return null; // one side has no provenance: don't claim any
    if (!weakest || (PROVENANCE_RANK[f.provenance] ?? -1) < (PROVENANCE_RANK[weakest.provenance] ?? -1)) weakest = f;
  }
  return weakest ? { provenance: weakest.provenance, source: weakest.source } : null;
}

const finite = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() && Number.isFinite(Number(v)) ? Number(v) : null);

/**
 * Unit weight against its curb's load limit: { state: 'unknown' } | { state: 'over', overBy } | { state: 'ok', sparePct },
 * plus `fact` carrying the weaker provenance of the two values.
 */
export function curbMargin(weight, limit) {
  const w = finite(weight?.value);
  const l = finite(limit?.value);
  const fact = weakerProvenance(weight, limit);
  if (w == null || l == null || w <= 0) return { state: 'unknown', fact };
  if (w > l) return { state: 'over', overBy: w - l, fact };
  return { state: 'ok', sparePct: Math.round((100 * (l - w)) / w), fact };
}

/** Panel loading: { state: 'unknown' } when the bus rating is missing, else { state: 'ok', pct }. */
export function panelLoad(connectedA, busA) {
  const used = finite(connectedA);
  const total = finite(busA);
  if (used == null || total == null || total <= 0) return { state: 'unknown', used, total };
  return { state: 'ok', used, total, pct: Math.round((100 * used) / total) };
}

const n = (v) => (typeof v === 'number' ? v.toLocaleString() : v ?? 'unknown');

/** The one fact that matters most for each node type, as [text, fact]. */
export function keyFact(node) {
  const a = node.attrs;
  switch (node.type) {
    case 'Switchboard': return [`${a.voltage?.value}, ${n(a.busA?.value)} A bus`, a.busA];
    case 'Panel': return [`${n(a.busA?.value)} A bus`, a.busA];
    case 'Breaker': return [`${n(a.ratingA?.value)} A${a.ratingAssumed?.value ? ' (rating assumed)' : ''}`, a.ratingA];
    case 'Feeder': return [`${a.sets?.value} × ${a.size?.value} ${a.material?.value}${a.sets?.value > 1 ? ' (parallel)' : ''}`, a.size];
    case 'Disconnect': return [`${n(a.ratingA?.value)} A ${a.type?.value ?? ''}`.trim(), a.ratingA];
    case 'Curb':
    case 'RoofZone': return [`load limit ${n(a.loadLimitLb?.value)} lb`, a.loadLimitLb];
    case 'LineSet': return [`${a.refrigerant?.value}`, a.refrigerant];
    case 'Equipment': return [a.mopA ? `MOP ${a.mopA.value} A, ${a.voltage?.value}` : a.category?.value ?? '', a.mopA ?? a.category];
    default: return ['', null];
  }
}

function NodeRow({ node }) {
  const [text, fact] = keyFact(node);
  return (
    <li style={{ margin: '4px 0' }}>
      <span className="subtlest">{node.type}</span> <strong>{node.name}</strong>
      {text && <> · {text} </>}<ProvenanceTag fact={fact} />
    </li>
  );
}

/** Power chain, panel loading, served areas, connections and support for one piece of equipment. */
export default function EquipmentGraph({ siteId, tag }) {
  const [res, setRes] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    setRes(null);
    setError(null);
    api.getEquipmentContext(siteId, tag).then(setRes).catch((err) => setError(String(err?.message ?? err)));
  }, [siteId, tag]);

  if (error) return <p className="subtle">{error}</p>;
  if (!res) return <Spinner label="Loading connections…" />;
  if (res.source === 'none') return <p className="subtle">No connection data for this site yet.</p>;

  const c = res.context;
  const weight = c.equipment.attrs.weightLb;
  const curb = c.support.find((s) => s.type === 'Curb');
  const load = c.panel ? panelLoad(c.panel.connectedBreakerA, c.panel.busA) : null;
  const pct = load?.state === 'ok' ? load.pct : null;
  const margin = weight && curb ? curbMargin(weight, curb.attrs?.loadLimitLb) : null;

  return (
    <div className="card" style={{ padding: 12, marginBottom: 16 }}>
      <h3 className="card-title" style={{ marginTop: 0 }}>Power, from the source</h3>
      {c.powerChain.length ? <ol style={{ paddingLeft: 20, margin: 0 }}>{c.powerChain.map((node) => <NodeRow key={node.id} node={node} />)}</ol>
        : <p className="subtle">No electrical supply recorded.</p>}
      {c.panel && (
        <p className={pct >= 80 ? '' : 'subtle'} style={{ marginBottom: 0 }}>
          {pct >= 80 && <Lozenge tone="danger">Panel near capacity</Lozenge>}{' '}
          {pct != null
            ? <>{c.panel.name}: {n(c.panel.connectedBreakerA)} A of breakers on a {n(c.panel.busA)} A bus ({pct}%).</>
            : <>{c.panel.name}: {n(c.panel.connectedBreakerA)} A of breakers; bus rating unknown, so its loading can’t be checked.</>}
          {' '}Also on it: {(c.panel.siblings ?? []).join(', ') || 'nothing else'}. <ProvenanceTag fact={{ provenance: c.panel.provenance }} />
        </p>
      )}

      {c.serves.length > 0 && <><h3 className="card-title">Serves</h3><p style={{ margin: 0 }}>{c.serves.map((s) => s.name).join('; ')}</p></>}

      {c.connects.length > 0 && (
        <>
          <h3 className="card-title">Connected to</h3>
          <ul style={{ paddingLeft: 20, margin: 0 }}>{c.connects.map((node) => <NodeRow key={node.id} node={node} />)}</ul>
          {c.loopMembers.length > 0 && <p className="subtle" style={{ margin: '4px 0 0' }}>Same loop: {c.loopMembers.map((m) => m.name).join(', ')}</p>}
        </>
      )}

      {c.support.length > 0 && (
        <>
          <h3 className="card-title">Supported by</h3>
          <ul style={{ paddingLeft: 20, margin: 0 }}>{c.support.map((node) => <NodeRow key={node.id} node={node} />)}</ul>
          {margin && (
            <p className={margin.state === 'over' ? '' : 'subtle'} style={{ margin: '4px 0 0' }}>
              Unit weighs {n(weight.value)} lb <ProvenanceTag fact={weight} />; curb limit {n(curb.attrs?.loadLimitLb?.value)} lb <ProvenanceTag fact={curb.attrs?.loadLimitLb} />:{' '}
              {margin.state === 'over' && <><Lozenge tone="danger">Over the curb’s limit</Lozenge> by {n(margin.overBy)} lb <ProvenanceTag fact={margin.fact} /></>}
              {margin.state === 'ok' && <>{margin.sparePct}% spare on its curb <ProvenanceTag fact={margin.fact} /></>}
              {margin.state === 'unknown' && <>spare capacity unknown.</>}
            </p>
          )}
        </>
      )}
    </div>
  );
}
