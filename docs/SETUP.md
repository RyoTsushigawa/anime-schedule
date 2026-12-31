# Setup and background

Moved out of the README on 17 December 2026; the README keeps the hand-over and the file list.

## Weekly refresh

(Everything in this section runs on the owner's PC. Its tools are in this repository; only the key files are **PC only**.)

A Windows scheduled task, **Anime Schedule - German streams**, runs `tools/weekly-run.mjs` every day at 05:00
(and, when the PC was off then, as soon as it is on) without opening a window. It only does the work when the site's
`streams-de.json` is older than 6 days (the daily GitHub run keeps its date), or, from the 15th of a season's last
month, when more than half of the next season's shows in `seasons.json` were last read 6 days ago or never
(`providersDue` in `tools/season-window.mjs`), so it stays weekly and any day the PC is on makes up a missed week; `--force` runs regardless. A run first takes `build-streams.mjs`, the tools it loads
and `weekly-run.mjs` itself from GitHub (a file GitHub doesn't answer for keeps the PC's copy), then runs
`build-streams.mjs`, the checks and `publish.mjs`. The output is in `tools/last-run.log`.
Each run, a skipped one too, reports how it went to the votes helper (`POST /pc-run` with the site's GitHub key from
`tools/github-token.txt`, one KV write a day); Mehr › Wartung shows it as "PC-Lauf (Deutschland)" with the next due date, and warns 14 days before that key runs out (GitHub names the end date when the helper checks the key).
It reads where the upcoming season's shows stream (the `wo` column of `seasons.json`) every 28 days, and in
every weekly run from the 15th of a season's last month (mid December for winter, mid March, mid June, mid September),
when Crunchyroll and the others announce their lineups. Wartung › Zustand says which shows still wait
for it, and warns when a run left most of them out.
It runs on this PC rather than on GitHub because LiveChart shows the streams for the visitor's country (there is no
region setting), and GitHub's servers are in the US.

**When the PC is off for a while:** the Plan keeps working with the last German data; breaks, next episodes and the
season catalogue still come from the daily GitHub runs. Only new German stream links and the next season's services
wait; Wartung warns once the stream links are 10 days old. Any computer in Germany with the tools below can do the run meanwhile.
The Discord bot's host (also in Germany) is the backup for trips: unless its `.env` says `GERMAN_BACKUP=off`, the bot runs
`build-streams.mjs` itself when the site's stream data is more than 8 days old, and sends the two files through the
delays helper (`germanData`, signed with the bot's key), which saves them only while the PC's data is over a week old
(bot v8.13, on by default since v8.32; helper v27; `bot/README.md`). A failed backup run switches it off until the next
bot version and says so in the bot's restart-notice channel.

**New PC (or a second one):**
1. Install Node.js (LTS) and download this repository (`git clone` or "Download ZIP"), then `npm ci` in `tests/`.
2. Copy the private files that stay on the PC from the old PC into `tools/`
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
   only the repository `anime-schedule`, permissions **Contents: Read and write** and **Actions: Read and write**
   (the second for the owner's Discord-delivery retry and the Wartung restarts, which run through this helper since v30).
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
   **Contents: Read and write**; that is all the daily start needs (Actions is for the owner's restarts, see above).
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

Herbst 2026 and the year 2026 use only Guckplan data and AniList's public season lists (covers,
genres, episode counts, popularity): no AniList/MAL list reads of a person, even with linked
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
**Watching it together (December 2026):** the group's cards for the most popular shows, the closest pair and
the titles hide their answers; →, a click on the card or **Auflösen** opens one at a time. **Vollbild** fills
the screen with the card (for a Discord stream). `wrapped.html?season=Jahr 2026` opens a whole year.
Each person gets one title (`WrappedStats.titles`): whoever stands out most from the group in something, with
their own number as the reason. A year averages its weeks over the seasons, adds up the Börse's trading
profits and shows each season's Awards winner. Winter 2026 is read from its tab "Aniplan Winter 2026".
Without AniList the cards appear without pictures, genres and the Geheimtipp.
**Just for fun:** three real titles and an invented one (`WRAPPED_FAKES`), the longest title to read in one breath, the
time converted into other things, the group as an anime's cast (`WRAPPED_ROLES`) and an oracle (`WRAPPED_ORACLE`).
These and the recipes move on every season (`wrappedTurn`) and are the same on every device.
**Urkunde speichern** on a person's own title card draws a certificate as a PNG (`certificate.mjs`).
**Publikumswette:** one person leads (**Publikumswette** → **Ich leite**), everyone else opens `wrapped.html#tippen` on their
own device and taps a guess before each **Auflösen**; the last card but one shows who knows the group best. Only the
group's cards that can be known have bets (`bets` in `wrapped.js`), not the drawn lots (cast, oracle).
A reload or a lost line costs nothing: the card, the opened answers and the points stay for six hours. After a rehearsal
**Punkte auf null** starts again from the first card with every answer hidden.
**Sounds:** a drum roll before each answer (another click skips it) and applause on the last card, computed in
`game-sounds.mjs`; **Ton an/aus** next to the cards switches them off, for Jeopardy as well.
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

