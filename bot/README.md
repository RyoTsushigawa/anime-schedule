# Discord Bot

A small Discord bot, configured entirely from inside Discord with slash commands.

Thanks for hosting it! It needs very little: around 100 MB of RAM, almost no CPU, and no
open ports.

## Features

| Command | What it does | Who can use it (default) |
|---|---|---|
| `/customcommand add / edit / delete` | Custom slash commands with text, embeds and reactions. `edit` opens the embed when the command has one, else the message; `part` picks the other (Discord forms hold five fields) | Manage Server |
| `/schedule add / toggle / remove / on / off / list` | Post custom commands automatically on chosen days and times | Manage Server |
| `/autoreact add / remove / list` | React automatically to messages in a channel, filtered by sender and words | Manage Server |
| `/rolebuttons create / add / remove / edit / delete` | Panels with buttons members click to get or remove roles | Manage Roles |
| `/tickets setup / settings` | Panel with a button that opens a private `support-<name>` channel, in a hidden "Support" category (created with the first ticket unless one is set) | Manage Server |
| `/ticket close / add / remove` | Used inside a ticket | Ticket owner / staff |
| `/post` | Posts several custom commands at once, e.g. `montag dienstag`; the newest post of each follows later edits of the command | Everyone |
| `/wheel spin / edit / list / editors` | A wheel that picks something at random with **🔄 Nochmal drehen** and **🗑️ Gewinner entfernen** buttons. One group wheel per server (admins and chosen editors edit it), plus a personal wheel for everyone | Everyone; editing the group wheel: admins and editors |
| `/status on / off / edit / reset / show` | The bot's status shows today's next show, using today's `daily-post.json` (with weekday commands + site skips/recaps/delays as fallback before 09:00). A manual day edit takes priority | Manage Server |
| `/woche [person]` | This week's plan from the site's `week-post.json`, one block per day with who is away; with a person only that person's absences. Only for you | Everyone |
| `/hilfe` | Every command of the server with its one-line description. Only for you | Everyone |
| `/heute [public]` | On-demand view of today's live schedule, active delays, absences and skipped shows (private by default) | Everyone |
| `/tagesbefehle an · aus · jetzt · status · ping` | `/montag` … `/sonntag` follow the site's plan by themselves (opt-in, off by default): the morning job writes `week-post.json`, the bot checks it every 10 minutes and replaces each existing weekday command's plan part. Your own text below a line `---` in a command stays. `aus zuruecksetzen:true` puts back the text from before the first sync. `ping kanal:#…` posts a short "@Montag bearbeitet" there when today's shows change (`ping` without a channel: off). | Manage Server |
| `/anime <titel> [public]` | Quick lookup of German streaming links, group nickname and next episode time (`streams-de.json` + `nicknames.json`) | Everyone |
| `/delay add / remove / list` | Today's delay (Verspätung) on the group's schedule site, with optional `merken:true` to save funny reasons and one-click Undo after adding. Needs `DELAYS_URL` and `DELAYS_KEY` | Everyone |
| `/abwesend add / remove / list / schichtplan` | Planned absences (`person` optional = yourself, `spontan`, optional `grund`), single-day exceptions on recurring rules, and tracked Schichtpläne. Needs `DELAYS_URL` and `DELAYS_KEY` | Everyone |
| **Abwesend eintragen** (right-click or long-press a message › Apps) | Enters whoever wrote the message as away (or `spontan da`), reading simple cues like `morgen`, weekdays, `erst ab 21 Uhr`, `ab 20:30 weg` or `spontan`/`vielleicht`. Private reply with **↩ Rückgängig** and a today/tomorrow switch | Everyone |
| **Heute raus** (button under the daily 09:00 post, sent by the bot) | Enters whoever clicks as away today, whole day. Private reply with **↩ Rückgängig**; an older day's post only says so | Everyone |
| **Später da** / **Früher weg** (buttons next to Heute raus) | Private reply with today's show times ("ab 20:30 da" / "ab 21:00 weg"; the first show is left out, that's Heute raus). The picked time enters whoever clicks as away until / from then, with **↩ Rückgängig** | Everyone |
| **Als Befehl übernehmen** (right-click or long-press a message › Apps) | Copies a message (e.g. a webhook's rules embed: text, colour, images, footer) into a custom command and posts it in the same channel as the bot. That post follows later edits of the command; the old one can be deleted | Manage Server |
| **Als Schichtplan merken** (right-click or long-press a message › Apps) | Follows someone's edited work plan message live on every edit (`messageUpdate`) plus a daily 08:30 safety check. Only changes absences it entered itself | Everyone |
| `/info user / role / server` | Information about members, roles, the server | Everyone |
| `/tools clear / slowmode / echo` | Delete messages, set slowmode, send a message as the bot | Manage Messages |
| `/settings restart-notice` | Channel where the bot reports restarts, updates (with version numbers) and rollbacks | Manage Server |
| `/settings check` | Private report of bot version, sync health, integrations, which group names are not yet linked to a Discord account, channels, roles and permissions | Manage Server |

Who can use which command can be changed in Discord under
Server Settings → Integrations → the bot.

`/settings check` also checks for missing scheduled commands and ticket transcript
settings. It suggests repairs without changing settings or sending test messages.
This command always requires Manage Server, even if its Discord command access is changed.

## Local checks

Run `npm test` from the project folder. The checks do not connect to Discord or modify
saved bot data. After installing updated code and restarting the bot, use
`/settings check` in Discord to inspect that server's configuration.

## What you need

- **Node.js 18 or newer** (`node --version` to check)
- **pm2** to keep it running: `npm install -g pm2`
- The **bot token**, which you'll get separately (it's not in this zip on purpose)

