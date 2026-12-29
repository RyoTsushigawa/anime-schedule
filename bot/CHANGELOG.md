# Bot changelog

What changed in each bot version. Setup and commands are in [README.md](README.md).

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

## v8.15: data copies, Node 22, day suggestions, sync notice

- Once a day the bot copies every data file (`commands.json`, `schedule.json`, `wheels.json`, `tickets.json`, `settings.json`, `people-ids.json` and the rest) into `backups/<day>/`; the newest seven days stay. To get one back: stop the bot, copy the file from there next to `bot.js`, start it again. `update.sh` and `rollback.sh` leave `backups/` alone.
- Node.js 22 or newer is needed. On an older Node, `auto-update.sh` writes that to its log and unpacks nothing, and `/settings check` says so.
- `/abwesend add` and `remove` suggest the next seven days for `day` and `until_day`; typing a date like `24.10.` still works.
- When the weekday commands haven't synced with the site for over an hour, the restart notice channel hears it once (like the morning check).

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


## v8.32: the German backup run is on by default and switches itself off when it fails

- The backup German stream run (v8.13) runs without a setting, so it arrives with the automatic update and needs no
  change to the `.env`. It still does nothing while the PC's data is fresh: one look at the site's stream data at
  03:17, and the run only when that is more than 8 days old. `GERMAN_BACKUP=off` in the `.env` switches it off.
- A failed backup run (a blocked host, the helper refusing, a broken tool) logs `German backup run failed: …`, stays
  off for this bot version (`german-run.json`) and says so in the restart-notice channel. The next bot version tries
  once more. An update that breaks the bot itself is rolled back by `auto-update.sh` as before.
- If the VLAN allows only listed hosts, add the five under "Network isolation" in the README.

## v8.31: move up or keep the times after an absence

- When an absence makes a slot drop out, the private answer asks at once: **Aufrücken** or **Zeiten beibehalten**, naming what drops out. It comes after `/abwesend add`, the buttons under the Daily Post and "Abwesend eintragen". Without an answer the later shows move up, as before.
- **Zeiten beibehalten** is the same switch as on that day in the Plan and counts for everyone (helper v35, `botPauses`). Whoever enters the absence may answer. **↩ Rückgängig** takes both back.
- For this week the bot knows which slots drop out (`slots` in `week-post.json`, written by the Daily Post job) and asks only then, and only when something comes after the slot. For later days it asks "falls dadurch ein Slot wegfällt".
- Not asked: weekly absences (`/abwesend wiederkehrend`), the Schichtplan, and days whose times are kept already. The Daily Post's wording is unchanged.

## v8.30: /settings check, hide what is meant to be that way

- Under the report of `/settings check` a menu hides notices about settings, channels, roles and rights that are right for this server; a second menu shows them again. Saved per server, for everyone who may use the command. The report says how many are hidden.
- A hidden notice comes back when its content changes, for example when @everyone gets one more right in that channel. What is wrong with the site right now ("Seite und Abgleich") can't be hidden.
- The daily notice about missing channels and roles is unchanged; it tells each of them once anyway.

## v8.29: Rückgängig for /abwesend and /verschieben

- `/abwesend add`, `remove`, `wiederkehrend` and `wiederkehrend-ende` answer with **↩ Rückgängig**, as the buttons under the Daily Post and `/delay` do. It puts back what was there before, for every day of a longer absence. The answer stays instead of vanishing after three seconds.
- `/verschieben` has it after **Speichern**, also for a move for good that replaced one for this week.
- When someone changed the same day, rule or show in between, nothing is touched. The buttons work for two days, also after a restart.

## v8.28: Spontan da under the Daily Post

The daily 09:00 post gets a fourth button, **Spontan da**: one click enters you as `spontan da` for today (not planned with, but might turn up), also in place of an absence you had for today. Private answer with **↩ Rückgängig**, like the other three.

## v8.27: one tally for Discord and the site

