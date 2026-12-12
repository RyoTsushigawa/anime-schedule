# Simulcast-Plan: product principles
_Last updated: 9 December 2026. For future contributors and assistants (including Claude Code)._

## Read this first

**The Plan is the product.** The original GitHub Pages URL (`/anime-schedule/`, served by `index.html`) always opens the Plan.

- All core work happens **directly in the Plan**: today's schedule, checking off episodes (AniList/MAL), absences, delays and schedule edits.
- **Desktop first**, with a usable mobile layout. The Plan's compact arrangement and predictable control positions are important.
- **Do not start another holistic Plan redesign.** Improve what is already there.

## The Hub was removed (9 December 2026)

The optional widget page `hub.html` (house icon) found almost no use and was removed with everything that only fed it: the Plan's browser-local snapshots (`hub.today.v1`, `hub.votes.v1`, `hub.catchup.v1`, the group's AniList pictures), the Hot Seat ratings job (`hotseat-cache.yml`, `hub-hotseat.json`) and the history index (`tools/hub-archive.mjs`, `hub-archive.json`). The votes helper still answers `/hub-preferences`; nothing calls it any more.

Its one shared feature, the **Pinnwand**, moved into the Plan (below). Widget ideas from the Hub (Zeitmaschine, An diesem Tag, Rampenlicht, Börse look-back) can come back as parts of existing pages such as Wrapped or the Museum, not as a new dashboard.

## Pinnwand (board.js)

- The pin in the Plan header (where the house was) shows how many notes are up and opens a dialog with the notes and the form to post one.
- Stored by the votes helper (`workers/season-votes`, `/board`), readable for a signed-in member (AniList/MAL login, or PIN; `memberHeaders` in common.js); signed out, the dialog says how to sign in (`Identity.askGroupCode`, which still takes the group code while it is phased out).
- Each note expires at its "Gilt bis" (heute Abend, bis morgen, eine Woche, einen Monat). Posting needs the person confirmed by AniList/MAL login or PIN (`identity.js`); the author and Ryo can delete. At most 5 notes per person, 280 characters each. No Discord posts.
- Requests: on opening the dialog, else at most every five minutes (shared through `board.cache`) when the page loads or becomes visible. No polling: the helper runs on the Cloudflare free plan.
- Notifications link to `./#board`, which opens the dialog.

## Agreed user requirements: preserve these

1. **Today first:** A visitor immediately sees which shows are on today and can mark episodes viewed with as few interactions as possible, updating their tracker.
2. **Coordination stays immediately accessible:** Absences, delays and editing are easy to reach at all times from the Plan.
3. **Stable UI:** Header, mode toggles, time controls and episode actions don't jump around between Solo/Gruppe/Edit or other views.
4. **Visual restraint:** Dark/neutral surfaces, low saturation, compact cards, readable hierarchy, subtle borders. **Each member has their own accent**; use theme/accent variables rather than a hardcoded colour. Snow is the only seasonal decoration, **light and December only**.
5. **Desktop-prioritized responsive design:** Full usability on mobile, but desktop is the first optimization target.
6. **Reliability is UX:** Correct data, graceful loading/errors, clear tracker-sync feedback. Never claim success before the service confirms it.
7. **No UI for UI's sake:** No sidebars, giant controls, repeated shortcuts, dashboards, ornate gradients, luminous borders, extra information panels or streaming-service aesthetics.

The user's 23 Nov 2026 Plan screenshot is the reference: a compact two-row header (logo, search, tool icons, Abwesend, settings; second row Zeitplan/Catch-up/Bewerten, Solo/Gruppe/Edit, date controls), weekday strip, compact day headings with absences, and stacked episode rows (time, small cover, title/episode, stream pill, check button).

**Presentation preference:** For material visual changes, show a faithful **focused before/after mockup using the actual current UI** first. Do not use a fabricated full-app redesign as the baseline.

## Implementation pointers

- `index.html`: the Plan and its header navigation. Don't redirect or change the index route.
- `app-progress.js`: tracker progress, queue, button classes (`.watch.done`, `.watch.queued`, `.watch.save-failed`).
- `board.js`: the Pinnwand; its styles at the end of `plan.css`.
- `games.html`, `season-preview.html`, `tierlist.html`, `planner.html` etc. are separate tool pages reached from Mehr.
- The README has the operational handover (GitHub Pages, helpers, data workflows).

**Acceptance check for every change:** Does it improve daily scheduling/tracking, coordination, clarity or reliability without adding friction or clutter to the Plan? If not, reconsider.
