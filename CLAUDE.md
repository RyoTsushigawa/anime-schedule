# Claude Code: Simulcast-Plan project context

**Read [docs/HUB_DESIGN_PRINCIPLES.md](docs/HUB_DESIGN_PRINCIPLES.md) before changing the Plan or Hub UI.** It captures the product direction, user-approved visual rules, implemented Hub behavior, known limitations and future widget ideas discussed on 23 November 2026.

## Non-negotiable boundaries
- **The original site URL / `index.html` stays the main Plan**. Never redirect the root to the Hub.
- `hub.html` is an **optional personal widget screen**, reached from the house icon. Widgets preview or link to features; they do not replace the Plan's scheduling, watched check-off, tracker sync, absences, delays or editing workflows.
- Preserve the compact, neutral, low-saturation, desktop-first Plan UI; accents are personalized, not universally purple. Only light December snow is an allowed seasonal flourish.
- Important actions remain available in the Plan. Do not indiscriminately move features out of **Mehr** or add duplicate UI.
- **Distinguish implemented functionality from proposals**. The Hub daily schedule currently uses a browser-local snapshot, not independently live data, and shared group notes exist only as the Hub's Pinnwand (votes helper `/board`).
- **Keep the votes helper on the Cloudflare free plan** (Workers KV: 1,000 writes and 1,000 lists a day). No polling of the helper; anything a page asks again only on demand or after many minutes.
- Buttons (now and in future): their content (text, icon or both) is always centred, horizontally and vertically. Use the existing button classes (`.pill`, `.round`, `.icon`, `.club-button`, `.header-nav-link`), which centre by default (style.css); a new kind of button gets the same centring. Pretty and consistent everywhere.
- Keep parts separate: Plan-only styles go in `plan.css`, never `style.css` (shared by every page); a tool page's styles go in its own CSS file.
- Check every style edit on its own, in the part it belongs to: a `plan.css` change on the Plan (its views, menus and dialogs), a tool page's CSS on that page, and a `style.css` change on every page that loads it, since it reaches all of them. A style edit is not done until each affected part has been looked at and nothing else changed.
- For substantive appearance changes, show accurate component-level before/after mockups grounded in the actual UI before implementation.

See [README.md](README.md) for deployment and infrastructure details. Make changes on branches, validate appropriately and use PRs.

## Keep GitHub light
GitHub flagged the repository as spam for two days at the end of November 2026, after very many automated PRs, pushes and runs.
- Bundle related changes into one PR instead of many small ones; don't open a PR for a single line when more is coming.
- Don't push to a PR branch again and again while its checks run; finish, test locally, then push.
- Scheduled jobs start from the Cloudflare helper's morning signal; GitHub's own timer is only a backup (`.github/workflows/signal-fallback.yml`). Add new jobs the same way and as rarely as their data needs.

## Approach
- Read existing files before writing. Don't re-read unless changed.
- Thorough in reasoning, concise in output.
- Skip files over 100KB unless required.
- No sycophantic openers or closing fluff.
- No emojis or em-dashes.
- Do not guess APIs, versions, flags, commit SHAs, or package names. Verify by reading code or docs before asserting.
