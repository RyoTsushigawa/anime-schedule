# Visual checks

These checks render the real app with fixed, fake list and sheet responses. No real account, sheet or bot is accessed. Covers and dates are deterministic. The Plan views are built into `fixtures/` (not in the repository) by `build.mjs` before every run.

Run `npm ci` in `tests/` and `tools/visual/`, then `npx playwright install chromium` and `npm test` in `tools/visual/`. CI uses Ubuntu and Playwright 1.49.1 so reference images are comparable.

The `visual` job of `check.yml` runs for every pull request the site check runs for: each view (Zeitplan, Einstellungen, Verspätung, Catch-up) on phone (dark/light) and desktop. It fails when a view
doesn't render, scrolls sideways or has an accessibility problem (axe-core, WCAG 2 A/AA; contrast is only listed as an annotation for now). Screenshots are kept as the `visual-review` artifact for a look, not compared
against reference images, so intended design changes don't fail the check. Locally:
`PW_CHROMIUM=/path/to/chromium npm test` uses an installed browser.
