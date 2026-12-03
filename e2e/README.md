# Walkdown scenario suite

Tests the **real app in real Jira with fake data**: creates a test space, a fake site (*Riverside Clinic*, its own equipment tags, no Assets, no sample building), standing decisions and realistic work orders, then checks every result Walkdown promises:

| Group | What it proves |
|---|---|
| A. Detection | Each work order is checked on create; whole-tag matching (AHU-1 ≠ AHU-10); tags as people type them (AHU 1, AHU1); guarded actions, their inflections and synonyms (shutting down, turn off); description-only and formatted text; two decisions at once |
| B. Notification | Exactly one comment per conflict, @mentioning the decision's author; no repeat on edit |
| C. Resolution | Withdraw by editing; reaffirm; supersede with approval (proposal alone doesn't release; approval does, and supersedes the old decision) |
| D. Decision changes | A new decision blocks open work orders; a withdrawn one releases them, with no edits |
| E. Manual equipment | Tagging equipment by hand applies its decisions |
| F. Scope | Work orders in spaces no site is linked to are untouched |
| G. JQL | `walkdownStatus = conflict` finds exactly the blocked work orders |
| H. Enforcement | Settings → *Block conflicting work from starting* updates the workflows; a conflicting work order is refused; a clear one still starts |

`core` scenarios are what Walkdown promises; `desired` ones are what a coordinator would reasonably expect. Both pass as of v7.0.0 (2026-12-03): **core 25/25, desired 7/7**.

## Run
1. Start a browser with remote debugging, using a profile logged in to the site as a **site admin**:
   ```bash
   chromium-browser --headless=new --user-data-dir=$HOME/.cache/walkdown-capture/profile \
     --remote-debugging-port=9333 https://one-atlas-uyqa.atlassian.net/jira
   ```
   (Log in once with a visible browser on the same profile if the session has expired.)
2. Deploy the **development** build (`cd forge && npm run deploy`). It exposes `window.__walkdownTest` (resolver access for the suite); production builds never do.
3. `cd e2e && npm install && node run.mjs`. The report goes to `reports/latest.md` (git-ignored: it holds account ids).

The suite creates space **WDT** (*Walkdown Test – Riverside Clinic*) the first time. At the start of every run it deletes WDT's work orders and its own `E2E …` sites, and it refuses to run if WDT belongs to anything else. One throwaway work order is created and deleted in another software space to test scope.

Environment: `WALKDOWN_SITE`, `WALKDOWN_ENV_ID` (default: development), `WALKDOWN_CDP` (default `http://127.0.0.1:9333`), `WALKDOWN_TEST_SPACE` (default `WDT`).

## The judge's path
`node judge-path.mjs [--keep]` runs **Explore the sample building** exactly as the button does: its own space (`WKD`), the sample building's decisions, four sample work orders, enforcement. Then it checks three are blocked, one is clear, a blocked one can't *Start*, and Settings shows enforcement On. It deletes its sample site afterwards unless `--keep`. 10/10 as of v7.1 (about 12 s from click to ready).

## Tools
- `shot.mjs <path> <out.png> [waitMs] [--click "Text" waitMs]`: screenshot a Jira page or the app (clicks inside app iframes too). `SHOT_HEIGHT` sets the viewport height.
- `inspect-workflow.mjs <SPACE>`: a space's workflows, transitions into work statuses and their validators.
- `try-enforce.mjs <SPACE> [--apply]`: the app's enforcement planner against a space; dry-run validation by default.
- `probe.mjs`: is the browser logged in; lists spaces and issue types.
