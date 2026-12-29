# Continuation reports (Plan)

The Plan reads `sequel-reports.json`. These reports are unconfirmed and appear as **Fortsetzung gemeldet (inoffiziell)** with the public source link on finale cards. Confirmed AniList sequel relations take priority.

The scheduled job **Refresh public continuation reports** checks two free sources every six hours and can also be run manually:
- [IntoxiAnime's public RSS feed](https://www.intoxianime.com/feed/), including Portuguese continuation rumors and reports.
- [Manga Mogura on Bluesky](https://bsky.app/profile/mangamogura.bsky.social), using the public, unauthenticated Bluesky author-feed API and the account's stable DID.

No API key, account or paid X API access is required. The former scheduled X importer is replaced by this job (the standalone X importer remains available for explicitly authorized manual use only).

The importer matches exact Plan titles (including alternate titles, and explicitly numbered preceding seasons), requires continuation-specific wording, and stores only an AniList ID, source name, report date, derived continuation label and link. It ignores ambiguous matches, promotional news, denials, non-anime news, adult-marked entries and unrelated posts. The registry does not contain raw articles or posts. Manual and newer reports are preserved; the importer never deletes records. If one feed fails, the other may still save new reports, and the workflow reports the failure. A successful data commit requests a Pages build explicitly.

The recent-feed window and conservative title matching are intentionally bounded; a source can omit a leak or use a title/wording that the importer cannot safely match. A manual source-linked entry is still supported. Offline parser and failure-path tests run on pull requests.
