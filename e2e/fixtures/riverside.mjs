/**
 * Fake data for the scenario suite: "Riverside Clinic", a made-up two-storey outpatient clinic.
 * Nothing here is real. Its tags are deliberately NOT the sample building's (RTU-1…), so the suite
 * proves Walkdown works on a team's own data, not only on the bundled demo.
 */

export const TEST_SPACE = {
  key: process.env.WALKDOWN_TEST_SPACE ?? 'WDT',
  name: 'Walkdown Test – Riverside Clinic',
};

export const SITE = {
  name: 'E2E Riverside Clinic',
  description: 'Fake two-storey outpatient clinic used by the Walkdown scenario suite. Safe to delete.',
};

/** Standing decisions recorded at the start of every run. `id` is the suite's handle, not stored. */
export const DECISIONS = [
  {
    id: 'ahu1-hours',
    statement: 'AHU-1 must not be shut down on weekdays between 07:00 and 18:00.',
    reason: 'AHU-1 is the only air handler for the procedure rooms on level 1; they need positive pressure while patients are in.',
    equipment: ['AHU-1'],
    guards: ['shut down', 'shutdown', 'isolate', 'power off', 'lock out'],
  },
  {
    id: 'chillers',
    statement: 'Never take both chillers (CH-1 and CH-2) offline at the same time.',
    reason: 'The pharmacy fridges and the imaging suite depend on chilled water. One chiller must stay on.',
    equipment: ['CH-1', 'CH-2'],
    guards: ['offline', 'out of service', 'drain', 'replace'],
  },
  {
    id: 'gen1-any',
    statement: 'Any work on GEN-1 needs the facilities manager to sign off first.',
    reason: 'GEN-1 is the life-safety generator. An unplanned test once dropped the transfer switch.',
    equipment: ['GEN-1'],
    guards: [],
  },
  {
    id: 'fp2-firewatch',
    statement: 'FP-2 may only be isolated with a fire watch in place and the fire department notified.',
    reason: 'FP-2 is the only fire pump. Isolating it impairs the sprinkler system for the whole building.',
    equipment: ['FP-2'],
    guards: ['isolate', 'valve off', 'impair', 'shut down'],
  },
];

/** Atlassian Document Format from paragraphs; a paragraph is a string or an array of runs ({ text, bold }). */
export function adf(...paragraphs) {
  return {
    type: 'doc',
    version: 1,
    content: paragraphs.map((p) => ({
      type: 'paragraph',
      content: (Array.isArray(p) ? p : [{ text: p }]).map((r) => ({
        type: 'text', text: r.text, ...(r.bold ? { marks: [{ type: 'strong' }] } : {}),
      })),
    })),
  };
}

/**
 * Work orders filed one by one. `expect`:
 *   status:    'conflict' | 'clear'
 *   conflicts: decision handles that must conflict (exactly these)
 *   touched:   equipment Walkdown must detect (exactly these, any order)
 * `level`: 'core' = what Walkdown promises today; 'desired' = what a coordinator would reasonably expect.
 */
export const WORK_ORDERS = [
  {
    id: 'wo-classic', level: 'core',
    summary: 'Shut down AHU-1 Tuesday 10:00 for belt replacement',
    description: adf('Belts on AHU-1 are glazed and squealing. Unit off for about two hours.'),
    expect: { status: 'conflict', conflicts: ['ahu1-hours'], touched: ['AHU-1'] },
  },
  {
    id: 'wo-near-tag', level: 'core',
    summary: 'Shut down AHU-10 for belt replacement',
    description: adf('AHU-10 serves the staff room only.'),
    expect: { status: 'clear', conflicts: [], touched: [] },
  },
  {
    id: 'wo-unguarded-action', level: 'core',
    summary: 'Replace filters on AHU-1',
    description: adf('Quarterly filter change. The unit keeps running; filters swap in place.'),
    expect: { status: 'clear', conflicts: [], touched: ['AHU-1'] },
  },
  {
    id: 'wo-any-work', level: 'core',
    summary: 'Monthly load-bank test on GEN-1',
    description: adf('Standard monthly test, 30 minutes at 50% load.'),
    expect: { status: 'conflict', conflicts: ['gen1-any'], touched: ['GEN-1'] },
  },
  {
    id: 'wo-description-only', level: 'core',
    summary: 'Belt job on the level 1 air handler',
    description: adf([{ text: 'Plan: ' }, { text: 'shut', bold: true }, { text: ' ' }, { text: 'down', bold: true }, { text: ' AHU-1 at 09:00, swap belts, restart.' }]),
    expect: { status: 'conflict', conflicts: ['ahu1-hours'], touched: ['AHU-1'] },
  },
  {
    id: 'wo-one-of-pair', level: 'core',
    summary: 'Drain CH-2 for tube cleaning',
    description: adf('Annual eddy-current test on CH-2 tubes. The other chiller stays on.'),
    expect: { status: 'conflict', conflicts: ['chillers'], touched: ['CH-2'] },
  },
  {
    id: 'wo-two-decisions', level: 'core',
    summary: 'Isolate FP-2 and shut down AHU-1 for the sprinkler riser tie-in',
    description: adf('Contractor needs both for four hours.'),
    expect: { status: 'conflict', conflicts: ['ahu1-hours', 'fp2-firewatch'], touched: ['AHU-1', 'FP-2'] },
  },
  {
    id: 'wo-no-equipment', level: 'core',
    summary: 'Repaint the level 2 corridor',
    description: adf('Two coats, low-VOC paint, after hours.'),
    expect: { status: 'clear', conflicts: [], touched: [] },
  },
  {
    id: 'wo-lowercase', level: 'core',
    summary: 'shut down ahu-1 for coil cleaning',
    description: adf('typed in a hurry from a phone'),
    expect: { status: 'conflict', conflicts: ['ahu1-hours'], touched: ['AHU-1'] },
  },
  // How people actually write tags and verbs.
  {
    id: 'wo-tag-space', level: 'desired',
    summary: 'Shut down AHU 1 for coil cleaning',
    description: adf('Tag written with a space.'),
    expect: { status: 'conflict', conflicts: ['ahu1-hours'], touched: ['AHU-1'] },
  },
  {
    id: 'wo-tag-nohyphen', level: 'desired',
    summary: 'Power off AHU1 for motor inspection',
    description: adf('Tag written without the hyphen.'),
    expect: { status: 'conflict', conflicts: ['ahu1-hours'], touched: ['AHU-1'] },
  },
  {
    id: 'wo-inflection', level: 'desired',
    summary: 'Shutting down AHU-1 Wednesday 11:00 for damper repair',
    description: adf('Damper actuator failed.'),
    expect: { status: 'conflict', conflicts: ['ahu1-hours'], touched: ['AHU-1'] },
  },
  {
    id: 'wo-synonym', level: 'desired',
    summary: 'Turn off AHU-1 at noon to replace the VFD',
    description: adf('VFD replacement, two hours.'),
    expect: { status: 'conflict', conflicts: ['ahu1-hours'], touched: ['AHU-1'] },
  },
  {
    id: 'wo-tag-nohyphen-near', level: 'desired',
    summary: 'Power off AHU10 for motor inspection',
    description: adf('A different air handler: the staff room unit.'),
    expect: { status: 'clear', conflicts: [], touched: [] },
  },
];
