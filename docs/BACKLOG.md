# Backlog: the one list

Everything that is open, decided or rejected, in one place. It replaced `FEATURE_BACKLOG.md` and
`docs/IMPROVEMENT_BACKLOG_2026-12.md` on 22 December 2026 (their full texts are in the git history). What was built is in
the pull requests; what runs where is in the [README](../README.md) hand-over.

## Way to version 1.0

- **No feature freeze for now** (Ryo, 27 Dec, cancelling the freeze from 1 January 2027 planned on 22 Dec): new features stay
  welcome on the site and in the bot until we are at a point where new features make no sense anymore. Version 1.0 comes then.
- The rules for proposals below still apply.

## Open

- **Account recovery** (only Ryo can do it): store the GitHub recovery codes safely, set up a second sign-in for Cloudflare.
  Details in [OUTAGE_RECOVERY.md](OUTAGE_RECOVERY.md).
- **Before each season change:** run the rehearsal (README, "Season change"). Missing evening times are normal then: the services
  often don't announce them, and the first episodes are a free-for-all (Ryo, 22 Dec).
- **Visual polish for 1.0** (Ryo, 22 Dec): the clear faults are fixed; matters of taste go to Ryo as mockups first.

## Known limits, left as they are

- A long finale is only recognised once AniList knows the episode count.
- A "double-length premiere" is matched to episode 1; a Part 2 that keeps counting needs **Lang** by hand.
- The emergency stream run on the bot host (`GERMAN_BACKUP`) does not read `airings.json`, so dates of running shows can
  jump. It is for emergencies only (Ryo, 22 Dec); the PC run is the normal way.

## Ideas (maybe, only after Ryo's go-ahead)

- E6 Two members' tier lists side by side.
- Next round for the bot, from Ryo's list of 22 December (his order; case history and temporary roles and
  bans were built on 23 December as v8.22): configurable server logging, join-to-create voice channels (not picked as the next step on 23 December), interactive settings panel, suggestions with voting, event and
  availability planner. Every new module is optional, configurable in Discord and off by default where that makes sense.
  Recommended against, not decided by Ryo: raid lockdown (Discord pauses invites and DMs itself), quarantine, alt-account flags,
  statistics, roles by membership time, anniversaries.
- N26 Anime Airing Changes Tracker (mostly covered by the plan's notices and Planänderungen).

## Rules for proposals

- About 10 people who (except MaRyo) live far apart and do everything over Discord. Skip ideas that assume meeting in person.
- Every proposal needs a concrete benefit. Improve what exists before adding something, and check `main`, open pull requests
  and this list first.
- What is under **No** stays no. Don't propose it again, also not under another name or number.
- Patterns behind the Neins: no keyboard extras, don't extend Taler and Pinnwand (the shop may grow since
  23 December: 15 new items, then uses for Taler, picked by Ryo), no
  announcements, no new views, no setup work for the members, keep the playful character, nothing new in the Plan's header.
- Bot features are fine when they improve the evenings (since 21 Dec the bot updates itself).
- No change to the Daily Post without Ryo's explicit yes ([AGENTS.md](../AGENTS.md)). New information commands of the bot
  answer privately.

## Decided behaviour