- `/strich` and `/strichliste` use the same list as the new page `strichliste.html`: a stroke made on either side counts on both. The votes helper keeps it (through the schedule's helper, `DELAYS_URL` and `DELAYS_KEY`).
- What was counted since v8.24 is handed over by itself after the update; `strichliste.json` stays as it was.

## v8.26: Ryo has the last word on the tally

- `/strichliste löschen` takes a whole entry off the list and works only for Ryo (by Discord ID). Nobody else can add it again; when Ryo makes a stroke for it, it comes back with its old strokes. Everyone still adds new entries with `/strich`.
- The numbers moved to `/strichliste zeigen`.

## v8.25: rented status

- A day of the bot's status can be rented in the Taler-Shop on the site. On that day the saying stands first in the status, the next show follows as usual ("Heute wird nicht geskippt · 19:30 Frieren"). The bot reads the rented days once an hour.
- On by default, because people pay Taler for it: `/status rent on:False` hides the sayings (Manage Server). Ryo can also take a single one out in the Taler-Shop.

## v8.24: /strich and /strichliste

Off by default: `/settings strichliste on:True` switches it on (Manage Server).

- `/strich was:Kumiko sagt GEH` puts one stroke on the group's shared tally and shows the count for this year in the channel. Anything new is simply added; known entries are suggested while typing. **↩ Rückgängig** takes that stroke back.
- `/strichliste` lists everything with this year's numbers, only for you; `jahr:2026` shows an earlier year.

## v8.23: /quiz, and /spruch really there

Off by default: `/settings quiz on:True` switches it on (Manage Server).

- `/quiz` posts one question about the group's Guckplan (the running season and the four before): who had a show, who didn't, which show two people share, which one most people had, which weekday. Everyone guesses with four buttons and can change the guess; after 30 seconds the message shows the answer and who was right. One question per channel at a time; no points are kept.
- Only shows with a clear answer from everyone are used, as on the Jeopardy board. Hidden people and seasons that haven't started stay out.
- `/spruch` was missing from the bot's command list, so Discord never showed it. It does now.

## v8.22.2: two more checks on old data

- `/abgleich` and `/settings check` read the site's plan from GitHub like the Daily Post. Right after a change the published copy is still the old one, so they could name a difference that wasn't there.
- When the site can't be reached while the bot reads the group's names, it asks again after a minute instead of an hour.

## v8.22.1: /settings check reads today's plan fresh

- `/settings check` could say the status and `/heute` differ from the site while `/abgleich` said all is fine: it compared the plan last read (up to an hour old). It now reads the plan again first, as `/abgleich` does.
- The site's 09:00 job now always signals the bot after the Daily Post, so the status and `/heute` follow it within seconds. Before, it did so only when the week's texts had changed too; otherwise they showed the weekday command until the 09:10 check.

## v8.22: /fallakte and /befristet

Off by default: `/settings moderation on:True` switches both on (Manage Server).

- `/fallakte zeigen`: warnings, timeouts, kicks and bans of a person with reason, date and who did it. They come from the server's audit log as they happen, so also when someone uses Discord's own menus or the anti-spam acts. Nothing from before switching it on.
- `/fallakte verwarnen` notes a warning; with `öffentlich:True` the person is told in the channel. `/fallakte löschen` removes an entry.
- `/befristet rolle` and `/befristet bann` end by themselves, also after a restart or after switching the module off. `/befristet liste` shows what runs, `/befristet behalten` makes one permanent. A role or ban ended by hand takes its timer with it.
- When ending one fails, Bocchi tells the restart notice channel once and tries again every 10 minutes.
- The bot needs **View Audit Log**, **Ban Members** and **Manage Roles**; `/settings check` names what is missing.
- `rollback.sh` keeps today's `cases.json`, `people-ids.json` and `absent-undo.json` too (the last two went back to their state before the update).

## v8.21.1: quieter rights check

- `/settings check` no longer warns about the bot's own role with Administrator: it keeps it (Ryo, 22 December). Other bots with Administrator are still named.
- It no longer warns that @everyone may mention @everyone: that is fine among friends (Ryo). Stronger rights of @everyone are still named.

## v8.21: undo keeps the old absence, the site's words, /heute with streams, /spruch

- **↩ Rückgängig** (and "Stattdessen morgen/heute") after "Heute raus", "Später da", "Früher weg" and "Abwesend eintragen" puts the day back to how it was: an earlier entry (also from the Schichtplan) and a weekly absence come back. Before, the undo deleted them too. When someone changed the day in between, nothing is touched. The steps are kept in `absent-undo.json` for two days, so an update in between doesn't lose them.
- Absences read as on the site: "weg ab 20:00" and "da ab 21:00" instead of "ab 20:00" and "bis 21:00", also in the helper's messages (v33). `/heute`, `/woche` and `/abwesend kalender` name people who only miss single episodes ("teilweise").
- `/heute` keeps "(Finale)" and "(x2)" (`/woche` too, for today) and links the German streams behind each show.
- `/heute` and `/delay` stay with the evening until 06:00, as the status and the site do.
- `/spruch neu / liste / löschen`: the group's own lines for the status when nothing is on, a different one each day. "Arbeitszeitbetrug" stays one of them, and the only one until someone adds more.

## v8.20: rights check, server backup, anti-spam switch

- `/settings check` has a part "Rechte": strong rights of @everyone (server-wide or in one channel), bot roles with Administrator, channels everyone sees inside a private category, and a ticket log or signal channel everyone sees. The ordinary roles with Administrator are listed as information.
- Once a day (from 09:10) the bot checks whether a channel or role its settings need is gone, and tells the restart notice channel once.
- The daily copy in `backups/<day>/` also holds the server's channels, categories, roles and permissions (`server-<id>.json`).
- `/settings backup` (Manage Server): that structure and the bot's data as one private file. Nothing is restored automatically.
- `/settings anti-spam on:False` switches the anti-spam rules off; they stay on by default.

## v8.19: anti-spam

Fixed rules for messages of people (not bots), in every channel the bot can read. The bot says in the channel what it did and why.

- The same person pinged 3 times or more in one message: 5 minutes timeout.
- The same message 5 times within 30 seconds, or 8 messages within 8 seconds: 5 minutes timeout.
- The same text or picture in 3 channels within a minute (hacked accounts): 60 minutes timeout, the copies are deleted.
- A link whose text shows a different address than it opens: the message is deleted.
- Needs **Timeout Members**, **Manage Messages** and the Message Content Intent; `/settings check` names what is missing. Discord doesn't allow timeouts for the server owner, admins or roles above the bot's.

## v8.18: the status keeps going after midnight

- A time before 06:00 belongs to the evening before, as on the site: Sunday's 00:30 comes after Sunday's 23:30, also for delays and "Heute raus". After midnight the status goes on with that evening's plan until its last show is over, then it names the new day's.
- The evening's last show stays for as long as it runs: "(x2)", several episodes and long episodes take more than 30 minutes (`slots` in `daily-post.json`; nothing changes in the Daily Post itself).

## v8.17: /verschieben, /planänderungen, weekly absences, grouped /hilfe

- `/verschieben` (Manage Messages): one show to another day and time, this week or for good. A preview first (where it is now, what it replaces, who already has that time), saved only with **Speichern**, through the schedule's helper (v28, `botMove`), on top of the current moves.json.
- `/planänderungen` (only for you): the latest saves of moves.json with what changed and who.
- `/abwesend wiederkehrend` and `wiederkehrend-ende`: weekly absences from Discord, the same as "Wiederkehrend" on the site.
- `/hilfe` in groups, with examples.
- `/settings check` names what is wrong with the site integrations (GitHub limit, missing Daily Post, weekday commands, plan check) and what to do.
- Automatic updates check that the new version really logged in to Discord (`.alive`, written every minute), not only that the process runs; otherwise it goes back to the old one.

## v8.16: /abgleich, plan check, /woche like /heute

- `/abgleich` (only for you): today's plan on the site next to the Daily Post in Discord, the bot's status and `/heute`, and today's weekday command (when `/tagesbefehle` keeps it in step), with each difference named ("fehlt 20:00 …", "anders: 20:30 …").
- The same check runs every 10 minutes from 09:15. When a difference lasts 30 minutes, the restart notice channel hears it once ("Plan-Abgleich").
- `/woche` shows today the way `/heute` and the status do (today's delays included); the other days as before.
