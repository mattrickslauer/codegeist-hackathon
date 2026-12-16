/**
 * Pure matching logic for the work-order check (no Forge imports, so it's unit-testable with node --test).
 * See check.js for how it's used, and test/match.test.mjs for the cases it must handle.
 */
const normaliseTag = (tag) => String(tag ?? '').trim().toUpperCase();

/** Plain text from an Atlassian Document Format node (Jira descriptions are ADF in REST v3). */
export function adfText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (node.type === 'text') return node.text ?? '';
  if (node.type === 'mention') return node.attrs?.text ?? '';
  if (node.type === 'hardBreak') return '\n';
  const children = (node.content ?? []).map(adfText);
  // Inline runs (paragraph/heading text split by marks, e.g. "shut " + bold "down") join with nothing;
  // block nodes (paragraphs, list items, table cells…) are separated by newlines.
  return ['paragraph', 'heading'].includes(node.type) ? children.join('') : children.join('\n');
}

/**
 * Canonical identity of a tag, as text matching sees it: letter and digit runs, leading zeros dropped,
 * joined by "-". "RTU1", "rtu 1", "RTU_01" and "RTU-1" are all "RTU-1"; "RTU-10" and "RTU-1A" stay different.
 * Used wherever two tags are compared (hand-set equipment vs. a decision's), so they agree with detectTags.
 */
