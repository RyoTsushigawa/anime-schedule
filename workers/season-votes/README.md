# Season Preview group voting Worker

Season Preview voting is designed for a small friend group. **No AniList login or account mapping is needed.** One shared private group code unlocks voting for the current browser session, after which friends select any existing group member column. This is intentionally **not an individual identity system**: anyone with the code may cast or change any group member's vote.

## Setup

Google blocks key files for service accounts by default, so the Worker writes as the **sheet owner** through their own
Google login (the same OAuth client as the trailer playlists, but a separate key that may only use Google Sheets).

1. Google Cloud (the trailer playlist project): **APIs & Services → Library → Google Sheets API → Enable**.
2. On the PC in `tools`: `node youtube-login.mjs --sheets`, log in with the account that owns the Guckplan sheet.
   It saves `tools/sheets-refresh-token.txt` (PC only, never uploaded or pasted anywhere).
3. GitHub **Actions** secrets: `SEASON_GOOGLE_REFRESH_TOKEN` (that file's line), `SEASON_SHEET_ID`,
   `CLOUDFLARE_API_TOKEN`
   (template "Edit Cloudflare Workers") and `CLOUDFLARE_ACCOUNT_ID`. `YOUTUBE_CLIENT_ID`/`YOUTUBE_CLIENT_SECRET` are
   reused. (A service account still works where allowed: `SEASON_GOOGLE_SERVICE_ACCOUNT_EMAIL` + `SEASON_GOOGLE_PRIVATE_KEY`.)
4. Run the manual GitHub Actions workflow **Deploy Season Preview voting Worker**.
5. Add the Worker's URL as `previewVotesUrl` in `config.json`; the voting bar then appears on the Season Preview.
6. Choose a name, vote. Voting is open (the owner's choice); an optional `SEASON_GROUP_ACCESS_CODE` (16+ random
   characters) would ask for a shared code once per browser session.

## What the Worker enforces

- Every request needs a group member: an AniList or MAL login (`X-AniList-Token` / `X-MAL-Token`) of an account in
  "Wer ist wer", a Discord login (`X-Discord-Token`, see below), or, for the Guckplan's visible columns without a list account (read from the site's `chronicle/<season>.json`, so a
  new member needs no code change), `X-Person` with their PIN (`X-Person-Pin`).
  The shared code in `X-Group-Code` still counts as well: the GitHub jobs use it, and browsers that saved it
  earlier still send it (the pages no longer ask for it; a new `SEASON_GROUP_ACCESS_CODE` shuts those out).
  `GET /access` only checks this; `POST /vote` checks it on **every** request, and a signed-in member votes only in
  their own column (Ryo and Marvin in MaRyo). Reading needs a member too: several reads list KV keys, and the
  free plan allows 1,000 lists a day.
- Only the existing spreadsheet and its standalone `Winter YYYY`, `Frühling YYYY`, `Sommer YYYY`, or `Herbst YYYY` tabs are writable. Active `Guckplan` tabs are blocked.
- Only exact person column headers after `Uhrzeit` are allowed. `Default` remains a reset state, not an ordinary vote option.
- `Okinawa 3` is allowed only for `Quecks`, `Rei` and `Terra`, even if another name is supplied.
- Each requested cell is compared against the browser's previously read value before writing. The Worker requires confirmation of one updated cell and reads it back afterward. Google Sheets values are not an atomic compare-and-swap, so extremely close simultaneous votes on the same cell can still race.
- Users see updated Sheet values on reload and during periodic foreground refreshes.

## Security / tradeoffs

This is **lightweight shared access**, not anonymous public editing. The key is never embedded in the static site, and the Cloudflare service-account credentials never reach the browser. A code is a bearer secret: anyone with it can select a friend's column, and the Worker cannot determine which friend actually voted. Share only with trusted group members and rotate the code if it leaks. Browser dev tools, browser extensions, or an XSS attack may access a code stored in sessionStorage. Restrict Worker CORS to the GitHub Pages origin; CORS alone is not authentication and direct HTTP clients can still send requests if they have the code. Configure rate limiting and review logs as appropriate before wider public use. Never set `GROUP_ACCESS_CODE` to a publicly known value.

