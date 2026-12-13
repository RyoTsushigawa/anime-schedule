# Outage recovery and backups

**Reviewed: 13 December 2026**

This note records what is confirmed today and what still needs setup. It does not contain passwords, tokens, or webhook URLs.

## What depends on what

| Part | Current setup | What a GitHub outage means |
|---|---|---|
| Main site | GitHub Pages publishes this repository. | The main URL may be unavailable. |
| Backup site | [troddl-schedule.page.gd](https://troddl-schedule.page.gd/index.html) is a separate InfinityFree upload. | It can still serve the files last uploaded there, but it is not synced automatically and may be behind. |
| Shared moves and absences | Cloudflare Worker `schedule-delays`. Its source is in `workers/schedule-delays/` and `schedule-delays-deploy.yml` publishes it (compared with the live Worker on 13 December 2026: same version 24, same timers). | The deployed Worker keeps answering; it can be published again from this repository. |
| Daily Discord post | The Cloudflare schedule trigger starts the GitHub Actions workflow `discord-daily.yml`; Actions runs the posting script. | The trigger still depends on GitHub. If GitHub Actions or its API is unavailable, the automatic post cannot run. Use the page's Discord message builder and post manually if needed. |
| Google Sheet backup | The Morgenlauf (`morning.yml`) saves CSV and metadata under `backup/sheet/` in this repository. | The Google Sheet remains separate, but its saved history is stored in the same GitHub account. It is not an independent backup. |

The detailed version notes near the top of the main README are an older hand-over from 12 November. Check the deployed service before using those version numbers for a restore.

A failed Pages publish (for example during a GitHub incident) is tried once more after ten minutes by `pages-retry.yml`; after that the next push to main, at the latest the nightly cache bump, publishes again. The site keeps showing the last good version meanwhile.

## During an outage

1. Try the primary GitHub Pages address. If it fails, open the InfinityFree copy above.
2. If the fallback looks old, update it from a **fresh copy of the current `main` branch** once GitHub is reachable. Upload the site files to the `htdocs` root, keeping the folder structure so the root `index.html` and its assets are together.
3. Keep host-only files such as `private-config.php` and its generated password hash on InfinityFree. They do not belong in this public repository or in an uploaded public archive.
4. Check sign-in, AniList updates, shared absences/moves, and Sheet-backed data separately. A page loading does not prove those services are reachable.
5. If GitHub Actions is unavailable, expect the daily Discord post and repository-backed updates to stop. The schedule can still be shared manually from the page when its data sources are available.

## Improvements still needed

- **Create an independent repository mirror and publishing path.** A mirror on another provider is not configured yet. It needs its own update method and a separate deployment to GitLab Pages or InfinityFree; GitHub Actions cannot keep that mirror current while GitHub itself is unavailable.
- **Store a second copy of the Sheet exports outside GitHub.** The current nightly backup helps with rollbacks inside this repository, but it cannot restore access to a GitHub-hosted copy during an account outage.
- **Prepare account recovery.** Save GitHub recovery codes securely, confirm more than one sign-in method, set up Cloudflare email-and-password sign-in, and invite a trusted person using a separate Cloudflare account with only the permissions needed.

Until these are set up, the InfinityFree upload is a useful static fallback, not a complete replacement for GitHub, Cloudflare, or the Sheet.
