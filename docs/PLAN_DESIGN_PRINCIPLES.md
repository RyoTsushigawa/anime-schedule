# Simulcast-Plan: product principles
_Last updated: 16 December 2026. For future contributors and assistants (including Claude Code)._

## Read this first

**The Plan is the product.** The original GitHub Pages URL (`/anime-schedule/`, served by `index.html`) always opens the Plan.

- All core work happens **directly in the Plan**: today's schedule, checking off episodes (AniList/MAL), absences, delays and schedule edits.
- **Desktop first**, with a usable mobile layout. The Plan's compact arrangement and predictable control positions are important.
- **Do not start another holistic Plan redesign.** Improve what is already there. The list look below ("Sendeplan", Ryo's own design) is the agreed one since 22 December 2026.

## The Hub was removed (9 December 2026)

The optional widget page `hub.html` (house icon) found almost no use and was removed with everything that only fed it: the Plan's browser-local snapshots (`hub.today.v1`, `hub.votes.v1`, `hub.catchup.v1`, the group's AniList pictures), the Hot Seat ratings job (`hotseat-cache.yml`, `hub-hotseat.json`) and the history index (`tools/hub-archive.mjs`, `hub-archive.json`). The votes helper still answers `/hub-preferences`; nothing calls it any more.

Its one shared feature, the **Pinnwand**, moved into the Plan (below). Widget ideas from the Hub (Zeitmaschine, An diesem Tag, Rampenlicht, Börse look-back) can come back as parts of existing pages such as Wrapped or the Museum, not as a new dashboard.

## Pinnwand (board.js)

- The pin in the Plan header (where the house was) shows how many notes are up and opens a dialog with the notes and the form to post one. The count is in the accent only while there are notes this browser has not seen in the open dialog ("1 neu", ids in `board.seen`); otherwise it is grey. Own notes never count as new.
- Stored by the votes helper (`workers/season-votes`, `/board`), readable for a signed-in member (AniList/MAL login, or PIN; `memberHeaders` in common.js); signed out, the dialog shows one line "Nicht angemeldet. [Anmelden]" whose button unfolds the sign-in form (`Identity.askSignIn(box, retry, true)`: the main page for AniList/MAL, or name and PIN).
- Each note expires at its "Gilt bis" (heute Abend, bis morgen, eine Woche, einen Monat). Posting needs the person confirmed by AniList/MAL login or PIN (`identity.js`); the author and Ryo can delete. At most 5 notes per person, 280 characters each. No Discord posts.
- Requests: on opening the dialog, else at most every five minutes (shared through `board.cache`) when the page loads or becomes visible. No polling: the helper runs on the Cloudflare free plan.
- Notifications link to `./#board`, which opens the dialog.

## Visual language (agreed with Ryo, 16 December 2026)

One language on the Plan and every tool page. Keep to it when adding or changing UI.

