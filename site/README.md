# walkdown.mattrickslauer.com

The app's public pages, linked from the Forge developer console (*Distribution → App details*):

| Field | URL |
|---|---|
| Customer support contact | https://walkdown.mattrickslauer.com/support/ |
| Privacy policy | https://walkdown.mattrickslauer.com/privacy/ |
| Terms of service | https://walkdown.mattrickslauer.com/terms/ |

`public/` is plain HTML and CSS: no build, no cookies. Every page loads the tally tag (`t.mattrickslauer.com/t.js`, site `walkdown`); links marked `data-tally="<event>"` are captured on click (`install_click`, `how_click`, `source_click`, `support_issue_click`, `demo_start`). If you change what is counted, update the "This website" section of `public/privacy/index.html`. Support goes to GitHub issues on this repo because mattrickslauer.com has no inbound mail.

**Keep the privacy policy true.** It lists exactly what the app stores (account IDs only as personal data, Forge KVS and Object Store, no egress). If a change adds storage, egress, a scope or a log line with user content, update `public/privacy/index.html` in the same commit as `docs/ARCHITECTURE.md`.

**The guest demo.** The frame at the top of the home page is the app itself: `forge/static/workspace` built with `npm run build:demo`, which swaps `@forge/bridge` for `src/dev/demoBridge.js`. It runs the sample building, its three decisions and four work orders in the browser with the backend's own pure modules (the check, the graph engine), so recording or withdrawing a decision really re-checks the work orders. Anything that needs Jira (enforcement, opening a work order, new sites, uploads, Teamwork Graph) opens an *Install on Jira* prompt. It loads only on wide screens with WebGL; elsewhere the recorded clip stays. The build lands in `public/demo/` (git-ignored); `deploy.sh` builds it. To try it locally: `npm run dev:demo` in `forge/static/workspace`.

Deploy (stack `walkdown-site`, us-east-1; uses the shared `*.mattrickslauer.com` certificate and the Route 53 zone in the same account):

```bash
./site/infra/deploy.sh
```
