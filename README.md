# Walkdown

**Every decision about a building, pinned to the equipment it governs and enforced on every Jira work order.**

[Install on your site](#try-it-in-five-minutes-judges-start-here) · [Product page with a guest demo](https://walkdown.mattrickslauer.com) · [Architecture](docs/ARCHITECTURE.md)

![The sample building in Walkdown: RTU-1 is blocked by a work order that conflicts with a standing decision, and the north roof panel is near capacity](site/public/media/hero.webp)

*"RTU-1 must not be shut down on weekdays between 06:00 and 19:00. It's the only air supply for four floors."*

Someone decided that, for a good reason. Three months later a different shift opens a Jira work order: *"Shut down RTU-1 Tuesday 10:00 for coil cleaning."* Nobody remembers the decision, and the reason never reached the system where the work is planned. Four floors lose their air on a Tuesday morning.

Buildings run on decisions like this: which unit can't go down during occupied hours, which breaker feeds the server room, which valve must stay open. They live in emails, meeting notes and people's heads. The work lives in Jira.

**Walkdown puts the two in the same place and has Jira enforce the decisions.** It is a Forge app for Jira and Jira Service Management. It records the decisions made about a site's equipment, shows them on a 3D model of the building, and checks every work order against them. A work order that contradicts a standing decision is flagged on the work order itself. It **can't start** until someone reaffirms the decision, supersedes it with an approver's sign-off, or withdraws the work.

> Built for **Atlassian Codegeist 2026** · Category: **Apps for Specialized Industries** (facilities and building operations)

---

## Why Walkdown

- **Jira enforces it.** This isn't a reminder or a dashboard. Walkdown attaches a workflow validator to the transitions into a work status, so Jira itself refuses to start conflicting work and quotes the decision that blocks it.
- **It explains itself.** No AI decides whether something conflicts. The check is deterministic, and the work order shows the exact words that triggered it: *"This work order wants to **shut down** RTU-1."*
- **Nobody has to remember.** Recording, approving or withdrawing a decision re-checks every open work order it affects within a minute. Nobody has to edit anything.
- **It speaks the trade.** Tags match the way technicians type them (`RTU-1`, `RTU 1`, `rtu-01`, never `RTU-10`). So do actions (*power down*, *turn off*, *shut RTU-1 down*). Equipment comes with its power chain, the areas it serves and what holds it up.
- **The building is real.** The sample is an anonymised five-storey office building, built from real as-built IFC and COBie handover data. Every fact is labelled *As-built*, *Entered* (with who and when) or *Illustrative*.
- **It runs entirely on Atlassian.** Forge end to end: no external backend, no egress, no API keys. It is eligible for *Runs on Atlassian*.

---

## Try it in five minutes (judges: start here)

**You need:** a Jira Cloud site where you're a site admin, with Jira Service Management (the free Codegeist developer site has it). Nothing else: no external services, no API keys.

1. **Install:** open the [install link](https://developer.atlassian.com/console/install/0fa45447-08dc-430d-93a1-8501bd630d9d?signature=AYABeEUtioiIBTx6Qbd9HywqzjEAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBJhl3r2wertNOK%2FIfRhzF8wAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDGyEHIsAy2b5IHUC5QIBEIA78B%2BBakTAIBCSWobn5gEhsmC57yZXNEZXfFev%2BOZyk7pnTcNMgU9kGVGA2xqcsmw0qPDn0dkgmTEwIL8AB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgGAUZrjSb2U%2FI1IYl%2BIS26TAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQM0QmK44TQZp3AAgDqAgEQgDvfi0VcMWRQXZaFvvlkDFvbp%2FftSUpqDQknKCNyFhlwPM5YVBq0pSYsXEAecTYJ1%2FfAWbNvr%2F7DdBW%2FrQAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAfjTu7CLLaJPDPZPh7asjccAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAz01Wlgr5%2ByZgcLS%2FACARCAO%2F50twsjILAsBnsBaY5LIdq3r%2B5PKw%2BtrGffLlP1S56cO9m5lhYBLqmsFSB67j5vA1Pjqy%2FufJZRMmY7AgAAAAAMAAAQAAAAAAAAAAAAAAAAAIQEGNuVxES0VL3Co%2B3Kmrj%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADLqI9j3w%2Fgo5NCmydVr3OU39X%2F7AcNvZVl2muoc%2BiP1NtMmTV2qyw0bdkD2FEvYyFVJKAnA0W%2FlgDo%2BMkezDayLcWI%3D&product=jira), choose your site and **Jira**, and accept.
2. **Open Walkdown:** in Jira, **Apps → Walkdown**.
3. **Click _Explore the sample building_.** In about 15 seconds Walkdown sets up the sample:
   - creates its own space, *Walkdown sample – Example Office Building* (key `WKD`);
   - records three standing decisions about the building's rooftop plant;
   - files four sample work orders;
   - turns on enforcement.

   None of your existing spaces are touched. If a step fails, the button reads *Finish setting up the sample building*; clicking it again completes the same sample and never creates a second one. If you aren't a Jira admin, Walkdown tells you enforcement isn't on: work orders are still flagged, but Jira won't stop them starting.
4. **See what needs attention:** the Building view opens on the 3D model. Every unit that a blocked work order touches shows **blocked**, and the left panel lists the blocked work orders. Click **RTU-1** for its card: its decisions, the work order blocking it, and its power chain.
5. **Open a blocked work order** (for example *Shut down RTU-1 Tuesday 10:00 for coil cleaning*). In the right-hand column, **Walkdown** shows **Can't start**; expand it to see the decision, why it exists, and the words that triggered it. Try **Start**: Jira refuses and quotes the decision.
6. **Resolve it** with one of three choices; the work order is then released:
   - **Reaffirm:** say why the work is consistent after all.
   - **Supersede:** propose a new decision. As the site's creator you are its approver, so approve it under **Decisions**.
   - **Withdraw:** edit the work order so it no longer shuts the unit down.
7. **Make your own:** create any work order in the `WKD` space, for example *"Power off RTU1 for a motor check"* or *"Lock out RTU 1 to swap the belts"*. It's checked as you save it. Then record a decision of your own (**Decisions → Record a decision**, any tag). The open work orders it affects are blocked within a minute, with no edits. **Withdraw** it from the same list (approvers only) and they're released.
8. **Your own building:** **Sites → New site**, link any Jira space, and record decisions on your own equipment tags. You can map the building's systems (**Building → Edit systems → Paste** a schedule) or upload a LiDAR scan (GLB) in **Settings**; the two scans in [`samples/scans/`](samples/scans/) work. A Jira admin turns on enforcement for that space in **Settings → Enforcement**.

**Ask Rovo** (if Rovo is on for your site): open Rovo chat, pick the **Walkdown** agent, and ask *"What would a contractor need to know before replacing RTU-2 with a larger unit?"*

**Teamwork Graph** (optional, needs an organization admin): open *Atlassian Administration → Apps → Sites → your site → Connected apps → Walkdown → Connections → Connect*. Walkdown then writes every decision into Teamwork Graph, linked to the work orders it blocks. **Settings → Teamwork Graph** shows the last sync.

---

## What you get

### Conflicts stop on the work order, with the reason attached

![The Walkdown section on a blocked work order: the standing decision, why it exists, the matched words, and Reaffirm, Supersede or Withdraw](site/public/media/panel.webp)

Every work order in a linked space has a **Walkdown** section in its right-hand column, with a *Can't start* or *Clear to start* status visible at a glance. Expanded, it shows the conflicting decision, its reason, the words that matched and the equipment (one click shows it on the building). The person who made the decision gets **one** Jira comment that @mentions them, so they're notified the usual Jira way. Blocked work is searchable: `walkdownStatus = conflict`.

### Enforcement in one click

![Settings → Enforcement lists every transition into a work status that Walkdown will guard, per workflow](site/public/media/enforcement.webp)

**Settings → Enforcement** (Jira admin) adds Walkdown's workflow validator to every transition into a work status (*In Progress*, *Work in progress*) in the space's workflows. Before you confirm, it lists exactly which transitions it will guard. Holding states (*Pending*, *Waiting for customer*) are left alone, and the change is validated by a dry run before anything is written.

### The building, and what depends on what

![What if the main switchboard fails? 105 components lose supply, each one listed; electrical data labelled illustrative](site/public/media/whatif-msb.webp)

- **3D, Split, Schematic and Table views** of one building graph: equipment, panels, breakers, feeders, pipes, valves, served areas and structural supports.
- **Blue** marks units with standing decisions and **red** marks units with blocked work. The *Need attention* list is computed from each site's own data.
- **What if it fails?** shows what loses supply as an animated wave, taking redundancy and closed valves into account.
- **How to isolate** lists the first switch or valve on every path, the side effects, and the standing decisions affected. It is a check for a licensed professional, not a lockout/tagout procedure.
- **Edit systems** lets you map your own building:
  - paste a valve or panel schedule from a spreadsheet;
  - click to connect, or add the next valve in a run;
  - every typed value is labelled *Entered* with who and when, with undo and history.

### Rovo, MCP and Teamwork Graph

<img src="site/public/media/rovo-still.webp" alt="The Walkdown agent in Rovo chat: RTU-2's power chain, each value with its source and labelled illustrative" width="360" align="right">

- **Rovo agent "Walkdown"** answers questions about a unit from the site's own facts: its power chain, panel load, curb capacity, served areas and standing decisions. It cites each fact's source, says *illustrative* where it applies, and frames knock-on work as checks for a licensed professional. It declines to make up a rating or a price.
- **MCP:** the same `get-equipment-context` action is exposed through `rovo:mcp`, so agents outside Atlassian can use it. It has been verified from an external MCP client, in the development environment.
- **Teamwork Graph connector:** every decision (with its history) is written into the graph as a work item linked to the work orders it blocks. *What's already been decided* then lives in the organisation's graph, not only in the app.

<br clear="right">

---

## How it works

1. **A site** is a real place (a building, a plant) linked to the **Jira space** where its work orders live. It has an equipment register, a building graph, and optionally a 3D model or a LiDAR scan.
2. **A decision** records what was decided and why, which equipment it governs, and which actions it guards (*shut down*, *isolate*, *drain*). With no actions listed, *any* work on that equipment needs review. Retiring a standing decision needs a **site approver**.
3. **Every work order is checked** when it is created or edited:
   - Walkdown finds the equipment it mentions, by whole-tag matching.
   - It matches guarded actions, including their inflections and a fixed, published synonym list (`GUARD_SYNONYMS` in [`forge/src/match.js`](forge/src/match.js)).
   - It writes the result to a JQL-indexed issue property.

   Decision changes queue a re-check of the open work orders they affect, with a second pass to cover Jira's search-index lag.
4. **Jira enforces it:** an expression validator reads that property, so a conflicting work order can't move into a work status. The message quotes the decision.

The check is deterministic and fully explainable. Rovo helps people *understand* the building; it never decides whether work conflicts.

## Built on Atlassian

| | What Walkdown uses it for |
|---|---|
| **Forge** | The whole app, with no external backend: Custom UI (React 19 + three.js), functions, the issue-event trigger, an async-events queue for re-checks, a scheduled trigger, Forge KVS (with atomic writes, so a conflict is announced once) and Object Store for scans |
| **Jira / Jira Service Management** | Work orders; `jira:issueContext` with a dynamic *Can't start* / *Clear to start* lozenge and `jira:issuePanel`; the `jira:workflowValidator`, attached from the app; a JQL-indexed issue property; comments with mentions; a sample space created on first run |
| **Rovo** | The **Walkdown** agent and its `get-equipment-context` action, also exposed as an MCP tool (`rovo:mcp`) |
| **Teamwork Graph** | A `graph:connector` that writes decisions as work items linked to the work orders they block, with an hourly full sync. An org admin connects it once; nothing is sent until then |
| **Jira Assets** | Reads a site's equipment register live from Assets when the *Walkdown* schema (Site → Level → Equipment) is there, and otherwise uses the register bundled with the sample. The import that fills the schema works but has no screen in the app yet (see the roadmap) |

## Quality

- **141 unit tests** across the matching rules, sample setup, the graph engine (walk, impact, isolation, edits, import), Teamwork Graph mapping, workflow planning and UI state. Run `npm test` in `forge/` and in `forge/static/workspace/`.
- **A scenario suite in real Jira** ([`e2e/`](e2e/README.md)). It drives the deployed app against a fictional clinic's equipment and passes **31 of 31 scenarios** (24 core, 7 expected-behaviour). They cover detection, notification, all three resolutions, automatic re-checks, scope, JQL and enforcement. A separate script runs the judge's one-click path end to end in about 12 seconds.
- **Honest data.** Every value in the building graph carries its provenance and source. Illustrative data is labelled in the UI, by the agent and in this README.
- **Safe by default.** The app makes no egress, stores account IDs as its only personal data, never touches spaces it didn't create unless you link them, and needs Jira admin rights only to create the sample's space and to turn on enforcement. See the [privacy policy](https://walkdown.mattrickslauer.com/privacy/).

## Roadmap

- **Contractor closeout:** the contractor records what was actually installed, with original photos, in the JSM portal. Once a facilities approver accepts it, the building graph reflects the building as it is now.
- **Incident replays:** record a real outage as a replayable timeline on the model.
- **Jira Assets from the UI:** manage the equipment register in Assets from the app. The import itself already works.

Designs for each are in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md#7-roadmap).

---

## Repository

| Path | What |
|---|---|
| [`forge/`](forge/) | The Forge app: `manifest.yml`, backend in `src/`, Custom UI in `static/workspace/` |
| `forge/test/`, `forge/static/workspace/test/` | Unit tests |
| [`e2e/`](e2e/) | The real-Jira scenario suite and the judge's first-run path |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Modules, resolvers, storage, permissions, data model and lessons learned |
| [`samples/bim/exb/`](samples/bim/exb/) | The sample building: anonymised as-built IFC4 and COBie, plus the labelled illustrative design |
| [`samples/scans/`](samples/scans/) | Two real LiDAR scans (iPhone, Scaniverse) to try scan upload with |
| [`scripts/`](scripts/) | Data pipeline: COBie → equipment seed, IFC → 3D model, building graph generator |
| [`site/`](site/) | The product page, privacy policy, terms and support pages |
| [`branding/`](branding/) | Name, voice, colours and the Walkdown mark |

### Develop
```bash
npm install                                   # Atlassian Forge CLI (pinned)
cd forge && npm install && npm --prefix static/workspace install
npm test                                      # unit tests
npm run dev:mock --prefix static/workspace    # the UI locally, on an in-memory copy of the sample building
npm run deploy                                # build the UI and deploy to the development environment
```
Rebuild the sample data:
```bash
python3 -I scripts/build_exb_seed.py          # COBie + take-off → forge/src/seed/exb.json
python3 -I scripts/build_exb_graph.py         # + illustrative design → forge/src/seed/exb-graph.json
python3 -m venv .venv-bim && .venv-bim/bin/pip install ifcopenshell==0.8.5
.venv-bim/bin/python -I scripts/build_exb_model.py   # IFC → forge/static/workspace/public/models/exb.glb
```

### Credits
- The sample building's as-built IFC and COBie were produced from its record drawings by our project partner's *AsBuilt* pipeline and are used with permission. The building is deliberately anonymised: no name, address or owner appears anywhere.
- 3D rendering with [three.js](https://threejs.org); IFC conversion with [IfcOpenShell](https://ifcopenshell.org).

*Walkdown records and surfaces decisions. It does not replace a site's safety, engineering or Management of Change sign-off.*