export function tagKey(tag) {
  const tokens = normaliseTag(tag).match(/[A-Z]+|[0-9]+/g);
  if (!tokens) return normaliseTag(tag);
  return tokens.map((t) => (/^[0-9]+$/.test(t) ? t.replace(/^0+(?=.)/, '') : t)).join('-');
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * A tag as people type it: "AHU-1" also matches "AHU 1", "AHU1", "ahu_1" and "AHU-01",
 * but never another unit ("AHU10", "AHU-1A", "AHU-1-2", "XAHU1").
 */
function tagPattern(tag) {
  const tokens = normaliseTag(tag).match(/[A-Z]+|[0-9]+/g) ?? [];
  if (!tokens.length) return null;
  const body = tokens
    .map((t) => (/^[0-9]+$/.test(t) ? `0*${t.replace(/^0+(?=.)/, '')}` : escapeRe(t)))
    .join('[-_. ]?');
  return new RegExp(`(?<![A-Z0-9])(?<![A-Z0-9][-_.])${body}(?![-_.]?[A-Z0-9])`);
}

/** Tags (from `candidates`) that appear in `text`, in any of the ways people write them. */
export function detectTags(text, candidates) {
  const hay = String(text ?? '').toUpperCase();
  return candidates.filter((tag) => tagPattern(tag)?.test(hay));
}

/**
 * Built-in synonyms for guarded actions. A decision that guards one phrase in a group is triggered by any
 * phrase in it. Fixed and listed here, so every match stays explainable: no AI decides.
 */
export const GUARD_SYNONYMS = [
  ['shut down', 'shutdown', 'turn off', 'switch off', 'power off', 'power down', 'de-energize', 'kill power'],
  ['isolate', 'isolation', 'lock out', 'lockout', 'tag out', 'loto'],
  ['out of service', 'offline', 'take offline'],
  ['drain', 'drain down'],
  ['replace', 'replacement', 'swap out', 'change out'],
];
const PARTICLES = new Set(['down', 'off', 'out', 'up']);

/** Regex source for one word and its inflections (shut → shuts, shutting; isolate → isolated, isolating). */
function wordForms(word) {
  const w = word.toLowerCase();
  let forms;
  if (w.endsWith('e')) forms = [w, `${w}s`, `${w}d`, `${w.slice(0, -1)}ing`];
  else {
    const last = w.at(-1);
    forms = [w, `${w}s`, `${w}es`, `${w}ed`, `${w}ing`];
    if (/[^aeiou][aeiou][bdgklmnprt]$/.test(w)) forms.push(`${w}${last}ing`, `${w}${last}ed`);
  }
  return `(?:${forms.map((f) => escapeRe(f).replace(/-/g, '[-\\s]?').replace(/iz/g, 'i[sz]')).join('|')})`;
}

/** Regex for a phrase: the first word inflected; a phrasal verb may have up to 3 words in between ("shut AHU-1 down"). */
function phrasePattern(phrase) {
  const words = phrase.toLowerCase().trim().split(/\s+/);
  let body = wordForms(words[0]);
  if (words.length > 1) {
    const rest = words.slice(1).map((w) => escapeRe(w).replace(/-/g, '[-\\s]?')).join('\\s+');
    const gap = words.length === 2 && PARTICLES.has(words[1]) ? '(?:\\s+\\S+){0,3}?\\s+' : '\\s+';
    body += gap + rest;
  }
  return new RegExp(`(?:^|[^a-z0-9])(${body})(?=[^a-z0-9]|$)`, 'i');
}

const phrasesFor = (guard) => GUARD_SYNONYMS.find((g) => g.includes(guard)) ?? [guard];

/** Each guard the text triggers, with the words the text actually used ("Turn off" for guard "shut down"). */
export function guardPhrases(text, guards) {
  const hay = String(text ?? '');
  const out = [];
  for (const guard of guards) {
    const g = String(guard).toLowerCase().trim();
    for (const phrase of [g, ...phrasesFor(g).filter((p) => p !== g)]) {
      const m = phrasePattern(phrase).exec(hay);
      if (m) {
        // Synonymous guards of one decision ("shut down", "shutdown") report the same words once.
        const words = m[1].replace(/\s+/g, ' ');
        if (!out.some((o) => o.text.toLowerCase() === words.toLowerCase())) out.push({ guard, text: words });
        break;
      }
    }
  }
  return out;
}

/** Guarded action phrases found in `text` (as the decision's own guard names). */
export function detectGuards(text, guards) {
  return guardPhrases(text, guards).map((p) => p.guard);
}

/** Pure decision logic, unit-testable: which decisions conflict, which are acknowledged. */
export function evaluate({ text, manualTags, decisions, resolutions }) {
  const standing = decisions.filter((d) => d.status === 'standing');
  const candidates = [...new Set(standing.flatMap((d) => d.equipment))];
  // A hand-set tag is reported in the decision's own spelling when it names the same unit ("RTU1" → "RTU-1").
  const byKey = new Map(candidates.map((t) => [tagKey(t), t]));
  const manual = (manualTags ?? []).map((t) => byKey.get(tagKey(t)) ?? normaliseTag(t)).filter(Boolean);
  const touched = [...new Set([...detectTags(text, candidates), ...manual])];
  const touchedKeys = new Set(touched.map(tagKey));
  const conflicts = [];
  const acknowledged = [];
  for (const d of standing) {
    const matched = d.equipment.filter((t) => touchedKeys.has(tagKey(t)));
    if (!matched.length) continue;
    const phrasesMatched = d.guards.length ? guardPhrases(text, d.guards) : [];
    const guardsMatched = phrasesMatched.map((p) => p.guard);
    if (d.guards.length && !guardsMatched.length) continue;
    const item = {
      decisionId: d.id, siteId: d.siteId, statement: d.statement, reason: d.reason, equipment: d.equipment,
      matched, guardsMatched, phrasesMatched, decidedBy: d.decidedBy, decidedAt: d.decidedAt, pin: d.pin ?? null,
    };
    const res = resolutions[d.id];
    if (res?.type === 'reaffirm') acknowledged.push({ ...item, resolution: res });
    else conflicts.push(item);
  }
  return { touched, conflicts, acknowledged };
}

/**
 * Does this work order (a Jira search result with fields summary/description and the Walkdown properties)
 * touch any of `tags`: by its text, its hand-set equipment, or what its last check found?
 * Used to find the open work orders to re-check when a decision changes.
 */
export function touchesAny(issue, tags) {
  const want = tags.map(normaliseTag);
  const text = `${issue.fields?.summary ?? ''}\n${adfText(issue.fields?.description)}`;
  if (detectTags(text, want).length) return true;
  const props = issue.properties ?? {};
  const wantKeys = new Set(want.map(tagKey));
  const listed = [...(props['walkdown.equipment']?.tags ?? []), ...(props['walkdown.check']?.touched ?? [])];
  return listed.some((t) => wantKeys.has(tagKey(t)));
}

/**
 * The `walkdown.check` value to write when no Walkdown site guards the work order's space any more (its site
 * was deleted or relinked, or the work order moved space): cleared, same shape as a normal check, so the
 * workflow validator stops blocking it. Null when there is nothing to clear (never checked, or already cleared).
 */
export function unlinkedCheck(previous, checkedAt) {
  if (!previous || typeof previous !== 'object') return null;
  if (previous.status === 'clear' && previous.unlinked && !previous.conflicts?.length) return null;
  return {
    version: 1,
    status: 'clear',
    siteId: null,
    summary: null,
    touched: [],
    conflicts: [],
    acknowledged: [],
    notified: Array.isArray(previous.notified) ? previous.notified : [],
    unlinked: true,
    checkedAt,
  };
}