- #613: „Zeiten beibehalten“ jederzeit im Edit-Modus umschaltbar, gilt für Skip und Drag. Standard: bei nur einem verbleibenden Zuschauer wird die Show pausiert und die Folge-Slots rücken auf; mit Schalter bleibt die ursprüngliche Zeit frei. Pausen unten mit ursprünglicher Zeit; parallele Gruppen zusammen verschiebbar. #606 (gemergt) beachten: Parallel-Show zieht mit, Nachfrage vor Immer-Änderungen.
- #614: Bewertungs-Speicherindikator, kein dauerhaft angezeigter Score neben dem Button.
- #615–616: Finale sowie Fortsetzungsberichte, kostenlose öffentliche Quellen Manga Mogura (Bluesky) und IntoxiAnime (RSS). Gerücht / offizielles Announcement unterscheiden.
- #631: YouTube-Caption-API-Erkennung; OCR zunächst nur vorbereitet, keine automatisierte Frame-Analyse. Eingebrannte Untertitel nicht als bestätigt ausgeben, wenn lediglich API-Hinweise vorliegen.
- #632–634: Hauptslot nach Zuschaueranzahl (bei Gleichstand mehr Ja-Stimmen); Solo-Shows im Gruppenplan ausblenden; bestätigte Einzelfolgen nur in tatsächlicher Release-Woche; konfliktfreie Lösungen bevorzugen, Konflikte ehrlich anzeigen; maximaler Release-Verzug konfigurierbar, Standard drei Tage.
- #636–637: Regionale Folgenverzögerungen persistent berücksichtigen (Lulutto Lilly, Welsh & Shedar), Finale nach lokaler Veröffentlichung statt Japan.
- Watch-Planer (21 Dec): "Vielleicht" counts as a yes; single absences are no hard obstacle, recurring ones are.
- Bocchi keeps Administrator on the server, and @everyone may mention @everyone (Ryo, 22 Dec). `/settings check` doesn't warn about
  either, and neither is proposed as a change.
- Bot anti-spam (22 Dec, v8.19): 3 pings of the same person in one message are 5 minutes timeout; the other simple rules are in the bot's changelog.
- The browser tab of the Plan is always just "Simulcast-Plan" (17 Dec).

## No

Rejected by Ryo, or offered with a recommendation against it and not picked. Points that already existed are left out.
IDs repeat between rounds, so look at the round.

**Rejected or withdrawn, first rounds (November):** N27 Season Vote Results Board, U28 Weekly Plan · Estimated Finish Time, N28 Calendar Export, N29 Group Watch Journal, N30 Anime Cast Explorer, N31 New Season Setup Checklist, U30 Season Preview · Mark Trailers Watched, N32 Anime Franchise Guide, N33 Anime Recommendation Inbox, U31 Tier List · Undo Last Move, N34 Guckplan Comparison, N36 Episode Runtime Calculator, N37 Anime Source Material Finder, U33 Weekly Plan · Copy Day Link, N40 Episode Finder, N41 Personal Rating Breakdown, U35 Catch-up · Time per Show, N42 Guckplan Validator, N43 Season Finale Calendar, U36 Weekly Plan · Collapse All Days, N45 Guckplan Backup Browser, U40 Weekly Plan · Jump to a Date, N46 Watch Night Display, N47 Group Watch Progress, U47 Catch-up · Choose How Long to Snooze, U49 Weekly Plan · High-Contrast Labels, U55 Weekly Plan · Pause a Whole Day, U58 Weekly Plan · Jump from an Alert to Its Show, U60 Tier List · Find a Title, U64 Seasonal Anime Awards · Copy My Draft to Another Device, U65 Weekly Plan · Print the Current View, U67 Search · Remove One Recent Search, U68 Weekly Plan · Reason for a Slot Move, U69 Season Preview · Filter by Format, U70 Seasonal Anime Awards · Reset My Draft, N49 Anime Content Warnings, N51 New Member Setup, N53 Sequel Follow List, N54 Make-up Slot Poll, N56 Shared Watch Queue for Finished Shows, N57 Personal Discord Digest, N58 Offline Watch Log, N60 Schedule Edit History, N62 Scheduled Plan Publication, N64 Time-Limited Guest View, N65 Plan Ownership Handoff, N67 Schedule Profiles, N68 Audio and Subtitle Guide, N69 Shared Break Timer, N71 Personal Data Manager, N72 Anime Edition Guide, N76 Personal Watch Goals, N77 Alternate Watch Slot Finder, N78 AniList and MAL List Comparison, N79 Import Absences from a Calendar, N81 Episode Corrections Desk, N82 Anime List Backup, N7 Anime Adaptation Tracker, N8 Anime Studio Explorer,
N9 Anime Convention & Event Calendar, N21 Anime Screenshot Quiz, U38 Time Zone Override, U41 Remind Me Before a Show, Catch-up
Quick Actions, Catch-up Search & Filters, U71 Hide Scores, N52 Personal Rewatch Tracker, N70 Guckplan Sandbox (the
Testmodus covers it), N73 Leave a Group Show (the Sheet has Allein). No new games.

