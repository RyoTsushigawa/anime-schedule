# Claude Code: Simulcast-Plan project context

**Read [docs/PLAN_DESIGN_PRINCIPLES.md](docs/PLAN_DESIGN_PRINCIPLES.md) before changing the Plan UI.** It captures the product direction, user-approved visual rules and the Pinnwand.

**One list for open points, ideas and every "No":** [docs/BACKLOG.md](docs/BACKLOG.md). Check it before proposing or starting anything. **Feature freeze from 1 January 2027 for the website (not for the Discord bot):** only bug fixes, security, changes at outside services and everyday problems.

## Non-negotiable boundaries
- **The original site URL / `index.html` is the Plan**. The Hub (`hub.html`) was removed on 9 December 2026; don't bring back a separate dashboard page.
- Preserve the compact, neutral, low-saturation, desktop-first Plan UI; accents are personalized, not universally purple. The only seasonal flourishes are the light effects in `snow.js`: snow in December and four others for two weeks at most, one at a time.
- Important actions remain available in the Plan. Do not indiscriminately move features out of **Mehr** or add duplicate UI.
- **Distinguish implemented functionality from proposals**. Shared group notes exist only as the Pinnwand in the Plan (`board.js`, votes helper `/board`).
- **Keep the votes helper on the Cloudflare free plan** (Workers KV: 1,000 writes and 1,000 lists a day). No polling of the helper; anything a page asks again only on demand or after many minutes.
- Buttons (now and in future): their content (text, icon or both) is always centred, horizontally and vertically. Use the existing button classes (`.pill`, `.round`, `.icon`, `.club-button`, `.header-nav-link`), which centre by default (style.css); a new kind of button gets the same centring. Pretty and consistent everywhere.
- Keep parts separate: Plan-only styles go in `plan.css`, never `style.css` (shared by every page); a tool page's styles go in its own CSS file.
- Check every style edit on its own, in the part it belongs to: a `plan.css` change on the Plan (its views, menus and dialogs), a tool page's CSS on that page, and a `style.css` change on every page that loads it, since it reaches all of them. A style edit is not done until each affected part has been looked at and nothing else changed.
- For substantive appearance changes, show accurate component-level before/after mockups grounded in the actual UI before implementation.
- Follow the **Visual language** section of the design principles (colours and light mode, line icons instead of emoji, radii 8/12/16/round, widths, buttons, dialog buttons, tool page header, German wording and sign-in texts, compact notices, menu rows and switches, cover placeholder, shared tool-page keys) on every page.

See [README.md](README.md) for deployment and infrastructure details (one-time setup steps in [docs/SETUP.md](docs/SETUP.md)). Its "Hand-over" section is the current state: update it in the same PR when what runs where changes (a job, a helper or bot version, a tool moving between the PC and GitHub). Make changes on branches, validate appropriately and use PRs.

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
