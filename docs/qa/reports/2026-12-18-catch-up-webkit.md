# Catch up headlines in WebKit

2026-12-18 / NEWSFLUX / CATCH-UP-WEBKIT · local Playwright WebKit, dark theme, synthetic Miniflux.

The four new tests failed on `356b252c` (including #449) and passed with the CSS change.
Each uses the morning dataset with a long title and an unbroken suffix on every entry.
The checks scroll to each lead and secondary headline, then test containment, text overflow,
line clamping and overlap with controls and metadata.

## First secondary story (504)

Heights in CSS pixels. Each screenshot centers the first secondary headline as far as the page
can scroll. Other stories can extend beyond the scroll viewport.

| Viewport | Headline |                                     Card before |                                        Card after |
| -------- | -------: | ----------------------------------------------: | ------------------------------------------------: |
| 390×844  |   167.34 |   [68](evidence/catch-up-webkit/before-390.png) |  [199.34](evidence/catch-up-webkit/after-390.png) |
| 951×669  |   269.55 |  [196](evidence/catch-up-webkit/before-951.png) |  [407.55](evidence/catch-up-webkit/after-951.png) |
| 467×669  |   130.16 |   [68](evidence/catch-up-webkit/before-467.png) |  [162.16](evidence/catch-up-webkit/after-467.png) |
| 1280×800 |   228.08 | [196](evidence/catch-up-webkit/before-1280.png) | [366.08](evidence/catch-up-webkit/after-1280.png) |

WebKit kept secondary tracks at their configured minimum when the lead used the available
height. The grid now takes its row size from the content. The minimum applies to each card,
including padding. The existing page scroller handles the extra height. Pagination, story order
and desk controls are unchanged.

## Reproduce

With the pinned Chromium and WebKit installed, run the focused checks against a local build.
Discover supplies the eighth navigation item required by MAGAZINE-12.

```sh
VITE_DISCOVER=1 pnpm run build
pnpm exec playwright test --reporter=list --grep 'MAGAZINE-|MORNING-DESK-|FULL-HEADLINES-'
```

The four WebKit IDs are new in contract v75. All 413 earlier IDs remain on Chromium.
These runs cover synthetic data only. Physical Safari and production remain unverified.

## Local results

- 50/50 focused scenarios passed with Discover enabled (17 Magazine, 8 Morning Desk,
  25 Full Headlines). The default build passed 49/50, with seven rail items in MAGAZINE-12.
- Three additional WebKit checks with long headlines passed in short mode at 678×466 and
  desk mode at 678×466 and 951×669. These exploratory checks are outside the frozen inventory.
- 1,473 source tests and 33 stability and executor tests passed. Both builds passed.
  Lint reported zero errors and seven warnings in unchanged files.