**Not picked in November:** Week Plan as Image, Drop Radar, Show Info Card, Group Tier List, Games Leaderboard, Absences ·
Preview Effects, Catch-up · Catch Up Together, New Badges, Season Preview · Who Still Votes, List Check · One-Tap Fixes, Season
Streaming Overview, Opening/Ending Playlist, Shared Planning List, Anime in Cinemas, Delay Review, Weekly Discord Recap,
Episode Threads, Ready Check, Mid-Season Keep/Drop Vote, Missed-Evening Message, Birthdays in the Daily Post, My Overview,
Quick Search (Ctrl+K), Wide-Screen View, Phone Bottom Bar, First Steps.

**16 and 17 December:** Catch-up · Next Group Slot, Pinnwand · Spoiler Protection, renaming "Other" to "Nebenbei",
German/English clean-up of the bot's messages, a "Neu auf der Seite" post, Q9 saved people combinations, Q11 arrow keys in the
week overview, Q13 edit a Pinnwand note (also F8), Q18 absence calendar by keyboard, Q26 keys for the Tier-Liste, Q30 trying on
shop items, Q31 arrow keys on Profile, Q39 arrow keys in Mehr, V14 Higher/Lower in German, V66 setting up the backup server.

**18 December, ideas for site, code and bot:** manifest link on all pages, putting an item on the Pinnwand from Discord, "Link falsch?" in
`/anime`, `/awards`, `/boerse`.

**18 December, long list:** H6 replacing text signs with icons, S8 Taler statement, S10 own yes votes at the end of the
Season Preview, S11 notice about a new Wrapped, S12 "Was ist neu" in Hilfe, S15 Ceddl candidate from the Plan. Bot: B1 Ceddl
candidate and B2 delay by right-click, B4 `/pinnwand`, B5 `/taler`, B6 `/catchup`, B7 `/zeitmaschine`, B8 `/troddl`, B9 `/profil`,
B10 `/wrapped`, B11 `/seasonvote`, B12 `/spiele`, B13 `/jar`, B15 `/meldung`, B16 Awards reminder by DM, B18 and B19 more buttons
under the Daily Post, B20 group rating in `/anime`, B22 Tier-Liste by right-click.

**A–H list, December (by number, the texts were never in the repository):** A1, B7–B9, C3, C7, D2, D4, D7, D8, E1, E2, E8, F4–F7,
G1, G3–G6, G10.

**GPT round 2 (I–P):** I1/J1 live mode, I2/J2 evening progress and end, I6 next week under a finished evening, I8 "Finale in X
weeks", J4 landscape mode, J6 watcher colours for colour blindness, J7 larger cover on hover, K1/K2 saved plan variants, K3 evenly
filled evenings, K4 load per weekday, K5 why a show is on its slot, K7 outdated parallel groups, L1 trailer watch mode (it runs over
a Discord stream), L2 discussed shows, L3/L6 new since the last vote, L8 sequels apart from new shows, M1/M2/M4 comparing AniList
and MAL, N2 series with the most seasons, N4 searching the Awards, N6 old plans side by side, O1 private reminder, O2 `/meinplan`, O3 notification settings in Discord.

**GPT round 3 (Q–W):** Q2 finished early, Q4 who meets again after parallel slots, Q6 vote on a move, Q7 last watched together, Q8
substitute show, Q9 started together, Q10 named evenings, R4 reliability per service, R7 changed regional lag, S2 private notes, S3
interest over time, S4 divided opinions, S5 second discussion, S6 announced after the trailer watch, S7 remakes, T1 Ctrl+K, T2/T3 pinned
shortcuts, T4 right-click on cards, T5 swipe actions, T6 detail panel, T9 recent settings, T10 separate font sizes, U1 diary, U3 watch
later, U4 rewatch proposals, U7 closing note, V4 quotes, V5 own exhibitions, V6 most moved shows, W3 `/pause`, W4 Pinnwand from
Discord, W6 private messages about moves. Also: no notice line above the Plan, no list of finales in the fold-out.