Run `node --test tests/season-votes-worker.test.mjs` to verify the access and vote restrictions.

## Seasonal Anime Awards

The same Worker keeps the ballots for `awards.html` in a Cloudflare KV namespace `anime-awards` (binding `AWARDS`),
which the deploy workflow creates on its first run. `GET /awards?season=Herbst 2026` gives only the names of who has
voted until someone presses **Auflösen** (`POST /awards/reveal`); after that it gives all ballots and
`POST /awards/ballot` is refused for that season. A ballot gives up to three picks per category in order
(12, 10 and 8 points, Eurovision style), for 29 categories; a single title from older ballots counts as 12.

A vote for a show's title in Bestes Opening / Ending counts for its song when the show has only one: the page sends those
songs with `/awards/reveal` (`songs: { opening: { title: 'OP1 „Song“' } }`), the needed ones stay in `meta:<season>` and
are filled in when the ballots are read. The stored ballots stay as they were cast.

A tie (points, 12s and 10s all equal) goes to the higher group rating of the anime behind the pick (the lower one for
`worst` and `disappointment`), from `boerse-prices.json` and the `ratings` in `quiz-scores.json`. The same rating, or one
without a rating, shares the win: bonus, Award-Dividende and Prediction Jar count for each winner. Decided once at
Auflösen and kept in `meta:<season>` as `ties: { category: { winners, ratings } }`, which `GET /awards` hands to every
page; seasons revealed before have none and keep their winner (alphabet). These Taler go into the newest season being
traded (the next one opens 14 days before it starts).

**Ceddl of the Year** candidates are collected over the season: `GET /awards/ceddl?season=…`,
`POST /awards/ceddl` `{ season, name, anime, by? }`, `POST /awards/ceddl/remove` `{ season, id }` (closed after
Auflösen, at most 60). The optional group code applies here too. Tests:
`node --test tests/awards-worker.test.mjs`.

## Wrong streaming links (U45 → repair queue N55)

The weekly plan's day menu has "Falschen Link melden". Reports are kept in the same KV namespace (prefix `report:`):
`{ id, at, status: 'pending' | 'fixed' | 'rejected', anilistId, title, service, url, suggestion?, note?, resolvedAt?, resolution? }`.

- `POST /reports` `{ anilistId, title, service, url, suggestion?, note? }`: adds a pending report (https links only,
  short plain text, at most 200 pending; the same link and suggestion again is answered `{ duplicate: true }`).
- `GET /reports?status=pending` (or `fixed`, `rejected`, or no status for all): newest first.
- `POST /reports/resolve` `{ id, status, resolution? }`: closes or reopens one.

The optional group code applies here too. Tests: `node --test tests/link-reports-worker.test.mjs`.

## Only for yourself (Awards ballots, Börse orders, your own Börse account)

The helper checks who is acting. A person with an AniList account in "Wer ist wer" (`wrapped-profiles.json` on the
site) sends their AniList login (`X-AniList-Token`); the helper asks AniList whose it is (`Viewer`) and keeps
nothing. MaRyo's two accounts are two people (RyoTsushigawa = Ryo, MilkyWay95 = Marvin, `ACCOUNT_PERSON`). A person
without AniList sends a PIN (`X-Person-Pin`), set the first time; only a salted SHA-256 is kept (`pin:<person>`),
and 5 wrong tries lock it for 15 minutes. A person with AniList can't be claimed with a PIN.
`GET /identity?person=` says which applies; `POST /identity/check` tests it; the owner resets a PIN with
`POST /identity/pin-reset` `{ person }` and the site's GitHub key in `X-Owner-Key` (checked with GitHub).
Tests: `node --test tests/votes-identity.test.mjs`.