## First-time setup (Linux)

1. Unzip this folder wherever you want the bot to live.
2. Copy `.env.example` to `.env` and replace the placeholder with the bot token:
   ```
   TOKEN=the-token-you-were-given
   ```
3. Install, start, and make it start again after a reboot:
   ```
   bash update.sh
   pm2 startup
   ```
   `pm2 startup` prints one more command. Copy and run it.
4. Once, so pm2's log files don't grow forever:
   ```
   pm2 install pm2-logrotate
   ```

## Updating

1. Put the update zip into the bot folder (don't unzip it).
2. Run:
   ```
   bash update.sh bot-update.zip
   ```
   It saves the current version (code and data) in `previous-version/`, unpacks the
   update, installs the packages and restarts the bot. Updates contain code only, so
   they never touch the token or the server's data.
3. Check the log: `pm2 logs custom-commands --lines 20`

Needs `unzip` (`sudo apt install unzip` if it's missing).

### If an update breaks something

```
bash rollback.sh
```

Goes back to the version in `previous-version/` and restarts. Commands and settings
changed since the update are kept. `bash rollback.sh --with-data` also restores the
data from before the update.

## Automatic updates

The bot's code lives in the folder `bot/` of the public repository
[RyoTsushigawa/anime-schedule](https://github.com/RyoTsushigawa/anime-schedule). When its version in
`bot/package.json` goes up, GitHub tests it and publishes the update zip as the release `bot-latest`,
together with `bot-update.json` (version, file name, SHA-256). `auto-update.sh` on the host reads that
every 15 minutes and, when there is a newer version:

1. downloads the zip and checks it against the SHA-256 (no match: nothing changes),
2. installs it with `update.sh` (as above: the token, `.env` and the data are never touched),
3. checks a minute later that the bot is running and not restarting over and over. If it isn't,
   `rollback.sh` puts the previous version back and that version is never tried again
   (`.auto-update-skip`).

Everything it does goes to `auto-update.log` in the bot folder. With a restart-notice channel
(`/settings restart-notice`), Discord also shows each restart.

**Switching it on (once):**

1. Install this version by hand first. Because older versions of `update.sh` don't know
   `auto-update.sh` yet, take the new `update.sh` out of the zip first:
   ```
   unzip -o bot-update-8.0.0.zip update.sh && bash update.sh bot-update-8.0.0.zip
   ```
2. Check that it works: `bash auto-update.sh --dry` (says what it would do; with the newest version
   installed it says nothing).
3. Run it every 15 minutes, as the user the bot runs as (`crontab -e`, one line; use the bot folder's path):
   ```
   */15 * * * * bash /path/to/bot/auto-update.sh
   ```

Needs `curl`, `unzip`, `sha256sum`, `flock` (all standard on Debian/Ubuntu) besides Node and pm2.

**Pause:** `touch .no-auto-update` in the bot folder; delete the file to resume. **Go back by hand:**
`bash rollback.sh` as before; then `touch .no-auto-update` so the next run doesn't install that version
again.

**Who can ship code to the host:** anyone who can push to `main` of the repository (or run its
workflows). Keep that circle small and the GitHub accounts protected (two-factor login); the network
isolation below limits what a bad version could reach.

## Network isolation (own VLAN)

The bot only makes outgoing HTTPS connections (port 443) and needs no open ports. In its own VLAN:

- **Block** everything to the home network (all private ranges: 10.0.0.0/8, 172.16.0.0/12,
  192.168.0.0/16, and the router's admin page), except DNS (and NTP if the router provides them).
- **Block** all incoming connections. The web editor (`WEB_EDITOR`) only listens on the machine itself.
- **Allow** outgoing 443 to the internet. If the firewall can filter by name (DNS-based rules or a
  proxy), these are all the bot needs:

| Host | For |
|---|---|
| `discord.com`, `gateway.discord.gg` and its regional `*.discord.gg` hosts, `cdn.discordapp.com` | Discord |
| `api.github.com` | the site's delays and moves (`moves.json`) |
| `ryotsushigawa.github.io` | the site's breaks, nicknames, absences |
| `github.com`, `objects.githubusercontent.com`, `release-assets.githubusercontent.com` | automatic updates (release downloads redirect there) |
| `registry.npmjs.org` | installing packages during an update |
| `schedule-delays.shigeruhagano.workers.dev` | `/delay` and `/abwesend` (`DELAYS_URL`) |
| `anime-season-preview-votes.shigeruhagano.workers.dev` | the 09:10 morning check (`/health`, once a day) |
| `www.livechart.me`, `docs.google.com`, `sheets.googleapis.com`, `graphql.anilist.co`, `www.youtube.com` | only with `GERMAN_BACKUP=on`: the backup German stream run (v8.13) |

Discord and GitHub use changing addresses behind content delivery networks, so rules by IP address
don't hold; use names, or simply allow 443 out and block the home network.

## Website schedule sync (included in this update)

The bot still uses `/montag` through `/sonntag` as its base timetable. It reads
`moves.json` from GitHub every ten minutes for manual skips, moves and delays,
and `streams-de.json` plus `nicknames.json` from the published website every
ten minutes for confirmed breaks/recaps and title matching. The bot recalculates
its custom status every minute and immediately after a changed fetch. It needs
only outgoing HTTPS access; the website does not contact the bot or need its token.

When a skipped or paused show frees a full 30-minute slot, later shows move up,
except slots protected with Keep Time. A shared slot is only freed when all shows
in it are skipped. Delays are then added based on the original planned times.
A manual `/status edit` for a particular date takes precedence over automatic
sync and can be removed with `/status reset`. Unrecognized show names continue
to use the original weekday command, so spellings should match the website's
English or romaji titles, or a nickname stored in `nicknames.json`.

Install this zip directly over the existing bot with `bash update.sh <zipname>`.
**You do not need to install v4 first:** this is the complete v4 package plus
the status-sync improvements. Keep the existing `.env` and `data` directory.
After restarting, use `/status show` to inspect the current status. To run the
included sync checks locally, use `npm run test:sync`.

## Everyday commands

```
pm2 logs custom-commands      # see output / errors
pm2 restart custom-commands   # restart
pm2 stop custom-commands      # stop
```

## Good to know

- **Only one copy may run at a time.** If two copies use the same token, every
  command gets answered twice.
- **Last working version:** every update keeps the version before it in
  `previous-version/` (only one copy, replaced on the next update).
- **No port forwarding needed.** The bot only makes outgoing connections (port 443): to
  Discord, GitHub (the schedule's delays) and, for `/delay`, the schedule's helper.
- **Message Content Intent:** auto-react word filters and full ticket transcripts need
  it switched on in the Discord Developer Portal (Bot page). Without it the bot still
  runs and prints a warning at startup.
- **Status:** the weekday commands' lines that start with a time (`19:30 Name`) are used.
  The last show of the evening is assumed to run 30 minutes, then the status says "Arbeitszeitbetrug" (also before the first show and on days without one; with `/status off` it stays empty).
- **Delays:** the bot reads the schedule site's delays from GitHub every ten minutes (one small
  outgoing request, no login) and moves the status times by them. `/delay` saves through the
  site's helper; for that, add two lines to `.env` (the site's owner gives you the values):
  `DELAYS_URL=https://…workers.dev/` and `DELAYS_KEY=…`. Without them `/delay` only says it isn't
  set up, and everything else works as before. At start the bot checks once that the helper takes
  its key and says so in the log (`pm2 logs custom-commands`). The key itself is never sent: each
  request is signed with it, only to an `https://` address, never along a redirect, and `.env` is
  made readable only by the bot's own user on every update.
- **Time zone:** `/schedule` and the status use German time. To change it, add e.g.
  `TIMEZONE=Europe/London` to `.env`.
- **`bill.json`** is left over from the old bill feature and isn't used anymore. It can
  be deleted.
- **Web editor:** there is a small browser editor for custom commands, off by default.
  Add `WEB_EDITOR=true` to `.env` to use it at `http://localhost:3000` (only reachable
  from the machine itself).
- **Keep `.env` private.** Anyone with the token controls the bot.

### Windows

Double-click `start.bat`. It installs dependencies if needed and restarts the bot
automatically if it stops. To start it on login, put a shortcut to `start.bat` in the
Startup folder (Win + R → `shell:startup`).

## Files

| File | What it is |
|---|---|
| `bot.js` | The bot: custom commands, auto-react, startup |
| `features/` | Built-in commands (info, utility, role buttons, tickets, wheel, post, schedule, status, delay, absent, settings; `absent-message.js` is "Abwesend eintragen" on a message, `shift-plan.js` and `shift-text.js` the Schichtplan); `site-delays.js` reads the site's moves and delays, `status-sync.js` reads public LiveChart recap notes and nicknames |
| `store.js`, `data.js` | Reading and saving the data files |
| `reply.js` | Confirmations that remove themselves after a few seconds |
| `web.js` | The optional web editor |
| `update.sh` | Installs/updates and (re)starts the bot with pm2 |
| `rollback.sh` | Goes back to the version before the last update |
| `auto-update.sh` | Installs newer versions from GitHub by itself (see "Automatic updates") |
| `auto-update.log` | What the automatic updates did *(created on the first run)* |
| `start.bat` | Windows launcher with auto-restart |
| `.env.example` | Template for the `.env` file with the token |
| `commands.json` | Custom commands *(data)* |
| `schedule.json` | Automatic posts *(data, created on first use)* |
| `autoreact.json` | Auto-react rules *(data, created on first use)* |
| `rolebuttons.json` | Role button panels *(data, created on first use)* |
| `tickets.json` | Ticket settings and open tickets *(data, created on first use)* |
| `wheels.json` | The group wheel, its editors and everyone's personal wheel *(data, created on first use)* |
| `status.json` | Status on/off and changed day plans *(data, created on the first change)* |
| `settings.json` | Restart notice channel and bot status *(data, created on first use)* |
| `shifts.json` | Remembered Schichtplan messages and the absences entered from them *(data, created on first use)* |
| `previous-version/` | The version before the last update (created by `update.sh`) |


## v5: Sync the live status with the schedule website (includes all v4 files)

This **v5 archive is a complete replacement package** built directly on the supplied
`bot-update-2026-11-07-v4.zip`. The friend hosting the bot **does not need to install v4 first**.
It keeps all v4 commands, `/delay` signing and validation, permissions, updater, rollback
script, configuration and the original bot source files.

The status continues to read the existing weekday custom commands as its **base schedule**.
It now also reads the website's **public** data:

- `moves.json` **every ten minutes** (same request v4 already used for delays): manual
  skips for the current week and changes to the delay list.
- `streams-de.json` and `nicknames.json` **every sixty minutes**: recognized LiveChart
  recaps and recorded breaks, plus mappings between long anime titles and their nicknames.
- When a whole 30-minute watch slot is skipped or paused, shows below it move up;
  **Keep Time** prevents that gap from closing. Delays are applied after the slot shift.
- Shows the bot cannot match confidently are left alone. A dated `/status edit` remains
  a manual override for that date; use `/status reset` to return to automatic syncing.

**Known limitation:** the website's per-date *Pausen aufrücken* checkbox is saved in an
individual browser; it isn't published to the bot. The bot uses the site's default
behavior (move up after a confirmed break). It also cannot reconstruct every newly
moved-to-weekday show from the commands alone; the weekday commands remain the base.
The public status data can take a few minutes to propagate through GitHub Pages. With lightweight polling, website changes can take up to ten minutes for moves/skips/delays and sixty minutes for broadcast metadata. The bot still checks its locally cached schedule every minute and updates Discord only when the status text changes. Bot-originated /delay commands apply immediately after the helper confirms them.

The bot **does not send or store credentials on the schedule website**. No extra secret,
web server, browser, or open port is required on the host.

### Installing v5 on the host

1. Copy `bot-update-2026-11-09-v5-light.zip` into the existing bot directory.
2. Run `bash update.sh bot-update-2026-11-09-v5.zip`.
3. Check `pm2 logs custom-commands --lines 30` and `/status show` in Discord.
4. Verify a known break/skipped slot and a delay, then compare with the website.

The updater retains `.env`, bot configuration and saved commands. A rollback remains
available using `bash rollback.sh`.

To run the new pure calculation tests: `npm run test:sync`.

### Lightweight refresh policy

- `moves.json`: at most one request per **10 minutes**, including manual skips, moves and delays.
- `streams-de.json` and `nicknames.json`: at most one request each per **60 minutes**.
- Discord status: calculated locally each minute, sending a presence update **only on change**.
- After a website outage the metadata retries no faster than once per **5 minutes**; the last good data is preserved.
- A successful `/delay` request refreshes local delay data immediately without waiting for the next poll.

This v5-light zip is the complete v4 + v5 update package; it does not require installing either earlier version first.

### Pre-release reliability review (v5 lightweight)

- `/status show` (Manage Server permission) now reports **Website schedule** and **Breaks & nicknames** last successful sync ages, with a warning if the most recent attempt failed. This reads local timestamps and makes **no extra requests**.
- Website schedule data is validated before replacing the bot's last known changes; malformed responses leave the previous good data intact.
- The metadata startup request is only initialized once.
- `npm test` runs the bundled tests (the old package script listed test files that were not in the ZIP).
- This does **not** add any new polling or extra Discord API calls.


## v7 shipping review (9 November 2026)

This ZIP is a **complete update**, not a patch requiring older archives. It keeps the v7
absence command, all earlier commands, and the lightweight website sync policy.

Pre-shipping fixes:

- Concurrent refresh requests now share one in-flight fetch, avoiding duplicate GitHub
  requests when a slash command and the shared clock refresh at once.
- The startup Discord intent check has an eight-second network timeout, so a slow
  response won't hold up startup indefinitely.
- The Linux updater rejects unexpected archive paths, symlinks and protected data
  files **before making any changes**. It requires Python 3 for this check.
- The updater no longer deletes a saved `birthdays.json` file; obsolete birthday
  source files can still be removed without discarding personal data.
- Existing `.env` credentials and configuration are not included in the archive;
  supply them only on the hosting machine. No extra background timers are added.

After installation, run `/status show` and check `pm2 logs custom-commands --lines 30`.
The code and pure tests can run locally without a Discord connection (`npm test`),
but live Discord integration must be checked on the host.

## v8 (20 November 2026): "Abwesend eintragen" and "Als Schichtplan merken" on a message

A complete update like v7 (install it with `bash update.sh bot-update.zip`, nothing else to change).

- New: right-click (on a phone: long-press) a message › **Apps › Abwesend eintragen**. Whoever wrote
  it is entered as away for today, the whole day, through the same helper as `/abwesend` (needs
  `DELAYS_URL` and `DELAYS_KEY`, as before). The answer is only for you and has **↩ Rückgängig**.
  Discord names are matched to the group's names (the site's "Wer ist wer"); when that isn't clear,
  the names come as buttons.
- `/abwesend add / remove` work as before; their saving moved into `markAway` / `markBack` so both use it.
- After the update the bot registers the new entry itself. If it doesn't show in Discord yet, reload
  Discord once (Ctrl+R).
- New: **Als Schichtplan merken** on a message, for a work plan someone keeps editing (e.g. Marius's
  "Arbeitszeiten" message). The times there are when the person is available from: a day from 19:00 on
  becomes "abwesend bis 22:00" on the site, earlier times and "frei" mean nothing. Recurring things like
  "montags und mittwochs erst ab 21 Uhr" are entered once on the site (Abwesend › Wiederkehrend), not
  by the bot. Once a day at 08:30 (before the 9:00 post) the bot reads the message again and follows edits, one small request a day; it never changes
  absences someone entered by hand. Following edits needs **Message Content Intent** (Discord
  Developer Portal › the bot › Bot), which auto-react word filters use too; the answer says if it's off.
- `/abwesend list` also shows the site's recurring absences ("Wiederkehrend", e.g. "Marius: Mo, Mi · bis 21:00"); the bot ignored them before.
- New: **instant updates from the schedule site** (optional, see "Signal from the site" below). The status
  line follows a change on the site within seconds, and the bot reads the site only hourly otherwise.
- `shifts.json` is new data: `update.sh` and `rollback.sh` treat it like the other data files.
- `npm test` includes `tests/absent-message-test.mjs`, `tests/shift-text-test.mjs`, `tests/shift-plan-test.mjs`, `tests/absent-list-test.mjs` and `tests/site-signal-test.mjs`
  (no Discord connection needed).

## v8.1: Live daily-post sync, `/heute`, `/anime`, smarter absences & update diagnostics

- **Live status from `daily-post.json`:** Uses today's resolved schedule (including moved-in shows and absence-caused pauses) automatically, falling back to `/montag`–`/sonntag` before 09:00.
- **New `/heute` command:** Shows today's live plan, active delays, absences and skipped shows on demand (ephemeral by default, optional `public`).
- **New `/anime` command:** Looks up German streaming links, group nickname and next episode time using the already-cached `streams-de.json` and `nicknames.json`.
- **Smarter absences (`/abwesend` & `Abwesend eintragen`):** `person` is now optional on `/abwesend add` and `remove` (auto-detects the caller); adds `spontan` (`spontan da`), optional `grund` (up to 60 chars) and single-day `skip` exceptions on recurring rules. Right-click `Abwesend eintragen` detects day/time/`spontan` cues (`morgen`, weekdays, `erst ab 21 Uhr`, `ab 20:30 weg`, `vielleicht`) and offers a today/tomorrow switch next to `↩ Rückgängig`.
- **Live Schichtplan edits & `/abwesend schichtplan`:** Follows edits to tracked messages immediately via `messageUpdate` (keeping the 08:30 check as safety net) and adds `/abwesend schichtplan` to view, re-sync or stop tracked plans.
- **`/delay` polish:** Adds `/delay list`, optional `merken:true` to remember custom delay reasons in the random pool, and a one-click `↩ Rückgängig` button after `/delay add`.
- **`/wheel spin` quick buttons:** Adds **🔄 Nochmal drehen** and **🗑️ Gewinner entfernen** buttons right under each spin result (respecting personal-wheel owners and group-wheel editors).
- **Update & health visibility:** Restart notices include version numbers (`v8.0.0 → v8.1.0`) and flag rollbacks; `/settings check` reports version, sync health, helper config, `SIGNAL_CHANNEL` and tracked Schichtpläne; `site-signal.js` clears pending delayed metadata timers on bursts.
- **Minimal host footprint:** Disables unused Discord.js gateway caches, sweeps idle messages and users, uses HTTP `ETag`/`304 Not Modified` on all schedule/metadata polls, caches `Intl` formatters and the `/anime` catalog, reduces `auto-update.sh` to a single Node check per cron run, and skips `npm install` on code-only updates.

## v8.4: Schichtpläne only here

- The site's own daily Schichtplan job on GitHub is gone; the bot is the one place that reads work plans. It reads them with the site job's newer text reader (a day listed without its own time takes the next time in the sentence).
- Absences the bot enters from a Schichtplan carry the reason "Schichtplan": the site marks them "Schicht", and only those are the bot's to change. A plan the site's job entered before stays as a hand entry. To move a plan over: right-click its message › **Apps › Als Schichtplan merken**.
- v8.4.1: when you mark a plan, an entry from the site's old job that is that person's alone and says exactly what the plan says gets the reason "Schichtplan". The bot then lists it (before, it answered "Gerade keine späten Tage") and follows later edits.

## v8.14: /woche, /hilfe, /abwesend kalender, morning check

- `/woche [person]` and `/hilfe` (see the table). `/abwesend kalender [monat]` shows a month as a small calendar with `*` on the days someone is away, then who on which day.
- Morning check: at 09:10 (Berlin) the bot looks once whether today's Daily Post went out (`daily-post.json` carries today's date) and whether the votes helper's `/health` answers fine. Only if not, it writes "Morgen-Check" to the restart notice channel (`/settings restart-notice`). It only reads; the Daily Post is not changed. One request to the helper a day.
- A custom command named like a built-in one (`woche`, `hilfe`) is left out of Discord's list instead of making the whole list fail; rename it with `/customcommand`.

## v8.13: backup for the site's German stream run (opt-in)

The site's German stream links come from a weekly run on the owner's PC (LiveChart shows the streams for the
visitor's country). When that PC stays off, e.g. on a trip, the bot can stand in: with `GERMAN_BACKUP=on` in the
`.env` it looks at the site's stream data once a night at 03:17. Only when that is more than 8 days old does it take
the stream tools from the site, run them in a temporary folder (about 15 minutes, one request every 5 seconds, a few
MB of memory) and send the result through the schedule's helper (`DELAYS_URL` and `DELAYS_KEY`, as for `/delay`).
No GitHub key is needed here. The helper only saves it while the PC's data is still over a week old, so the PC
always wins. While the PC runs normally the bot does nothing but that one nightly check. Off by default; the log
says `German backup run: …` when it ran. It needs this host to be in Germany. Extra hosts it reaches (see "Network
isolation"): `www.livechart.me`, `docs.google.com`, `sheets.googleapis.com`, `graphql.anilist.co`, `www.youtube.com`.

## v8.12.1: the restart notice tells a signalled update

An update that came by the release signal (v8.11) says so: "Bot updated (…) and restarted right after the release". Without that ending it came by the timer, so the signal didn't arrive (check `SIGNAL_CHANNEL`). Also: `package-lock.json` carries the bot's version again (it still said 8.1.0).

## v8.12: one edit command

`/customcommand embed` is gone: `/customcommand edit` opens the embed form when the command has an embed, else the message form. The option `part` opens the other one (the reactions of an embed command, or a first embed for a text command; with `part: Embed` a new name creates an embed command, as `embed` did).

## v8.11: updates arrive right away

When a new version is published, the release workflow posts one line as "bot-update" through the site's signal webhook (the hidden `SIGNAL_CHANNEL`, nothing new to set up). The bot then runs `auto-update.sh` at once, so an update lands within a minute or two instead of at the next timer run. The timer (`*/15` in cron) stays as the fallback. Only on Linux hosts with `auto-update.sh` and a `SIGNAL_CHANNEL`.

Also: before publishing, the release now unpacks its own zip and starts the bot from it (without a token, so it only loads every file); a missing file stops the release instead of the bot.

## v8.10.1: the update zip has everything again

8.9.0 to 8.10.0 never started on the host: a new file sat outside `features/`, so the update zip left it out, the bot stopped at once and `auto-update.sh` rolled back (and skips those versions for good). The file is in `features/` now, and a test checks that every file the bot imports goes into the zip.

## v8.10: Als Befehl übernehmen

Right-click (or long-press) a message › **Apps › Als Befehl übernehmen**, enter a name (e.g. `regeln`), and the bot saves the message as a custom command and posts it right there. Its first embed is copied with title, text, colour, both images, author and footer; embed fields go into the text. Edit it afterwards with `/customcommand edit regeln`: the bot's post changes with it (v8.9). Then delete the old webhook post. An image that was uploaded as a file to the old post has a Discord link that runs out after a while; the bot says so, replace it with a lasting link.

## v8.9.1: the small image top right

The embed form's image field takes two lines: the big image, then the small one top right (the thumbnail, before only in `commands.json`). Both can be GIFs: use the direct `.gif` link (on Tenor or Giphy: right-click the GIF › copy image address), since a link to the GIF's page doesn't show inside an embed. The footer is the form's last field.

## v8.9: posted messages stay editable

`/post` remembers the newest message it posted for each custom command in each channel (in `posted.json`). Change the command later (`/customcommand edit` or `embed`, the web editor, or `commands.json` by hand, e.g. for a thumbnail) and the bot edits those messages within seconds, so a rules post can be kept up to date without a webhook or a new post. Delete the message by hand and the bot forgets it; posting it again in the same channel makes the new copy the one kept up to date.

## v8.8.1: "Name zuordnen" says when a name is only guessed

When no name is saved for an account yet, **Apps › Name zuordnen** says "Gerade (am Namen erkannt, noch nicht gespeichert)": the name only comes from the display name until a button is picked, and only saved names count for the site's Discord login.

## v8.8: Discord login on the site

The names saved for Discord accounts ("Wer bist du?", **Apps › Name zuordnen**) go to the site, so everyone can sign in there with Discord. The bot sends them through the schedule's helper (`DELAYS_URL` and `DELAYS_KEY`, nothing new in the `.env`) when it starts and a few seconds after a new pick. Only the list of Discord IDs and names leaves this PC; `people-ids.json` stays here.

## v8.7.3: "Pause überspringen" from the site

When "Pause überspringen" is switched off for a day on the site (now saved for everyone), a recap or break alone leaves its slot empty in the bot's times too.

## v8.7.2: "Zeiten beibehalten" keeps the shown times

A skip with "Zeiten beibehalten" leaves its own slot empty, but a slot freed earlier that evening still moves the later shows up, as on the site. Before, the later shows went back to their Guckplan times.

## v8.7.1: weekday commands follow the signal

With `SIGNAL_CHANNEL` set, `/tagesbefehle` reads the week plan when the site's daily-post run says it wrote a new one, instead of every 10 minutes (hourly as a fallback). Edits from the site reach /montag … /sonntag within seconds.

## v8.7: ping when a day changes, Später da / Früher weg

The daily 09:00 post gets two more buttons next to "Heute raus": **Später da** and **Früher weg**. Each answers privately with today's show times; one click enters you as away until that time or from it on. The post only carries the buttons once the bot PC has fetched this version (as with Heute raus before).


`/tagesbefehle ping kanal:#channel` (needs `/tagesbefehle an`): when the shows in today's plan change (a time or a show added, moved or removed), the bot posts one short line in that channel, e.g. "@Donnerstag bearbeitet". It pings a role named like the day (Montag, Dienstag, …; case doesn't matter); without such a role the day is just written. The role must be mentionable, or the bot needs "Mention @everyone, @here and All Roles". Nothing else pings: not other days, not absences or notes, not a new week.

## v8.6.1: steadier Discord connection

- After a reboot the bot waits (up to 5 minutes) until Discord is reachable instead of failing the login and restarting over and over. Before, a slow network at boot could also start it without Message Content.
- If Discord ends the connection for good (token reset, intent switched off), the bot exits and pm2 restarts it. Before, it stayed offline while pm2 showed it as running.
- Lost connections, reconnects and replayed events show in `pm2 logs custom-commands`.
- With `SIGNAL_CHANNEL`: after a fresh reconnect the bot reads the plan again at once, so signals sent while it was offline aren't missed for up to an hour.

## v8.5.1: everyone in the Guckplan

The name buttons now list every visible column of the current Guckplan (from the site's `chronicle/<season>.json`), so people without an AniList account, like Matthias, can be picked too. Hidden columns stay out.

## v8.5: the bot remembers who you are

When the bot can't tell a person from their Discord name, it shows the group's names as buttons ("Wer bist du?" / "Wer ist …?" / "Wessen Schichtplan ist das?"). The name picked there is now remembered for that Discord account (`people-ids.json` next to the bot), so "Heute raus", "Abwesend eintragen", "Als Schichtplan merken" and `/abwesend` without `person` know it from then on. To set or correct it for anyone straight away: right-click the member › **Apps › Name zuordnen** and pick their name (for people with Manage Server). The bot keeps the Discord user ID, so renaming on Discord changes nothing. The IDs stay on the bot's host, not in this (public) repository.

## Signal from the site (optional)

Without it, the bot reads the site's plan every ten minutes. With it, the site tells the bot when something
changed (a move, a skip, a delay, an absence, a nickname, a new week plan for `/tagesbefehle`), the status
line and the weekday commands follow within seconds, and the regular check only runs once an hour as a fallback.

1. Discord: create a text channel, e.g. `#bot-signal`. Only the bot needs to see it (hide it from everyone
   else). The bot needs **View Channel**, and **Manage Messages** if it should delete the signal lines
   again (otherwise they just stay there).
2. In that channel: Settings → Integrations → Webhooks → New Webhook → Copy Webhook URL.
3. GitHub (the schedule site's repository): Settings → Secrets and variables → Actions → New repository
   secret, name `DISCORD_WEBHOOK_BOT_SIGNAL`, value the webhook URL.
4. On the bot's machine: in Discord, right-click the channel → Copy Channel ID (needs Developer Mode under
   Settings → Advanced), and add to the bot's `.env`:
   ```
   SIGNAL_CHANNEL=the-channel-id
   ```
   then restart the bot (`pm2 restart custom-commands`). The log says "Listening for schedule changes in
   the signal channel".

The bot doesn't need to read the message text for this (no Message Content Intent). Nothing in the
webhook line is secret; it only says that the plan changed.