**GPT round 4 (X–Z):** all but X5 and Z4, among them Y1 editing the Daily Post after the afternoon run and X2 correcting stream links by itself.

**GPT round 5 (AA–AE):** AA4 swapping slots of different length, AA6 scroll speed while dragging, AA7 resetting an evening, AA8 undoing
moves with an absence, AA9 warning on watched shows, AA10 the other day's evening in the move dialog, AB2/AC1 highlighting one
watcher, AB3 copying titles, AB5 own accounts first, AC2 dividing line by title width, AC3 shorter pause lists, AC4 move animation, AC5
service logos on phones, AC7 searching the settings, AC8 presentation mode, AD1 three-episode rule, AD2/AD3 film wish list and vote, AD4
trailer votes at the finale, AD6 rejected shows with new interest, AD7 rewatch candidates, AE1 trailer comparison, AE2 working view, AE3
new parallel options after a vote, AE4 one vote missing, AE5 who finished the season before, AE6 open decisions.

**GPT round 6 (AF–AJ):** all but AF1, AF4–AF7 and AF9, among them AF8 collecting changes, AG1–AG7 automatic splitting of several
episodes, AH1–AH8 for Catch-up and Other, AI1/AI2 strength of the cover backgrounds per view, AJ1–AJ7 season planning by calendar week.

**GPT list for 1.0 (BA–BD):** BA1 the bot host's stream run as an equal second way (it stays for emergencies), BA2 more plan
comparison, BA4 more bot alarms, BA5 testing the bot's backups, BB1 more MAL parity, BB3 keeping unsaved ratings after a crash, BC1 one
shared calculation, BC2/BC3 larger clean-up or splitting of code, BC7 more restore tests, BC8 cache number, BD2 merging settings.
(BD5, another visual pass, is wanted after all: Ryo, 22 Dec.)

**34 fun ideas (23 December):** picked and built: "Wer hat das bewertet?" (a question in the Anime-Quiz) and the Anime-Friedhof in the
Museum. Not picked: "Der Schuldige" (who suggested a show), Guess the Season. Offered with a recommendation against it: Episode Reactions,
Abend-MVP, Zeitkapsel, Pausenfüller, "One Day …", Finale Celebration, Secret Themes, Easter Eggs without a concrete insider.

**Ideas for the year's evening (23 December):** picked: Final Jeopardy on everyone's own device, cover pictures in the year's board, the
audience bet in the Wrapped. Rejected: a quiz round with Bocchi (`/quiz` with ten questions in a row).
24 December, dropped after trying: "Unter Anklage" in the ready Jeopardy boards (who gave the low score), for now; plain blurred
cover parts (now funny photos); any category that asks the same thing six times about another show.
Picked from ChatGPT's feedback: Arbeitszeugnis and Ein-Stern-Rezensionen in turns, each twice a year, never three written categories of the same kind on a board, Google-Suchverlauf,
Der Postillon, Die Synchronsprecher sind krank.
24 December, picked: the Wanderpokal, the credits after a Jeopardy, Buzzer-Sabotage, Bocchi's tally. Not picked: live emotes over the board.

**More uses for Taler (24 December):** picked and built: own buzzer sound, giving shop items as a gift, renting Bocchi's status for a
day, epitaphs in the Anime-Friedhof. Not picked: jokers for Jeopardy, giving someone a title, a Discord colour.

**Tresor in the Taler-Shop (31 December):** picked and built: the Börse's Tresor counts as shop money, plus seven items only Tresor
money buys. Not picked: taking the Tresor back into the running Börse season.

**Interaction in the Taler-Shop (31 December):** picked and built: "Amtliches Schreiben" with objection and verdict. Not picked: a cat that
wanders between the profile cards or sits at the till, an Isekai truck for somebody, a shared kitty for a cat day, reviews of items,
receipt, refusal letter, exchange desk and previews that react to a click.

