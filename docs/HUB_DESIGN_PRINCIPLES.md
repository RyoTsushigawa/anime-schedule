# Simulcast-Plan: product principles and Hub handoff
_Last updated: 23 November 2026. For future contributors and assistants (including Claude Code)._

## Read this first

**The Plan is the product. The Hub is an optional companion, not an alternate home page or a replacement Plan.**

- The original GitHub Pages URL (`/anime-schedule/`, served by `index.html`) **must always open the Plan**. Do not redirect it to `hub.html`.
- The Hub lives at `hub.html`, reached via the **house icon in the Plan's top navigation**. Its purpose is a personalized phone-style widget screen for *brief previews, quick access and secondary activities*.
- All core work remains possible **directly in the Plan**, without the Hub: view today's schedule, check off episodes/update AniList or MAL trackers, see and manage absences, delays and schedule edits.
- **Desktop first**, with a usable mobile layout. The Plan's compact arrangement and predictable control positions are important.
- **Do not start another holistic Plan redesign.** Improve what is already there.

## Agreed user requirements — preserve these

1. **Today first:** A visitor immediately sees which shows are on today and can mark episodes viewed with as few interactions as possible, updating their tracker.
2. **Coordination stays immediately accessible:** Absences, delays and editing should be easy to reach at all times from the Plan, not hidden in another page/menu.
3. **Stable UI:** Header, mode toggles, time controls and episode actions should not jump around between Solo/Gruppe/Edit or other views.
4. **Visual restraint:** Dark/neutral surfaces, low saturation, compact cards, readable hierarchy, subtle borders. **Each member has their own accent** (purple in MaRyo's screenshot is NOT the global brand color). Use theme/accent variables rather than hardcoded purple. Snow is the only seasonal decoration requested, **light and December only**.
5. **Desktop-prioritized responsive design:** Full usability on mobile, but desktop is the first optimization target.
6. **Reliability is UX:** Correct data, graceful loading/errors, clear tracker-sync feedback. Avoid claiming success before the service confirms it.
7. **No UI for UI's sake:** Do not add sidebars, giant controls, repeated shortcuts, dashboards, ornate gradients, luminous borders, extra information panels, or streaming-service aesthetics to the Plan.

The user's actual **23 Nov 2026 Plan screenshot** is the reference: a compact two-row header (logo, search, Abwesend, home icon, tool icons, settings; second row Zeitplan/Catch-up/Other, Solo/Gruppe/Edit, date controls), weekday strip, compact day headings with absences, and horizontally stacked episode rows (time, small cover, title/episode, stream pill, check button). Keep current functionality and density. The user repeatedly rejected larger, busier image-generated mockups that inaccurately recreated old Plan versions.

**Presentation preference:** For material visual changes, show a faithful **focused before/after mockup using the actual current UI** first and request feedback. Do not use a fabricated full-app redesign as the baseline. The Hub is explicitly allowed greater visual flexibility, but should share the site's neutral visual language.

## Hub purpose and limits

- Inspired by **phone home-screen widgets**: each person chooses which widgets appear and their order/size; the Hub is an extension to the experience, not the destination that replaces the Plan.
- Widget functionality should **earn its screen space**. A preview should answer a useful question or let someone reach an existing tool quickly, without duplicating that tool in full.
- People can have very different Hub arrangements. Hide/remove widgets without breaking the website.
- The Plan stays accessible at its original URL, and a one-click Plan link from the Hub is always visible.
- The Hub should allow *some* secondary tools formerly in **Mehr** to become discoverable as optional widgets. **Do not blindly remove features from Mehr**: migrate a menu entry only after its widget/alternative is reliably available and no essential workflow is hidden. Abwesend, delays and Edit must stay reachable from the Plan.
- Avoid duplicate widgets such as separate “Schnellzugriff” and “Meine Tools” that both just link to the same places. Prefer **one configurable favorites/shortcuts widget**. The shortcuts are navigation links, not magical direct execution of editing actions.
- Maintain independent accounts/personalization: do not pretend browser-local preferences sync between people, browsers or devices.

## Daily Plan widget — specific decisions

- **Default is compact:** show only **unwatched/unfinished** episodes, removing already-marked-as-viewed rows from the widget so it stays concise. This does **not** change the real Plan or erase any data.
- Offer a clear **“Ganzer Tag” / “Nur offene”** toggle. In full-day mode show *all* captured episodes, including watched, in time order.
- The Plan remains the sole interface for checking off episodes, undo, syncing tracker progress and editing. The widget is a read-only glance, with a clear link into the Plan.
- Be accurate about “watched,” queue/pending, sync failure, different viewers and data freshness. **Never display a green “synced” indicator merely because a local flag exists.**
- If there are no unwatched episodes, show a friendly “all caught up” state, not an empty broken-looking box.
- **Known limitation of the current version:** The Hub reads a browser-local `hub.today.v1` snapshot generated by `app.js` when the Plan renders today's view. It is **not live data** and should carry a timestamp. It is not valid to describe this as automatic background synchronization. Verify how the Plan's real watched DOM/classes map into the snapshot before trusting check icons, and ensure results reflect actual tracker state and the selected Solo/Gruppe context. Avoid a second independent implementation of the Plan's complex scheduling logic.

## Widgets: current version versus ideas

### Already implemented (as of 23 Nov 2026)
- `hub.html`: optional Hub page, accessible from top-bar house icon, original homepage remains Plan.
- `hub.js` and `hub.css`: desktop two-column widget grid, mobile stacked layout; widgets can be shown/hidden, reordered (drag on desktop or up/down in editor), switched between small/wide, browser-locally persisted.
- Daily Plan widget: browser-local read-only snapshot of today's schedule; compact mode hides viewed entries and shows up to five unwatched, full-day toggle shows captured day (current snapshot capped at 30 rows). Note: inspect actual implementation before assuming the watched and episode status detection works correctly.
- Minigames widget with links to the existing games.
- “Meine Tools” widget with configurable shortcuts to existing features (removed from the catalog later; its leftover code went on 2 Dec 2026).
- Optional private “Notizzettel” widget; local to this browser/device.
- Hub personalization is local by default. People can optionally sync widget choice, order, sizes and day view through the existing verified Cloudflare Worker; private notes remain on the device. Theme/personal accent is inherited from site preferences.
- **No completed migration/removal of More-menu tools** based on Hub replacements yet.
- 25 Nov 2026: every tool page, the Hub, Museum, Season Club and Season Preview share one header (back pill "Zum Plan", or "Spiele" on the games, then name and a muted line). Tool pages open in the same tab from Mehr. The Hub's Plan link is that same pill (`./?view=week`).
- 24 Nov 2026 polish: on desktop the widgets are packed (a short widget no longer leaves a gap beside a tall one; the next widget that fits moves up), plain rows while arranging. The private Notizzettel is off by default (idea 7), still available in "Widgets anpassen". When you're already away all day, "Wer ist heute dabei" shows one line with "Ändern" instead of the four quick buttons.
- 26 Nov 2026: **Catch-up titles open the stream; more Rampenlicht facts.** The Plan's Catch-up summary for the Hub (`hub.catchup.v1`) now carries each show's stream link (Crunchyroll first, else the first link the Plan shows); the Hub makes the title a link (https only). Catch-up and Anime im Rampenlicht have compact and text levels too; scaling stops at 85 %. Rampenlicht shows every fact AniList has (voice actors' best-known other roles, the studio's other titles, creator, source, season ranking, favourites, relations without promo videos, Japanese title, tags, runtime), the kinds taking turns, with a counter.
- 26 Nov 2026: **Smaller widgets show things more compactly.** A widget made shorter than its content switches, like the Plan's densities, to "compact" (small pictures, rows) and then "text" (time and title lines, no pictures; `data-density`, styles at the end of `hub.css`); only if that is still too tall does it scale down (to 55 %) and then scroll. While arranging, widgets never become scroll boxes, so the width and height handles stay visible.
- 26 Nov 2026: **Sizing without snapping back.** Widths go in half-column steps (24 units, shown as % of the width). The edge between two widgets of a row is a divider: one gets wider, its neighbour narrower (− / + do the same), so nothing jumps back to fill a gap. A height pulled on any widget sets its row's height (other set heights in the row are cleared), so a row can also get shorter than its tallest content, which then scrolls.
- 26 Nov 2026: **Arranging in place.** "Widgets anpassen" no longer opens a list above the widgets: each widget gets its bar (drag handle, − / width / +, × to hide, height edge), a bar with the hint, Zurücksetzen and Fertig stays at the top while scrolling, and hidden widgets wait below under "Weitere Widgets" as cards with "+ Hinzufügen" (added to the end).
- 26 Nov 2026: **Gap-free layout and free sizes.** Widgets can be any width from their minimum to 12 columns (− / + and the right edge step one column) and get a height of their own by pulling the bottom edge (double-click or Entf: automatic again). The Hub places them in rows (`packLayout` in `hub.js`): a row is as tall as its tallest widget, the others stretch to match, a following widget slots in under a shorter one when it fits, and columns left over go to the row's last widget. Widgets only grow to close gaps; a set height smaller than the content scrolls inside. Edit mode uses the same layout. Phones: one column, heights automatic.
- The Today widget labels the selected Solo/Gruppe viewers and the active tracker account, marks absent timestamps stale, and stays read-only; the Plan remains the source of truth.
- An active Pinnwand count appears on the Plan's Hub icon when the group code is already available in that browser; opening it jumps to the notes without changing saved widget visibility.
- 26 Nov 2026: **Pinnwand** (shared group notes, idea 6), on by default right after "Heute im Programm". Stored by the votes helper (`workers/season-votes`, `/board`, readable with the group code); each note is its own record that expires at its "Gilt bis" (heute Abend, bis morgen, eine Woche, einen Monat). Posting needs the person confirmed by AniList/MAL login or PIN (`identity.js`); the author and Ryo can delete. At most 5 notes per person, 280 characters each. Hub only: no Discord posts.

### Ideas discussed (status checked 9 Dec 2026; struck-through ones exist)
1. ~~**Group Availability widget**~~ **Exists as "Wer ist heute dabei"** (today's absences and delays).
2. ~~**Catch-up Progress widget**~~ **Exists as "Catch-up"** (the last loaded open episodes).
3. **Season Voting widget:** relevant active votes and whether the person participated; don't fake participation indicators.
4. **Upcoming Schedule widget:** tomorrow's shows or next shared session, distinct from today's compact overview. (Related but different: "Startet bald" lists new series, "Wochenradar" the busiest and quietest night.)
5. **More refined Minigames widget:** optionally show relevant daily-game progress when supported by real data.
6. ~~**Shared Group Bulletin widget**~~ **Implemented 26 Nov 2026 as the Pinnwand** (see above). Possible later: show it in the Plan too, or edit a note instead of deleting and re-posting.
7. ~~**Replace or de-emphasize private Notes**~~ **Done: "Notizzettel" is off by default.** Original note: User questioned the value of a note nobody else can read. Consider making it optional/non-default, or replacing its default placement with a useful shared group message feature *once that feature is real*.
8. Optional modular secondary tool widgets could eventually unclutter Mehr, but only after working navigation/access is confirmed.

### What a “Schnellzugriff” widget would mean

A configurable set of **links** (e.g. Plan, Catch-up, Season Preview, Tier Lists). User selects and arranges favorites. It is **not** an extra global navigation bar, not a duplicate of “Meine Tools,” and does **not** directly perform protected editing, absence or tracker-writing actions from the Hub. If implementing, consolidate with “Meine Tools.”

## Implementation pointers

- `index.html`: canonical Plan, header navigation including Hub house icon. Don't redirect/change index route.
- `app.js`: produces `hub.today.v1` read-only localStorage snapshot after `updateWeekMarkup`; beware generated DOM and asynchronous tracker button updates.
- `app-progress.js`: tracker progress, queue, button classes (`.watch.done`, `.watch.queued`, `.watch.save-failed`); verify this before interpreting any watched status.
- `hub.html`, `hub.js`, `hub.css`: optional Hub interface and widget settings.
- `tool-theme.js`: applies shared theme/accent to tool pages, including Hub.
- `games.html`, `season-preview.html`, `tierlist.html`, `planner.html` etc. are existing destinations. Do not rewrite them as embedded widgets when a brief preview/link is enough.
- The repo README contains operational handover info (GitHub Pages, worker/services, data workflows). Read it as well when touching deployment or storage.

## Suggested order for future work (not an authorization to implement blindly)

1. Validate the current daily widget's snapshot and watched status; ensure initial data/freshness/mode semantics are honest and reliable.
2. Improve widget customization and ensure per-person persistence if desired, with a sensible plan for shared devices.
3. Add one genuinely useful, grounded widget at a time—Group Availability or Catch-up Progress are promising first options.
4. Combine overlapping shortcuts; decide whether private Notes belong in the default layout.
5. Only after replacements are reliable, carefully simplify parts of the More menu while preserving essential actions and discoverability.

**Acceptance check for every future change:** Does it improve daily scheduling/tracking, coordination, clarity, reliability or a genuinely optional Hub experience—without adding friction or clutter to the Plan? If not, reconsider.
