# Visual regression matrix

Compares screenshots of two NewsFlux builds (a base commit and the current worktree) across a
16-row pairwise covering table of the priority dimensions and surfaces (128 screenshots per build).
No reference images are stored in the repository; snapshots and the comparison HTML report are
written to ignored folders (`test-results/visual-matrix/` and `playwright-report/visual-matrix/`).

## Run

On a shared Mac, run one Playwright job at a time under the heavy lock:

```bash
lockf -k /tmp/nf-heavy.lock npm run test:visual
```

Optional flags:

- `--base <git-ref>`: compare against a specific commit or ref (defaults to `git merge-base HEAD origin/main`).
- `--api-port <port>` / `--app-port <port>`: mock API and app server ports (defaults `4700` / `4701`).

## Matrix

- **Sizes (4):** `420x912` (iPhone Air), `475x751` (Fold closed), `933x704` (Fold open), `951x669` (iPhone Duo open, `IPHONE_UA`), all with `hasTouch: true`.
- **Themes (3):** `light`, `dark`, `black` (`themeMode: "dark", pureBlack: true`).
- **Accents (4):** `Blue`, `Red`, `Green`, `Violet`.
- **Languages (2):** `en-US`, `pt-BR`.
- **Table:** 16 combinations constructed from OA(16, 4, 4, 2) over GF(4) so every pair of values
  between any two dimensions appears at least once (`matrix.test.js` proves this property).
- **Surfaces (8 per row, 128 total):**
  - `home` (`/`, `lists` dataset, Essentials on)
  - `magazine` (`/feed/21`, `lists` dataset)
  - `all` (`/all`, `lists` dataset)
  - `title-picker` (`/all` with the title picker sheet/popover open, `lists` dataset, pinned sources `[21, 25]`)
  - `story` (`/all/entry/601`, `immersive` dataset)
  - `sources` (`/sources`, `lists` dataset)
  - `settings-appearance` (`/settings` → Appearance, `lists` dataset)
  - `catch-up` (`/catch-up`, `morning` dataset)

## Stability

- Fixed clock (`E2E_FIXED_NOW=2026-12-20T22:30:00.000Z`) in both the synthetic Miniflux mock and
  Playwright `page.clock.setFixedTime`, with `timezoneId: "Etc/GMT"`.
- `animations: "disabled"` and `caret: "hide"` in `toHaveScreenshot`.
- Sheets wait for motion to stop via `click({ trial: true })` on their close/back button before
  capturing; `networkidle`, `document.fonts.ready`, image `decode()`, and two animation frames
  are awaited before every shot.
- Pixel comparison uses `maxDiffPixels: 0` unless an antialiasing threshold is explicitly noted here.

## Output

- Snapshots (base build): `test-results/visual-matrix/snapshots/`
- Diff artifacts (on differences): `test-results/visual-matrix/artifacts/`
- HTML comparison report (Expected / Actual / Diff): `playwright-report/visual-matrix/index.html`
