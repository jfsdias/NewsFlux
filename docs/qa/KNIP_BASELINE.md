# Knip configuration and accepted baseline

- **Status:** introduced by STABILIZATION-01 (S01-3A) against audited HEAD `1e7e39ce27ca15c0242e98d83e0c5d0ad865a1ba`.
- **Purpose:** separate _missing configuration_ from _genuinely unused code_, and make `knip` usable as a blocking gate without deleting product or Story-02 code.

## What changed

Before this change `pnpm knip` exited 1 with 56 unused files, 38 unused exports and 9 duplicate exports, and there was no configuration file. 54 of the 56 "unused files" were browser harness pages and scripts under `scripts/tests/` that nothing declared as an entry point.

`knip.json` now declares:

- **Entries:** `scripts/tests/**/*.{js,jsx}` (browser harness pages and real-browser gates) and `scripts/*.js` (tooling), in addition to the entries knip detects itself (Vite, ESLint, `node --test`).
- **Ignored:** `research/**` (Story-01B/02 research tooling, not part of the product bundle).
- **Ignored unresolved:** imports that start with `/src/`, which are browser-served URLs used by `scripts/tests/pwa-chunk-recovery-focus.js`, not Node module paths. (Dropped on 2026-12-24, when that page went to `archive/`.)

## Result

| Finding type                      | Before | After | Treatment                          |
| --------------------------------- | ------ | ----- | ---------------------------------- |
| Unused files                      | 56     | 0     | blocking; never baselined          |
| Unresolved imports                | 0 (\*) | 0     | blocking; never baselined          |
| Dependencies / unlisted / bins    | 0      | 0     | blocking; never baselined          |
| Unused exports                    | 38     | 34    | accepted baseline, can only shrink |
| Duplicate exports (named+default) | 9      | 10    | accepted baseline, can only shrink |

Status update (#445, 2026-12-18 and later): knip-baseline.json records 2 accepted exports (`prominenceForPage` in `src/hooks/useProminence.js`, `reloadHighlights` in `src/store/highlightsState.js`). The counts above are the S01-3A snapshot and no longer apply; every other knip finding blocks.

Status update (2027-01-02): the accepted list is now **empty** — `prominenceForPage` and `reloadHighlights` are no longer exported (the highlights test now reloads through the storage event the store listens to), so `knip-baseline.json` records 0 accepted findings.

(\*) The `/src/` unresolved import only appeared after the harness files became entries.

The accepted findings are recorded in [`knip-baseline.json`](../../knip-baseline.json) (0 entries since 2027-01-02; see [Current status](#current-status-wave-2-burn-down)). `pnpm knip:check` (`scripts/check-knip-baseline.js`) fails when:

1. any **blocking** finding appears (unused file, dependency, unlisted dependency, unresolved import, binary...);
2. a **new** unused or duplicate export appears that is not in the baseline;
3. a baseline entry **no longer reproduces** (the baseline must be shrunk in the same change that fixes it).

To accept a reviewed change run `node scripts/check-knip-baseline.js --update`; the command refuses to record a baseline while blocking findings exist.

## Classification of the 43 accepted entries (historical snapshot)

| Category              | Entries | Notes                                                                                                                                                                           |
| --------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Story research / HOLD | 14      | `src/utils/story-identity/*` (default + named export pairs), `storyCandidateState`, and the Story harness. **Not removed:** the feature is held and off by default.             |
| Product API surface   | 29      | Utilities that expose helpers no other module imports today (for example `markCategoryAsRead`, `getUTCDate`, `isDarkMode`, `extractCardDeck`). None were removed in this phase. |

Each entry is a **candidate for a later, separately authorized cleanup**, not a defect. Removing an export can break tests that import it, so every removal needs its own change, the suite and the build.

## Current status (Wave 2 burn-down)

The accepted baseline held 2 entries (`knip-baseline.json`: `prominenceForPage`, `reloadHighlights`) until 2027-01-02, when both exports were removed and the list became empty. The 24 entries open when Wave 2 started were burned down by removing the export, not by accepting it:

- named exports nothing imported: `isDarkMode`, `extractCardDeck`, `extractImageCandidates`, the `WINDOW_CLASSES` re-export in `windowClassState.js`, and the `detectCodeLanguage` re-export in `highlighter.js`. `extractSemanticPreview` had no caller at all, so the function was deleted;
- default exports nothing imported: the story-identity modules, `near-viewport-activation.js` and the story harness. `highlighter.js` also lost a duplicate language table (`CodeBlock` uses `code-languages.js`);
- single-export modules that lost their default now carry `// eslint-disable-next-line import/prefer-default-export`, the same precedent as `home-headline-substance.js`.

Test imports count as usage for knip: `near-viewport-activation.test.js` was the last consumer of a default export, and once it imports the named export the finding disappeared without a new one. An export that only a test imports is therefore kept alive by that test.

After `node scripts/check-knip-baseline.js --update`, run `prettier --write knip-baseline.json`: the script writes `JSON.stringify` layout, which prettier reformats.

## Known limitation: code used only by harnesses

Because the browser harness files are now entries, knip counts them as users. `src/components/ui/FeedIcon.jsx` was imported by the harness `scripts/tests/nnw01-p-feed-icon-network.jsx` (in `archive/` since 2026-12-24) and is by the product file `src/components/MorningEdition/LeadStory.jsx`, so knip no longer treats it as unused. Before `LeadStory.jsx` imported it, a production-only analysis (`knip --production` with the product entries) reported it together with `src/utils/feed-icon.js`; revalidate before any cleanup. Treat both as cleanup candidates, but do not delete them without confirming the harness is still wanted.
