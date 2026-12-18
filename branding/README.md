# Branding

The product's name, words, colours, mark and media rules. Everything public (the app UI, the README, the product page, the video and the screenshots) takes its copy and look from here.

## Name

**Walkdown.** A *walkdown* is the site walk an engineer or contractor does before starting work, to see what's really there and what it affects. Walkdown brings that knowledge to where the work is planned: every decision about a building, pinned to its equipment, and checked on every work order.

## Positioning

- **One line:** Every decision about a building, pinned to the equipment it governs and enforced on every Jira work order.
- **For:** facilities and building operations teams (facilities managers, building engineers and maintenance technicians) and the contractors who work on their equipment.
- **The problem, in their words:** "Nobody told the night shift that RTU-1 can't go down on weekdays." Decisions about equipment live in emails, meeting notes and people's heads. The work lives in Jira.
- **What it does:**
  1. Standing decisions about equipment, with the reason, the actions they guard and an approver to retire them.
  2. Every work order checked against them, with conflicting work blocked from starting in Jira.
  3. The building in 3D, as a schematic and as a table: power chains, what each unit serves, what holds it up, and what fails if something does.
  4. A Rovo agent, an MCP tool and a Teamwork Graph connector, so what's been decided reaches people and agents outside the app.
- **Category:** Apps for Specialized Industries (facilities and building operations).

## Voice

- **Plain, specific, trade-literate.** Say "250 A breaker" and "250 kcmil feeder", not "electrical components".
- **Honest about data.** Every number has a source. Illustrative data is always labelled as such: in the UI, by the agent, and in the video.
- **Checks, not conclusions.** The product lists what a licensed professional should verify. It never gives engineering sign-off or prices.
- **Short sentences, no filler.** Avoid hype words such as "revolutionary", "AI-powered" and "seamless". Show the proof instead.

## Colour

The app follows the Atlassian Design System tokens, so it matches Jira in light and dark. Product meaning sits on top:

| Meaning | Token (fallback) | Used for |
|---|---|---|
| Brand / standing decision | `--ds-background-brand-bold` (#0C66E4) | Mark, primary buttons, equipment with standing decisions (blue in the 3D model) |
| Blocked / conflict | `--ds-background-danger-bold` (#C9372C) | Blocked work orders and the equipment they touch (red), *Panel near capacity* |
| As-built | success lozenge | Facts from the record drawings |
| Illustrative | default (grey) lozenge | Sample data that fills a gap in the record |
| As-installed | information lozenge | Facts from an accepted contractor closeout |
| Entered | discovery (purple) lozenge | Values typed or pasted in by the site team, with who and when |
| Systems (3D / schematic) | `forge/src/graphSchema.js` `SYSTEMS` | One colour per building system (power yellow, chilled water blue, heating hot water orange…); failure red, isolation amber |

## Mark

- **The Walkdown mark:** a trace walking down from its source, through a junction, to a rooftop unit. It is white on brand blue #0C66E4, in a rounded square on a 24 × 24 grid.
- **Files:** the source is `branding/marks/walkdown-mark.svg`. The same file ships as `forge/static/workspace/public/walkdown-icon.svg`, the work order panel icon. PNG exports at 16, 24, 48 and 128 px sit alongside it; regenerate them with `magick -background none -density 1200 walkdown-mark.svg -resize 128x128 walkdown-128.png`.
- **Rules:** keep it legible at 16 px, use a single colour plus white, and never combine it with third-party logos.

## Media rules

- **No third-party trademarks or copyrighted music** in the video. Equipment manufacturer names appear in the data because they're on the drawings, but they never feature in titles, thumbnails or voice-over.
- **The sample building stays anonymous:** no name, address, owner or people. See `samples/bim/exb/README.md`.
- **Never show illustrative data without its label.** Screenshots must show the *Illustrative* lozenges, or be captioned as illustrative.
- **Screenshots** are real interactions with the sample building, never mock-ups, at 1920 × 1080 or 1600 × 900. Every image on the product page was captured from the running app (`site/capture/`).
