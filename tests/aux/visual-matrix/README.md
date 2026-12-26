# Visual regression matrix

Compares screenshots of two NewsFlux builds (a base commit and the current worktree) across a
16-row pairwise covering table of the priority dimensions and surfaces (128 screenshots per build).
No reference images are stored in the repository; snapshots and the comparison HTML report are
written to ignored folders (`test-results/visual-matrix/` and `playwright-report/visual-matrix/`).

## Run

```bash
npm run test:visual
```

It takes three to four minutes: two builds, and the shots of each in two lanes side by side. Nothing
else heavy should run at the same time. It builds this worktree into its `build/`.

Optional flags:

- `--base <git-ref>`: compare against a specific commit or ref (defaults to
  `git merge-base HEAD origin/main`; without an `origin/main` it is required).
- `--port <port>`: the first of the four ports it uses, two for each lane (defaults to `4700`).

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
  - `sources` (`/sources`, `lists` dataset)
  - `settings-appearance` (`/settings` → Appearance, `lists` dataset)
  - `story` (`/all/entry/601`, `immersive` dataset)
  - `catch-up` (`/catch-up`, `morning` dataset)

## Stability

- Fixed clock (`E2E_FIXED_NOW=2026-12-20T22:30:00.000Z`) in both the synthetic Miniflux mock and
  Playwright `page.clock.setFixedTime`, with `timezoneId: "Etc/GMT"`.
- `animations: "disabled"` and `caret: "hide"` in `toHaveScreenshot`.
- Before every shot: no request for 250 ms, `document.fonts.ready`, every image on screen decoded, and
  two animation frames. A sheet has also stopped moving (a trial click on its close or back button; the
  title picker's popover, two equal positions in a row).
- Every shot is compared twice. No pixel may change a lot (`threshold: 0.2`, Playwright's default,
  which alone would miss a surface that turned a little lighter), and at most 1,000 may change a little
  (`threshold: 0`). Two equal builds differ in up to 370 pixels, on the edges of letters and icons.
- Both builds use this worktree's `node_modules`, mock server and spec, so an update of a
  dependency does not show up as a difference.

## What it does not see

- Anything below the first screen: a shot is what a phone shows without scrolling.
- A slight change of colour in fewer than 1,000 pixels: a mark of about 32 by 32 px, or a hairline.
- What Playwright takes for antialiasing, which it leaves out of both comparisons.

## Output

- Snapshots (base build): `test-results/visual-matrix/snapshots/`
- Diff artifacts (on differences): `test-results/visual-matrix/artifacts/`
- HTML comparison report (Expected / Actual / Diff): `playwright-report/visual-matrix/index.html`
