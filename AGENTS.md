# Project development principles

The website exists to organize, enhance and preserve the friend group's shared anime experience. It should adapt to the group's habits, rather than requiring the group to adapt to the website. These principles apply to all contributors, automated agents and workstreams.

- **Reliability first.** Protect existing functionality, data and workflows. Test changes and failure paths before merging; do not merge with failing checks. Prefer incremental, reversible changes to broad rewrites.
- **Seamless integration.** Successful automation should be unobtrusive. Reuse existing infrastructure and information so connected systems work together naturally. Failures must be visible, understandable and easy to recover from; never claim success when only part of an operation succeeded.
- **Quality of life.** Reduce clicks, duplicate actions, repeated configuration and manual maintenance. Prefer sensible defaults and one action instead of two, while retaining meaningful opt-outs and safe undo where appropriate.
- **Purposefulness.** Every feature must solve an actual problem or enrich the group's established anime experience. Complement Discord, AniList, MAL and Google Sheets; do not recreate their social, tracking or planning features without a concrete unmet need. Improve existing features before adding new ones.
- **Group identity.** Respect established scheduling practices, parallel slots, shared participant columns and seasonal traditions. Do not silently change group workflows, permissions or other members' choices.
- **Nostalgia.** Preserve meaningful memories naturally through ordinary use. The Museum and Season Chronicle should reflect actual historical sources, distinguish planned selections from confirmed viewing, and avoid invented statistics or unnecessary profile maintenance.
- **Visual identity.** Preserve the distinctive Guckplan design, dark default and desktop usability. Refine rather than replace the existing visual language; respect accessibility and reduced-motion preferences.

## Decision and delivery rules

Before implementing a feature, identify the concrete group benefit, check whether an existing feature or connected service already meets the need, and consider maintenance cost, privacy, permissions, failure recovery and compatibility. Audit the actual implementation before proposing additions. Reliability comes first, automation second, presentation third.

Minor technical decisions may be made independently within the agreed scope. Discuss significant architectural changes, visible redesigns, changes to group workflows or permissions, and Discord bot changes with the user before implementation. Fetch current main before changes, work through pull requests, and verify relevant checks before merging. Never test destructive writes against the live shared spreadsheet without explicit approval.

The preferred outcome is that friends can continue using the website during their usual anime evenings without needing to understand its backend, manage synchronization, or maintain extra records. Do not add functionality just because it is technically possible.

# Daily Discord post: explicit opt-in only

The daily Discord post is intentionally kept focused. Do not add any new section, reminder, statistic, announcement, feature promotion, game result, link, mention, or other content unless the user has specifically discussed and explicitly agreed to include that content in the daily post.

- General requests to improve the website, add features, automate updates, or make the experience smoother do not authorize additions to the daily post.
- If there is no explicit agreement about a proposed addition to the daily post, leave it out. Build the website feature independently.
- This applies to the scheduled post, updates to an existing post, website-generated Discord text, bot integrations, and fallback posting paths.
- Preserve already-agreed schedule content and existing agreed reminders. Do not treat the existence of a new website feature as permission to promote it in Discord.
- The Anime-Börse section was explicitly removed at the user's request on 2026-11-15. Keep it out unless the user explicitly reverses that decision.
- Fixing formatting or correctness of existing approved content is allowed; adding a new type of content is not.

When working on a daily-post change, identify the specific user request that authorizes any new content before implementing it.
