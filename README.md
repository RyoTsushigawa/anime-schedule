# Simulcast Schedule

Weekly anime schedule for the Guckplan group: shows the episodes each person watches, on the day they're watched,
with a button to where each episode can be watched.

## Hand-over: read this first (historical state on 12 Nov 2026)

> Current outage and recovery notes, reviewed 29 Nov 2026: [docs/OUTAGE_RECOVERY.md](docs/OUTAGE_RECOVERY.md). The deployment and version details below still reflect the 12 Nov hand-over unless noted there.

This project has been worked on in several chats and with several assistants. Each one only knew its own
part, so this section says what runs where and what is still open. Keep it up to date when that changes.

**What runs where**

| Where | What | Notes |
|---|---|---|
| GitHub (this repository, branch `main`) | The site itself (GitHub Pages), `moves.json` and `nicknames.json` written by the page | The copy here is the current one. Changes go in through pull requests. |
| GitHub Actions | `discord-daily.yml` (daily Discord post), `daily-status.yml` (LiveChart status), `source-health.yml` | GitHub's own timer runs hours late or skips days. The daily post is therefore started from Cloudflare. |
| Cloudflare Worker `schedule-delays` | Saves delays and absences for everyone, posts them to Discord, and starts the daily post at 08:50 German time (cron `50 6,7 * * *`) and the afternoon LiveChart status (cron `30 15 * * *`) | Deployed: **v23** (9 Dec: the rehearsal is sent as `discord-daily-rehearsal`, so only the daily post starts for it; the `30 15 * * *` trigger sends `livechart-status`). Before: v22 (single-episode absences, `absentShows`), v20 (13 Nov, N61 Bearbeiter-Zugang: saves `moves` for a trusted member whose editor code matches a hash in `moves.json` `editors`; no new secrets). Before: v19 (13 Nov: weekly absences as rules, `absentRules`; reads the planning channel secret as `DISCORD_WEBHOOK_ABSENCE` or `…_ABSENCES`). Confirmed on 11 Nov with v18: the 09:00 post and absences in the planning channel work. `DISCORD_WEBHOOK` is the schedule channel. Code: `workers/schedule-delays/` (since v23), deployed by `schedule-delays-deploy.yml` when it changes on `main`; its secrets stay on Cloudflare. |
| The owner's PC | `tools/build-streams.mjs` (must run from Germany), `tools/publish.mjs` and the weekly checks, with the tokens | These tools exist only on the PC. Since 10 Nov `publish.mjs` uploads data only (see below). |
| Discord bot (`bot/`, v8) | `/delay`, `/abwesend` and status | Runs on a friend's server (pm2). Its code is in `bot/`; raising the version in `bot/package.json` publishes an update (`bot-release.yml`, release `bot-latest`), which the host installs by itself within 15 minutes (`bot/auto-update.sh`, health check and rollback). Setup and the VLAN rules: `bot/README.md`. |

**Things that bite**

- `tools/publish.mjs` on the PC was changed on 10 Nov: it uploads only data (`streams-de.json`, `seasons.json`,
  `fallback-links.json`, `tabs.json`, `config.json`) and first fetches the build tools from GitHub. It no
  longer uploads the page's code. `--code` is the old behaviour and overwrites GitHub's page files: don't use it
  unless the PC's files are known to be newer.
- The PC holds the original, commented page source; what is on GitHub is the version stripped of comments
  (`tools/slim.mjs`), and all work since 9 Nov was done on that. The PC's page files are out of date: an archive,
  not a source to publish from.
- Some tools exist only on the PC (marked **PC only** under "Files"). The Cloudflare helpers are GitHub only:
  the delays helper's code lives in `workers/schedule-delays/` since 9 Dec (v23); its PC copy (`delays-worker.js`),
  download (`fetch-helper`, task "Helfer herunterladen") and weekly `delay-check.mjs` are retired. The MyAnimeList helper (`anime-schedule-mal`) lives in `workers/mal-helper/` since 13 Dec (taken from the live Worker, version 2) and deploys with `mal-helper-deploy.yml`. Nobody working from GitHub alone has seen the PC tools: what this README
  says about them comes from earlier sessions and was not re-checked on 10 Nov.
- The `CACHE` name in `sw.js` decides when visitors are offered the new version. It raises itself after
  page files change on `main` (`cache-version.yml`); nobody has to edit it by hand any more.
- Every pull request is checked by `check.yml` (`tools/check-site.mjs`). A red check means: don't merge.
- The sandbox of a cloud chat cannot load the site's data (Google Sheet, AniList, github.io). For a look at
  real data, run `SCREENS=screens node tools/check-site.mjs` in a temporary workflow on a branch and remove
  it again afterwards.
- A parallel session may edit the same files: fetch `main` before every change.
- The Patch-Notes show how long ago the newest feature went live (`LAST_FEATURE` in `app-start.js`). When a new
  feature is merged, set `LAST_FEATURE.at` to its merge time (UTC) and `LAST_FEATURE.name` to its short German name.
  Bug fixes don't reset it.
- Styles: a rule only the Plan uses goes in `plan.css`; `style.css` is only for what several pages share, so a
  Plan change can't reach a tool page (`tests/css-separation.test.mjs`).
- The Plan's scripts (`common.js`, `app*.js`) are formatted with Prettier (`.prettierrc.json`); after editing one,
  run `npx prettier@3 --write common.js app*.js`. Tests that look at source text collapse its whitespace first.
- Patch-Notes (`PATCH_NOTES` in `app-start.js`) are for big changes only: a new page, game or tool, or a
  change everyone notices. Small tweaks and bug fixes get no entry; the notes pop up for returning visitors.

