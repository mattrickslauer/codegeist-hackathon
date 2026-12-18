# Walkdown scenario suite

Tests the **real app in real Jira with fictional data**. The suite:
1. creates a test space and a fictional site (*Riverside Clinic*) with its own equipment tags, no Assets and no sample building;
2. records standing decisions and files realistic work orders;
3. checks every result Walkdown promises:

| Group | What it proves |
|---|---|
| A. Detection | Each work order is checked on create. Whole-tag matching (AHU-1 ≠ AHU-10); tags as people type them (AHU 1, AHU1); guarded actions with their inflections and synonyms (*shutting down*, *turn off*); description-only and formatted text; two decisions at once |
| B. Notification | Exactly one comment per conflict, @mentioning the decision's author; no repeat on edit |
| C. Resolution | Withdraw by editing; reaffirm; supersede with approval (a proposal alone doesn't release the work order, approval does, and it supersedes the old decision) |
| D. Decision changes | A new decision blocks open work orders; a withdrawn one releases them, with no edits |
| E. Manual equipment | Tagging equipment by hand applies its decisions |
| F. Scope | Work orders in spaces no site is linked to are untouched |
| G. JQL | `walkdownStatus = conflict` finds exactly the blocked work orders |
| H. Enforcement | *Settings → Block conflicting work from starting* updates the workflows; a conflicting work order is refused; a clear one still starts |

`core` scenarios are what Walkdown promises; `desired` ones are what a facilities coordinator would reasonably expect. Latest run: **core 24/24, desired 7/7.**

## Run
1. Start Chromium with remote debugging, using a profile logged in to your site as a **site admin** (log in once with a visible window if the session has expired):
   ```bash
   chromium-browser --headless=new --user-data-dir=$HOME/.cache/walkdown-capture/profile \
     --remote-debugging-port=9333 https://your-site.atlassian.net/jira
   ```
2. Deploy the **development** build (`cd forge && npm run deploy`). It exposes `window.__walkdownTest`, which gives the suite resolver access; production builds never do.
3. `cd e2e && npm install && WALKDOWN_SITE=https://your-site.atlassian.net node run.mjs`. The report is written to `reports/latest.md` (git-ignored, because it holds account ids).

The first run creates space **WDT** (*Walkdown Test – Riverside Clinic*). Every run starts by deleting WDT's work orders and its own `E2E …` sites, and it refuses to run if WDT belongs to anything else. To test scope, one throwaway work order is created and deleted in another software space.

| Environment variable | Default |
|---|---|
| `WALKDOWN_SITE` | the development site |
| `WALKDOWN_ENV_ID` | the development environment |
| `WALKDOWN_CDP` | `http://127.0.0.1:9333` |
| `WALKDOWN_TEST_SPACE` | `WDT` |

## The first-run path
`node judge-path.mjs [--keep]` clicks **Explore the sample building** exactly as a new user would. That creates its own space (`WKD`), the sample building's decisions, four sample work orders, and enforcement. The script then checks that:
- three work orders are blocked and one is clear;
- a blocked one can't *Start*;
- Settings shows enforcement on.

It takes about 12 s from click to ready, and passes 10/10. Unless you pass `--keep`, it deletes its sample site afterwards.

## Tools
- `shot.mjs <path> <out.png> [waitMs] [--click "Text" waitMs]`: screenshot a Jira page or the app. It also clicks inside app iframes. `SHOT_HEIGHT` sets the viewport height.
- `inspect-workflow.mjs <SPACE>`: a space's workflows, the transitions into work statuses, and their validators.
- `try-enforce.mjs <SPACE> [--apply]`: runs the app's enforcement planner against a space. It is a dry run by default.
