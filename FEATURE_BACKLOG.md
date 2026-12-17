# Anime Schedule feature backlog

The feature challenge has **24 of 50 approved standalone features**. This file joins the approvals from the ChatGPT rounds (#159) and the Claude rounds (#176/#178) into one list. Claude's items got new IDs where an ID was already taken (N83–N85, U74). On 13 Nov the owner decided to start building the approved items now instead of waiting for 50.

## Approved standalone features

| ID | Feature | Status |
| --- | --- | --- |
| N1 | Seasonal Anime Awards | Merged in [PR #161](https://github.com/RyoTsushigawa/anime-schedule/pull/161). |
| N24 | Anime List Health Check | Merged in [PR #172](https://github.com/RyoTsushigawa/anime-schedule/pull/172): Settings › Listen-Check. |
| N88 | Museum · Award Winners | Done: a season's details in the Museum show its main Awards (Anime der Season, Beste neue Serie, Ceddl of the Year) once revealed. |
| N89 | Prediction Jar · Decided by the Awards | Done: at the Awards' Auflösen the Jar is decided (Liebling = Anime der Season, Überraschung = Größte Überraschung, Enttäuschung and Geheimtipp from the group's ratings); 15 Taler per hit. |
| N90 | Profile · Taste Match | Done: on another person's profile, how close your AniList scores are, with the closest pair and the biggest disagreement. |
| N35 | Anime Title Lookup | Merged in [PR #169](https://github.com/RyoTsushigawa/anime-schedule/pull/169). Search by English, romaji, Japanese title, or group nickname and show matching Guckplan, AniList, and MyAnimeList entries. |
| N38 | Group Availability Grid | Merged in [PR #168](https://github.com/RyoTsushigawa/anime-schedule/pull/168). Show the whole group's weekly availability, including all-day, partial, and recurring absences. |
| N39 | Schedule Data Status | Merged in [PR #167](https://github.com/RyoTsushigawa/anime-schedule/pull/167). Show when the Guckplan, airing data, and trailer lists last updated and flag saved copies. |
| N44 | Watch Progress Sync History | Merged in [PR #169](https://github.com/RyoTsushigawa/anime-schedule/pull/169). Show recent AniList and MyAnimeList episode updates from this browser, with successes and failures. |
| N48 | Personal Schedule Change Inbox | Done: Planänderungen in the weekly plan (integrated from ChatGPT's PRs). Show moves, pauses, and additions since the last visit for shows on the selected person's plan. |
| N50 | Episode Number Crosswalk | Done: Einstellungen › Folgennummern vergleichen (integrated from ChatGPT's PRs). |
| N55 | Maintainer Repair Queue | Done: Einstellungen › Link-Meldungen (only with the plan's GitHub key). Lists open U45 reports, checks a proposed link against the service's own site, Übernehmen saves it to link-fixes.json (applied on top of the generated links) and closes every report about that link; Erledigt / Ablehnen close one. |
| N59 | AniList ↔ MyAnimeList Transfer Assistant | Done: Settings › AniList ↔ MAL vergleichen shows the differences; tick entries (or a whole section) and „Auf MyAnimeList übernehmen“ writes AniList's status and episode there, one by one, with the result in the Sync-Verlauf. |
| N61 | Guckplan Editor Access | Done: Bearbeitungszugang › Bearbeiter. The owner creates a personal link per trusted member (only the code's SHA-256 is stored in moves.json); members move, skip and plan catch-up through the delays helper v20, which checks the code. Removing a link stops it at once; management stays owner-only. |
| N63 | Discord Delivery Queue | Done: Einstellungen › Discord-Zustellung (only with the plan's GitHub key). The daily posts and post edits of the last days from the workflow runs, failed ones marked (⚠ on the menu entry). A failed run from today can be re-run once; if no post went out at all, „Tagespost jetzt senden“ starts it once. The script still refuses a second post for the same day (daily-post.json). |
| N66 | Plan Issue Diagnostic Report | Merged with the integration of ChatGPT's PRs ([#179](https://github.com/RyoTsushigawa/anime-schedule/pull/179)): day menu › Seriendaten prüfen. Generate a shareable report for a show with missing or inconsistent data, including title IDs, source, and last refresh. Exclude credentials and personal watch progress. |
| N74 | Linked Account Troubleshooter | Merged with the integration of ChatGPT's PRs ([#175](https://github.com/RyoTsushigawa/anime-schedule/pull/175)): Settings › Kontoverbindung prüfen. |
| N75 | Upcoming Plan Readiness | Done: Plan-Check in the weekly plan (integrated from ChatGPT's PRs). |
| N80 | Personal Catch-up Planner | Done: Catch-up › Automatisch einplanen. Each evening gets a time budget (Zeit offen, 30–180 Min., remembered per weekday); episodes are counted with their real length from AniList, and the preview shows when the evening's plan ends and until when the catch-up runs. |
| N83 | Startet bald | Done: a „Startet bald“ box in the weekly plan. In the last weeks of a season, the weekly plan shows the next season's premieres that got „Ja“ votes, with their dates. |
| N84 | Awards Hall of Fame | Done: Awards page › Ruhmeshalle. All revealed Seasonal Anime Awards at a glance: winners per season and category, and who most often voted for the winner. |
| N86 | Awards-Merkzettel | Done: day menu › Für die Awards merken notes a show and episode (with an optional reason) in this browser; the Awards page lists them above the ballot with the top row of the voter's Tier-Liste. |
| N87 | Museum · Zeitmaschine | Done: the Museum shows what the group planned on the same weekday 1 to 6 years ago (52 weeks back each), from the Season Chronicle. |
| N85 | Readability | Done: Settings › Anzeige & Listen › Lesbarkeit. A setting for text size and a higher-contrast mode. |

## Approved updates

| ID | Update | Status |
| --- | --- | --- |
| | Catch-up Progress Bar | Merged in [PR #151](https://github.com/RyoTsushigawa/anime-schedule/pull/151). |
| U21 | Synopsis Quiz Daily Archive | Merged in [PR #168](https://github.com/RyoTsushigawa/anime-schedule/pull/168). |
| U76 | Anime-Börse · Award Dividend | Done: at the Awards' Auflösen, holders of a main prize winner get 2 (Anime der Season) or 1 Taler per share, at most 200. |
| U23 | Synopsis Quiz Statistics | Merged in [PR #168](https://github.com/RyoTsushigawa/anime-schedule/pull/168). |
| U25 | Catch-up Pinned Anime | Merged in [PR #168](https://github.com/RyoTsushigawa/anime-schedule/pull/168). |
| U27 | Season Preview · Next Unvoted Show | Merged in [PR #166](https://github.com/RyoTsushigawa/anime-schedule/pull/166). After a vote saves, offer to jump to the next unvoted show for the selected voter and show how many are left. |
| U29 | Absences · Filter by Person | Merged in [PR #166](https://github.com/RyoTsushigawa/anime-schedule/pull/166). Filter entries in Kalender and Wiederkehrend by person, with an All option. |
| U32 | Weekly Plan · Hide Covers | Merged in [PR #167](https://github.com/RyoTsushigawa/anime-schedule/pull/167). Add a text-only view that keeps times, episode numbers, and watch controls visible. |
| U34 | Discord Schedule · Compact Copy | Merged in [PR #167](https://github.com/RyoTsushigawa/anime-schedule/pull/167). Offer a shorter copy format with start times, titles, and episode numbers. |
| U37 | Season Preview · Remember My Filters | Merged in [PR #166](https://github.com/RyoTsushigawa/anime-schedule/pull/166). Restore the last selected voter and filters. |
| U39 | Weekly Plan · Explain Absence Pauses | Merged in [PR #167](https://github.com/RyoTsushigawa/anime-schedule/pull/167). Open the existing Abwesend badge to see who was unavailable at the scheduled time and why the show was paused. |
| U42 | Season Preview · Save an Unsent Vote | Merged in [PR #166](https://github.com/RyoTsushigawa/anime-schedule/pull/166). Keep a failed vote as a draft on its show so the voter can retry later. |
| U43 | Weekly Plan · Hide Watched Episodes | Done: Einstellungen › Anzeige & Listen › Gesehene ausblenden (only in your own Solo view). |
| U44 | Seasonal Anime Awards · Search Nominees | Done with the Awards rebuild (13 Nov): every place is a search field over the category's choices. |
| U45 | Weekly Plan · Report a Wrong Streaming Link | Done: day menu › Falschen Link melden; reports stored by the votes helper (see workers/season-votes/README.md) for the repair queue N55. Flag incorrect links from the show menu, with an optional replacement URL for the maintainer. |
| U46 | Seasonal Anime Awards · Ballot Progress | Done with the shared voting ([PR #163](https://github.com/RyoTsushigawa/anime-schedule/pull/163)): ✓ chips show who has voted, choices stay secret. |
| U48 | Search · Clear Recent Searches | Done: Einstellungen › Anzeige & Listen › Letzte Suchen löschen (shown when there are any). |
| U50 | Catch-up · Restore One Snoozed Show | Done: „N später“ in Catch-up opens the list; each show has „Zurückholen“, plus „Alle zurückholen“. |
| U51 | Absences · Undo Accidental Removal | Done: after removing an absence or a series, „Rückgängig“ in the dialog saves the state before again. |
| U52 | Season Preview · Trailer Length | Done: the trailer tool keeps each trailer's runtime, and the YouTube Playlist button shows the total (e.g. „YouTube Playlist · 24 Min.“). |
| U53 | Weekly Plan · Hide Empty Days | Done: Einstellungen › Anzeige & Listen › Leere Tage ausblenden (today and days with absences stay). |
| U54 | Seasonal Anime Awards · Voting Deadline | Done: „Abstimmen bis …“ under the voters; the helper refuses ballots once the next season has started. „Auflösen“ stays manual. |
| U56 | Absences · Flag Overlapping Entries | Done: Wiederkehrend marks series of the same person on the same weekday at overlapping dates. |
| U57 | Weekly Plan · Copy Streaming Link | Done: day menu › copy icon copies the day's stream links as „Title: link“ lines. |
| U59 | Seasonal Anime Awards · Skip a Category | Done: „Auslassen“ per category; progress reads „… ausgefüllt · … ausgelassen · … offen“, and the results list what each voter skipped. |
| U61 | Weekly Plan · Flag a Scheduling Conflict | Done: the move dialog warns when the new slot is taken by another show of the same people (with their names). |
| U62 | Absences · Preview Affected Shows | Done: both absence forms show „Betroffen: …“, the shows the chosen people watch on the chosen weekdays. |
| U63 | Weekly Plan · Warn When Moving Before Airing | Done: the move dialog warns when the slot is before this week's episode is out (with the release time). |
| U72 | Allein · Catch-up on Release | Merged with the integration of ChatGPT's PRs ([#173](https://github.com/RyoTsushigawa/anime-schedule/pull/173)). Use the existing Sheet choice to send aired, unwatched episodes to personal Catch-up without waiting for the group slot. |
| U66 | Weekly Plan · End Date for a Temporary Move | Done: move dialog › „Bis …“ (2 to 8 weeks) saves one move per week; afterwards the Guckplan slot counts again. |
| U75 | Anime-Börse · What Moved the Price | Done: the show dialog lists the last close's parts (towards the fair value, AniList momentum, new drops, demand, noise), kept by tools/boerse-prices.mjs as `why`. |
| U74 | Watch-Planer · Take Over Absences | Done: Watch-Planer › Feste Termine › Aus Abwesenheiten. Recurring absences (e.g. „Sophie jeden Sa“) are taken over as busy times in the Watch planner instead of being entered by hand. |

| U73 (N80) | Personal Catch-up Planner | Done as N80. |

## Owner requests outside the challenge (13 Nov)

- **Awards rebuild:** Eurovision points (12 / 10 / 8 per category, voter-by-voter reveal show), 22 categories like the Crunchyroll Anime Awards (Hauptpreise, Genres, Figuren, Handwerk) and **Ceddl of the Year** from candidates the group collects over the season. Done.
- **Anime-Börse:** play money for the season's real anime, traded the whole season at the day's close. Daily prices (tools/boerse-prices.mjs → boerse-prices.json) from AniList (community score, members gained, trending) and the group's own ratings, ±1.5 % noise; drops cut the price, the earlier the more. Wall Street rules: 1-Taler fee, T+1, short sales up to 1000 Taler, circuit breaker at −7 % a day. Graphs per show and for the portfolio; ranking for all, holdings after the season. Done: Mehr › Anime-Börse.

## Curation decisions

- The group is about 10 people who (except MaRyo) live far apart and do everything over Discord. Prefer features that help a remote group; skip ideas that assume meeting in person.
- Owner decisions of 13 Nov (to Claude): U38 Time Zone Override scrapped; U41 Remind Me Before a Show, N21 Anime Screenshot Quiz and the Catch-up Quick Actions / Search & Filters updates skipped (Catch-up already has steppers, bulk actions and search).
- Claude rounds 7–10, not picked (names only, their IDs there clash with the list above): Week Plan as Image, Drop Radar, Show Info Card, Group Tier List, Games Leaderboard, Absences · Preview Effects (see U62), Catch-up · Catch Up Together, New Badges, Season Preview · Who Still Votes, List Check · One-Tap Fixes, Season Streaming Overview, Opening/Ending Playlist, Shared Planning List, Anime in Cinemas, Delay Review, Weekly Discord Recap, Episode Threads, Ready Check, Mid-Season Keep/Drop Vote, Missed-Evening Message, Birthdays in the Daily Post, My Overview, Quick Search (Ctrl+K), Wide-Screen View, Phone Bottom Bar, First Steps.
- Require a concrete user benefit for every proposal. Treat 50 as a target and keep the bar for approval consistent.
- Keep the interface clean and easy to understand. Prefer existing entry points and add controls only where they help users complete a task.
- Check current main, open PRs, and approved backlog items for overlapping workflows. Improve an existing feature when it already serves the same purpose.
- Count only approved standalone features toward 50. Keep updates in their own list.
- Owner decision of 14 Nov: N7 Anime Adaptation Tracker, N8 Anime Studio Explorer and N9 Anime Convention & Event Calendar are rejected. N26 Anime Airing Changes Tracker stays a maybe (mostly covered by the plan's notices and Planänderungen). The four earlier maybes were never named in the repo.
- Rejected ideas stay excluded, including N27 Season Vote Results Board, U28 Weekly Plan · Estimated Finish Time, N28 Calendar Export, N29 Group Watch Journal, N30 Anime Cast Explorer, N31 New Season Setup Checklist, U30 Season Preview · Mark Trailers Watched, N32 Anime Franchise Guide, N33 Anime Recommendation Inbox, U31 Tier List · Undo Last Move, N34 Guckplan Comparison, N36 Episode Runtime Calculator, N37 Anime Source Material Finder, U33 Weekly Plan · Copy Day Link, N40 Episode Finder, N41 Personal Rating Breakdown, U35 Catch-up · Time per Show, N42 Guckplan Validator, N43 Season Finale Calendar, U36 Weekly Plan · Collapse All Days, N45 Guckplan Backup Browser, U40 Weekly Plan · Jump to a Date, N46 Watch Night Display, N47 Group Watch Progress, U47 Catch-up · Choose How Long to Snooze, U49 Weekly Plan · High-Contrast Labels, U55 Weekly Plan · Pause a Whole Day, U58 Weekly Plan · Jump from an Alert to Its Show, U60 Tier List · Find a Title, U64 Seasonal Anime Awards · Copy My Draft to Another Device, U65 Weekly Plan · Print the Current View, U67 Search · Remove One Recent Search, U68 Weekly Plan · Reason for a Slot Move, U69 Season Preview · Filter by Format, U70 Seasonal Anime Awards · Reset My Draft, N49 Anime Content Warnings, N51 New Member Setup, N53 Sequel Follow List, N54 Make-up Slot Poll, N56 Shared Watch Queue for Finished Shows, N57 Personal Discord Digest, N58 Offline Watch Log, N60 Schedule Edit History, N62 Scheduled Plan Publication, N64 Time-Limited Guest View, N65 Plan Ownership Handoff, N67 Schedule Profiles, N68 Audio and Subtitle Guide, N69 Shared Break Timer, N71 Personal Data Manager, N72 Anime Edition Guide, N76 Personal Watch Goals, N77 Alternate Watch Slot Finder, N78 AniList and MAL List Comparison, N79 Import Absences from a Calendar, N81 Episode Corrections Desk, and N82 Anime List Backup. Keep new game ideas out of future rounds.
- Owner decision of 16 Dec: Catch-up · Next Group Slot (when the group watches the next episode) and Pinnwand · Spoiler Protection are rejected.
- Owner decisions of 17 Dec: the "Other" view keeps its name (no rename to "Nebenbei"). No changes to the Discord bot's texts or posts: no German/English clean-up of its messages and no "Neu auf der Seite" post after a feature merge.
- Owner decisions of 17 Dec on the long QoL list (Q/V numbers of that list): rejected Q9 saved people combinations in "Leute wählen", Q11 arrow keys switch the person in the week overview, Q13 edit and extend an own Pinnwand note, Q18 keyboard use of the absence calendar, Q26 keys to put a show into a Tier-Liste row, Q30 trying a shop item on the own profile before buying, Q31 arrow keys switch the person on Profile, Q39 arrow keys in the "Mehr" menu, V14 German texts for Higher/Lower, V66 setting up the backup server.
- N73 Leave a Group Show was withdrawn because the Sheet already has an Allein option. Its Catch-up behavior is tracked as U72.
- N70 Guckplan Sandbox was withdrawn due to overlap with the Watch planner's Testmodus.
- N52 Personal Rewatch Tracker was withdrawn due to overlap with Non-seasonal and existing rewatch handling.
- For now, curate standalone features only, in batches of five.
- U71 Weekly Plan · Hide Scores was withdrawn. The Weekly Plan does not display public ratings before watching. Personal scoring is available after completion.
- Check current main and open PRs before claiming an item. Update the status here when implementation moves forward.