## Börse-Taler from the quiz and Season Preview votes

`POST /stocks/earn/{quiz,cover,wordle,synopsis,duel}` credits one daily result per game and person: quiz/cover 25 Taler for 5/5 or 12 for 3–4/5; Wordle 10/20/35 for a daily win on normal/hard/extreme; synopsis 20 for a first-try solve or 12 for a second-try solve; Score-Duell 25 for 10/10 or 12 for 6–9/10. Wordle levels each have a separate daily claim.
Season Preview votes pay 1 Taler once per show and person (MaRyo's column pays Marvin and Ryo), only for the coming season's preview
(until four weeks into that season): a vote (`POST /vote`) pays for every filled-in show not paid yet, earlier votes too, and opening
the preview (`POST /vote/earn` `{ gid, person }`) collects it without voting. Changes and resets pay nothing; at most 100 per preview
and person, so filling it in one sitting pays in full. Paid into the
newest Börse season that is trading (`earnvote:<gid>:<column>`, `earnquiz:<person>:<day>`).

## Advent calendar answers

GET /advent/answers?year=2026&door=0 and POST /advent/answers ({year, door, person, text}) require the existing group code. Door 0 is the sample; 1–24 unlock at midnight Europe/Berlin in December 2026. POST also verifies the author through the existing AniList/PIN identity. Text is limited to 1000 characters. Each author has a separate KV key per door (advent:2026:<door>:<person>); resubmitting replaces only that author's answer. Responses are visible to the group immediately and remain available later. KV propagation can take a short time across locations; clients render a successful save from the response and expose manual refresh. No Google Sheet or bot changes.

The static calendar's ?preview=1 view opens all doors for editorial review without writes or opened-door progress. It is a convenience preview, not an access-control boundary; normal API unlock dates still apply.

## Discord login

- The site sends people to Discord (the bot's application, scope `identify`), Discord sends them back to the main
  page with a code, and `POST /discord/login` turns it into the helper's own token (180 days, signed with a key
  from `DISCORD_CLIENT_SECRET`). Nothing is written for a login.
- Who is who: the bot's `people-ids.json` (only on its host) goes through `schedule-delays` (service binding
  `VOTES`) to `POST /discord/people`, signed with `DISCORD_LINK_KEY`, which both deploy workflows derive from the
  Cloudflare token. Kept in KV `discord:people`, written only when it changes. Every request looks the person up
  again, so taking someone out of the bot's list ends their login. MaRyo's two accounts: Ryo's Discord ID, the other one is Marvin.
- Secrets: `DISCORD_CLIENT_SECRET` (GitHub secret of the same name); the redirect address
  `https://ryotsushigawa.github.io/anime-schedule/` must be set in the Discord application.

## Jeopardy buzzer

`/buzzer` is a WebSocket into its own Durable Object (`buzzer.js`, class `BuzzerRoom`, one room, apart from the ledger).
The first message carries the sign-in, checked by the ledger's `/identity/check`. The host frees the buzzer; after the
first press the room waits 400 ms for slower connections and then ranks by the reaction each device measured itself.
`{t:'watch'}` instead of a sign-in is for lamps in Home Assistant: it only gets `{t:'state',phase,round}`, no names.
Final Jeopardy: the host sends `{t:'final',step}` (`wager`, `answer`, `done`), players `{t:'bet'}` and `{t:'answer'}`. The host's
screen is shared, so until `done` it only gets the names of who is ready; players only ever get their own entry.
`seconds` limits the time to answer: after a press it is only shown (`open`), in the final late answers are refused.
"Lustigste Antwort gewinnt" (`funny`) has the step `vote` in between: everyone gets the answers mixed and without names and sends
`{t:'vote',pick}`, never for their own or their team's (`players[].team`); with `shared` a team has one stake and one answer; who wrote what and the votes go to the host with `done`.
The host's page also sends `{t:'view',view}`, what its screen shows right now (at most 60,000 characters); the room hands it
to the players, also to late ones. Its pictures: `POST /jeopardy/picture` (members, `image/*`, at most 6 MB) gives a random
id, `GET /jeopardy/picture?id=` the picture. They lie in the room's own storage and are deleted after 12 hours, when the
next one comes in.
Sockets hibernate and the pages' pings are answered without waking the object. Tests: `node --test tests/buzzer.test.mjs`.

