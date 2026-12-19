# Walkdown: architecture

How Walkdown is built: every module, resolver, storage key and permission, the data model, and what we learned building it on Forge. The pitch and the five-minute tour are in the [README](../README.md).

---

## 1. Principles

1. **Forge only.** No external backend, no egress, no CSP additions. The app is eligible for *Runs on Atlassian*.
2. **Deterministic enforcement.** Whether a work order conflicts with a decision is decided by fixed, published rules (`src/match.js`), never by a model. Every conflict records the exact words that matched.
3. **Jira does the enforcing.** The result lives in a Jira issue property. A workflow validator, a JQL index and the work order's own context panel all read it, so enforcement works the same way everywhere Jira does.
4. **Honest data.** Every fact in a building graph carries its provenance (`as-built`, `illustrative`, `as-entered`, `as-installed`) and a source. Illustrative data is never presented as as-built.
5. **Works from empty.** One click on a fresh site creates a complete, separate sample: its own space, decisions, work orders and enforcement. Nothing outside it is touched.
6. **The user's identity always comes from the Forge context,** never from a payload. Background work runs `asApp`; anything that changes Jira configuration runs `asUser`, so only someone with the right to do it can.

## 2. Overview

```mermaid
flowchart LR
  subgraph Jira
    WO[Work order<br/>create / edit] -->|avi:jira:*:issue| TR[trigger<br/>work-order-check]
    PROP[(issue property<br/>walkdown.check)]
    VAL[workflow validator<br/>expression] -->|reads| PROP
    JQL[JQL: walkdownStatus] -->|indexes| PROP
    CTX[issue context + panel] -->|reads| PROP
  end
  subgraph Forge
    TR --> CHECK[check.js + match.js]
    UI[Custom UI<br/>React 19 + three.js] -->|invoke| RES[resolver]
    RES --> CHECK
    RES -->|decision changed| Q[[queue walkdown-recheck]]
    Q --> RC[recheck.js] --> CHECK
    CHECK --> PROP
    CHECK -->|first conflict| CMT[comment @mentioning<br/>the decider]
    KVS[(Forge KVS<br/>sites, decisions, graphs)]
    OS[(Object Store<br/>LiDAR scans)]
    RES --- KVS
    RES --- OS
    ACT[Rovo action<br/>get-equipment-context] --- KVS
    TWG[graph:connector] --- KVS
  end
  ROVO[Rovo agent / MCP clients] --> ACT
  TWG --> TG[(Teamwork Graph)]
```

**Repository layout**
```
forge/                      Forge app root (run CLI commands here)
  manifest.yml              modules, resources, permissions
  src/                      backend: resolvers, the check, decisions, sites, graph engine, Rovo, Teamwork Graph
  test/                     backend unit tests (node --test)
  static/workspace/         Custom UI: Vite + React 19 → dist/ (built before deploy)
    src/systems/            the Building view: 3D, schematic, table, editor, what-if
    public/models/exb.glb   the sample building's 3D model (built from IFC)
    test/                   UI logic unit tests
e2e/                        scenario suite in real Jira, and the first-run path
samples/bim/exb/            anonymised as-built IFC4 + COBie, plus the illustrative design
samples/scans/              real LiDAR scans (GLB)
scripts/                    data pipeline: COBie → seed, IFC → GLB, seed + illustrative → graph
site/                       product page, privacy policy, terms, support
```

---

## 3. As built

### 3.1 Modules

