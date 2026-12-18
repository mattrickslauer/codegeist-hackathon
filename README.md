# Walkdown

**Every decision about a building, pinned to the equipment it governs, enforced on every work order.**

*"RTU-1 must not be shut down on weekdays between 06:00 and 19:00. It's the only air supply for four floors."* Someone decided that, for a good reason. Three months later a different shift opens a Jira work order: *"Shut down RTU-1 Tuesday 10:00 for coil cleaning."* Nobody remembers the decision, and the reason never reached the system where work is planned.

Walkdown is a Forge app for Jira and Jira Service Management. It keeps the decisions made about a site's equipment, shows them on the building's 3D model, and **checks every work order against them**. A work order that contradicts a standing decision is flagged on the work order itself, and can't start until someone reaffirms the decision, supersedes it (with an approver), or withdraws the work.

> Built for **Atlassian Codegeist 2026**. This repository is the full source. [Status](#status) lists exactly what works today and what's still in progress.

---

## Try it in five minutes (judges: start here)

**You need:** a Jira Cloud site where you're a site admin, with Jira Service Management (the free Codegeist developer site has it). Nothing else: no external services, no API keys.

1. **Install:** open the [install link](https://developer.atlassian.com/console/install/0fa45447-08dc-430d-93a1-8501bd630d9d?signature=AYABeEUtioiIBTx6Qbd9HywqzjEAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBJhl3r2wertNOK%2FIfRhzF8wAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDGyEHIsAy2b5IHUC5QIBEIA78B%2BBakTAIBCSWobn5gEhsmC57yZXNEZXfFev%2BOZyk7pnTcNMgU9kGVGA2xqcsmw0qPDn0dkgmTEwIL8AB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgGAUZrjSb2U%2FI1IYl%2BIS26TAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQM0QmK44TQZp3AAgDqAgEQgDvfi0VcMWRQXZaFvvlkDFvbp%2FftSUpqDQknKCNyFhlwPM5YVBq0pSYsXEAecTYJ1%2FfAWbNvr%2F7DdBW%2FrQAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAfjTu7CLLaJPDPZPh7asjccAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAz01Wlgr5%2ByZgcLS%2FACARCAO%2F50twsjILAsBnsBaY5LIdq3r%2B5PKw%2BtrGffLlP1S56cO9m5lhYBLqmsFSB67j5vA1Pjqy%2FufJZRMmY7AgAAAAAMAAAQAAAAAAAAAAAAAAAAAIQEGNuVxES0VL3Co%2B3Kmrj%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADLqI9j3w%2Fgo5NCmydVr3OU39X%2F7AcNvZVl2muoc%2BiP1NtMmTV2qyw0bdkD2FEvYyFVJKAnA0W%2FlgDo%2BMkezDayLcWI%3D&product=jira), choose your site and **Jira**, and accept.
2. **Open Walkdown:** in Jira, **Apps → Walkdown**.
3. **Click _Explore the sample building_.** In about 15 seconds Walkdown creates its own space, *Walkdown sample – Example Office Building* (key `WKD`), records three standing decisions about the building's rooftop plant, files four sample work orders and turns on enforcement. None of your existing spaces are touched. If a step fails, the button reads *Finish setting up the sample building*: clicking it again finishes the same sample, never a second one. If you aren't a Jira admin, Walkdown says enforcement isn't on: work orders are still flagged, but Jira won't stop them starting.
4. **See what needs attention:** the Building view opens on the 3D model. Every unit a blocked work order touches shows **blocked**; the left panel lists the blocked work orders. Click **RTU-1** for its card: decisions, the work order blocking it, and its power chain.
5. **Open a blocked work order** (e.g. *Shut down RTU-1 Tuesday 10:00 for coil cleaning*). In the right-hand column, **Walkdown** shows **Can't start**; expand it to see the decision, why it exists, and the words that triggered it. Try **Start**: Jira refuses, quoting the decision.
6. **Resolve it:** choose **Reaffirm** (say why), **Supersede** (propose a new decision; as the site's creator you are its approver, so approve it under **Decisions**), or **Withdraw** (edit the work order so it no longer shuts the unit down). The work order is released.
7. **Make your own:** create any work order in the `WKD` space, for example *"Power off RTU1 for a motor check"* or *"Lock out RTU 1 to swap the belts"* (tags as people type them, and actions by their everyday synonyms, still match; *RTU-10* never matches *RTU-1*). It's checked as you save it. Then record a decision of your own (**Decisions → Record a decision**, any tag) and watch open work orders it affects get blocked within a minute, with no edits. **Withdraw** it from the same list (approvers only) and they're released.
8. **Your own building:** **Sites → New site**, link any Jira space, and record decisions on your own equipment tags. Optionally map its systems (**Building → Edit systems → Paste** a schedule) or upload a LiDAR scan (GLB) in **Settings**. Turn on enforcement for that space in **Settings → Enforcement** (Jira admin).

9. **Optional: Teamwork Graph.** As an organization admin, open *Atlassian Administration → Apps → Sites → your site → Connected apps → Walkdown → Connections → Connect*. Walkdown writes every decision into Teamwork Graph, linked to the work orders it blocks (**Settings → Teamwork Graph** shows the last sync). Then search Rovo for *RTU-1 shutdown*.

**Ask Rovo** (if Rovo is on for your site): open Rovo chat, pick the **Walkdown** agent, and ask *"What would a contractor need to know before replacing RTU-2 with a larger unit?"*

---

## How it works

### 1. A site, its building and its equipment
A **site** is a real place (a building, a plant) linked to the **Jira space** where its work orders live. The sample site is a real, anonymised five-storey office building:
- **3D model:** converted from the building's as-built IFC files. Every piece of equipment is a clickable object named by its tag (RTU-1, HWB-1…).
- **Equipment register:** the building's 28 pieces of rooftop plant (air handlers, condensing units, boilers, pumps, fans, elevators), with manufacturer, specs, what each unit serves and the drawing it came from, from the building's COBie handover data. (Mirroring it into **Jira Assets** works and is verified, but is a developer step today; the app reads the bundled register.)
- **Your own sites:** link any Jira space and use your own equipment tags. Map the building's systems by pasting a schedule, or upload a LiDAR scan (GLB, e.g. from Scaniverse on an iPhone or iPad Pro) as the 3D model.

### 2. Decisions about equipment
Click a unit in the model and record a decision about it:
- what was decided, and why
- which equipment it governs
- which actions it guards ("shut down", "isolate", "drain"). With no actions listed, *any* work on that equipment needs review.

Equipment with standing decisions shows **blue** in the model. Retiring a standing decision (withdrawing or superseding it) needs a **site approver**.

### 3. Every work order is checked
When a work order is created or edited in the linked space, Walkdown:
1. finds the equipment it mentions, the way people type tags: `RTU-1`, `RTU 1`, `RTU1` and `rtu-01` all match, and `RTU-10` never does
2. checks it against the site's standing decisions. Guarded actions match their everyday forms too: *shutting down*, *shut RTU-1 down*, *turn off*, *power down* all count as **shut down**, from a fixed, published list (`GUARD_SYNONYMS` in `forge/src/match.js`)
3. if it conflicts, marks the work order, colours the equipment **red** on the model, and posts **one** Jira comment that **@mentions the person who made the decision**, so they're notified the Jira way

When a decision is recorded, approved or withdrawn, the open work orders it affects are **re-checked automatically**: a new decision blocks them, a retired one releases them, with nobody editing anything.

The check is deterministic and explainable: no AI decides whether something conflicts, and the work order shows the exact words that triggered it.

### 4. Conflicts are resolved on the work order
Every work order in a linked space has a **Walkdown** section in its right-hand column, showing **Can't start** or **Clear to start** at a glance. Expanded, it shows the conflicting decision, its reason, the words that matched and the equipment (one click shows it on the building), with three choices:
- **Reaffirm:** the work is consistent after all. Say why; it's recorded.
- **Supersede:** propose a new decision. A **site approver** must accept it; then the old decision is superseded and the work order is released.
- **Withdraw:** change the work order. It's re-checked automatically.

**Enforcement:** one click in **Settings → Enforcement** (Jira admin) adds Walkdown's workflow validator to every transition into a work status (*In Progress*, *Work in progress*) in the space's workflows, and lists exactly which. A conflicting work order then **can't start**: Jira refuses the transition and quotes the decision. Holding states (*Pending*, *Waiting for customer*) are left alone. Blocked work orders are searchable in Jira: `walkdownStatus = conflict`.

---

## Built on Atlassian

| | What Walkdown uses it for |
|---|---|
| **Forge** | The whole app: Custom UI (React + three.js), functions, the issue-event trigger, an async-events queue for re-checks, Forge storage (KVS, with atomic writes so a conflict is announced once) and Object Store for scans. No external backend; the app is eligible for *Runs on Atlassian* |
| **Jira / Jira Service Management** | Work orders; the Walkdown section on every work order (issue context, with a dynamic status lozenge) and issue panel; the workflow validator, attached from the app; the JQL-indexed issue property; comments with mentions; a sample space created on first run |
| **Rovo** | The **Walkdown** agent and its `get-equipment-context` action, also exposed as an MCP tool (`rovo:mcp`) |
| **Teamwork Graph** | A connector writes every decision into the graph as a work item linked to the work orders it blocks, so Rovo Search, Rovo Chat and agents can find *what's already been decided*. Optional: an org admin connects it once |
| **Jira Assets** | Optional mirror of the site's equipment register (schema *Walkdown*: Site → Level → Equipment) |

---

## Status

Honest as of this commit. Every ✅ row is exercised by the scenario suite in `e2e/` against real Jira, or verified by hand on the dev site where noted.

| Capability | State |
|---|---|
| One-click sample: its own space, three standing decisions, four work orders, enforcement on | ✅ working (`e2e/judge-path.mjs`, about 12 s) |
| Sites linked to a Jira space; your own equipment tags | ✅ working |
| 3D Building view: what needs attention, equipment cards, blue (decisions) / red (blocked) | ✅ working |
| Decisions: record, supersede with approval, withdraw (approver only) | ✅ working |
| Check on work-order create and edit; tag and action variants; one comment with @mention | ✅ working (`e2e/run.mjs`: 24/24 core, 7/7 expected-behaviour scenarios) |
| Re-check of open work orders when decisions change | ✅ working |
| Walkdown section with *Can't start* / *Clear to start* on every work order; reaffirm / supersede / withdraw | ✅ working |
| Enforcement from Settings: validator on every work transition; conflicting work refused, clear work starts | ✅ working |
| Building context graph: each unit's power chain (panel, breaker, wire size, disconnect), what it serves and what holds it up, every fact labelled as-built or **illustrative** | ✅ working on the sample building. The electrical and structural parts are an **illustrative** design derived from the real equipment ratings (see `samples/bim/exb/README.md`) |
| **Systems editor**: map pipes, valves, pumps, panels and breakers by pasting a schedule, clicking to connect, or adding the next valve in a run; 3D, schematic and table views; every typed value labelled *Entered* with who and when; undo and history | ✅ deployed |
| **What if?**: what loses supply if something fails (redundancy and closed valves respected), as an animated wave, and an isolation plan with the standing decisions affected | ✅ deployed. Isolation plans are checks for a licensed professional, not a lockout/tagout procedure |
| LiDAR scan upload as a site's 3D model | ✅ working |
| Rovo agent "Walkdown" + `get-equipment-context` action ("What would a contractor need to know before replacing RTU-2?") | ✅ verified in Rovo chat on the dev site (5 of 5 test questions) |
| Teamwork Graph connector: decisions as graph objects linked to the work orders they block; Settings shows connection and last sync | ✅ connected on the dev site: 12/12 decisions written (2026-12-16); Rovo search visibility being verified |
| The same action as an MCP tool for external agents | ✅ verified 2026-12-17 from an external MCP client (Claude Code via the Atlassian MCP server, development environment): `get-equipment-context` asked which site when several exist, then returned RTU-1 with provenance and its standing decision |
| Equipment register mirrored into Jira Assets | ◐ import verified; a developer step, not in the product UI |
| Public install link | ✅ production 4.2.0 deployed 2026-12-17 (same code as development 8.4.0) |
| Contractor closeout with photos; incident replays | ⏳ designed (`docs/ARCHITECTURE.md` §6.7–6.8), not built |

---

## Repository

| Path | What |
|---|---|
| `forge/` | The Forge app: `manifest.yml`, backend in `src/`, Custom UI in `static/workspace/` |
| `forge/test/`, `forge/static/workspace/test/` | Unit tests (`npm test` in each) |
| `e2e/` | Scenario suite: drives the real app in real Jira with a fake clinic's data and the judge's first-run path (see `e2e/README.md`) |
| `docs/ARCHITECTURE.md` | Architecture, every module, function, storage key and permission, plus what we learned on the way |
| `samples/bim/exb/` | The sample building: anonymised as-built IFC4 + COBie, generated from its record drawings |
| `samples/scans/` | Real LiDAR scans (Scaniverse, iPhone 17 Pro) used in development |
| `scripts/` | `build_exb_seed.py` (COBie → equipment seed), `build_exb_model.py` (IFC → 3D model, IfcOpenShell) |

### Develop
```bash
npm install                                   # Atlassian Forge CLI (pinned)
cd forge && npm install && npm --prefix static/workspace install
npm test                                      # check logic
npm run deploy                                # build UI + deploy to the development environment
```
Rebuild the sample data:
```bash
python3 -I scripts/build_exb_seed.py
python3 -m venv .venv-bim && .venv-bim/bin/pip install ifcopenshell==0.8.5
.venv-bim/bin/python -I scripts/build_exb_model.py
```

### Credits
- The sample building's as-built IFC and COBie were produced from its record drawings by our project partner's *AsBuilt* pipeline and are used with permission. The building is deliberately anonymised: no name, address or owner appears anywhere.
- 3D rendering with [three.js](https://threejs.org); IFC conversion with [IfcOpenShell](https://ifcopenshell.org).

*Walkdown records and surfaces decisions. It does not replace a site's safety, engineering or Management of Change sign-off.*