## Wrapped's Publikumswette

`/bets` is the same kind of room as the buzzer (`bets.js`, class `BetRoom` on top of `BuzzerRoom`, one room). The host's
page asks the question of the card on screen, players pick, the host's page sends the answer when it opens. The state
names who picked and who was right, never what someone picked; the ranking goes to the host only. The points are kept
for reloads; a host coming back after six hours starts from zero. Tests: `node --test tests/wrapped-bets.test.mjs`.

## Jeopardy pictures by link

`GET /jeopardy/image?url=` (members) fetches the picture behind a link and hands it on: only `image/*`, at most 20 MB,
nothing is stored.

## Jeopardy boards online

`/jeopardy/boards` keeps each person's own boards and running games (`boards.js`, class `BoardBox`, one Durable Object per
person, apart from the ledger and not in its backup). Only an account sign-in counts (Discord, AniList, MyAnimeList; no PIN,
no group code), and it alone decides whose boards they are. `GET` lists them, `?id=` gives a board (`&rev=` an earlier
version, `&play` the running game), `POST` saves `{ id, base, title, updated, text }`, a game `{ id, base, at, play }` or a deletion
`{ id, base, remove: true }`. `base` is the revision the device knows; an outdated one gets 409. Pictures lie once each under their
SHA-256 (`/jeopardy/boards/picture?hash=`); a board that names unknown ones gets `{ missing }`. Limits: 10 MB a picture,
400 MB a person (the free plan has 5 GB in all). Tests: `node --test tests/jeopardy-sync.test.mjs`.

## Jeopardy "Fragen von euch"

`GET /jeopardy/questions?person=` gives a member's own questions and how many each person has sent; `POST` with
`{ person, questions: [{ q, a, guess?, funny? }] }` (`guess: true`: an estimation question, `a` is a number; `funny: true`: the funniest answer wins, `a` may be empty) replaces their own (at most two). The owner gets the names of everyone with an account as `people` and may add `for: <person>`: the questions are added to
that person's, whose own ones stay unseen. `GET /jeopardy/questions/board` (all of them) and
`POST /jeopardy/questions/done` `{ id }` (opened in a game, so used up) are for the owner's sign-in only.
`POST /jeopardy/cup` `{ id, names, points, title }` (owner) gives the Wanderpokal for a game, without names it is taken back; `/profiles` returns
all of them as `cups`, the last one holds it (record `jeopardy-cups`).
Ledger records `jeoq:<person>`. Tests: `node --test tests/jeopardy-questions.test.mjs`.

## Taler-Shop

`/shop` (balance, buying, wearing, and the actions `gift`, `rent`, `epitaph`) and, beside it:

- `/shop/sound`: someone's own buzzer sound, a WAV of at most 3 seconds that their browser cut and shrank (`shop-sound.mjs`). The
  Jeopardy host's page fetches it for everyone who joined.
- `/shop/bocchi`: the rented days of the bot's status. No sign-in, only the site's Origin: the bot reads it once an hour
  (`bot/features/rent.js`).
- `/shop/epitaphs`: people's own words on graves in the Museum.

The messages on gifts go only to the person who got them (`/shop?own=1` and `/notify-prefs`, for the bell). Ryo can take out a rented
day or an epitaph (`rent-clear`, `epitaph-clear`); the Taler go back. Everything lives in the ledger, nothing in KV.
