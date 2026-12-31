# Simulcast Schedule

Weekly anime schedule for the Guckplan group: shows the episodes each person watches, on the day they're watched,
with a button to where each episode can be watched.

## Hand-over: read this first (current state, kept up to date)

Several chats and assistants work on this project. This section says what runs where and what bites; whoever changes
one of those (a new job, helper version, bot version, a tool moving between the PC and GitHub) updates it in the same
pull request. Recovery after an outage: [docs/OUTAGE_RECOVERY.md](docs/OUTAGE_RECOVERY.md).

**What runs where** (checked 22 Dec 2026)

| Where | What | Notes |
|---|---|---|
| GitHub (this repository, branch `main`) | The site (GitHub Pages) and its data: `moves.json`, `nicknames.json`, `streams-de.json`, `seasons.json`, `fallback-links.json`, `tabs.json`, `config.json` | The copy here is the current one for code and tools. Changes go in through pull requests. |
| GitHub Actions | The daily Discord post (`discord-daily.yml`), the LiveChart status (`daily-status.yml`), the Morgenlauf (`morning.yml`, Sheet backup), the Wartung check (`health-check.yml`), the message about pushes by others (`push-notice.yml`), the helper and bot releases | GitHub's own timer runs late or skips: the daily jobs are started by the delays helper; `signal-fallback.yml` is the backup timer. |
| Cloudflare Worker `schedule-delays` (**v36**) | Delays, absences, Plan changes of the owner and the editors (Bearbeitungsrechte), official release times noted in the Plan (`release`, moves.json `releases`), "Anime hinzufügen" (`addShow`: the votes helper writes the Guckplan row over `VOTES` `/plan/add`, the show goes into moves.json `addedShows`), the owner's GitHub calls (`gh`: nicknames, link fixes, Trailer watch, Advent review, Discord delivery, Wartung restarts, the day's history, the newest moves.json before a save), the bot's signed requests (incl. the backup German data, `germanData`, single moves from `/verschieben`, `botMove`, "Zeiten beibehalten" after an absence, `botPauses`, and the Strichliste, `tally`); starts the daily post at 08:50 German time and the LiveChart status at 15:30 UTC | Code in `workers/schedule-delays/`, deployed by `schedule-delays-deploy.yml` on `main`; secrets stay on Cloudflare. |
| Cloudflare Workers `season-votes` and `anime-schedule-mal` (v3) | Votes, Pinnwand, Strichliste, sign-in (`/identity`); the MyAnimeList login | Code in `workers/season-votes/` (`season-votes-deploy.yml`) and `workers/mal-helper/` (deployed with the delays helper by `schedule-delays-deploy.yml`). Free plan: no polling. The votes helper's ledger (Durable Object: wallets, drafts, ballots, Pinnwand, PINs) is copied each Sunday night into KV `ledger-backup:<day>` (newest 4 kept); the owner gets the live copy with `GET /ledger/export` and header `X-Owner-Key` (the site's GitHub key). `POST /ledger/restore` with `{"day":"2026-12-20"}` and the same header puts a copy back (everything the ledger holds is replaced; the state before goes to `ledger-backup:before-restore`, so `{"day":"before-restore"}` undoes it). The copies hold PIN hashes: never into the repo. On the first Monday of each month the timer rehearses a restore: the newest copy goes into a second, empty ledger (`restore-test`), is read back, compared and emptied again; the result is in `/health` (`ledgerCheck`) and Wartung › Zustand ("Sicherung (Probe)"). |
| The owner's PC (Windows) | The weekly German stream run: task **Anime Schedule - German streams**, daily at 05:00, runs `tools/weekly-run.mjs` (does the work once the data is 6 days old, or from mid-month when most of the next season's services were read 6 days ago) | All its tools are in this repository and update themselves on the PC before each run. Only the key files (`github-token.txt`, `alert-webhook.txt`, the YouTube files) live only there. See "Weekly refresh". |
| Discord bot (`bot/`, **v8.32.0**, Node 22) | `/delay`, `/abwesend` (also weekly; asks whether later shows move up when a slot drops out), `/woche`, `/abgleich`, `/verschieben` (Manage Messages, with preview), `/planänderungen`, `/hilfe`, status, weekday commands, anti-spam (timeouts, `/settings anti-spam`), `/fallakte` and `/befristet` (case history, temporary roles and bans; off until `/settings moderation`), `/quiz` (a question from the Guckplan, off until `/settings quiz`), `/strich` and `/strichliste` (the tally of `strichliste.html`, off until `/settings strichliste`), `/settings check` with a look at the server's rights (notices that are meant to be that way can be hidden), `/settings backup`, a daily notice about missing channels and roles, the 09:10 morning check (Daily Post out, votes helper healthy), the plan check every 10 minutes (site, Daily Post, status and weekday command agree), a notice when the weekday commands stop syncing, a daily copy of its data files and the server's structure (`backups/`), and the backup German run (on by default, off after a failed run until the next version or with `GERMAN_BACKUP=off`) | Runs on a friend's server in Germany (pm2) and updates itself from the `bot-latest` release (`bot/auto-update.sh`; an update counts only once the new version is logged in to Discord, `bot/.alive`). Setup and VLAN rules: `bot/README.md`. |

