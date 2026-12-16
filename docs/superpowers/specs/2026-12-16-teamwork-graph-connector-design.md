# Teamwork Graph connector: decisions into the graph (design, 2026-12-16)

## Why
The Codegeist brief describes Teamwork Graph as the organisation's memory of "what's already been decided". Walkdown's decisions are exactly that. Writing them into the graph makes them findable from Rovo Search, Rovo Chat and any Rovo agent, linked to the Jira work orders they govern, with no Walkdown screen open. It also qualifies the app for the Teamwork Graph bonus.

## Goals
- Every Walkdown decision (all statuses, so history is kept) is an object in Teamwork Graph, linked to the work orders it blocks and the work order it came from.
- Changes reach the graph without anyone doing anything: on record / approve / withdraw, when a new conflict is announced, and an hourly full sync as a safety net.
- Settings shows whether the graph is connected and when it last synced.

## Non-goals / anti-goals
- No reading from the Teamwork Graph API (Preview, org-admin consent, weaker demo).
- **Must not change anything when no connection exists.** A judge who never connects sees today's app; no graph call is made.
- No per-user permission replication: objects are visible to everyone on the site (`ATLASSIAN_WORKSPACE`). Decisions are site-level facility facts; the README says so.

## Approach (chosen: connector)
- Alternatives considered: read-only API (needs org-admin consent at install, curated queries only, weak demo); both (no time). Connector picked by the user on 2026-12-16.
- Object type `atlassian:work-item`, subtype `other` (there is no "decision" type; work-item has the fields that fit: description = why, status, createdBy, owners, workItemProject, associations to Jira issue keys).
- `graph:connector` module with no admin form; `onConnectionChange` stores `connectionId` in KVS (`twg:connection:<id>`). On connect, a full sync is queued.
- Sync runs on the existing `walkdown-recheck` queue (event `{ twgSync: { siteId? } }`), so resolvers stay fast. Deleting a site deletes its decisions from the graph.
- URL of each object: the site's Building view in Jira, focused on the decision's first equipment tag.

## Left to the builder
Exact manifest fields are validated by `forge lint`; object validation errors come back in `results.rejected` and are logged and shown in Settings.
