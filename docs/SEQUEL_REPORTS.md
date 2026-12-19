# Continuation reports (Plan)

The Plan reads `sequel-reports.json`. These reports are unconfirmed and appear as **Fortsetzung gemeldet** with the public source link on finale cards. Confirmed AniList sequel relations take priority.

The optional scheduled job `Refresh Sugoi LITE continuation reports` reads the source account's public posts through the authorized X API. It matches quoted titles exactly and unambiguously to current plan titles, requires affirmative continuation wording, and stores only a date, derived continuation label, and link. Unmatched, speculative, or ambiguous posts are not automatically published.

## Activation by the authorized project administrator

- The repository secret `SUGOI_X_BEARER_TOKEN` must contain an authorized app credential. It is not part of the site or repository history.
- Set repository Actions variable `SUGOI_REPORTS_ENABLED` to `true` only after the administrator has approved the API access and spending limit.
- The workflow checks twice per day and can also be dispatched manually. It reads no more than 100 posts per run; once caught up, it uses the last read post ID to request only newer posts. A failed/incomplete response or read cap leaves the previous report file untouched.
- X API reads may incur fees; see [X API pricing](https://docs.x.com/x-api/getting-started/pricing). A disabled job makes no X API requests.

The records are keyed by AniList media ID. Manual source-linked entries are supported and are preserved unless a later matching report replaces them.