**Done on 9–10 Nov 2026** (pull requests #1–#28)

Daily Discord post with weekday role ping, nicknames, emotes and the "Fällt aus" list (Skip / Recap /
Pause); absence calendar with "ab"/"bis" times; Doppelt and the new Lang (two slots, "(x2)" in the post);
LiveChart "double-length" notes; partial absences checked at the real watch time; Recap weeks detected;
icon buttons on the day heading; regrouped move dialog; pause rows with reason tags; help sections and
patch notes; this README brought in line with the site.

**Done on 11–12 Nov 2026** (pull requests #29–#121)

Spontan da in the absence calendar; Wochenübersicht; trailer playlists for the season lists ahead (YouTube,
automatic, new shows only) with "Trailer neu suchen"; Season Preview voting through the votes helper (open,
no group code); Catch-up: absence-skipped shows right away, − N + counter, "Automatisch einplanen"; Spiele
(Titel-Rätsel); header with icon buttons (Zeitplan, Abwesend, Spiele, Mehr); declutter of the lists; the Watch
planner rebuilt (German, sidebar, change list, drag / tap to move, breaks, earlier/later start, Kompakt,
Testmodus); Tier-Liste; Wrapped watch time and season comparison; nightly Sheet backup; stylesheet cleanup,
app.js split into parts, phone fixes.

**Still open**

- The bot host still has to switch on automatic updates once (install v8 by hand, add the cron line: `bot/README.md`, "Automatic updates"). Until then it runs whatever was installed by hand.
- Known limits: a long finale is only recognised once AniList knows the episode count; a "double-length
  premiere" is matched to episode 1 (a Part 2 that keeps counting needs **Lang** by hand).

**House rules the owner has set**

Keep everything as short and clean as possible. Desktop first, phones are not a priority. No countdowns,
no calendar subscriptions, no dots for watchers, no text labels on day headings, no `/spitzname` bot
command. The Watch planner and the absence calendar stay separate: the planner builds a schedule that works
for everyone, the calendar is for short-term absences. The "Pause" chip above the week is an overview and stays. Dark theme is the default. "Edit" stays "Edit". Patch notes are in English and only for big
changes users will notice, not for small fixes or work behind the scenes. Warnings go to the
bot test channel with a ping for the owner (Discord user `255387990136848385`), never to the schedule channel.

The top row has icon buttons for Zeitplan, Abwesend, Spiele and **Mehr**. Mehr is grouped by topic (since 14 Dec 2026):
**Plan** (Watch-Planer, Wochenübersicht, Planänderungen, Spitznamen, Wartung), **Season** (Season Preview, Season Club,
Awards, Tier-Liste, Wrapped), **Taler & Profil** (Börse, Taler-Shop, Profile, Troddl) and **Sonstiges** (Museum,
Adventskalender, Gegner-Scout, McRib); all with line icons, no emoji. The person icon is **Person und Konten**
(the Solo person and the list accounts). A first visitor with no name chosen is a guest (`guest` in localStorage):
the whole group's plan, no Catch-up badge, until they pick a name or press **Nur ansehen** in the welcome.
Signed out, every own show has a faint ✓ that opens Person und Konten. Cards, Verspätung, the day editor and the
move dialog show AniList's title; moves and the Discord text keep the Guckplan's name. **Verspätung** needs a
sign-in (AniList/MAL, Discord or name and PIN, as for the Pinnwand) or editing rights, and so does **Abwesend**
(for anyone, not only oneself); a refused sign-in shows the sign-in again in the dialog. Guests don't see either.
The delays helper (**v26**) checks it too: it asks the votes helper (`/identity/check`, over the `VOTES` service binding) or checks the editor code
against `moves.json`; the bot's signed requests need neither. A guest's Catch-up and Other ask for a name or an account
instead of showing the first person's list. Editors see their access under Person und Konten. Editor moves carry `by` (set by the helper, never the page),
shown on the move button. After a save the page says "Jetzt bei allen sichtbar" once its 30 s `moves.json` follow
sees it. Esc in the Verspätung dialog asks once before dropping a change; a guest sees the welcome again on their
third day. Higher / Lower and the Cover Quiz are reached from Spiele. **Settings** holds the display choices and **Hilfe**, the
guide (shortcuts at its end); `?` opens it too. Catch-up stream links default on unless disabled.
Single open episodes use one compact card; several stay grouped chronologically with ✓ at the far right.
Paused shows keep a smaller card in their slot. MAL avatars come from the connected profile, with an
initial if unavailable.

**Moving shows** (with the GitHub key in this browser, or an editor link): **Edit** in the top row turns on moving.
Edit is off after every reload and, while on, shows every show of the group (also in Solo). Opening an editor link
says in a notice whether it is valid; editors don't see the owner's GitHub key form.
Drag a card onto the middle of another show to share its slot, or onto its top or bottom edge to go
before or after; it saves at once for everyone, and **Rückgängig** in the notice undoes it. **Diese Woche** or
**Dauerhaft** sets how long a move lasts. On phones, hold the card 300 ms first; normal swipes still scroll.
⇄ opens the move dialog for one show: day and time, **Diese Woche / Dauerhaft**, **Doppelt** (last week's
episode comes along) or **Lang** (an overlong episode); both take two slots, so later shows move back
30 minutes, and both only apply to the current week. Its **Vorschau** shows the change before it is saved.
Under Edit each upcoming episode has a **Skip** checkbox; ticked ones are saved together with „Auswahl skippen“. The pencil on a
day heading rewrites the day as a list, and the Discord icon turns the day into the message for the server.

**Long episodes** are also found by themselves: LiveChart's card note ("Double-length premiere", or a note
about a long finale) and timetable notes ("one-hour special") are stored by the daily build as `long` in
`streams-de.json`. Two episodes that merely air in the same week are *not* treated as a double.

**Abwesenheiten:** the calendar button in the top bar (or "Abwesend" on a day) opens a month calendar.
Tap a day, or a first and last day for a range, pick the people, and choose the whole day, "Ab …" (away
from that time on), "Bis …" (there only from that time) or "Spontan da" (`maybe: true`: planned without
them like an absence, but they might turn up; dashed dot and name, "(spontan da)" in the posts). A show is set out when at most one person is
left at the time it is really watched (after delays and long episodes); the schedule, the Discord message
and the 9:00 post all follow it. On a show that still runs, absent watchers' names are struck through.
The **Wiederkehrend** tab groups recurring absences. Choose weekdays or **Täglich**, then set the start date and
an end date or **Ohne Ende**. They are saved as rules in `moves.json` (`absentRules`: `{ id, person, weekdays: [0 = Mo … 6 = So],
start, end?, from? | until? | maybe?, skip? }`); the site checks the rules for each requested date, including for the
Discord message and the 9:00 post. Changing one
day of a rule in the calendar saves it as an exception (`skip`). Single days are saved in `absent`; series from
before rules (12 single weeks) still show and become a rule when edited. Everyone can enter absences, without the
GitHub key through the Cloudflare helper (v9 or later; "Spontan da" needs v17; recurring rules need **v19**, older
helpers refuse them and the site says so). The bot's `/abwesend` only knows single days: it can't end a rule.

**Bearbeiter-Zugang (N61):** the owner (with the GitHub key) creates a personal link per trusted member under
Bearbeitungszugang › Bearbeiter. The link (`#editor=…`) stores a random code in that browser; `moves.json`
`editors` keeps only its SHA-256 with the name. With it, the member can move, skip and plan catch-up (the
`moves` list only), saved through the Cloudflare helper (**v20** or later), which checks the code first.
"Entfernen" stops a link at once. Keys, the editor list, nicknames, link reports and Discord delivery stay
owner-only.

**Verspätung:** the clock on today's heading adds a delay from one show on; it and every later show move,
and delays add up. **Edit** on the delay line changes or removes it. Everyone can add one (see
"Verspätungen für alle"); other open pages pick it up within 30 seconds.

**Ersatz-Links** (Settings) choose AniWorld or torrents for the selected people when no service shows,
and Prime or torrents for Prime shows; remembered in this browser. Defaults are torrents for Rei and
AniWorld for the others. Mixed groups can show both. Available service buttons always take priority.

**MyAnimeList accounts:** open the account menu → Connect MyAnimeList. The Cloudflare helper
(`https://anime-schedule-mal.shigeruhagano.workers.dev`) handles OAuth and keeps MAL credentials
off GitHub. MAL accounts support Week/Catch-up/Non-seasonal, ✓, Drop, whole-number scores and Undo.
ID mappings come from AniList `idMal` and the LiveChart season index, never guessed titles.
Native MAL metadata and saved mappings remain usable if AniList is down.

**Optional two-list sync:** connect both accounts, choose the counterpart under **Listen-Sync**
in the account menu, then switch **An** on. Only subsequent actions made in this schedule are
mirrored; no existing list is imported or overwritten. Pairing is explicit and per browser,
including when names differ. Undo restores each provider's exact original values. Scores
convert between scales (MAL uses whole numbers). Partial failures are shown; a partner that
is already further ahead is not reduced when marking an earlier episode watched.
The ranker's separate AniList writes are not included in this schedule-specific pairing.

- **Alternative show links:** refreshed automatically with the daily LiveChart job in
  `fallback-links.json`. Everyone keeps their normal services. Only with no visible service does
  Rei get a verified SubsPlease show page when matched, otherwise a Nyaa title search. Other viewers get
  a verified AniWorld series page, or an explicitly labelled AniWorld search. Mixed groups use
  the actual viewers of each show. No guessed show slugs or episode download URLs are generated.
- **Schedule notices:** collapsed by default; confirmed breaks and unconfirmed schedules are
  counted separately. Explicit `FINISHED` media status suppresses end-of-run warnings; an empty
  next-episode date alone does not mean finished. Recent season finishes are not treated as rewatches.

Keyboard: **← / →** changes weeks in Week view; **T** shows today; **V** adds a delay for today;
**G** switches Solo / Gruppe; **1 / 2 / 3** opens Week / Catch-up / Non-seasonal; **/** focuses search; **?** opens the guide at its shortcuts.
Navigation shortcuts ignore typing, open menus/dialogs, held keys and browser modifiers.
**Ctrl/Cmd+Z** still undoes the latest AniList change outside text fields and dialogs.

- **The Guckplan** comes live from the group's Google Sheet (tabs named `Guckplan <Winter|Frühling|Sommer|Herbst> <Year>`).
  The page only reads the sheet, never writes to it. Each episode uses the tab its air date belongs to.
- **Airing times** come live from AniList.
- **AniList outage fallback:** use the browser's last saved week first; without one, use the site's
  independently updated LiveChart release records and the Guckplan. Unconfirmed episodes keep their
  watch day and stream links, labelled “Folge nicht bestätigt”, without an episode tick. A visible
  notice identifies the fallback and its update time. No weekly dates or episode numbers are guessed.
  Daily LiveChart runs retain observed releases for six weeks; existing installations begin with the
  next-episode data already present. Catch-up uses its saved AniList list when available; progress
  changes and first-time list downloads still require AniList.
- **German streams** come from LiveChart.me and are saved in `streams-de.json` once a week, together with
  release times on our services, each show's next episode and recent break/delay headlines.
- Shows without an episode that week appear as a **Pause** row (back date + announcement) when LiveChart has a
  later episode; a recap week gets the tag **Recap**, a skipped show **Skip**, a show set out by absences
  **Abwesend**. The arrow icon on the day heading ("Pause überspringen") decides whether later shows move up
  into the free slot; it is saved for everyone in moves.json (`{ "show": "@pauses", "day": ... }` = off) and
  switched by those who can edit the plan. The evening is decided in time order: an absence counts at the time a show really gets
  after earlier skips; a show that a move-up would pull into someone's absence keeps its own time instead (the
  group waits). "Schon gesehen" (everyone ticked it on AniList before its slot) holds all evening; a tick during
  the slot never turns a show into a skip. Absence times before 06:00 are the night after. Older shows in the plan that AniList lists as finished appear as **Rewatch** in their slot.
- **Catch-up** view: everything on an AniList "Watching" list with episodes out but not yet watched.
- **Connect AniList** (optional, per browser): the ✓ next to an episode sets your AniList progress. Uses the
  AniList API client 54702 (redirect URL `https://ryotsushigawa.github.io/anime-schedule/`); the login key
  only stays in that browser, so it only works on the live page, not a local copy. Several accounts can be
  kept in one browser (shared PC): the account menu in the header switches between them, adds one or logs out.
- Each day is sorted by watch time (the sheet's "Uhrzeit", otherwise 19:00, 19:30, …); times before 06:00
  count as that night.

## Files

Rows marked **PC only** are not in this repository: they exist only in the owner's folder on the PC.

| File | What it is |
|---|---|
| `.github/workflows/` | GitHub runs: `discord-daily.yml` (daily Discord post), `daily-status.yml` (LiveChart status and alternative links), `source-health.yml` (AniWorld reachable?), `trailers.yml` (trailer playlists), `season-livechart-refresh.yml`, `season-votes-deploy.yml` (deploys the votes helper), `schedule-delays-deploy.yml` (deploys the delays helper), `morning.yml` (Morgenlauf: on the morning signal the Sheet copy with the Season Chronicle, the Gegner-Scout reports, the Anime-Börse closes and the LiveChart status in one run with one push), `check.yml` (every pull request, one run: the site check, all tests including the votes helper's and the bot's, and screenshots of the views), `cache-version.yml` (raises the `CACHE` name in `sw.js` by itself), `bot-signal.yml` (tells the Discord bot that the plan changed; secret `DISCORD_WEBHOOK_BOT_SIGNAL`, see the bot's README "Signal from the site"), `bot-release.yml` (publishes a bot update when the version in `bot/package.json` goes up), `health-check.yml` (daily Wartung check: failed or overdue jobs, old data, helpers not answering, plus the website check `tools/site-health.mjs`; a message in the logs channel only when something needs a look, judged like Mehr › Wartung › Zustand by `health-core.js`) |
| `tools/check-site.mjs` | The pull-request check: loads the live site with the changed files, fails on page errors, views or dialogs that don't open, or a Discord message that doesn't build; `SCREENS=dir` also saves screenshots |
| `index.html`, `plan.css` | The Plan and its own look (only `index.html` loads `plan.css`) |
| `style.css` | What every page shares: colours, header, buttons, dialogs. A change here reaches every page |
| `app.js` + `app-*.js`, `common.js`, `mal.js`, `early.js`, `drag-moves.js` | The page's scripts. `app.js` and its parts load in this order and share one scope: `app.js` (loading and drawing the week), `app-local` (local list), `app-accounts` (accounts, menus, settings), `app-progress` (✓, scores, sync), `app-catchup`, `app-moves` (moves, Nachholen, catch-up planner), `app-discord`, `app-absence` (delays, absences), `app-dayedit` (Wochenübersicht, editing a day), `app-start` (start-up, views, help). Plus shared helpers, MyAnimeList, first paint, dragging |
| `sw.js` | Offline copy for the home-screen app; its `CACHE` name changes with every published version |
| `planner.html`, `planner.js`, `planner.css`, `xlsx.js` | Watch planner (suggestion, editing by hand, Testmodus with made-up votes) |
| `tierlist.html`, `tierlist.js`, `tierlist.css` | Tier-Liste (per season and person, kept in the browser) |
| `season-preview.*`, `season-trailers.json`, `workers/season-votes/` | Season Preview and its votes helper (Cloudflare Worker writing votes into the Sheet; setup in its README) |
| `tools/sheet-backup.mjs`, `backup/sheet/` | Nightly copy of every Sheet tab (CSV) plus hidden rows/columns and person colours; the git history is the version history |
| `cover-game.*`, `cover-core.mjs` | Anime Cover Quiz |
| `jeopardy.html`, `jeopardy.css`, `jeopardy.mjs`, `jeopardy-core.mjs`, `jeopardy-pptx.mjs` | Jeopardy (Spiele › Jeopardy): build boards (categories, values, pictures, Daily Double, Final Jeopardy) or read a PowerPoint deck in the browser (point fields linking to question slides; answers on a linked/next slide or appearing on click; every picture of a slide — pictures, picture-filled shapes, backgrounds, SVG, crops — laid out as on the slide into one image, logos repeated across the deck left out), then host the game on a shared screen (scores, undo, wagers, keys). Boards live in this browser's IndexedDB; export/import as `.jeopardy.json`. Nothing is uploaded |
| `games.html`, `games.js`, `games.css`, `games-words.json` | Spiele (Tools menu): Titel-Rätsel, one word a day from the Guckplan titles (6 tries, share as emoji grid). New words go at the END of `games-words.json` so earlier days never change |
| `tools/trailers.mjs`, `.github/workflows/trailers.yml` | Daily: trailer playlist for each season list still ahead ("Winter 2027"), unlisted, in the list's order; picks and link in `trailers.json` |
| `trailer-picks.json` | Optional, by hand: `{"Winter 2027": {"<title as in the list>": "<YouTube video ID>"}}` replaces a wrong pick (`""` = no trailer for that show, `"auto"` = a new show although it looks like a sequel: picked automatically; `{"channel": "Team ONIBE"}` = like "auto", and that channel's videos are searched for and preferred) |
| `tools/youtube-login.mjs` | **PC only.** One-time YouTube login for the trailer playlists (see "Trailer-Playlist") |
| `tool-theme.js` | For Higher / Lower: light/dark (and the accent colour) as chosen on the main page |
| `chronicle.json`, `tools/chronicle.mjs`, `chronicle-overrides.json` | **Season Chronicle**: the one foundation for the group's history, rebuilt every morning after the sheet backup (Morgenlauf, `morning.yml`). Per season (spring 2020 on) the **plan** (source `plan`: Guckplan/Aniplan/Wochenplan or the 2022/23 tick tab; `grid`: the 2020/21 weekday grid; `list`: seasons that only had their list with the votes) and the **season list**, kept apart; shows with each person's entry as written (`meanings` says what Ja, Vielleicht, Allein, Default, TRUE … mean), hidden rows = dropped, hidden columns = inactive people. Planned or voted, never "watched". Drafts, copies, the MAG group and unrelated tabs are listed under `excluded` with the reason. `chronicle-overrides.json`: a person's decision per tab (gid → role) instead of a guess |
| `chronicle/<season>.json`, `tools/chronicle-archive.mjs` | **Season archive**: one file per season with its final plan, its season list and **how the plan changed** (shows added/removed/dropped/back, moved slot/time/weekday, each person's entry from → to, people added/hidden), built every night from the backup's saved versions in git history (the plan tab followed by its gid). Changes are recorded since the backup began (12 Nov 2026). The running season says `laufend`; two weeks after its end a season is frozen (`frozen`) and never written again. Seasons over before the backup began are `abgeschlossen` with their final plan only and follow Chronicle corrections. Never deleted |
| `ranker/` | Higher / Lower. The separate repository `anime-ranker` only forwards here and keeps the ranker's weekly data (`db.json`) |
| `wrapped.*`, `wrapped-profiles.json` | Anime Wrapped |
| `scout.html`, `scout.mjs`, `scout.css`, `scout-core.mjs`, `scout-groups.json`, `scout-data.json`, `tools/scout-fetch.mjs` | Gegner-Scout, only in the Mehr menu while Rei's AniList account is connected: handball match reports (nuLiga, HVBerlin) read without a library and written up as text (scorers, line-up, penalties, course of the game). `scout-data.yml` fetches the groups in `scout-groups.json` every morning into `scout-data.json` (started by the Cloudflare helper's morning signal, GitHub's own schedule as fallback; a failure is reported in the logs channel) (games without a report, postponed or scored at the table are kept as such); PDFs added on the page stay in that browser. A new season or league: add a line to `scout-groups.json` (championship and group number from the nuLiga address) |
| `streams-de.json` | Where each Guckplan show streams in Germany (from LiveChart) |
| `airings.json`, `tools/airings.mjs` | The Guckplan shows' AniList airing times from two weeks back to four ahead, saved by the Morgenlauf; the Plan reads them instead of asking AniList (only personal shows and other weeks are asked; a file older than 36 hours is ignored) |
| `seasons.json`, `fallback-links.json` | Season index and the alternative show links (daily GitHub run) |
| `nicknames.json` | Short show names for the Discord message (written from the Discord dialog) |
| `daily-post.json` | Today's Discord post (date, message id, text), written by the daily run so a later change can edit it |
| `moves.json` | Moves, delays and kept delay reasons (only on GitHub, written by the page and the delay helper) |
| `tools/build-streams.mjs` | Rebuilds `streams-de.json` (about 7 minutes; must run from Germany); the daily GitHub run uses it for the status part only |
| `tools/livechart-pages.mjs`, `tools/season-window.mjs`, `tools/fallback-links.mjs`, `tools/check-sources.mjs` | Reading LiveChart's pages; which seasons are read (the current one, the next one in the last month); the alternative show links; the AniWorld check |
| `tools/weekly-run.mjs` | The weekly German run on the PC (see "Weekly refresh"): takes the stream tools from GitHub, then builds, checks and publishes. Copied to the PC; updates itself from here |
| `tools/publish.mjs` | **PC only.** Runs the tests and the secret guard, then uploads the changed files to GitHub |
| `tools/secret-scan.mjs` | **PC only.** The secret guard: stops a publish or a bot zip that contains a GitHub key, Discord webhook address or bot token |
| `tools/mal-check.mjs` | **PC only, retired 13 Dec.** Its checks (the MyAnimeList helper answers, asks for a login, turns strangers away, runs the version in `workers/mal-helper/`) run daily in the Wartung check (`tools/health-check.mjs`) |
| `tools/key-check.mjs` | **PC only.** Weekly, read-only: warns three weeks before the publish key (`tools/github-token.txt`) runs out |
| `tools/weekly-alert.mjs` | **PC only.** End of the weekly run: anything that needs a look goes to the bot test channel through the webhook in `tools/alert-webhook.txt` (this PC only; `--test` sends one test line) |
| `tools/site-health.mjs` | The website check on GitHub, daily in the Wartung check (`health-check.yml`), read-only: every live page has the same security rule as in the repo and loads scripts only from the site itself, no key is in the repo, GitHub Pages shows the newest version. A problem sends a warning to the logs channel. It replaced the PC's `tools/live-check.mjs`, whose own lists went out of date. Since 27 Nov the PC's `tools/weekly-run.mjs` no longer runs `live-check.mjs` (the file is still on the PC, unused) |
| `tools/discord-daily.mjs` | Posts today's schedule to Discord every day at 09:00 (GitHub run `discord-daily.yml`, started by the Cloudflare helper, see below) |
| `workers/schedule-delays/` | The Cloudflare helper: saves delays and absences for everyone and starts the daily Discord post and the afternoon LiveChart status |
| `tabs.json`, `tools/tab-list.mjs` | (`tab-list.mjs` is **PC only**.) The Guckplan's tab list for first visits (names and tab numbers only), written on publish |
| `tests/` | The page clicked through in a simulated browser and checks of single functions; `npm ci` there, then `node --test 'tests/*.test.mjs'` (every pull request runs them all) |

## Weekly refresh

(Everything in this section runs on the owner's PC. `tools/weekly-run.mjs` is in this repository; the other tools it starts are **PC only**.)

A Windows scheduled task, **Anime Schedule - German streams**, runs `tools/weekly-run.mjs` every day at 05:00
(and, when the PC was off then, as soon as it is on) without opening a window. It only does the work when the site's
`streams-de.json` is older than 6 days (the daily GitHub run keeps its date), so it stays weekly and any day the
PC is on makes up a missed week; `--force` runs regardless. A run first takes `build-streams.mjs`, the tools it loads
and `weekly-run.mjs` itself from GitHub (a file GitHub doesn't answer for keeps the PC's copy), then runs
`build-streams.mjs`, the checks and `publish.mjs`. The output is in `tools/last-run.log`.
It reads where the upcoming season's shows stream (the `wo` column of `seasons.json`) every 28 days, and in
every weekly run from the 15th of a season's last month (mid December for winter, mid March, mid June, mid September),
when Crunchyroll and the others announce their lineups. Wartung › Zustand warns when that weekly check is more than
8 days old.
It runs on this PC rather than on GitHub because LiveChart shows the streams for the visitor's country (there is no
region setting), and GitHub's servers are in the US.

**When the PC is off for a while:** the Plan keeps working with the last German data; breaks, next episodes and the
season catalogue still come from the daily GitHub runs. Only new German stream links and the next season's services
wait, and Wartung shows them as overdue (stream links after 8 days, the next season's services after 8 days from the
15th of a season's last month). Any computer in Germany with the tools below can do the run meanwhile.
The Discord bot's host (also in Germany) is the backup for trips: with `GERMAN_BACKUP=on` in its `.env` the bot runs
`build-streams.mjs` itself when the site's stream data is more than 8 days old, and sends the two files through the
delays helper (`germanData`, signed with the bot's key), which saves them only while the PC's data is over a week old
(bot v8.13, helper v27; `bot/README.md`).

**New PC (or a second one):**
1. Install Node.js (LTS) and download this repository (`git clone` or "Download ZIP"), then `npm ci` in `tests/`.
2. Copy the **PC only** tools from the old PC into `tools/` (`publish.mjs`, `secret-scan.mjs`, `tab-list.mjs`,
   `title-check.mjs`, `key-check.mjs`, `weekly-alert.mjs`) and the private files that stay on the PC
   (`github-token.txt`, `alert-webhook.txt`, the YouTube files). A new GitHub key works too (see "Putting it online").
3. Register the task once, in PowerShell in the repository folder:
   ```powershell
   $a = New-ScheduledTaskAction -Execute (Get-Command node).Source -Argument "`"$PWD\tools\weekly-run.mjs`"" -WorkingDirectory "$PWD"
   $t = New-ScheduledTaskTrigger -Daily -At 05:00
   $s = New-ScheduledTaskSettingsSet -StartWhenAvailable -RunOnlyIfNetworkAvailable
   Register-ScheduledTask -TaskName 'Anime Schedule - German streams' -Action $a -Trigger $t -Settings $s
   ```
   Started like this the task opens a console window while it runs; in Task Scheduler, "Run whether user is logged
   on or not" hides it.
4. Try it with `node tools/weekly-run.mjs --force` and read `tools/last-run.log`.

**Backup server (no PC needed):** a small Linux server in Germany does the same run with `tools/backup-run.mjs`
whenever the site's stream data is more than 8 days old (so the PC goes first), and pushes `streams-de.json` and
`seasons.json` with its own GitHub key. `STALE_DAYS=6` in front of the command makes it the main runner instead.
Set up once, for example on Oracle Cloud's free tier:
1. Sign up for Oracle Cloud Free Tier with **Germany Central (Frankfurt)** as the home region (free servers only run
   there, and it can't be changed later).
2. Compute › Instances › Create instance: an Ubuntu image, an "Always Free eligible" shape (for example
   `VM.Standard.E2.1.Micro`), and save the SSH key it offers. No ports need opening.
3. A GitHub key for the server: Settings › Developer settings › Fine-grained tokens, only `anime-schedule`,
   Contents: Read and write.
4. On the server (`ssh -i <key file> ubuntu@<address>`):
   ```sh
   curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt-get install -y nodejs git
   git clone --depth 1 https://github.com/RyoTsushigawa/anime-schedule.git ~/anime-schedule
   cd ~/anime-schedule && git config user.name 'Guckplan backup' && git config user.email 'RyoTsushigawa@users.noreply.github.com'
   git config credential.helper store && printf 'https://RyoTsushigawa:%s@github.com\n' '<the GitHub key>' > ~/.git-credentials && chmod 600 ~/.git-credentials
   node tools/backup-run.mjs --force
   ```
   The last line is a first run (about 15 minutes); it should end with "Pushed streams-de.json and seasons.json."
5. `crontab -e` and add (every night at 03:17 server time):
   ```
   17 3 * * * cd ~/anime-schedule && node tools/backup-run.mjs >> ~/backup-run.log 2>&1
   ```
Oracle may reclaim an Always Free server that stays nearly idle for a week; upgrading the account to
"Pay As You Go" keeps the free resources free and avoids that. Wartung › Zustand shows when the data stops coming.

**Titles:** where LiveChart writes a show's title with the same letters but more cleanly ("TANK CHAIR" →
"Tank Chair"), the page uses LiveChart's by itself. Word changes ("KERORO☆" → "Keroro Gunsou☆") go into
`TITLE_FIXES` in `common.js` by hand.

## Putting it online (one time)

1. On GitHub, create a new **public** repository named `anime-schedule` (leave it empty).
2. Create a token at **GitHub → Settings → Developer settings → Fine-grained tokens → Generate new token**:
   - Repository access: **Only select repositories** → `anime-schedule`
   - Permissions → Repository permissions → **Contents: Read and write**
   - Pick a long expiration (you'll need a new token when it runs out).
3. Paste the token into a new file `tools/github-token.txt`. It stays on this PC and is never uploaded.
4. Upload everything once: in Windows' Task Scheduler, right-click **Anime Schedule - German streams** → **Run**,
   or run `node tools/build-streams.mjs` and then `node tools/publish.mjs` in this folder.
5. In the repository: **Settings → Pages → Build and deployment → Source: Deploy from a branch**, branch `main`, folder `/ (root)`.
6. After a minute the page is at `https://ryotsushigawa.github.io/anime-schedule/`.

Changes to the page made on this PC are uploaded by the next weekly run, or right away with `node tools/publish.mjs`.
**Careful:** the site is now also changed directly on GitHub (pull requests). Bring the PC folder up to date
with `main` before publishing, or the PC's older files overwrite the newer ones.

## Verspätungen für alle (one time)

With the GitHub key, "Verspätung" on today's heading saves straight to `moves.json`. For everyone else
a small helper on Cloudflare saves it: it holds its own GitHub token and only changes the delays and absences.
The same helper starts the daily Discord post (see "Täglich auf Discord").

1. Make a free account at <https://dash.cloudflare.com>, then **Workers & Pages → Create → Worker**.
   Name it `schedule-delays`. From then on `schedule-delays-deploy.yml` deploys `workers/schedule-delays/`
   (code and cron triggers) whenever it changes on `main`, with the repository secrets `CLOUDFLARE_API_TOKEN` and
   `CLOUDFLARE_ACCOUNT_ID` (the same as the votes helper's).
2. On GitHub make a fine-grained token (Settings → Developer settings → Fine-grained tokens):
   only the repository `anime-schedule`, permission **Contents: Read and write**.
3. In the Worker: **Settings → Variables and Secrets → Add**, type **Secret**, name `GITHUB_TOKEN`,
   the token as value.
4. Put the Worker's address (e.g. `https://schedule-delays.<name>.workers.dev/`) into
   `tools/delays-url.txt` and run `node tools/publish.mjs`. From then on everyone gets the button.

Optional, both as **Secret** in the Worker's Variables and Secrets:

- `DISCORD_WEBHOOK`: a channel's webhook address (Discord: channel settings → Integrations → Webhooks →
  New Webhook → Copy Webhook URL). Every saved, changed or removed Verspätung or absence is posted there as one line,
  without pings: how many minutes, from which show on. The reason only shows on the site. With the helper set up, the key holder's delays go through it too, so they're posted as well.
- `DISCORD_WEBHOOK_ABSENCE` (helper v18; v16–v17 read `DISCORD_WEBHOOK_ABSENCES`): the planning channel's webhook. Absences for **later days**
  are posted there. An absence for **today** gets no message of its own: the daily post is edited and lists it
  ("Abwesend: Rei, Terra (ab 20:00)"). Without the secret, later days go to `DISCORD_WEBHOOK`.
- `DISCORD_TEST_WEBHOOK`: the bot test channel's webhook. `node tools/delay-e2e.mjs` checks the whole path
  once (a test delay a week ahead, in and out again); its two lines go only there, never into the real
  channel, and without this secret they aren't posted at all.
- `BOT_KEY`: a long random password (16+ characters, 32+ is better). The Discord bot signs its `/delay` requests with it (the key itself never travels); the bot's
  `.env` needs the same value as `DELAYS_KEY`, plus `DELAYS_URL` = the Worker's address.

Safety: the helper takes no links in titles or reasons (they'd land in Discord), nothing over 4 KB,
and at most 30 changes in 10 minutes from one address (the bot is exempt). `tests/delays-worker.test.mjs`
checks the reasons and the timer's signals.

Each delay stores its planned start (`at`, "20:00"); the bot's status shifts its times by it. Delays
from the bot are stored by time (`show: "@20:00"`) and count from the first show at or after it.

## Täglich auf Discord (one time)

Every day at 09:00 German time a GitHub run (`.github/workflows/discord-daily.yml`) posts today's
schedule to a Discord channel: the same text the Discord button on a day heading gives, built by the
live page itself in a headless browser (moves, delays and pings included).

1. Discord: channel settings → Integrations → Webhooks → New Webhook → Copy Webhook URL.
2. GitHub: repository **Settings → Secrets and variables → Actions → New repository secret**, name
   `DISCORD_WEBHOOK_SCHEDULE`, the webhook address as value. Without it the run posts nothing.
3. Try it: **Actions → Daily Discord schedule → Run workflow**. "dry run" ticked only shows the message
   in the log; unticked posts it right away.

**Spitznamen:** the Discord button's dialog has a **Spitznamen** section: a short name per show for the
Discord message (the button and the daily post), saved for everyone in `nicknames.json` with the GitHub key.
The site itself keeps the full titles.
Emojis can go straight into a nickname. Server emotes need Discord's full code once (in Discord type
`\:emote:` and send it; the message shows `<:emote:123…>`): paste that into a nickname and save, and from
then on `:emote:` is enough in any nickname. Known emotes are kept in `nicknames.json` under `emotes`.

The dialog shows "@Sophie" and ":emote:" instead of the codes, and copying puts the codes back. Sophie's
ping is the only one and is built in (`DISCORD_PINGS` in `app.js`); nobody else wants one.

**The post stays current:** when the plan changes after 09:00 (a delay, an absence, a move, a nickname: every
commit to `moves.json` or `nicknames.json`), the same workflow runs again and edits today's post in place.
No second message, no ping. `daily-post.json` remembers the post (date, Discord message id, text); before
the day's post is out, a change does nothing. "Run workflow" with `test_edit` ticked checks editing in the
bot test channel.

**Pinned post (optional):** with the Discord bot's token as the repository secret `DISCORD_BOT_TOKEN`, the
daily run pins the new post, deletes Discord's "… pinned a message" line and unpins the post of the day
before. Only the token is used; the bot's code is not involved and needs no update. The bot needs the
permissions "Nachrichten anpinnen" and "Nachrichten verwalten" in the schedule channel (and, for `test_edit`,
in the bot test channel). Without the secret nothing is pinned; a refused pin never stops the post.

**Absences in the post:** when something is planned, the post lists who is away that day under "Abwesend:".
Entered after 09:00, it appears through the edit.

**Nothing planned:** the post then reads "Heute steht nichts an." with the kek emote, and the weekday
role is not pinged.

**If it fails:** a run that breaks writes a warning with a ping into the logs channel. For that, add the
logs channel's webhook as the repository secret `DISCORD_WEBHOOK_LOGS` (same place as in step 2). If the
helper can't start the run at all, it warns in its `DISCORD_TEST_WEBHOOK` channel (with the ping from v13 on).

**Start at 08:50:** GitHub's own timer starts runs hours late or not at all, so the Cloudflare helper
from "Verspätungen für alle" starts this run (the run then waits for 09:00):

4. GitHub: the helper's token (Settings → Developer settings → Fine-grained tokens) already has
   **Contents: Read and write**; that is all it needs.
5. Cloudflare: the cron triggers `50 6,7 * * *` and `30 15 * * *` are in `workers/schedule-delays/wrangler.toml`; a deploy
   sets them (one added in the dashboard is gone after the next deploy). Cloudflare counts in UTC: one of the first two
   is 08:50 in Germany, summer or winter; the other starts a rehearsal, a run that only writes the message into its log.
   To test at any time: add a cron trigger a few minutes ahead in the dashboard (e.g. `*/5 * * * *`),
   wait for a "Daily Discord schedule" run under Actions (it posts nothing), then remove that trigger again.

## Trailer-Playlist (one time)

As soon as a season list ("Winter 2027", "Frühling 2027" …, the tab with all of the season's shows) is in the
sheet, the daily workflow "Trailer playlists" makes an **unlisted** YouTube playlist "Trailer Winter 2027" on the
owner's channel: one trailer per **new** show, in the list's order. Sequels (AniList lists a prequel, or "Season 2",
"Part 2", "II" … in the title) and shows already in the previous season's list get none. The same picks fill the
Season Preview page (`season-trailers.json`); there is no approval step. New, moved or removed shows follow on the next run.
The Season Preview page (season-preview.html) shows "YouTube Playlist" once the playlist exists. Lists that started more than three
weeks ago are left alone.

Picking (`tools/trailers.mjs`): AniList's trailer, and a YouTube search only when that isn't clearly a full official trailer. Full trailers ("Main Trailer",
"Trailer", "PV 2") beat teasers, 1–4 minutes, official channels, German/English subtitle tracks (burned-in
subtitles can't be seen by the tool); videos blocked in Germany or not embeddable are out. Each show is searched
once; a teaser, nothing, or a trailer without English/German subtitles is looked up again once a week until the
season starts, since main trailers and subtitled versions come later.
Before trailer night: **"Trailer neu suchen"** next to "YouTube Playlist" on the Season Preview (only with the GitHub key; it writes
`.github/trailer-refresh.txt`, which starts the workflow), or Actions → "Trailer playlists" → Run workflow with
**refresh**, searches all of those again
right away (YouTube allows about 100 searches a day; whatever is left follows the next day).
A wrong pick goes into `trailer-picks.json` (see "Files").

YouTube allows 10,000 units a day (a search 100, each playlist change 50): a long list takes two days; the run
stops on its own and carries on the next day. Failures ping the owner in the bot test channel.

Setup:
1. <https://console.cloud.google.com>: new project → **APIs & Services → Library → YouTube Data API v3 → Enable**.
2. **OAuth consent screen**: External, app name e.g. "Anime Schedule", your email; then **Publish app** so it is
   "In production" (in "Testing" Google ends the login after 7 days). No verification is needed for your own use.
3. **Credentials → Create credentials → OAuth client ID → Desktop app** → **Download JSON**, saved as
   `tools/youtube-client.json` on the PC.
4. On the PC in `tools`: `node youtube-login.mjs` (asks for "youtube.force-ssl" since 11 Nov, which also lets the tool read subtitle languages; an older login without it still works, just without that check), log in with the YouTube account that should own the playlists
   (Google warns that the app isn't verified: Advanced → continue). It shows the three values.
5. GitHub secrets `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`, `YOUTUBE_REFRESH_TOKEN`; then Actions →
   "Trailer playlists" → Run workflow once (with "dry run" it only shows the picks).

`youtube-client.json` and `youtube-refresh-token.txt` stay on the PC and are never uploaded or pasted anywhere.

## Trying it locally

Open it through a small web server (browsers block `fetch()` from `file://`), for example `npx serve .` in this folder.

0neko is an outage-only replacement for AniWorld, opening the show's AniList ID
at `https://0neko.cc/#/anime/ID`. The source-health workflow checks every 30 minutes
(GitHub may delay scheduled runs). Two failed requests are required; blocked or
unrecognised responses are unknown. Only a confirmed outage checked within 90
minutes changes the button. Legal services and torrent preferences take priority.

## Anime Wrapped

Herbst 2026 uses only Guckplan data: no AniList/MAL list reads, even with linked
profiles or when refreshing. List statistics and profile linking start with Winter
2027. Group and individual stories differ; MaRyo is two people sharing one plan.
The shared plan is never doubled when counting shows or slots.

Open **Tools → Anime Wrapped**. In the final seven calendar days of March, June,
September and December (Berlin time), a prominent Wrapped banner also appears above
the schedule. Choose the season and any visible plan
person, or the whole group. Story cards show planned series, weekly slots, the
busiest day, shared watch partners, popular shows and parallel slots. Plan time is
estimated at 30 minutes per slot, not actual watched time. Hidden rows and columns
follow the same rules as the schedule. The source is that season's current
Guckplan snapshot, not a historical event log or temporary weekly moves.

**Profile** maps one or more public AniList names or locally connected MAL accounts
to a plan person. Names are not inferred; MaRyo's already-known RyoTsushigawa
identity is the only default. Mappings are local to this browser. Group totals
read each account once and disclose how many plan people have been linked.
Completions require a complete list completion date within the selected season;
genres and favourites use those records. Approximate runtime is explicitly not
watchtime during the season. Missing data is not treated as zero across the group.
List snapshots are cached for an hour, refreshable with ↻; stale fallback is labelled.
Extra cards show niche picks, latest planned slots, plan-size comparisons, season
ratings, completion-date peaks and group rating disagreements. Delays are excluded.
Use **Karte speichern** to download the visible card as a PNG; nothing is posted.

Shared Wrapped identities live in wrapped-profiles.json, using the owner-provided
AniList names. MaRyo links RyoTsushigawa and MilkyWay95. Personal browser overrides
remain possible; no accounts are fetched for Herbst 2026.

## Schichtplan (work plans from Discord)

Someone who keeps their work plan in one Discord message that they edit (e.g. Marius: "Woche 1: 16.11-21.11 /
Dienstag 22:00 Uhr, Mittwoch frei …", the times are when he's available from) gets it entered as absences by
the Discord bot (`bot/features/shift-plan.js`, reading with `bot/features/shift-text.js`): right-click or
long-press the message › **Apps › Als Schichtplan merken**. The bot follows edits of the message at once and
re-reads it every morning at 08:30. Each day he's only there from 19:00 on becomes "abwesend bis …" with the
reason "Schichtplan" (marked "Schicht" in Abwesend › Woche). Earlier times, "frei" and time spans
("17:30-20:45 Abendschule") mean nothing to enter; recurring things ("montags und mittwochs erst ab 21 Uhr")
are entered once on the site (Abwesend › Wiederkehrend). The bot only changes absences it entered itself;
anything entered by hand stays. Needs the bot's **Message Content Intent** (`/settings check` shows it).

