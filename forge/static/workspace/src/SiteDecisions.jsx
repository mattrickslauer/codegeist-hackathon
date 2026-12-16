import { useEffect, useState } from 'react';
import { api } from './api.js';
import { Banner, Button, Dialog, Spinner } from './ui.jsx';

export const STATUS = {
  standing: ['success', 'Standing'],
  proposed: ['info', 'Awaiting approval'],
  superseded: ['default', 'Superseded'],
  withdrawn: ['default', 'Withdrawn'],
  rejected: ['default', 'Rejected'],
};

/** Site equipment (live from Jira Assets, or the bundled seed when Assets isn't available). */
export function useSiteEquipment(siteId) {
  const [state, setState] = useState({ loading: true, source: null, equipment: [] });
  useEffect(() => {
    api.getSiteEquipment(siteId)
      .then((r) => setState({ loading: false, ...r }))
      .catch(() => setState({ loading: false, source: 'error', equipment: [] }));
  }, [siteId]);
  return state;
}

export function NewDecisionDialog({ site, equipment, pin, initialTags = [], onClose, onCreated }) {
  const [statement, setStatement] = useState('');
  const [reason, setReason] = useState('');
  const [tags, setTags] = useState(initialTags);
  const [freeTags, setFreeTags] = useState('');
  const [guards, setGuards] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const toggle = (tag) => setTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const allTags = [...tags, ...freeTags.split(/[,\s]+/).filter(Boolean)];
      const d = await api.createDecision({
        siteId: site.id, statement, reason, equipment: allTags,
        guards: guards.split(',').map((g) => g.trim()).filter(Boolean), pin,
      });
      onCreated(d);
    } catch (err) {
      setError(String(err?.message ?? err));
      setSaving(false);
    }
  }

  return (
    <Dialog
      title="Record a decision"
      onClose={onClose}
      footer={<>
        <Button variant="subtle" onClick={onClose} disabled={saving}>Cancel</Button>
        <Button variant="primary" onClick={save} disabled={saving || statement.trim().length < 5}>{saving ? 'Saving…' : 'Record decision'}</Button>
      </>}
    >
      {error && <Banner tone="error">{error}</Banner>}
      {pin && <Banner tone="info">Pinned to the spot you selected on the scan <span className="mono">[{pin.point.join(', ')}] m</span>.</Banner>}
      <div className="field">
        <label htmlFor="nd-statement">What was decided</label>
        <textarea id="nd-statement" className="textarea" maxLength={300} value={statement} onChange={(e) => setStatement(e.target.value)} placeholder="e.g. Bypass valve V-12 stays locked open until pump P-3 is commissioned." />
      </div>
      <div className="field">
        <label htmlFor="nd-reason">Why</label>
        <textarea id="nd-reason" className="textarea" maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
      </div>
      <div className="field">
        <label>Equipment this decision governs</label>
        {equipment.length > 0 && (
          <div className="row" style={{ maxHeight: 120, overflow: 'auto' }}>
            {equipment.map((e) => (
              <label key={e.tag} className="row" style={{ gap: 4, fontWeight: 400 }} title={e.serves}>
                <input type="checkbox" checked={tags.includes(e.tag)} onChange={() => toggle(e.tag)} /> {e.tag}
              </label>
            ))}
          </div>
        )}
        <input className="input" value={freeTags} onChange={(e) => setFreeTags(e.target.value)} placeholder={equipment.length ? 'Other tags, comma separated' : 'Equipment tags, e.g. V-12, P-3'} />
      </div>
      <div className="field">
        <label htmlFor="nd-guards">Actions it guards (comma separated)</label>
        <input id="nd-guards" className="input" value={guards} onChange={(e) => setGuards(e.target.value)} placeholder="shut down, isolate, drain" />
        <span className="subtlest">A work order on this equipment that mentions one of these is blocked. Leave empty to require review for any work on it.</span>
      </div>
    </Dialog>
  );
}

export function EquipmentTab({ site }) {
  const eq = useSiteEquipment(site.id);
  if (eq.loading) return <Spinner label="Loading equipment from Assets…" />;
  if (!site.equipmentSource) {
    return <Banner tone="info">This site has no equipment register. Decisions can still govern equipment by tag (for example V-12).</Banner>;
  }
  return (
    <div className="stack">
      <div className="subtle">
        {eq.source === 'assets'
          ? <>Live from <strong>Jira Assets</strong> (schema <strong>Walkdown</strong>), imported from the building's as-built COBie.</>
          : <>From the building’s as-built equipment schedule (COBie), bundled with the sample.</>}
      </div>
      <table className="table">
        <thead><tr><th>Tag</th><th>Category</th><th>Level</th><th>Serves</th><th>Manufacturer</th><th>Drawing</th><th>Assets</th></tr></thead>
        <tbody>
          {eq.equipment.map((e) => (
            <tr key={e.tag} title={e.specs}>
              <td><strong>{e.tag}</strong></td><td>{e.category}</td><td>{e.level}</td><td className="subtle">{e.serves}</td>
              <td>{e.manufacturer}</td><td className="subtlest">{e.sourceSheet}</td><td className="mono">{e.objectKey ?? '–'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