**Feature sweep (24 December):** picked and built: the Awards show ranks ties like the results, Winter 2026 counts in the year's Awards.
Not picked: a Wrapped card about the strongest weekday changing over the seasons. The Zeitmaschine with two plans is N6 again.

**Quality of life (25 December):** picked and built: Rückgängig for `/abwesend` and `/verschieben`, the Plan's Wrapped banner goes once it was opened.
Not picked: "Abwesend eintragen" reading several days, offering a delay for "15 min später", `/verschieben` for next week with a hint about past days.

**Everything better (31 December):** picked and built: in the week after a season change Awards, Tier-Liste, Wrapped, the Plan's
season-end line and the bell stay with the season whose Awards are still open. Not picked: `/anime` with the official release time
instead of Japan's, a faster Plan on phones with the date in one line.

**Design review of all pages (1 January 2027):** picked and built: readable accent text and larger touch targets on the tool pages (#798), a shorter
Season Preview head on phones (trailer search as an icon, start weeks in one line to swipe). Not picked: higher buttons (40 px) at the top
of the Plan on phones; they stay compact. Unslop pass the same day: picked and built: a jar, a cup and a die instead of stars in the Season
Club, and plainer texts in Museum, Season Club, Wordle-Solver and Wrapped. Critique of the Plan the same day: picked and built: 14 plainer
error texts, and the Awards link of the Season-Ende line only while the banner above does not lead there. Second unslop pass the same day:
picked and built: no disclaimers in the small print (#807), labels in sentence case instead of capitals, headlines in one colour.

## Built

Approved features of the first rounds, all live: N1 Seasonal Anime Awards, N24 Anime List Health Check, N88 Museum · Award Winners, N89 Prediction Jar · Decided by the Awards, N90 Profile · Taste Match, N35 Anime Title Lookup, N38 Group Availability Grid, N39 Schedule Data Status, N44 Watch Progress Sync History, N48 Personal Schedule Change Inbox, N50 Episode Number Crosswalk, N55 Maintainer Repair Queue, N59 AniList ↔ MyAnimeList Transfer Assistant, N61 Guckplan Editor Access, N63 Discord Delivery Queue, N66 Plan Issue Diagnostic Report, N74 Linked Account Troubleshooter, N75 Upcoming Plan Readiness, N80 Personal Catch-up Planner, N83 Startet bald, N84 Awards Hall of Fame, N86 Awards-Merkzettel, N87 Museum · Zeitmaschine, N85 Readability, U21 Synopsis Quiz Daily Archive, U76 Anime-Börse · Award Dividend, U23 Synopsis Quiz Statistics, U25 Catch-up Pinned Anime, U27 Season Preview · Next Unvoted Show, U29 Absences · Filter by Person, U32 Weekly Plan · Hide Covers, U34 Discord Schedule · Compact Copy, U37 Season Preview · Remember My Filters, U39 Weekly Plan · Explain Absence Pauses, U42 Season Preview · Save an Unsent Vote, U43 Weekly Plan · Hide Watched Episodes, U44 Seasonal Anime Awards · Search Nominees, U45 Weekly Plan · Report a Wrong Streaming Link, U46 Seasonal Anime Awards · Ballot Progress, U48 Search · Clear Recent Searches, U50 Catch-up · Restore One Snoozed Show, U51 Absences · Undo Accidental Removal, U52 Season Preview · Trailer Length, U53 Weekly Plan · Hide Empty Days, U54 Seasonal Anime Awards · Voting Deadline, U56 Absences · Flag Overlapping Entries, U57 Weekly Plan · Copy Streaming Link, U59 Seasonal Anime Awards · Skip a Category, U61 Weekly Plan · Flag a Scheduling Conflict, U62 Absences · Preview Affected Shows, U63 Weekly Plan · Warn When Moving Before Airing, U72 Allein · Catch-up on Release, U66 Weekly Plan · End Date for a Temporary Move, U75 Anime-Börse · What Moved the Price, U74 Watch-Planer · Take Over Absences. Also done: every approved point of the A–H list, of the QoL and visual rounds
of December, and of GPT rounds 2 to 6.