**Things that bite**

- `tools/publish.mjs` uploads only data and takes GitHub's newer copy first. `--code` uploads the PC's page files over
  GitHub's: don't use it, the PC's page files are an old archive.
- What is on GitHub is the page without comments (`tools/slim.mjs`); all work since 9 Nov is done on that.
- The `CACHE` name in `sw.js` raises itself after page files change on `main` (`cache-version.yml`); its nightly run also repeats a failed Pages publish.
- Every pull request is checked (`check.yml`, `visual`; a change to the bot by `bot-check.yml`). A red check means: don't merge.
- A cloud chat's sandbox may not reach the site's data (Google Sheet, AniList, github.io, the helpers); some checks can
  only run on GitHub.
- A parallel session may edit the same files: fetch `main` before every change.
- The Patch-Notes show how long ago the newest feature went live (`LAST_FEATURE` in `app-start.js`): set its `at` (UTC)
  and `name` when a new feature is merged; bug fixes don't reset it. Patch-Notes (`PATCH_NOTES`) are for big changes only.
- Styles: a rule only the Plan uses goes in `plan.css`; `style.css` is for what several pages share
  (`tests/css-separation.test.mjs`).
- All page scripts (`*.js`, `*.mjs` in the root) are formatted with Prettier (`.prettierrc.json`):
  `npx prettier@3.8.1 --write '*.js' '*.mjs'` after editing; CI checks it. `.prettierignore` lists the few
  whose tests still read the source text.
- The delays helper's `HELPER_VERSION` goes up with every change to it (the Wartung check compares it with the live one).

**Season change**

The Plan switches by itself on the season's first day (1 January, April, July, October): the new Guckplan tab counts from
then on, and running shows of the old plan stay until they end. In the last days before it:

1. Enter the evening times you know in the new Guckplan tab (Watch-Planer). They are never complete: the services often don't
   announce them, and the first episodes are a free-for-all. A row that still has the broadcast time is shown at that time.
2. `node tools/season-rehearsal.mjs` (after `npm ci --prefix tests`) plays the change week and the two after it with the saved data
   and names what looks wrong: early times, shows twice in a week, running shows that are missing. `tests/season-change-rehearsal.test.mjs`
   checks the same change with a small made-up plan on every pull request.

**Open points, ideas, known limits and everything rejected:** [docs/BACKLOG.md](docs/BACKLOG.md), the only list.