**Colour and type**
- Colours come from the variables in `style.css` (`--bg`, `--card`, `--text`, `--muted`, `--line`, `--accent`, `--accent-text`), never a fixed hex for page chrome. Text for good and bad news (won, confirmed, a falling price) uses `--good` and `--bad`, which are dark enough in light mode; `--green` is for filled marks. Text in the accent uses `--hot` (the accent, darkened in light mode); `--accent` itself is for fills and borders. Without a member the accent is lilac, `#a99ae0`. Tool pages take the member's accent with `<script src="tool-theme.js" data-accent>`.
- Every page loads `style.css` and works in dark, light and high-contrast mode, Wrapped included.
- Ticks and options (checkboxes, radio buttons) use the accent (`style.css`), never the browser's blue.
- Fixed colours only where they are the content: tier colours, the Profile's collector card, Wrapped's story cards, game boards.
- One font: Barlow, served from `fonts/` (400 to 700; Barlow Condensed 600 only for the Plan's times). Display fonts (Georgia, handwriting, monospace) only on the Profile's collector card.
- Symbols are line icons (inline SVG, as in Mehr) or text glyphs that belong to the UI (✓ ✕ ⚠ ★ ♡ ✦). No colour emoji as icons in headings, tabs, cards or labels; they are fine where they are the content (🟩🟥 results copied to Discord, Troddl reactions, rating smileys, Jeopardy medals).

**Shapes and sizes**
- Corner radii: 8 px (small controls, menu rows, inputs), 12 px (`--ui-radius`: cards, boxes, notices), 16 px (`--ui-dialog-radius`: dialogs, large panels, menus), 99 px for pills and round buttons. Under 7 px only for tiny details (bars, ticks). No other values. Wrapped's story cards are the one exception.
- Radii as variables (style.css, 18 Dec): `--r-xs` 5 px (keys, small covers, badges), `--r-sm` 8 px, `--ui-radius` 12 px, `--ui-dialog-radius` 16 px, `--r-pill` 99 px. Dialog backdrops are `rgba(0, 0, 0, .55)` (Advent keeps its blur).
- Content widths in three steps: 740, 1032 or 1180 px.
- Steps in `style.css` (18 December 2026): text `--fs-xs` 12 to `--fs-xl` 20 px (12, 13, 14, 15, 17, 20; the Plan's times `--fs-time` 26), gaps `--sp-1` 4 to `--sp-6` 32 px (4, 8, 12, 16, 24, 32; 2, 6, 10 and 14 px stay as half steps), shadows `--shadow-card`, `--shadow-menu`, `--shadow-dialog`, motion `--t-fast` (hover) and `--t-open` (opening). New CSS uses them; display sizes above 20 px and tiny 9 to 10 px badges stay literal.
- Breakpoints: 360, 420, 560 and 899/900 px (`min-width: 561px` pairs with 560). Only the header's fit for the page name keeps its own widths (340, 361, 470).
- Dates in running text as "Do., 31. Dez." or "31. Dez." (`germanDate`, common.js); "31.12." only in compact tables and share texts.
- With a mouse, a `title` shows as the page's own hint (`.tip`, common.js); keep writing `title` for icon buttons.
- Pills are 36 px high on desktop and 44 px under 600 px. `.pill.primary` (the main action) is filled with the accent on every page.
- Status and error lines on tool pages use the shared `.status-box` (style.css). Plain explanations and game feedback ("Richtig!") stay plain text. A game's status line and its retry sit in `.game-status`, which turns into the same box while the retry shows.
- A part that could not load says so in the page's words (never a raw "Failed to fetch") and gets `retrySoon(box, load)` (common.js): "Neuer Versuch in einer Minute." with a "Nochmal versuchen" button, shown as one centred block.
- Season and person pickers at the top of a tool page: label above the field, 12 px, semibold, muted; side by side on phones. The person field is called "Du bist". On desktop each picker is 13rem wide; on phones the two share the row. Pages about one person (Profile, Taler-Shop) use the name pills `.person-pills` instead.
- A switch between two modes (Tagesrunde | Üben) is a `.segmented` control, not a label next to a button.
- A retry is a normal, centred pill, never a full-width bar.
- Folding sections show the page's chevron after their name, never the browser's triangle: add the class to the list in `style.css` ("tool pages: the Plan's chevron"), and give the box its own `margin` (a bare `details` keeps 28 px above it).
- Numbers: a real minus (−), never "-0"; prices in a column always with two decimals (`kurs`, boerse.mjs).

**Dialogs**
- Footer: the main action first, then "Abbrechen" (or "Zurück"), both at the right (`.dlg-foot`, style.css).
- A dialog that only informs closes with "OK". "Schließen" only as the second button next to a main action (Discord: Kopieren, Schließen).
- A ✕ at the top right only on large dialogs with several areas (Abwesenheiten, Wochenübersicht, Lokale Liste exportieren).
- Touch targets on phones stay at least 40 px high; make text buttons narrower (padding, 12 px or 11.5 px text) rather than lower so a heading's actions share one line.

**Page frame**
- Every tool page has the same header: back pill ("Zum Plan" or the parent page, e.g. "Spiele") and the page title as `h1` in `.brand` next to it. A hero below it may be large, but its heading is an `h2` and never repeats the page title (Season Preview shows the season name, the Adventskalender its headline). Where the header row does not fit a phone, hide the header title there (the hero names the page), not the back pill.
- The page title in the header is never hidden or cut off. Up to 420 px the back pill to the Plan shows only its arrow and the whale; the words stay for screen readers. Only pills that lead to the Plan carry the whale. Links or buttons beside it (Season Club, Taler-Shop, Schnee) carry a line icon and shrink to it on a phone (the name stays in `aria-label` and the tooltip), so the header stays one row.
- The header row lines up with the content: a 740 px page sets `class="page-narrow"` on its `main`, a 1180 px page `page-wide` (style.css); 1032 px is the default.
- Headings inside a page: a hero `h2` only on the pages with a hero; games and Jeopardy have one `h2` at 22 px (19 px on phones) with their switch under it on phones; other tool pages start with their controls, no extra heading.
- A hero is open, without a box: an accent eyebrow, the large `h2` and a muted line (Season Preview, Adventskalender, Season Club, Wrapped). No gradients, tinted panels or stamps behind it. Exception: the Museum keeps its playful entrance, a card with a warm glow and the tilted "Eintritt frei" ticket (Ryo, 17 Dec).
- Status, sign-in and search parts that need loaded data stay hidden until it is there; no empty select or heading without content (Season Preview).

**Wording**
- German everywhere, also for data from English sources (LiveChart notes are translated in `noteReason`, app.js: "3 Wochen keine Folge", "Sportübertragung").
- Retry buttons say "Nochmal versuchen"; "Neu laden" only where the page itself reloads.
- Signed out: start with "Nicht angemeldet:" (also when the chosen person has a list linked: "Nicht angemeldet: Marvin hat AniList milkyway95 hinterlegt, auf der Hauptseite verbinden." The page reloads by itself once the login arrives from the Plan in the same browser; plus the Discord button) and point to "auf der Hauptseite AniList oder MyAnimeList verbinden"; use `Identity.askSignIn` wherever PIN or Discord also work. In the Plan's dialogs (Abwesend, Verspätung, Pinnwand) use its short form, one line and a button.
- An error says what is missing, once ("Season-Listen sind gerade nicht verfügbar: Google antwortet gerade nicht").

**Notices and menus**
- A status that is not an error (e.g. the Plan running on the Sheet backup) is one compact line with a small coloured dot and its action button; the long explanation goes into the tooltip.
- Menus are lists of rows (`.menu-item`, or in Mehr: icon, bold name, optional small line). An on/off setting inside such a list is a row with a small switch on the right, not a filled pill. Secondary entries at the end of a menu (Patch-Notes, Benachrichtigungen entfernen) are rows like the others.
- A section divider appears once: no border on both sides of a gap, no empty status lines taking room (hide them with `:empty`).

**Shared behaviour on tool pages**
- Ctrl/⌘ + Enter in a field presses the nearest `.pill.primary`, as in the Plan's dialogs (`tool-theme.js`).
- When the connection comes back, a visible "Nochmal versuchen" is pressed by itself (`tool-theme.js`).
- Pages whose data changes during the day (Börse, Awards, Season Club, Troddl, Tier-Liste, Profil, Shop) carry `data-refresh` on their `tool-theme.js` tag: back after an hour or on a new day, they load again (not while a dialog is open, a field has the focus or the Season Club has an unsaved draft).
- Buttons and links styled as buttons shrink a little and darken while pressed (style.css); with reduced motion they only darken. Between tool pages the header keeps its place (`view-transition-name: tool-header`), only the content fades.
- The phone's address bar takes the page's background (`tool-theme.js` sets `theme-color` after load); `data-own` on a page's `theme-color` tag keeps its own colour (Wrapped).
- Every page carries a German `description` and the `og:` tags (title without " · Simulcast-Plan", the same sentence, `icon-512.png` as image), so a link posted in Discord shows a preview. A new page gets them too.
- A part that loads shows grey placeholder shapes of what comes, not "Lädt …": `showLoading(box, shape, text)` (common.js, shapes `boerse`, `cards`, `tiles`, `quiz`, styles `.sk` in style.css). The next text the page writes into the box replaces them.
- A tool page opened offline before it was ever saved shows the service worker's short note (`offlinePage` in sw.js) with "Nochmal versuchen" and "Zum Plan", never the browser's error page.
- Every page carries `<meta name="robots" content="noindex">`; a new page gets it too.
- `common.js` gives every page a "Zum Inhalt springen" link (first Tab stop) and lets the back gesture close an open modal dialog (`showModal` adds a history entry; closing it otherwise takes the entry back out).
- Sharing a result or link goes through `shareOrCopy(text)` (common.js): the system share sheet on phones, copying elsewhere; show "Kopiert" only when it returns `'copied'`.
- AniList requests go through `anilist()` (common.js), which keeps to the rate limit and waits after a 429; no page fetches graphql.anilist.co on its own (the games' `game-data.mjs` excepted, which has its own retry).
- Season pickers (Awards, Börse, Season Club, Wrapped, Tier-Liste) call `pickSeason(select)` (common.js): the season last chosen on any of them comes back for 12 hours; a `?season=` link wins.

**The Plan as a list (Ryo, 22 December 2026)**
- Shows are flat rows between thin lines, no cards. Today is a lighter panel. Corners stay soft: panel 16 px, covers and glow 12 px, buttons, ticks and switches as pills (Ryo, 22 Dec: square felt "rigid"). From 900 px on the day heading stands left of its rows. No large date type, and the next show is not larger than the others.
- The cover glows behind the title and fades out to the right (setting "Cover im Hintergrund").
- People are coloured text: their own hue at one fixed lightness (`--name`), so every name keeps at least 4.5:1 on any cover; `--art-tone` tames bright and dark covers for it. The thin accent line under a row is the Staffelverlauf and stays. A new look never drops a function (Ryo, 22 Dec). Streaming buttons are neutral; only the next show's button is filled with the accent.
- "Jetzt" is a plain thin line. A wave there was tried and rejected.
- A pause shows "z z z"; the week ends with the tail fin ("Abgetaucht bis Montag."). Whales appear only in the logo and as that fin. Ryo's drawings may be cropped, never redrawn.

**Tool pages in the same look (22 December 2026)**
- Lists (Börse, Season Preview, Troddl, Tarot) are rows between thin lines, sections (Awards, Museum, Planer, Scout) start with one. No box around a list or a section. Boxes stay for tiles you tap (games, shop, seasons), dialogs, setup panels and game stages.
- A state of a whole row (own shares, short, won) is a 3 px bar at its left edge.
- Switching between parts of a page (Season Club) uses underlined tabs like the Plan's header; `.segmented` stays for modes.
- Every `<select>` gets the site's chevron (`chevron.svg`) from `style.css`, and file fields a pill button. Don't style either per page.

**Plan details**
- The "Jetzt" line also says when the next slot starts ("nächste in 25 Min.", from an hour on "um 21:30"); the browser tab and the installed app's badge show tonight's open episodes and the next show.
- The day strip marks a past day or today that still has an episode to tick with a small accent dot. On phones the pause chip sits in the Heute/Woche row, not in a row of its own.
- A cover that does not load shows `cover-fallback.svg` (common.js, every page), never the browser's broken-image sign. The pages' CSP has no `data:` in `img-src`; keep it that way and use files in the repository for such pictures.

## Agreed user requirements: preserve these

1. **Today first:** A visitor immediately sees which shows are on today and can mark episodes viewed with as few interactions as possible, updating their tracker.
2. **Coordination stays immediately accessible:** Absences, delays and editing are easy to reach at all times from the Plan.
3. **Stable UI:** Header, mode toggles, time controls and episode actions don't jump around between Solo/Gruppe/Edit or other views.
   Editing (Ryo, 22 Dec 2026): one Bearbeiten bar (Diese Woche/Dauerhaft, Rückgängig, Fertig), nothing moves while dragging (the preview lies over the plan), fixed drop zones (on a show: tauschen, its right quarter: daneben, its top or bottom edge: davor/danach), one selection ("Wählen" on each show, Shift-click for a range: Tauschen, for two also Parallel or (in one slot) Nacheinander, −30/+30, Verschieben, Skippen or drag them together; what belongs to Verschieben or Skippen shows only after its button) and one ⋯ menu per show. Several episodes released at once take one slot each; „Folgen aufteilen“ in that menu spreads them over evenings, shown as normal shows with „Teil 1 von 2“, not as Nachholen. „Lücke schließen“ stands on a day heading only while editing this week and only when there is a gap; Wiederholen only in the notice after Rückgängig, not in the bar. Don't bring back mode toggles or a second selection.
4. **Visual restraint:** Dark/neutral surfaces, low saturation, compact rows, readable hierarchy, subtle borders. **Each member has their own accent**; use theme/accent variables rather than a hardcoded colour. Snow is the only seasonal decoration, **light and December only**.
5. **Desktop-prioritized responsive design:** Full usability on mobile, but desktop is the first optimization target.
6. **Reliability is UX:** Correct data, graceful loading/errors, clear tracker-sync feedback. Never claim success before the service confirms it.
   Catch-up and Other: the streaming buttons stand in one column (Ryo, 22 Dec 2026). Whatever follows them keeps its place in every row (`dropSlot`, `.stepper-space`); anything only some rows have goes into the text line, like „Später“. The cover behind the cards is a setting (Darstellung › Cover im Hintergrund, on by default), the same for Release and Guckplan.
7. **No UI for UI's sake:** No sidebars, giant controls, repeated shortcuts, dashboards, ornate gradients, luminous borders, extra information panels or streaming-service aesthetics.

The arrangement follows the user's 23 Nov 2026 Plan screenshot: a compact two-row header (logo, search, tool icons, Abwesend, settings; second row Zeitplan/Catch-up/Bewerten, Solo/Gruppe/Edit, date controls), weekday strip, compact day headings with absences, and stacked episode rows (time, small cover, title/episode, stream pill, check button).

**Presentation preference:** For material visual changes, show a faithful **focused before/after mockup using the actual current UI** first. Do not use a fabricated full-app redesign as the baseline.

## Implementation pointers

- `index.html`: the Plan and its header navigation. Don't redirect or change the index route.
- `app-progress.js`: tracker progress, queue, button classes (`.watch.done`, `.watch.queued`, `.watch.save-failed`).
- `board.js`: the Pinnwand; its styles at the end of `plan.css`.
- `games.html`, `season-preview.html`, `tierlist.html`, `planner.html` etc. are separate tool pages reached from Mehr.
- The README has the operational handover (GitHub Pages, helpers, data workflows).

**Acceptance check for every change:** Does it improve daily scheduling/tracking, coordination, clarity or reliability without adding friction or clutter to the Plan? If not, reconsider.