| Module | Key | What it does |
|---|---|---|
| `jira:globalPage` | `walkdown-workspace` | The app (*Apps → Walkdown*): sites, the Building view, decisions, work orders, settings. Resource `workspace` → `static/workspace/dist`, function `resolver` |
| `jira:issueContext` | `walkdown-work-order-context` | The **Walkdown** section in every work order's right-hand column, titled *Decision check*. `dynamicProperties` → function `context-status` (`src/index.contextStatus`, asApp) shows a lozenge, *Can't start* (red; *Can't start · N decisions*) or *Clear to start* (green), and nothing when no site guards the space |
| `jira:issuePanel` | `walkdown-work-order-panel` | The same panel, addable from the work order's action row. Icon `walkdown-icon.svg` |
| `trigger` | `walkdown-work-order-trigger` | `avi:jira:created:issue`, `avi:jira:updated:issue`, `ignoreSelf: true` → function `work-order-check` (`src/index.onWorkOrderEvent`) → `checkWorkOrder` asApp. Errors are logged, never thrown |
| `consumer` | `walkdown-recheck-consumer` | Queue `walkdown-recheck` → function `recheck` (`src/recheck.js`, timeout 300 s). Re-checks after decision changes (§3.4) and carries Teamwork Graph syncs (§3.7) |
| `jira:workflowValidator` | `precedent-open-conflict-validator` | **Expression** validator, no function: passes when `walkdown.check` is absent or its `status` isn't `conflict`, otherwise fails with a message quoting the decision. Company- and team-managed spaces |
| `jira:entityProperty` | `walkdown-check-index` | Indexes `walkdown.check` for JQL: `status` → **`walkdownStatus`**, `siteId` → **`walkdownSite`** |
| `rovo:agent` | `walkdown-agent` | The **Walkdown** agent (§3.6) |
| `action` | `get-equipment-context` | GET action, inputs `tag` and optional `site` → function `actions` (`src/actions.js`) |
| `rovo:mcp` | `walkdown-mcp` | Exposes `get-equipment-context` to external MCP clients |
| `graph:connector` | `walkdown-decisions-connector` | Teamwork Graph connector, object type `atlassian:work-item`, no admin form; `onConnectionChange` → function `twg-connection` (§3.7) |
| `scheduledTrigger` | `walkdown-graph-sync` | Hourly full Teamwork Graph sync → function `twg-scheduled-sync`. A no-op when not connected |
| `objectStore` | `precedent-objects` | LiDAR scans (GLB), content-addressed |

Two keys keep the product's working title, *Precedent*: the validator, which is referenced by workflows already using it, and the Object Store, which holds stored scans. Renaming either would orphan live data, so both stay. Every user-visible name is *Walkdown*.

Runtime: `nodejs24.x`, arm64, 256 MB. `app.rovo` metadata is declared for `rovo:mcp`.

### 3.2 Resolver functions (Custom UI `invoke`)

**Sites and scans**

| Function | Input → output | Auth |
|---|---|---|
| `listSites` / `getSite` | → `Site[]` sorted by name / `{ id }` → `Site` | Any user |
| `createSite` | `{ name ≤80, description ≤500, space }` → `Site` (`createdBy` from context) | Any user |
| `updateSite` | `{ id, name?, description?, space? }` → `Site`. Moving a site to another space releases what it blocked in the old one and checks the new one | Any user |
| `deleteSite` | `{ id }` → `{ deleted }`. Also releases its blocked work orders, removes its decisions from Teamwork Graph and deletes its building graph. Scans are kept (content-addressed, may be shared) | Any user |
| `getScanUploadUrls` / `getScanDownloadUrls` | Called by the `objectStore` bridge. Signs PUT/GET URLs for `scans/` keys only | Any user |
| `addScanToSite` | `{ siteId, key, fileName }` → `Site` (≤ 50 scans; size read from storage) | Any user |

**The sample building**

| Function | Input → output | Auth |
|---|---|---|
| `ensureSampleSpace` | → `{ space, created }`: the sample's own space, key `WKD` (or `WKD2`/`WKD3` if taken), *Walkdown sample – Example Office Building*. Uses the JSM facilities template, else Jira business, else software. Reused when it exists | asUser (Jira admin) |
| `loadSampleBuilding` | `{ space }` → `{ site, decisions, graph }`: the site, three standing decisions (`SAMPLE_DECISIONS` in `src/sampleRules.js`) and its building graph. Reuses an existing sample site and adds only missing decisions | Any user |
| `seedSampleWorkOrders` | `{ siteId }` → `{ keys, statuses }`: four work orders (three conflicting, one clear), once per site, each checked directly | asUser |

**Decisions and work orders**

| Function | Input → output | Auth |
|---|---|---|
| `listDecisions` / `getDecision` | `{ siteId }` → `Decision[]` newest first / one decision | Any user |
| `createDecision` | `{ siteId, statement ≤300, reason ≤1000, equipment ≥1, guards, pin?, decidedAt? }` → a standing `Decision`. Queues a re-check | Any user (`decidedBy` from context) |
| `proposeSupersession` | `{ siteId, decisionId, statement, reason, issueKey? }` → `{ proposal, original }` | Must be able to see `issueKey` |
| `approveDecision` | → `{ approved, superseded, selfApproved, recheck? }`. The original becomes `superseded`; the work order that raised it is re-checked | Site approvers (default: the creator) |
| `withdrawDecision` | standing → `withdrawn`, proposed → `rejected`. Queues a re-check | Standing: approvers. Proposal: approvers or its proposer |
| `checkWorkOrder` | `{ issueKey }` → the `walkdown.check` value, or `{ status: 'unlinked' }` | Must see the issue; check runs asApp |
| `reaffirmConflict` | `{ issueKey, siteId, decisionId, reason ≥5 chars }` → re-checked value | `EDIT_ISSUES` on the work order |
| `setWorkOrderEquipment` | `{ issueKey, tags }` → re-checked value; writes `walkdown.equipment` | `EDIT_ISSUES` |

**Enforcement**

| Function | Input → output | Auth |
|---|---|---|
| `enforcementStatus` | `{ siteId }` → `{ state: on / off / nothing-to-guard / unavailable / no-space, report: [{ workflow, guarded, already, skipped? }] }` | asUser (reads workflows) |
| `enforceInWorkflows` | Same shape + `changed`. Adds the validator to every transition into a *work* status (In Progress category, named like progress / doing / implement / work); holding states such as *Pending* are left alone. Dry-runs `/workflows/update/validation`, then `/workflows/update`. The validator id is read from `/workflows/capabilities` because it differs per environment. Skips Jira's read-only built-in workflow. Idempotent | asUser: Jira admin (`manage:jira-configuration`) |

**Building graph**

| Function | Input → output | Auth |
|---|---|---|
| `getSiteGraph` | `{ siteId }` → `{ graph }` with `rev`, or `{ graph: null, canStartFromRegister }`. Seeds the sample building on first read | Any user |
| `startSiteGraph` | `{ siteId }` → a new graph, pre-filled from the site's equipment register when it has one | Any user |
| `editSiteGraph` | `{ siteId, rev, ops ≤ 500, label? }` → `{ graph, touched }`. All-or-nothing; refused if `rev` is stale ("someone else just changed…"). Logged with inverse ops for undo | Any user (`enteredBy` from context) |
| `undoSiteGraph` / `graphHistory` | Undo the newest undoable edit / list recent edits | Any user |
| `getEquipmentContext` | `{ siteId, tag }` → `{ source: 'graph' \| 'none', context? }`: power chain, panel load and siblings, served areas, connections, loop members, support, provenance summary | Any user |
| `getSiteEquipment` | `{ siteId }` → `{ source: 'assets' \| 'seed' \| 'none', equipment[] }`: a live Assets read asApp, falling back to the bundled register | Any user |

**Teamwork Graph**

| Function | Input → output | Auth |
|---|---|---|
| `graphStatus` | → `{ connected, connections, lastSyncAt?, accepted?, rejected?, error? }` for *Settings → Teamwork Graph* | Any user |
| `syncToGraph` | → `{ accepted, rejected }`, `{ skipped: 'not connected' }` or `{ error }` (*Sync now*) | Any user |

**Jira Assets mirror.** `assetsProbe`, `assetsSetup`, `assetsImportPlan` and `assetsImportStep` create the *Walkdown* schema (key `WALK`: Site → Level → Equipment) and import the sample register one object per call, which keeps each call under the 25 s limit. Setup runs asUser because it needs an Assets admin. There is no product screen for the import yet (see the roadmap); in a development build, a developer runs it through the test hook.

**Jira data read as the user.** The UI reads spaces and work orders with `requestJira` in `api.js`, so people only see what Jira already lets them see: `project/search` (space picker), `search/jql` with `properties: ['walkdown.check']` (Work orders tab) and `search/approximate-count` (counts on site cards).

### 3.3 The check

`src/check.js`, with the pure matching logic in `src/match.js` (unit-tested):

1. Find the sites whose linked space is the work order's project. If there are none, write a cleared, `unlinked` result over any previous one, so a work order is never left blocked by a site that no longer guards it.
2. **Touched equipment** = whole-tag matches in the summary and the ADF description, plus hand-set tags (`walkdown.equipment`). Tags match as people type them: `AHU-1` = `AHU 1` = `AHU1` = `ahu_1` = `AHU-01`, never `AHU10`, `AHU-1A` or `AHU-1-2`.
3. A **standing** decision conflicts when it governs touched equipment AND it has no guards or one of its guards appears in the text. A guard matches its inflections (*shutting down*, *isolated*), a split phrasal verb (*shut AHU-1 down*) and a fixed synonym table, `GUARD_SYNONYMS`: *turn off*, *switch off*, *power down* and *de-energize* count as *shut down*; *lock out*, *tag out* and *isolation* count as *isolate*.
4. Reaffirmed decisions (KVS `resolution:`) are listed as acknowledged, not blocking.
5. The result is written to `walkdown.check`, with `phrasesMatched: [{ guard, text }]` so the panel can quote the work order's own words.
6. On each **new** conflict, one Jira comment @mentions the decider. Jira sends *created* and *updated* for one new work order within milliseconds, so two checks can run at once. Each claims `notified:<issueKey>:<decisionId>` with KVS `keyPolicy: FAIL_IF_EXISTS` before commenting. If the comment fails, the claim is released so it's retried.

### 3.4 Re-checks

After a decision is recorded, approved or withdrawn, the recheck consumer finds the open work orders in the site's space that touch its equipment (by text, hand-set tags or last result) with one JQL search asApp, and re-checks them in batches of 20. A **second pass** 30 s later (`delayInSeconds`) searches again, because Jira's search index lags a brand-new work order by a few seconds. Deleting a site or moving it to another space queues `queueSpaceRelease`, which re-checks that space's `walkdownStatus = conflict` work orders.

### 3.5 Building graph, what-if and isolation

**Model** (`src/graphSchema.js`): 12 systems with overlay colours and 25 component types (electrical sources through dampers), each with attribute templates and units. Isolation devices declare which position stops flow: `closed` for a valve or damper, `open` for a breaker, disconnect or ATS. `normalisePosition` handles case, whitespace and synonyms ("off" means closed for a valve but open for a breaker).

**Connections:** `feeds` (power), `flowsTo` (pipe or duct, with size, material, length, insulation), `serves`, `protects`, `connects`, `controls`, `supportedBy`, `locatedOn`.

**Provenance:** every node, link and value carries `{ value, provenance, source }`. Typed values are `as-entered` with `enteredBy` and `enteredAt`. A derived fact takes the weakest provenance of its inputs.

**Edits** (`src/graphEdit.js`): `addNode`, `updateNode`, `removeNode` (with its links), `addLink`, `updateLink`, `removeLink`. A batch is all-or-nothing and returns its inverse, which is how undo works. Limits: 3,000 components, 6,000 connections, 230 KB per site (the KVS value limit is 240 KB).

**Import** (`src/graphImport.js`): pasted connection tables (From / To / System / Size / Material / Length…) and component tables (Tag / Type / System + any column as a value). It matches existing components by name or tag, guesses types from tag prefixes (`V-`, `CHWP-`, `PNL-`, `CB-`, `MSB`…) and never deletes.

**What if it fails?** (`src/graphImpact.js`): supply is a least fixpoint per supply kind: power (`feeds`), support (`supportedBy`, reversed), served (`serves`), and one kind per piped system (`flowsTo`). A component is supplied when, for every kind it receives, some upstream component of that kind is supplied. A rooftop unit therefore needs power *and* its curb, redundant pumps cover for each other, and a loop cut off from its source is correctly dead. A closed loop with no outside supply of its kind is its own source while it circulates. Impact = supplied before − supplied after, with hop depth for the animated wave. `unknown` is the gap between an optimistic run and a pessimistic one; the UI never presents it as safe.

**How to isolate:** the first isolation device on every upstream path, plus downstream valves on pipes (back-flow). Power is cut only by a breaker, disconnect or transfer switch, and pipes and ducts only by a valve or damper. A path that reaches a source or loops back with no device is reported as unisolated. `possibleSideEffects` lists what else loses supply. Every plan is labelled as a check for a licensed professional, not a lockout/tagout procedure.

**Needs attention** (`src/graphAttention.js`): one ranking shared by the list, the scene colours and the legend: blocked > awaiting approval > panel ≥ 80 % > standing decision. It is computed from each site's own data.

### 3.6 Rovo agent and MCP

The `get-equipment-context` action works as follows:
- **Resolves the site** in this order: the one linked to the Jira space the agent was opened from, else the only site with a graph, else the bundled sample. It asks *"Which site?"* when that is ambiguous.
- **Returns** the equipment's facts with provenance, built by the pure `contextForAgent()` (`src/graphKeys.js`). Every power-chain hop carries `via: { provenance, source }`, and panel load is reported as `{ value, provenance }`. The standing decisions about the unit are included.
- **Normalises the tag** with `src/tags.js` (`rtu 2` → `RTU-2`).
- **Handles bad input:** an unknown tag gets "no record" plus the real tags it resembles, and an empty tag gets "Equipment tag is required".

The agent prompt has these rules:
- answer only from action results;
- cite each fact's source and say *illustrative* inline where it applies;
- frame knock-on work (breaker, wire, disconnect, panel load, curb and roof-zone load, decisions) as checks for a licensed professional;
- decline to state a rating that isn't in the graph, or to give a price.

Verified in Rovo chat, and from an external MCP client in the development environment.

### 3.7 Teamwork Graph connector

- **Mapping** (`src/twgMapping.js`, unit-tested). Each decision, in every status so history is kept, becomes an `atlassian:work-item` (`subtype: OTHER`):
  - `displayName` = tags + statement;
  - `description` = why, guards, status and the work orders it blocks;
  - `createdBy` / `owners` = the decider and the approver;
  - `workItemProject` = the site's space;
  - `associations` = the work orders it blocks plus the one it came from;
  - `url` = the site's Building view, focused on its first tag;
  - permission `ATLASSIAN_WORKSPACE`.
- **Connecting.** It is inactive until an org admin connects it (*Administration → Apps → Sites → site → Connected apps → Walkdown → Connections → Connect*). `onConnectionChange` stores `twg:connection:<id>` and queues a full sync.
- **When it syncs.** Syncs run on the recheck queue (`{ twgSync: { siteId? } }`):
  - after a decision is recorded, proposed, approved or withdrawn, both at once and again 60 s later, when re-checks have settled which work orders it blocks;
  - 5 s after a new conflict;
  - on connect;
  - hourly.
- **Not connected.** `queueGraphSync` does nothing without a connection, so a site that never connects makes no graph call. Deleting a site deletes its decisions from the graph.

### 3.8 Storage

| Store | Keys | Contents |
|---|---|---|
| Jira issue property | `walkdown.check` | `{ version: 1, status: 'clear' \| 'conflict', siteId, summary, touched, conflicts, acknowledged, notified, checkedAt }`. Written by the check (asApp); read by the validator, the JQL index and the panel |
| Jira issue property | `walkdown.equipment` | `{ tags }`: equipment set by hand on the work order (normalised) |
| KVS | `site:<id>` | `{ id, name, description, space, scans, approvers, equipmentSource, sample?, model?, createdAt, createdBy, updatedAt }` |
| KVS | `decision:<siteId>:<id>` | `{ id, siteId, statement, reason, equipment, guards, pin, status: standing \| proposed \| superseded \| withdrawn \| rejected, supersedes, supersededBy, originIssueKey, decidedBy, decidedAt, approvedBy, approvedAt, createdAt, updatedAt }` |
| KVS | `resolution:<issueKey>:<decisionId>` | `{ type: 'reaffirm', reason, by, at }` |
| KVS | `notified:<issueKey>:<decisionId>` | Atomic claim: the decider was notified on this work order |
| KVS | `graph:<siteId>` | The site's building graph (`{ schemaVersion, building, nodes, links, rev, updatedAt, seededFrom }`; ≈ 88 KB for the sample) |
| KVS | `graphlog:<siteId>` | Recent edits, newest first: `{ rev, at, by, label, count, inverse, undone? }`, ≤ 40 entries and ≤ 180 KB |
| KVS | `sample-orders:<siteId>`, `sample-orders-progress:<siteId>` | The sample's work orders were filed (retry-safe) |
| KVS | `assets:model` | Cached Assets schema, type and attribute ids |
| KVS | `twg:connection:<id>`, `twg:status` | Teamwork Graph connection; last sync result for Settings |
| Object Store | `scans/sha256-<base64url digest>` | GLB scans, ≤ 200 MB each. Identical bytes give an identical key |

**Scan uploads never pass through a function.** The browser hashes each file (SHA-256), the resolver signs a pre-signed PUT, and the browser uploads directly to Object Store. Downloads use signed GETs the same way. Real phone scans are 15–25 MB, far above the 500 KB `invoke` limit.

### 3.9 Permissions

| Scope | Needed by |
|---|---|
| `read:jira-work`, `write:jira-work` | Reading work orders; writing `walkdown.check`, `walkdown.equipment` and comments |
| `manage:jira-configuration` | `enforceInWorkflows`, asUser: only a Jira admin can attach the validator |
| `storage:app` | Forge KVS |
| `read:servicedesk-request` | Finding the Assets workspace id |
| `read:`/`write:cmdb-schema`, `-type`, `-attribute`, `-object`, `read:cmdb-icon` | The optional Assets mirror. **No delete scopes:** Walkdown never deletes customer Assets data |
| `write:object:jira`, `read:object:jira`, `delete:object:jira` | Teamwork Graph connector |

Egress: none. CSP additions: none. Personal data stored: Atlassian account IDs only ([privacy policy](https://walkdown.mattrickslauer.com/privacy/)).

### 3.10 Frontend (`static/workspace/src/`)

| Component | Purpose |
|---|---|
| `App.jsx` | Picks the surface from `view.getContext()`: on a work order → `WorkOrderPanel`; otherwise the workspace (`/` → `SitesPage`, `/sites/:id?equipment=TAG` → `SitePage`). An error boundary means one bad value can't blank the app |
| `SitesPage.jsx` | Site cards with live open/blocked counts (JQL). First run: **Explore the sample building** and **Set up your own site**, with retry-safe progress (*Finish setting up the sample building*) |
| `SitePage.jsx` | Stat tiles (blocked, to approve, standing decisions, open work orders) and four tabs: **Building**, **Decisions**, **Work orders**, **Settings** (enforcement, scans, Teamwork Graph, approvers) |
| `systems/SystemsWorkspace.jsx` | The Building view: **Explore** (default) and **Edit systems** (`E`); views **3D**, **Split**, **Schematic**, **Table** over one graph and one selection; tag search (`/`); what-if and isolation panel with *Replay*. Edits are optimistic: `useSiteGraph.js` applies the same `applyOps` locally, saves in order and rolls back on error |
| `systems/ExplorePanels.jsx` | *Need attention* list, the unit card (status, blocking work orders, *What if it fails? / How to isolate / Trace*, decisions, power chain from the source with panel-load bar, served areas, supports), a data-driven *Try this* guide, and the legend |
| `systems/SystemsScene.jsx` | three.js scene: the model as an X-ray shell, components as glyphs, connections as tubes in their system colour with flow particles, the failure wave (0.32 s per hop) and isolation points |
| `systems/Schematic.jsx`, `TableView.jsx`, `Inspector.jsx`, `AddPanel.jsx`, `ImportDialog.jsx`, `layout.js` | Generated one-line schematic (layered, barycentre-sorted), tables, inspector, palette with next-tag suggestions (V-13 after V-12), paste-from-spreadsheet with live preview |
| `WorkOrderPanel.jsx` | The verdict band, detected equipment (each opens on the building), each conflict quoted with *Why* and the matched words, and **Reaffirm / Supersede / Withdraw** as cards that say what happens next |
| `SiteDecisions.jsx` | Decisions by status; approve, reject, withdraw; *Record a decision* with an equipment picker, guards and an optional pin on a scan |
| `cspSafeTextures.js` | GLTFLoader plugin that decodes embedded textures with `createImageBitmap(Blob)` instead of fetching a `blob:` URL (§5) |
| `dev/mockBridge.js` | `npm run dev:mock`: the whole UI locally on an in-memory sample building, running the same pure graph modules. Not in the Forge bundle |
| `dev/demoBridge.js` | `npm run build:demo`: the guest demo embedded on the product page. The same UI on the sample building, with the check (`match.js`) and the graph engine running in the browser; actions that need Jira open an *Install on Jira* prompt. Built into `site/public/demo/`. Not in the Forge bundle |

The UI follows Atlassian Design System tokens, so it matches Jira light and dark. The Building view is a dark studio surface in both themes, so system colours read clearly on the 3D canvas.

### 3.11 The sample building

| Artifact | Built by | From |
|---|---|---|
| `forge/src/seed/exb.json` (equipment register, 28 units) | `scripts/build_exb_seed.py` | COBie + take-off CSVs in `samples/bim/exb/` |
| `forge/src/seed/exb-graph.json` (136 nodes, 187 links) | `scripts/build_exb_graph.py` | `exb.json` + the illustrative design in `samples/bim/exb/illustrative.json` |
| `forge/static/workspace/public/models/exb.glb` (≈ 260 KB, 165 objects) | `scripts/build_exb_model.py` (IfcOpenShell 0.8.5) | `EXB-ARC.ifc` + `EXB-MEC.ifc`; one glTF node per IFC product, `extras { tag, ifcClass, guid }` on equipment |

Graph invariants are tested in `forge/test/graph-seed.test.mjs`. The illustrative electrical design derives each breaker, feeder and disconnect from the units' **real** MOP/FLA ratings (NEC 240.6 standard sizes, NEC 310.16 75 °C copper). It includes two realistic tight spots: the north roof panel at 84 % and RTU-2's curb with about 11 % spare capacity.

---

## 4. Testing

- **Unit tests** (`npm test` in `forge/` and `forge/static/workspace/`), 141 in total:
  - matching, including tag and action variants;
  - sample setup rules (retry-safe space and decisions);
  - the graph engine: walk, impact, isolation, edits with inverses, import;
  - Teamwork Graph mapping, workflow planning, agent context and UI state.
- **Scenario suite in real Jira** (`e2e/run.mjs`). It creates its own space and a fictional clinic's site, then proves every promise through the deployed app: detection, notification, all three resolutions, re-checks on decision changes, manual equipment, scope, JQL and enforcement. Latest result: **24/24 core, 7/7 expected-behaviour.** Its first run found five defects the unit tests couldn't: the comment race, the validator not attached, no re-check on decision changes, missed spellings, and unchecked sample work orders.
- **First-run path** (`e2e/judge-path.mjs`): clicks *Explore the sample building* and checks that three work orders are blocked and one is clear, that a blocked one can't *Start*, and that Settings shows enforcement on. Takes about 12 s.

## 5. What we learned on Forge

- **Custom UI's CSP blocks `fetch(blob:)`** (`connect-src`). three.js `GLTFLoader` loads embedded textures that way, so scans rendered untextured. `cspSafeTextures.js` decodes the bytes directly, with no manifest CSP change, which keeps the app eligible for *Runs on Atlassian*.
- **Never set `"type": "module"` in the backend's `package.json`.** Forge's bundler then treats `src/` as strict ESM, `import Resolver from '@forge/resolver'` returns the module object, and the function fails with `out_namespaceObject is not a constructor`. The UI package can use it, because Vite handles it.
- **`ignoreSelf` also drops events from work orders the app files asUser.** So the sample's work orders are checked directly after they're filed.
- **Jira's search index lags a new work order by a few seconds.** Hence the second re-check pass.
- **Teamwork Graph ingestion** wants `schemaVersion: '2.0'` and an UPPERCASE `subtype`, unlike the SDK types and the documented examples. A bad field fails the whole `setObjects` call with a 400, not a per-object rejection.
- **Assets:** the app account can read and create objects but can't create schemas or types (403), so setup runs asUser. Reference types aren't reachable through `config/referencetype` with any app scope; learn their ids from existing attributes. Schema and type descriptions must stay under about 50 characters.
- **The workflow validator's id differs per environment.** Read it from `/workflows/capabilities` at run time; never hard-code it.
- **Never trust the shape of stored issue properties.** Every value read from Jira goes through `normaliseCheck` (`siteState.js`).
- **Don't name a React prop after an imported helper.** Shadowing turned a helper into a data object and crashed a card in production; the helper is now imported under another name.

## 6. Build and deploy

```bash
npm install                      # at the repo root: the pinned Atlassian Forge CLI (run it as `npx forge`)
cd forge && npm install && npm --prefix static/workspace install
npm test && npm --prefix static/workspace test
npm run lint                     # forge lint
npm run deploy                   # build the UI, deploy to development
npx forge install --upgrade      # only after a scope or permission change
```

## 7. Roadmap

### Contractor closeout
The contractor records what was actually installed, per part, with **original** photos (stored byte-for-byte, SHA-256 recorded), from the JSM customer portal (`jiraServiceManagement:portalRequestDetail`, `unlicensedAccess: [customer]`). A closeout can't be submitted until every changed part has a photo. A site approver accepts or rejects it. On acceptance the graph's values become `as-installed`, citing the work order and photos, so the next quote starts from the building as it is now. Portal calls check that the caller is the request's reporter or a participant, looked up asApp.

### Job scoping
A `scope-job(tag, jobType, newRatingAmps?, newWeightLb?)` action in which deterministic rules produce the knock-on items. A new rating above the breaker brings in the breaker, conductors and disconnect. Panel load over its rating brings in the panel. Extra weight brings in a structural check, and standing decisions become scheduling constraints. The rules decide the brief's content; Rovo only phrases it. The same brief is also shown on the work order, so it works without Rovo.

### Incident replays
An *incident* records `{ failed, timeline: [{ at, nodeId, event: failed \| isolated \| restored, note }], workOrders, photos }` with a snapshot of the affected subgraph, so later edits don't rewrite history. The scene and schematic replay it (the failure wave already exists). A site approver can publish a redacted, read-only replay through a revocable, expiring link.

### Jira Assets from the UI
Run the Assets mirror from site Settings, with links as reference attributes, kept in sync after accepted closeouts.

## 8. Key design decisions

| Decision | Why |
|---|---|
| Decisions enforced on work orders, inside Jira | The decision and the work have to meet where work is planned. A separate tool is one more place nobody checks |
| Deterministic matching with a published synonym table, not a model | The person blocked must be able to see exactly why. *Turn off* counts as *shut down* because the table says so |
| Custom UI (not UI Kit) for the workspace | WebGL needs a real DOM and canvas |
| App storage as the graph's source of truth; Assets as an optional mirror | Works on any site with no Assets licence or admin rights, and gives provenance a natural home |
| An illustrative electrical and structural design for the sample, derived from real ratings and always labelled | The as-built record has no electrical or structural connections; the demo needs them, and must never present invented data as real |
| The sample gets its own Jira space | A fresh site may have no service space, and the sample must never file work orders into someone's real space |
| One Building view per site, opening on *what needs attention* | A facilities manager should land on what needs action, on the building itself, not on an editor toolbar |
| Typed values get provenance `as-entered`, with who and when | Keeps the as-built / illustrative / as-installed promise when people type data in |
| A Teamwork Graph connector that writes decisions in | Decisions become part of the organisation's memory of what's already been decided, linked to the work they govern |
| The scenario suite in real Jira gates every deploy | Unit tests can't see races, index lag or workflow configuration; the suite found five real defects on its first run |