History: the pull requests on GitHub (#1 onward) and `git log`.

**House rules the owner has set**

Keep everything as short and clean as possible. Desktop first, phones are not a priority. No countdowns,
no calendar subscriptions, no dots for watchers, no text labels on day headings, no `/spitzname` bot
command. The Watch planner and the absence calendar stay separate: the planner builds a schedule that works
for everyone, the calendar is for short-term absences. The "Pause" chip above the week is an overview and stays. Dark theme is the default. "Edit" stays "Edit". Patch notes are in English and only for big
changes users will notice, not for small fixes or work behind the scenes. Warnings go to the
bot test channel with a ping for the owner (Discord user `255387990136848385`), never to the schedule channel.

The top row has icon buttons for Zeitplan, Abwesend, Spiele and **Mehr**. Mehr is grouped by topic (since 14 Dec 2026):
**Plan** (Watch-Planer, Wochenübersicht, Planänderungen, Spitznamen, Wartung), **Season** (Season Preview, Season Club,
Awards, Tier-Liste, Wrapped), **Taler & Profil** (Börse, Taler-Shop, Profile, Troddl) and **Sonstiges** (Museum, Strichliste,
Adventskalender, Gegner-Scout, McRib); all with line icons, no emoji. The person icon is **Person und Konten**
(the Solo person and the list accounts). A first visitor with no name chosen is a guest (`guest` in localStorage):
the whole group's plan, no Catch-up badge, until they pick a name or press **Nur ansehen** in the welcome.
Signed out, every own show has a faint ✓ that opens Person und Konten. Cards, Verspätung, the day editor and the
move dialog show AniList's title; moves and the Discord text keep the Guckplan's name. **Verspätung** needs a
sign-in (AniList/MAL, Discord or name and PIN, as for the Pinnwand) or editing rights, and so does **Abwesend**
(for anyone, not only oneself); a refused sign-in shows the sign-in again in the dialog. Guests don't see either.
The delays helper (since v30) checks it too: it asks the votes helper (`/identity/check`, over the `VOTES` service binding);
the bot's signed requests need none. A guest's Catch-up and Other ask for a name or an account
instead of showing the first person's list. Editors see their access under Person und Konten. Editor moves carry `by` (set by the helper, never the page),
shown on the move button. After a save the page says "Jetzt bei allen sichtbar" once its 30 s `moves.json` follow
sees it. Esc in the Verspätung dialog asks once before dropping a change; a guest sees the welcome again on their
third day. Higher / Lower and the Cover Quiz are reached from Spiele. **Settings** holds the display choices and **Hilfe**, the
guide (shortcuts at its end); `?` opens it too. Catch-up stream links default on unless disabled.
Single open episodes use one compact card; several stay grouped chronologically with ✓ at the far right.
Paused shows keep a smaller card in their slot. MAL avatars come from the connected profile, with an
initial if unavailable.

**Moving shows** (Ryo, or someone with Bearbeitungsrechte, signed in): **Edit** in the top row turns on moving.
Edit is off after every reload and, while on, shows every show of the group (also in Solo).
Drag a card onto the middle of another show to share its slot, or onto its top or bottom edge to go
before or after; it saves at once for everyone, and **Rückgängig** in the notice undoes it. **Diese Woche** or
**Dauerhaft** sets how long a move lasts. On phones, hold the card 300 ms first; normal swipes still scroll.
⇄ opens the move dialog for one show: day and time, **Diese Woche / Dauerhaft**, **Doppelt** (last week's
episode comes along) or **Lang** (an overlong episode); both take two slots, so later shows move back
30 minutes, and both only apply to the current week. Its **Vorschau** shows the change before it is saved.
Under Edit each upcoming episode has **Wählen** (Shift-click picks everything in between); the picks are swapped,
moved (−30/+30 or „Verschieben …“) or skipped („Skippen …“) together; two of them can go **Parallel** or, in one slot,
**Nacheinander**. **Lücke schließen** on a day heading moves the later shows up for this week, never before their
release. After Rückgängig the notice offers **Wiederholen**. The pencil on a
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

**Bearbeitungsrechte (21 Dec 2026, helper v30):** no GitHub key in any browser. Ryo (`PLAN_OWNER` in common.js,
`OWNER` in the delays helper, `BOARD_OWNER` in the votes helper) and the people he switches on under Mehr › Wartung ›
Bearbeitungsrechte (`moves.json` `editors`: `{ person, at }`) edit the Plan: move, skip, plan catch-up and rewrite days.
They sign in as everywhere else with Discord, AniList or MyAnimeList; a PIN never counts here (the votes helper's
`/identity/check` with `login: true`). The delays helper checks that sign-in on every save, against the file as it is
then, so switching someone off works at once; it writes `by` and the commit name itself. Only Ryo changes the editors,
the delay reasons and uses his tools (nicknames, link reports, Discord delivery, Wartung restarts, Trailer watch and
search, Advent review): they go through the helper's `gh` call (`githubCall` in common.js), which allows only a fixed
list of GitHub paths, always on `main`. The private Wordle solver and PIN resets ask the votes helper the same way.
The old editor links (`#editor=…`) and a stored `movesKey` are dropped from the browser.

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
| `.github/workflows/` | GitHub runs: `discord-daily.yml` (daily Discord post), `daily-status.yml` (LiveChart status and alternative links), `source-health.yml` (AniWorld reachable?), `trailers.yml` (trailer playlists), `season-livechart-refresh.yml`, `season-votes-deploy.yml` (deploys the votes helper), `schedule-delays-deploy.yml` (deploys the delays and MAL helpers), `morning.yml` (Morgenlauf: on the morning signal the Sheet copy with the Season Chronicle, the Gegner-Scout reports, the Anime-Börse closes and the LiveChart status in one run with one push), `check.yml` (every pull request, one run: the site check, all tests including the votes helper's and the bot's, and screenshots of the views), `bot-check.yml` (pull requests that change `bot/`, which `check.yml` skips: the bot's tests, formatting and undefined names), `cache-version.yml` (raises the `CACHE` name in `sw.js` by itself), `bot-signal.yml` (tells the Discord bot that the plan changed; secret `DISCORD_WEBHOOK_BOT_SIGNAL`, see the bot's README "Signal from the site"), `bot-release.yml` (publishes a bot update when the version in `bot/package.json` goes up), `push-notice.yml` (someone other than the owner pushed or merged: one message in the logs channel with what they did, `tools/push-notice.mjs`), `health-check.yml` (daily Wartung check: failed or overdue jobs, old data, helpers not answering or answering in another shape (`helperShapes`: answer fields, login and Origin guards, the delays helper's deployed version), yesterday's Workers KV use against the free plan's daily limits (Cloudflare analytics with `CLOUDFLARE_API_TOKEN`; warns at 80 %), plus the website check `tools/site-health.mjs`; a message in the logs channel only when something needs a look, judged like Mehr › Wartung › Zustand by `health-core.js`) |
| `tools/check-site.mjs` | The pull-request check: loads the live site with the changed files, fails on page errors, views or dialogs that don't open, or a Discord message that doesn't build; `SCREENS=dir` also saves screenshots |
| `index.html`, `plan.css` | The Plan and its own look (only `index.html` loads `plan.css`) |
| `style.css` | What every page shares: colours, header, buttons, dialogs. A change here reaches every page |
| `app.js` + `app-*.js`, `common.js`, `mal.js`, `early.js`, `drag-moves.js` | The page's scripts. `app.js` and its parts load in this order and share one scope: `app.js` (loading and drawing the week), `app-season` (Startet bald, season end, new Guckplan offer), `app-local` (local list), `app-accounts` (accounts, menus, settings), `app-progress` (✓, scores, sync), `app-catchup`, `app-moves` (moves, Nachholen, editors), `app-movedialog` (the move dialog, catch-up planner), `app-split` (Folgen aufteilen: a batch release over several evenings), `app-discord`, `app-absence` (delays, absences), `app-dayedit` (Wochenübersicht, editing a day), `app-start` (start-up, links, Listen-Check), `app-views` (transfer, views, welcome, help). Plus shared helpers, MyAnimeList, first paint, dragging |
| `sw.js` | Offline copy for the home-screen app; its `CACHE` name changes with every published version |
| `planner.html`, `planner-core.js` (solver), `planner.js`, `planner.css`, `xlsx.js` | Watch planner (suggestion, editing by hand, Testmodus with made-up votes). Rows in the Sheet are only hidden or shown by hand: a new Guckplan tab hides nothing itself, "Solo" or "Special" in Slot keeps a row off the weekly plan |
| `tierlist.html`, `tierlist.js`, `tierlist.css` | Tier-Liste (per season or whole year, and person, kept in the browser). Covers come from `seasons.json` first, AniList only fills the gaps |
| `season-preview.*`, `season-trailers.json`, `workers/season-votes/` | Season Preview and its votes helper (Cloudflare Worker writing votes into the Sheet; setup in its README) |
| `tools/sheet-backup.mjs`, `backup/sheet/` | Nightly copy of every Sheet tab (CSV) plus hidden rows/columns and person colours; the git history is the version history. The pages also find Guckplan tabs someone hid in the Sheet in it (`guckplanTabs` in `common.js`), so past seasons can be hidden there and still count. When Google does not answer, the Plan and the Watch-Planer read this copy (a notice says so; never cached), and hidden people and colours come from it when the Sheets API fails |
| `cover-game.*`, `cover-core.mjs` | Cover-Rätsel ("Etwas schärfer" costs points, not Taler) |
| `certificate.mjs`, `game-sounds.mjs` | For Wrapped and Jeopardy: the Urkunde as a PNG (a title, or the winner of a game), and the sounds (buzzer, drum roll, applause; computed, no files; one on/off switch per browser) |
| `result-verdicts.mjs`, `fake-titles.mjs` | For the daily games: the line under a result, and the invented titles of the Anime-Quiz and the year board (never the ones in Wrapped) |
| `jeopardy.html`, `jeopardy.css`, `jeopardy-studio.css`, `jeopardy-studio.svg`, `barlow-condensed-*` (its font, SIL Open Font License), `jeopardy.mjs`, `jeopardy-core.mjs`, `jeopardy-pptx.mjs`, `jeopardy-year.mjs`, `jeopardy-photos.mjs`, `jeopardy-buzzer.mjs`, `jeopardy-view.mjs`, `jeopardy-questions.mjs`, `jeopardy-sync.mjs` | Jeopardy (Spiele › Jeopardy): build boards (categories, values, pictures, Daily Double by hand or by chance at the start, Final Jeopardy) or read a PowerPoint deck in the browser (point fields linking to question slides; answers on a linked/next slide or appearing on click; a slide saying "halbe Punkte" in between becomes the clue's hint; a rules slide saying "anteilig" splits the category's points by the names on each answer slide, ticked in the host's own window; every picture of a slide — pictures, picture-filled shapes, backgrounds, SVG, crops — laid out as on the slide into one image, logos repeated across the deck left out), or fill one from the Guckpläne in `chronicle-lite.json` (a whole year, until March the previous one, or one of the last four seasons, each with its own mix: three written categories about the shows of that season from `jeopardy-jokes.json`, on the year's board one of each season, and all four seasons equally often in the rest, always of different kinds; a search history appears line by line and looks like one, a dialogue for two readers gets random stage directions, above each clue stands what is looked for, each category brings a sentence about how it is played (`how`) and each clue the explanation of its jokes for the answer (`why`), and looks like what it is (paper, chat, script, `docLook` in `jeopardy-view.mjs`), a round of "Lustigste Antwort gewinnt" with another task in each field, and one made from data with another puzzle in each field: an invented title, a replaced word, an estimate, whoever stands alone with a high score from `quiz-scores.json`, two titles crashed into each other, at last three at once; six fields up to 1,000 points, from easy to really hard, from 300 on with a hint for half the points; without written ones the board fills up with whole categories from data; round 2 repeats no show of round 1; with AniList reachable also a category of six different useless photos of covers, `coverCategory` and `jeopardy-photos.mjs`, one of them behind a fake-out; the written ones are packed so nobody reads them in passing, new ones once a season with `tools/jeopardy-jokes.mjs`, see [docs/JEOPARDY_WITZE.md](docs/JEOPARDY_WITZE.md)), or take a finished one for two people reading aloud, without pictures (`boards` in `jeopardy-jokes.json`), then host the game on a shared screen (each round starts with its categories one by one, which can be skipped; the answer shows who had it and explains the hints, in one's own boards up to four per field and in the final, written in the editor; scores, undo, wagers, keys, a hint per clue after which everyone may try again for half the points; a background picture per category, chosen in any of its fields, which a single field can leave out for a large picture; a fake-out shown before a field's real question; optionally a second board as round 2, worth double, with the final after it). Boards live in this browser's IndexedDB; export/import as `.jeopardy.json`. Signed in with an account, one's own boards and running games are also saved online and shared between one's own devices (`jeopardy-sync.mjs`, the votes helper's `/jeopardy/boards`, one Durable Object `BoardBox` per person, no other member can read them): when the list or a board opens, when the page comes back into view and a few seconds after changes. Changed on two devices, both states stay as two boards; an empty device deletes nothing; **Sicherungen** restores earlier versions (up to 17 per board) and, for 30 days, deleted boards, always as a board of its own. A picture field takes a file, a pasted picture or a link (fetched through the votes helper's `/jeopardy/image`, then kept in the board). With the buzzer on, the pictures of opened clues lie at the helper for the evening (12 hours, under random addresses). Buzzer (switch in the game setup): players sign in at `jeopardy.html#buzz` and press on their own device; the host frees it with B after reading, a wrong answer frees it for the others. The votes helper's `/buzzer` (Durable Object `BuzzerRoom`, WebSockets that sleep while idle, one room) decides by each device's own reaction time, so ping doesn't count. The players' page also shows the board, the open clue with its pictures and the scores (`jeopardy-view.mjs`): the host's page sends only what its own screen shows at that moment, so answers, hints and the question behind a fake-out arrive when they are revealed; sharing the screen stays possible as a reserve. From 900 px on, a running game fills the browser window for host and players. The host sees who leaves the page while a question is open (the page tells when it is hidden: another tab, minimised, phone locked; only a hint). Whoever pressed has 7 seconds to answer (shown on both screens with a sound at the end, the host decides; not for clues with several names). With the buzzer on, Final Jeopardy runs there too: everyone enters stake and answer on their own device (30 seconds for the answer, then what is typed goes in by itself and it closes; estimation questions the same), the helper keeps them until the host closes the final, then they are revealed one after another; whoever has no device is entered by the host. "Fragen von euch": at `jeopardy.html#fragen` everyone sends up to two secret questions to the votes helper (`/jeopardy/questions`); the owner's game setup adds them as extra categories, kept with the running game and never in the board; equally many from everyone, each worth 300; whoever sent one is locked out (named only after the answer) and gets half the points once somebody else has it right; an opened one is used up. Marked as an estimation question (the answer is a number), everyone but the author enters an estimate on their own device like in the final; the closest gets the points, and the host decides about the author's half (suggested within 15 %, for years 1900 to 2100 within 2 years) before the author is named. Marked as "Lustigste Antwort gewinnt" (wrong answers only; its answer may stay empty), everyone but the author writes one at the same time (45 seconds), then all vote on their own device for one that isn't theirs: mixed, without names, the same joke twice counts as one and its writers share the points and the right answer is taken out. The most votes get the points, a tie is decided by the host before the names appear, and the author gets the half if the winner has at least half of all votes; without the buzzer the host marks the winner by hand. The buzzer sound (one's own from the Taler-Shop, else the usual one) plays for the host and on every player's device that was touched before. Buzzer-Sabotage: between two questions whoever is last may, once a game and from three players on, lock someone out of the next question with the buzzer (picked on their own device, the host can take it back). Teams (a switch in the setup, off by default): the host names two to six teams and puts everyone into one or draws them; `play.players` are then the teams with `members`. The points are the team's, everyone keeps their own buzzer. A wrong answer sits the whole team out, for a question of "Fragen von euch" the author's whole team (for the funniest answer only the author, but nobody votes for their own team and there is no half on top of an own win; when only one team may estimate, it has to be close to get points). The final has one stake and one answer per team, whoever of it hands in last. Buzzer-Sabotage is one per team and hits one person of another team. The Wanderpokal goes to all members of the winning team. The result shows small titles from the game (`credits`: fastest press, biggest fall, worst estimate …), on the players' devices too, and the owner can hand over the Wanderpokal (`pokal.svg`; never by itself, so trial runs don't count): the last winner carries it on the profile card, all winners stand in the Museum The running game is a studio on a roof terrace (`jeopardy-studio.css`): one light shows what is going on, the podiums hold points and ✓/✕, whoever was right last picks next, a wrong answer turns that podium off and the others on again; the host's other controls are folded away under "Regie" (key R). |
| `game-account.mjs`, `game-progress.mjs` | Today's five daily games (all three title difficulties) follow a verified person through the votes helper's `POST /daily-progress`. Open the games page again on the other device to load the latest snapshot. When several people are signed in, choose one in this tab. The import button copies only missing rounds for today after confirmation. Practice, endless games, long-term statistics and share text stay local. Stale writes cannot replace a completed round. No polling. |
| `games.html`, `games.js`, `games.css`, `games-words.json` | Spiele (Tools menu): Titel-Rätsel, one word a day from the Guckplan titles (6 tries, share as emoji grid). New words go at the END of `games-words.json` so earlier days never change. On every first of the month the daily puzzle is the **Main Character Wordle** (`games-characters.json`, curated by hand, no AniList request): the name of a main character, one list per level |
| `tools/trailers.mjs`, `.github/workflows/trailers.yml` | Daily: trailer playlist for each season list still ahead ("Winter 2027"), unlisted, in the list's order; picks and link in `trailers.json` |
| `trailer-picks.json` | Optional, by hand: `{"Winter 2027": {"<title as in the list>": "<YouTube video ID>"}}` replaces a wrong pick (`""` = no trailer for that show, `"auto"` = a new show although it looks like a sequel: picked automatically; `{"channel": "Team ONIBE"}` = like "auto", and that channel's videos are searched for and preferred) |
| `tools/youtube-login.mjs` | **Runs on the PC.** One-time YouTube login for the trailer playlists (see "Trailer-Playlist") |
| `tool-theme.js` | For Higher / Lower: light/dark (and the accent colour) as chosen on the main page |
| `quiz-scores.json`, `tools/quiz-scores.mjs` | "Wer hat das bewertet?" in the Anime-Quiz: the anime at least four of the group scored, from the public AniList lists in `wrapped-profiles.json` (never Troddl). Once a week, with the Börse prices |
| `chronicle.json`, `chronicle-lite.json`, `tools/chronicle.mjs`, `chronicle-overrides.json` | **Season Chronicle**: the one foundation for the group's history, rebuilt every morning after the sheet backup (Morgenlauf, `morning.yml`). `chronicle-lite.json` is written with it: only what Profile and Museum read. Per season (spring 2020 on) the **plan** (source `plan`: Guckplan/Aniplan/Wochenplan or the 2022/23 tick tab; `grid`: the 2020/21 weekday grid; `list`: seasons that only had their list with the votes) and the **season list**, kept apart; shows with each person's entry as written (`meanings` says what Ja, Vielleicht, Allein, Default, TRUE … mean), hidden rows = dropped, hidden columns = inactive people. Planned or voted, never "watched". Drafts, copies, the MAG group and unrelated tabs are listed under `excluded` with the reason. `chronicle-overrides.json`: a person's decision per tab (gid → role) instead of a guess |
| `chronicle/<season>.json`, `tools/chronicle-archive.mjs` | **Season archive**: one file per season with its final plan, its season list and **how the plan changed** (shows added/removed/dropped/back, moved slot/time/weekday, each person's entry from → to, people added/hidden), built every night from the backup's saved versions in git history (the plan tab followed by its gid). Changes are recorded since the backup began (12 Nov 2026). The running season says `laufend`; two weeks after its end a season is frozen (`frozen`) and never written again. Seasons over before the backup began are `abgeschlossen` with their final plan only and follow Chronicle corrections. Never deleted |
| `ranker/` | Higher / Lower. The separate repository `anime-ranker` only forwards here and keeps the ranker's weekly data (`db.json`) |
| `wrapped.*`, `wrapped-bets.mjs`, `wrapped-profiles.json`, `wrapped-art.svg`, `wrapped-scenes/` | Anime Wrapped, with one drawn scene per card theme; its Publikumswette (`#tippen`) uses the votes helper's `/bets` |
| `room-connection.mjs` | The browser's line to a room of the votes helper (Jeopardy's buzzer, Wrapped's Publikumswette) |
| `scout.html`, `scout.mjs`, `scout.css`, `scout-core.mjs`, `scout-groups.json`, `scout-data.json`, `tools/scout-fetch.mjs` | Gegner-Scout, only in the Mehr menu while Rei's AniList account is connected: handball match reports (nuLiga, HVBerlin) read without a library and written up as text (scorers, line-up, penalties, course of the game). `scout-data.yml` fetches the groups in `scout-groups.json` every morning into `scout-data.json` (started by the Cloudflare helper's morning signal, GitHub's own schedule as fallback; the Wartung check reports two failures in a row in the logs channel) (games without a report, postponed or scored at the table are kept as such); PDFs added on the page stay in that browser. A new season or league: add a line to `scout-groups.json` (championship and group number from the nuLiga address) |
| `streams-de.json` | Where each Guckplan show streams in Germany (from LiveChart) |
| `airings.json`, `tools/airings.mjs` | The Guckplan shows' AniList airing times from two weeks back to four ahead, saved by the Morgenlauf; the Plan reads them instead of asking AniList (only personal shows and other weeks are asked; a file older than 36 hours is ignored). `uploads`: the episodes the YouTube feed has for shows added without AniList (`addedShows` with a YouTube link); the Plan uses them instead of its weekly estimate |
| `seasons.json`, `fallback-links.json` | Season index and the alternative show links (daily GitHub run) |
| `nicknames.json` | Short show names for the Discord message (written from the Discord dialog) |
| `daily-post.json` | Today's Discord post (date, message id, text), written by the daily run so a later change can edit it |
| `moves.json` | Moves, delays and kept delay reasons (only on GitHub, written by the page and the delay helper) |
| `tools/build-streams.mjs` | Rebuilds `streams-de.json` (about 7 minutes; must run from Germany); the daily GitHub run uses it for the status part only |
| `tools/livechart-pages.mjs`, `tools/season-window.mjs`, `tools/fallback-links.mjs`, `tools/check-sources.mjs` | Reading LiveChart's pages; which seasons are read (the current one, the next one in the last month); the alternative show links; the AniWorld check |
| `seasons.json` › `extras` | The Season-Helfer's tick list: shows of LiveChart's "All" list beyond its TV list (web series, TV series filed elsewhere). Never movies (LiveChart's movie list), OVAs or specials (AniList must say TV or ONA) or short-form; sequels, remakes and spin-offs only when someone in the group has an earlier part on their AniList list (not just planned). Read with the season lists (`seasonExtras`, `tools/livechart-pages.mjs`) |
| `tools/weekly-run.mjs` | The weekly German run on the PC (see "Weekly refresh"): takes the stream tools from GitHub, then builds, checks and publishes. A crashed check (`title-check`, `key-check`) is reported but no longer stops the upload, and a step Windows could not start (exit 3221225794) gets one more try. Copied to the PC; updates itself from here |
| `tools/publish.mjs` | Runs on the PC (needs `tools/github-token.txt`): takes the newer data from GitHub first, runs the secret guard, then uploads the changed data files (`--code`: the page too, after the tests) |
| `tools/secret-scan.mjs` | The secret guard: stops a publish or a bot zip that contains a GitHub key, Discord webhook address or bot token |
| `tools/mal-check.mjs` | **PC only, retired 13 Dec.** (`tools/weekly-run.mjs` no longer starts it since 23 Dec; the file on the PC can go). Its checks (the MyAnimeList helper answers, asks for a login, turns strangers away, runs the version in `workers/mal-helper/`) run daily in the Wartung check (`tools/health-check.mjs`) |
| `tools/title-check.mjs` | Weekly on the PC, read-only: lists Guckplan shows whose AniList title looks off, for `TITLE_FIXES` in `common.js` (or `TITLE_KEEP` in the tool, if the title is fine) |
| `tools/key-check.mjs` | Weekly on the PC, read-only: warns three weeks before the publish key (`tools/github-token.txt`) runs out |
| `tools/weekly-alert.mjs` | **Runs on the PC.** End of the weekly run: anything that needs a look goes to the bot test channel through the webhook in `tools/alert-webhook.txt` (this PC only; `--test` sends one test line) |
| `tools/site-health.mjs` | The website check on GitHub, daily in the Wartung check (`health-check.yml`), read-only: every live page has the same security rule as in the repo and loads scripts only from the site itself, no key is in the repo, GitHub Pages shows the newest version. A problem goes into the Wartung check's one message in the logs channel. It replaced the PC's `tools/live-check.mjs`, whose own lists went out of date. Since 27 Nov the PC's `tools/weekly-run.mjs` no longer runs `live-check.mjs` (the file is still on the PC, unused) |
| `tools/discord-daily.mjs` | Posts today's schedule to Discord every day at 09:00 (GitHub run `discord-daily.yml`, started by the Cloudflare helper, see below) |
| `workers/schedule-delays/` | The Cloudflare helper: saves delays and absences for everyone and starts the daily Discord post and the afternoon LiveChart status |
| `tabs.json`, `tools/tab-list.mjs` | The Guckplan's tab list for first visits (names and tab numbers only), written on publish |
| `tests/` | The page clicked through in a simulated browser and checks of single functions; `npm ci` there, then `node --test 'tests/*.test.mjs'` (every pull request runs them all) |

## Setup and background

The one-time setup steps and the longer background live in [docs/SETUP.md](docs/SETUP.md), so this file stays the hand-over:

- [Weekly refresh](docs/SETUP.md#weekly-refresh)
- [Putting it online (one time)](docs/SETUP.md#putting-it-online-one-time)
- [Verspätungen für alle (one time)](docs/SETUP.md#verspätungen-für-alle-one-time)
- [Täglich auf Discord (one time)](docs/SETUP.md#täglich-auf-discord-one-time)
- [Trailer-Playlist (one time)](docs/SETUP.md#trailer-playlist-one-time)
- [Trying it locally](docs/SETUP.md#trying-it-locally)
- [Anime Wrapped](docs/SETUP.md#anime-wrapped)
- [Schichtplan (work plans from Discord)](docs/SETUP.md#schichtplan-work-plans-from-discord)
