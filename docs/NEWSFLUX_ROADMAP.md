# NewsFlux Roadmap

- **Status (2027-01-02):** `main` is at PR #679 and the phone apps are at version 1.5.24; the batches of the audit of 2027-01-01 are under way. The current part starts at the newest dated entry below — no commit number is kept here, it would be old tomorrow.
- **Created:** 2026-10-15. **Last reconciled:** 2026-11-26 (post-PR #321); the wave sections and addenda below carry the newer state.
- **Purpose:** preserve completed work, accepted findings, sequencing, architecture/product gates, upstream baseline, and the next recommended action without turning the roadmap into implementation authorization.
- **Related planning documents:** [`PWA_ARCHITECTURE.md`](./PWA_ARCHITECTURE.md) (PWA Foundation architecture contract) and [`DESIGN_REFERENCES.md`](./DESIGN_REFERENCES.md) (NetNewsWire UX research track). Both are planning documents and authorize no implementation.

This document is the canonical **roadmap**, not an implementation authorization. Detailed design decisions remain in the dedicated design documents and implementation plans remain in `docs/superpowers/plans/` where present. Section 24 is retained as a historical snapshot. Every dated section below is a record of its date and does not override the newest entry.

No roadmap item may bypass project governance: one identifiable purpose per PR; no merge without explicit user authorization; no blind upstream sync; upstream sync, redesign and functional changes stay isolated; incidental findings are reported, classified and routed to backlog; no new persistent NewsFlux state without an explicit architecture decision; and no incidental scope expansion.

## Current canonical state (verified 2026-11-26; post-PR #321)

> Record of 2026-11-26. Today: `main` is at PR #679, the apps are at 1.5.24, and `knip-baseline.json` holds no accepted export (see [`docs/qa/KNIP_BASELINE.md`](./qa/KNIP_BASELINE.md)); see the newest entry below for the current part.

**2026-12-20 addendum:** main is d716d80f (#474). Production (OPERATOR_REPORTED): reader, Caddy and web-push sidecar at 8467d43e (reader first promoted at 0f44e78d for #462–#465, then at 8467d43e with #468–#473; #456 triage routes via #472). Current status is in the "Wave close (2026-12-20)", "Items 1–2 close" and "Item 4 delivery" sections of the roadmap; the field values above are historical.

**2026-12-22 addendum:** PRs #475–#502 are merged. What they changed is in the "Design wave (2026-12-20 to 2026-12-22; PRs #475–#502)" section below the "2026-12-20 — Owner request (8 items) and documentation reconciliation" section.

This live snapshot supersedes the 2026-11-08 snapshot below and Section 24 for current-state questions. Section 24 remains intact as the 2026-11-06 historical record.

**Verification method:** `main` was inspected in the local clone at `664e4041` (321 commits after `e949fdd5`, the 2026-11-08 base). Merge and squash PR numbers are taken from commit subjects in that history. Open and closed PR states listed below were verified on GitHub on 2026-11-26 by the coordinator, after the documentation session could not reach the API.

| Field                      | Verified state                                                                                                                                                                                                                                                                                                                                                                                                                   |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CURRENT_MAIN_SHA`         | `664e404197e1eb9d9aeb52f921690a95b6559190`                                                                                                                                                                                                                                                                                                                                                                                       |
| `LAST_MERGED_PR`           | #321, squash commit `664e404197e1eb9d9aeb52f921690a95b6559190` (`NF-QA04: DOI presentation, request freshness and keyboard QA`)                                                                                                                                                                                                                                                                                                  |
| `OPEN_PRS`                 | Verified on GitHub 2026-11-26: #318 (Draft), #313 (Draft), #296 (Draft), #295 (Draft), #294 (Draft), #293, #292 (Draft), #291 (Draft), #290, #260 (Draft). No longer open: #188 and #134–#140. Dispositions are planned, not yet executed (see below).                                                                                                                                                                           |
| `CURRENT_PRODUCT_BASELINE` | Source baseline `main` `664e404197e1eb9d9aeb52f921690a95b6559190` (local clone). Not a runtime assertion.                                                                                                                                                                                                                                                                                                                        |
| `CURRENT_QA_BASELINE`      | Unit tests 796/796 PASS and production build PASS on a clean `main` checkout (2026-11-26). Integration candidate `qd/integration` on `fa56a12b`: unit tests src 803/803, scripts 258/258, ops 2/2, research 58/58; ESLint 0 errors; production build OK; knip:check PASS (27 accepted findings); canonical Playwright E2E 111/111 PASS, contract v23. Earlier E2E 94/94 ×3 for PRs #320 and #321 is REPORTED and was not re-run. |
| `PRODUCTION`               | OPERATOR_REPORTED: Reader deployment at `664e404197e1eb9d9aeb52f921690a95b6559190` on 2026-11-26. Live parity NOT_VERIFIED.                                                                                                                                                                                                                                                                                                      |
| `PRODUCTION_SHA_VERIFIED`  | `UNKNOWN_IN_THIS_AUDIT`                                                                                                                                                                                                                                                                                                                                                                                                          |
| `MAIN_PRODUCTION_PARITY`   | `NOT_VERIFIED`                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `PHYSICAL_DEVICE_SMOKE`    | EVIDENCE_GAP: physical device smoke pending. Simulated device smoke is recorded in the S0 record below and is not physical evidence.                                                                                                                                                                                                                                                                                             |
| `S0_CHECKPOINT`            | COMPLETED: closed with simulated smoke by owner instruction on 2026-11-26; physical-device smoke remains an EVIDENCE_GAP backlog item (NF-0005).                                                                                                                                                                                                                                                                                 |
| `S1_CHECKPOINT`            | COMPLETED: NF-E01 evidence: 14 E2E scenarios (`NF-E01-DUP-1..13`, `NF-E01-HOME-1`), 3 store tests, and removal of the `markDuplicatesAsRead` mutation path.                                                                                                                                                                                                                                                                      |
| `NEXT_RECOMMENDED_TRACK`   | Sprint 3 polish (NF-0301, PLANNED), then the candidates from the 2026-11-26 review in the planning queue; physical-device smoke stays in the backlog as EVIDENCE_GAP                                                                                                                                                                                                                                                             |
| `NEXT_AUTHORIZED_ACTION`   | Review of this documentation update and the coordinator's planned PR dispositions only. No merge, PR closure, deployment, provider activation or new implementation is authorized here.                                                                                                                                                                                                                                          |

Quality and product context: [2026-11-26 Quality & Product Design Review](./reviews/2026-11-26-quality-product-review.md), including its execution addendum. Simulated device smoke: [S0 simulated smoke record](./qa/S0_SIMULATED_SMOKE_2026-11-26.md).

### Reconciliation addendum (2026-11-29; post-PR #328)

This addendum records changes after the snapshot above; the snapshot stays the verified 2026-11-26 authority until the Project State document is re-verified with it.

- **Main:** `2bcdd3bcb9658c8ad7d758227ba4ee78f6a40df5`, the merge of #328 (NF-0903 production wiring). #327 (NF-0903 client) merged as `193b3ae1`; #326 (NF-0902 service) merged earlier.
- **Open PRs (verified on GitHub 2026-11-29):** none before this documentation PR. Closed on 2026-11-29 as stalled drafts, branches kept and reopenable: #318 (superseded by #319), #313 (NF-CONTENT-EXTRACTION-R1 scope, not adopted), #294 (cost-authority evidence restore; NF-0001 is COMPLETED and the owner decision of 2026-11-21 stands), #260 (local-only consent; NF-0002 stays HOLD_ARCHITECTURE).
- **Production (OPERATOR_REPORTED 2026-11-28/29):** Reader release `193b3ae1` deployed with all release checks passing; the reading-signals sidecar deployed from `2bcdd3bc` and healthy; the Reader Caddyfile changed to the #328 version; the reading-signals health route answers through the TLS edge. Learning stays off until the owner turns on the setting. Live parity remains NOT_VERIFIED.
- **Next track:** NF-0904 ("Your reading" transparency page, in review), then closing the partial NF-E05 items from #301; NF-0905 only after the 14-day owner validation.
- **Authorization:** merges and PR closures need explicit owner authorization; deployments are run by the operator.

**Integration candidate (2026-11-26):** branch `qd/integration` at `b2633a99`. It is not merged to `main` and is not a PR. It merges the workstreams `qd/docs-reconcile` (canonical state to post-#321 and the S0–S8 queue), `qd/english-only`, `qd/home-vitruvian`, `qd/dedup-295-validation`, `qd/optimize` and `qd/repo-separation`, plus coordinator commits (E2E contract v23, removal of the unused `markDuplicatesAsRead` path, removal of the upstream-only translator workflow, a module-private Home tools panel id, and the simulated device-matrix harness). Gates were run on `fa56a12b`, as listed in the table above. Any merge requires explicit owner GO.

**Checkpoints:** S0 COMPLETED (closed with simulated smoke by owner instruction on 2026-11-26). S1 COMPLETED with NF-E01 evidence (14 E2E scenarios, 3 store tests, `markDuplicatesAsRead` removed).

**Repository layout (2026-11-26):** product, ops, research, auxiliary tests and archive areas are now separated. See [`REPOSITORY_LAYOUT.md`](../REPOSITORY_LAYOUT.md). Historical sections keep their original paths; moved paths are annotated where they occur.

**Planned PR dispositions (planned at the time of writing; not yet executed by the coordinator):** close #295 as superseded by #299 plus the integration validation; close #292 and #296 as superseded by `main` (summary consent and session hardening already on `main` via #300 commits `53167910`, `ac3f5a4c`, `c4a23cd1`); close #293 as superseded by #297 (its six files are byte-identical on `main`); keep #294 open pending the owner decision, since it would revert the owner's 2026-11-21 decision to drop runtime evidence expiry; keep #260 open and parked (HOLD_ARCHITECTURE).

### Delivered since PR #193

Grouped by epic or theme. PR numbers are verified from commit subjects in local history; items marked otherwise are unverified.

- **Article Intelligence, Summary and AI settings:** #230, #231, #232, #233 (on-demand Summary pilot, opt-in S5 fallback, inference supervision); #240, #241 (approved model catalog, summary profiles, settings, model selector, WallHop consent); #250 (settings UX); #261, #263, #264, #267, #268 (AI Settings integration, admin LiteLLM connection and model policy, scoped ingress, supervision deadline, governed admin allowlist procedure).
- **WallHop external open (dark by default):** Path A explicit external open merged in `c0fabd26`, whose subject names #257 and #277. PR #291 records #277 as closed without merge, so this discrepancy is unresolved. Path B remains OFF by design and on HOLD. #251 to #256 added the disabled parallel sidecar, archived the supervised dark canary, and guarded the exact-SHA dark deploy and teardown.
- **Release and operations governance:** #242 (executable governed release tool), #272 to #274 and #279 to #285 (candidate run, D1 catalog and key authority, preflight, release mount replacement, model output extraction, Reader post-origin release), #289 (retired phase workflows), #297 (retired-CI reconciliation).
- **NF-E00 Foundation closeout:** #286 (model selector), #287 (English-only interface), #288 (Summary automatic-behavior and evidence-renewal fixes), #298 and #300 (Summary follow-ups).
- **NF-E01 duplicate integrity (#299):** merged; Sprint 1 residual validation COMPLETED (see the S1 checkpoint below).
- **NF-E02 Smart Views MVP (#302):** merged; account-scoped local draft. Storage design is recorded in [`SMART_VIEWS_STORAGE.md`](./SMART_VIEWS_STORAGE.md).
- **NF-E03 reading continuity (#303):** merged; account-scoped continuity. Storage design is recorded in [`READING_CONTINUITY_STORAGE.md`](./READING_CONTINUITY_STORAGE.md). Since 2026-12-23 a story reopens at the line being read instead of a distance in pixels: with photos that load late the old position landed about five paragraphs ahead (NF-E03-3 and NF-E03-4). Measured on the way and left as is: opening or closing the foldable in the middle of a story keeps the paragraph, reading at a normal pace has no jumps, and skimming fast through photos of unknown size still has one jump of about 214 px. Reading the size from the photo's address was measured on 2026-12-23 and dropped: in 15 public feeds 1,379 of 2,051 photos state no size, and leaving out one feed that always does it, the address tells it for 50 of 934 (5%).
- **NF-E05 editorial intelligence (#301):** partially delivered: opt-in Home editorial tools, reversible category preferences, conservative story grouping, session-bounded context and briefing diversification. Essential-of-Today acceptance is not verified.
- **Feed health and source review:** #305 (NF-0701 feed health dashboard), #306 (source review in the loaded Home sample; its commit is labeled NF-0702, but the queue defines NF-0702 as a telemetry-gated relevance review, so the scopes differ), #307 (Reader header breakpoint race).
- **Discovery and feed suggestions:** #308 (opt-in local feed suggestions), #309 (list previews, editorial review, feed table), #310 (Discovery V2 opt-in Home source recommendations), #314 (Discovery V3 curated source catalog).
- **Home discovery polish and QA:** #311 (NF-QA03), #317 (F07 stale-search assertion), #320 (Add Feed dialog containment and PWA activation retry), #321 (NF-QA04 DOI presentation, request freshness and keyboard QA).
- **PWA foreground updates:** #312, squash commit `22ffa6b7` (`NF-PWA-R1: check for updates when the app returns to foreground`), verified on GitHub 2026-11-26.
- **Fetch content presentation and open-access DOI:** #315 (explicit DOI bibliographic identity), #316 (editorial caption line breaks), #321.
- **Optional optimized reading:** #319 (NF-READABILITY-R3), an optional presentation.
- **NF-E08 learned source affinity:** #326 (NF-0902 reading-signals service), #327 (NF-0903 client instrumentation, `193b3ae1`), #328 (NF-0903 production wiring, `2bcdd3bc`). Opt-in, off by default; no ranking change.
- **Personalization V2 evaluation:** #190 merged as an offline evaluation only. It is not a V2 adoption or ranking change.
- **Interface language:** #287 English-only interface. The owner reconfirmed this on 2026-11-26 (see the queue below).

### Boundaries

Miniflux remains the source of truth for feeds, categories, read/unread and starred state. All/Unread remain chronological. Personalization V2 remains on HOLD. Nothing in this section authorizes merge, deployment, provider activation or persistent-state changes.

---

## Wave close (2026-12-20; PRs #390–#460)

This addendum records what merged on `main` from 2026-12-07 to 2026-12-20, up to `e79ef312` (#460). Production deployment of #456 and #460 was confirmed by the operator on 2026-12-20; earlier deployments are recorded in the operations ledger. Nothing in this addendum authorizes a merge, deployment or provider activation.

### Delivered in this wave

- **DONE Security and audit hardening:** #441 (audit follow-ups: reader, settings, sources and list fixes), #443 (second design re-audit findings), #445 (closes the bulk of the 2026-12-15 independent audit P0/P1: security, performance, a11y, mobile UX, sidecar hardening, zero-knip baseline).
- **DONE Reader:** #391 (AI tools on fetched content read and save what is on screen), #393 (post-release shell UX: short-version AI, compact disclosure, More sheet, Starred, rail, `/settings`), #418 (Morning Edition, stage 1), #421 (Morning Edition desk mode, stage 2), #422 (hold to summarize, Morning Edition stage 3), #427 (immersive reader as the default), #430 (on-device summaries through an iOS Shortcut; wider Summary language setting), #433 (Summary language honoured on the server path for English and Spanish), #444 (fetch original content button in the immersive side rail), #447 (one summary surface; the tap on Summarize is the consent; no hold without AI; pt-BR summaries).
- **DONE Navigation and foldables (iPhone Duo, Z Fold):** #399 (touch targets, mark-all pill, reader back and undo placement), #403 (touch reach on the open Duo, offline pill and toast placement), #404 (list header never paints over the phone reader; resume control at touch size), #409 (Settings in the MEDIUM rail; skip link only on keyboard focus), #410 (no split reader below a genuinely wide window), #415 (skip link off screen under a top safe area), #417 (status filter shows full labels on the Duo held portrait), #434 (two-way row swipes, first-run tour, Duo deck swap), #452 (iPhone Duo splits at the crease in landscape; list under the glass in Split View), #459 (closed-Duo Sources list: wrapping titles, capped compact badges, bottom reserve, consistent count and menu).
- **DONE Home and Catch up:** #392 (precise story grouping, one story per Home, reachable copies), #394 (post-release Home decisions: Essentials substance and read items, single load, +N more, lanes, headings, header), #423 (Catch up time-neutral view and reader Summarize button), #424 (Catch up as a magazine you leaf through), #448 (Catch up fixes: app-wide page keys, markReadBy/RTL, sync status, opacity and retry), #453 (Catch up cards grow for full headlines in WebKit).
- **DONE Lists and titles:** #411 (real hierarchy on feeds whose images carry no size), #412 (rows never change height after their image loads), #416 (duplicates toggle kept under its card in the grid), #428 (modern list views: rounded Column rows, tinted Card tiles, warmer dark theme), #435 (on-screen rows stay mounted while scrolling), #442 (list anchor kept across a width change; editorial test stories pinned to one day), #449 (full article headlines throughout navigation), #450 (phone Mark all pill off the stories; source name leads the header), #454 (list header keeps the meta line uncut at 320px; title never ellipsized).
- **DONE Discover:** #425 (headlines sidecar, deploy script, Caddy route, `READER_DISCOVER` flag), #426 (`/discover` page, entry points and Settings tab), #429 (Follow, Block source and auto refresh).
- **DONE Story ranking and similarity profiles:** #396 (recent groups stories with the ranker; LiteLLM embedding backend; stale API key cleanup), #397 (story_ranker preflight judges a swap by paging rate), #405 (direct `http://<container>:<port>` LiteLLM route), #406 (rank on the first Home page; batch LiteLLM embeddings), #407 (optional chat-model reranker behind LiteLLM), #413 (reranker survives a broken reply and stops paying for failures), #414 (embedding batches sent in parallel to a hosted model), #455 (similarity profile selector, with profiles declared by the server), #458 (similarity model choices as a plain radio list).
- **DONE Feed triage:** #456 (three layers: heuristics in the client, near-duplicate detection via the existing embedding sidecar with the selected similarity profile, and an LLM review of the uncertain band only, using only the local `homebrain-qwen-m4` model; no hosted path, $0 cost, 300 calls/day by default, configurable). Operator-deployed on 2026-12-20: triage Caddy routes applied (`CADDY_UPDATE=PASS`) and the local model answered the gateway probe (`LITELLM_RERANKER_CHAT=PASS`).
- **DONE Sources:** #398 (unread badges and feed health attention), #408 (a source is flagged as failing only after 3 failed refreshes).
- **DONE Settings and copy:** #431 (Settings and Sources: raised grouped cards, pill controls, neutral reader dark themes), #432 (Categories and Hotkeys restyle, Not set key state, one on-accent ink), #446 (Reading tab split into Reading & Gestures, AI & Summaries, and Offline & Data), #400 (sentence case and no mid-word breaks), #401 (Liquid Glass recipe, one blue scale, stronger unread styling), #402 (Smart Views and remaining hard-coded strings localized).
- **DONE Deploy and Caddy:** #395 (Caddy edge-owned HSTS; story ranker sidecar deploy; `READER_STORY_RANKING` flag), #451 (sidecar IPv4 addresses pinned on the reader network), #457 (similarity profile list routed on the production Caddyfile), #460 (release script accepts the previous profiles Caddyfile as a prior state, which unblocked the triage Caddy routes; operator-deployed 2026-12-20).
- **DONE CI and tooling:** #390 (docs: close the 2026-12-07 wave in the roadmap and project state), #439 (e2e suite runs once on pull requests; three-run stability kept on manual dispatch).

### Owner decisions settled since 2026-12-07

- Summarize runs only on an explicit user action (tap, or hold and the S shortcut when AI is available); that action is the consent; pt-BR is the default summary language, existing preferences are kept (#447).
- News titles and feed and category titles are never ellipsized in navigation (#449, #454, #459).
- The feed triage LLM review uses only the local model; its hosted path was removed. The embedding layer uses the selected similarity profile (#456).
- Priority devices are iPhone Air, iPhone Duo (open and closed) and Z Fold 8 (open and closed). Mobile behaviour comes first, with no spend on keyboard-only paths for now (owner instruction, not a PR).
- The similarity profile is selectable in Settings (#455, #458).

### Still open after this wave

- Open owner decisions are listed in `### Owner decisions pending` in the 2026-12-07 wave close below.
- Story Groups (NF-E05) on real feeds, now able to reuse the triage near-duplicate layer.
- **CLOSED (checked in the code on 2026-12-23):** reduce credential exposure in localStorage, and add per-account rate limits on the sidecars (audit P1). Signing in with a password creates a dedicated Miniflux API key that can be revoked, and the password is not stored (`src/utils/auth-apikey.js`); sessions from older versions are migrated. Discover and reading signals limit requests per API key. The story ranker accepts one request at a time per account. Summaries have a concurrency limit and a budget ledger, and the push service allows one test a minute; those limits are for the whole service, not per account.
- **DONE (audit P2, 2026-12-23):** large-file split, React component tests and gradual `checkJs`. The three busiest components became smaller files (#512), and ESLint keeps every file in `src` under 700 lines or at its current size. Components and hooks run in Node through `scripts/support/dom-harness.js`. `pnpm types:check` checks every file that is not on `types-baseline.json`; the list started at 319 files, lives in `types-baseline.json` and can only shrink. It shrinks when a file is touched for another reason, not as work of its own.
- **DECIDED (measured 2026-12-23): the React Compiler stays as it is.** It silently skips 68 functions, because `babel-plugin-react-compiler` 1.0.0 does not know the node that Babel 8 gives to a default value in a destructured parameter. Measured on the built app at 420×912 with 120 stories, seven interleaved rounds, main against itself as the noise (at most 3% in the phases that count): compiling them saves 4 to 6% of the main thread's work, 3 to 9 ms per action on the Mac, and adds 22 KB gzip. Not worth it. Measure again when the plugin supports Babel 8, because then they will be compiled without anyone asking.
- **DONE (2026-12-23): browser tests in parts.** One pass of the browser suite had grown to 31 minutes and held every merge. CI now runs each of the two passes in six shards at the same time. A merge check accepts them only as the complete scenario contract on one build, so a lost shard or scenario fails (`docs/qa/E2E.md`, "Shards in CI").
- **DONE (2026-12-23): times that stopped.** The measurement showed that a text that reads the clock or the language from outside React stays as it was first drawn: "Updated just now" and "37 minutes ago" were still there five hours later, and Home kept yesterday's date. `clockState` ticks while such a text is on screen and when the page is shown again; components take these texts from `useDateLabels` or `TimeLabel`, and ESLint refuses the direct import. The component tests now run compiled, as the shipped page does.

---

## Item 4 delivery (2026-12-20; PRs #468–#473)

- **DEPLOYED A8:** #469. The Reader translation language persists on the device (`translation-language-v1`), never exported.
- **DEPLOYED B3:** #468. Article iframes are limited to `www.youtube-nocookie.com` and `player.vimeo.com` (youtube.com `/embed/` is rewritten to nocookie; other https embeds become an "Open video" link). CSP `frame-src` is narrowed to the same two hosts.
- **DEPLOYED B7 web push:**
  - #470: the `services/web_push` sidecar. Priority sources are the Miniflux category "Priority". It polls every 5 min, sends at most 1 notification per feed per 15 min, then groups. [ADR 0003](./adr/0003-web-push-priority-sources.md) is ACCEPTED.
  - #471: the client. Settings › General › Notifications appears in the installed PWA.
  - #473: the deploy script `ops/deploy/web-push`, with pinned IP `10.254.254.27`.
- **DEPLOYED release:** #472 accepts the #456 feed-triage Caddyfile as a prior state, so `update-caddy` works.
- **Already true, no change:** A4, A5, B4, B5, plus the keep-as-is items A2, A3, A6 and A7. A9 is true within the server contract (pt-BR or original).
- **Not needed:** A1 (`ci-ok` required). The owner judged it non-essential; the maintainer merges only on green CI.
- **Deploy:** the owner deployed `8467d43e477c205209f29053924dcd6627050af3` on 2026-12-20:
  - reader: `PREFLIGHT_READER`, `PROMOTE_READER`, `SMOKE_READER` = PASS;
  - Caddy: `CADDY_UPDATE=PASS`;
  - web push sidecar: `DEPLOY_WEB_PUSH`, `SMOKE_WEB_PUSH` = PASS, healthy at `.27`.
- **Verified on device (2026-12-20):** the owner subscribed from the iPhone Home Screen app, and "Send test notification" arrived. Still open: the first real notification from a Priority source.

## Owner decisions on gated items (2026-12-20)

Recorded from the owner's answers on 2026-12-20. Each approved item is authorization to implement in a PR with cross-family review and green CI; deploys still need the owner.

- **Approved as proposed:**
  - ~~Make `ci-ok` a required status check.~~ Later judged non-essential by the owner (2026-12-20); not applied.
  - Keep current setting defaults.
  - Keep the in-house tree sanitizer (no DOMPurify).
  - Mutes never hide Starred or History.
  - URL duplicate removal on by default.
  - Keep Share and Listen in the reader.
  - No one-line title clamp: the never-ellipsize rule stands.
  - Persist the last translation language.
  - The briefing uses `aiSummaryLanguage`.
  - Record resolved items in this roadmap.
- **B1 (revised 2026-12-20):** keep the current behavior. On fetched full content, on-tap AI asks first: save the full text to Miniflux and run, use the feed's short version, or cancel (#385). The earlier "block with a hint" proposal is withdrawn.
- **B2 (revised 2026-12-20):** keep the production D1 caps (1024 output tokens per request, 10 requests per minute; LiteLLM stays the cost authority). Revisit only if long translations hit the rate limit (up to 24 chunks per tap).
- **B3:** CSP allows own origin only, plus YouTube (`youtube-nocookie.com`) and Vimeo embeds.
- **B4:** Drop HSTS `preload` at the TLS edge. Do not join the browser preload list.
- **B5:** Usage metrics stay local to the device. Nothing is sent out.
- **B6:** Start "For you" with local signals (reads, stars). NF-0905 has the learned weight from #370, the Home tools switch and explanations for lifted cards. The 14-day owner validation gate remains open.
- **B7, web push:** authorized now for the installed PWA (iOS 16.4+ home-screen web app, Android Chrome), per [ADR 0003](./adr/0003-web-push-priority-sources.md). Owner-only use: no App Store or Play Store publication. A personal native wrapper is a later, optional idea, not planned.
- **B8:** Content Fallback retired ([ADR 0001](./adr/0001-content-fallback-service.md)); only the shared HTTP client and assessor remain.
- **B9 (dropped 2026-12-20):** the open question was the reading-signals account digest (SHA-256 vs keyed HMAC, [ADR 0002](./adr/0002-reading-signals-service.md)). It stays SHA-256. Reader→sidecar calls are already authenticated per request (Miniflux key, exact Origin, trusted proxy), so no request signing is added. An earlier wording of this line described request signing in error.
- **Item 2 defaults (accepted by the owner 2026-12-20, shipped in #462/#465):**
  - "Show separately" is session-only.
  - Balance sources: at most 2 per source in the top 5, default off.
  - The briefing covers a rolling 24 h, including read items.
  - Sources are counted by feed ID.

## Items 1–2 close (2026-12-20; PRs #462–#465)

- **DEPLOYED NF-0503 Quiet-source diversity:** #462 (squash 5ce0d098). Opt-in "Balance sources" toggle in Home tools, default off (off reproduces V1 exactly); when on, caps at 2 stories per source in the top 5 of Essentials and explains each lift ("Why?") with Undo; no read mutations. E2E NF-0503-* (4 scenarios, incl. Duo-open fold).
- **DEPLOYED NF-0601 Deterministic Essential of Today:** #464 (squash 19052e49). Read-only "View briefing" sheet over the same Essentials selection; no setting, no model calls, no writes; works with AI off or model unavailable; original links only (unsafe URLs dropped); relative times frozen to the snapshot time. E2E NF-0601-* (6 scenarios).
- **DEPLOYED Reader meta separator:** #463 (squash c6ffabb1, audit leftover). Meta line wraps instead of clipping, no orphan "·" at line edges, long author names wrap inside the item, focus ring drawn inset. E2E AUDIT-READER-9/10.
- **DEPLOYED NF-0402 Home visual related coverage + NF-0403 Group UX quality:** #465 (squash ef70ac93). Story groups show honest counts "N sources · M articles" (or "N copies" for one source), counting distinct feeds; disclosure explains provenance and lists every member; "Show separately" is session-only, with Undo; matcher and ranker unchanged; no Miniflux writes. E2E NF-0402-COVERAGE-DUO-CLOSED and NF-0403-* (5).
- Contract: v95 (scenario contract on `main`).
- Deploy: reader-only deploy of `0f44e78de45f4493e5c372f20151a485ca5f416b` by the owner on 2026-12-20 (`PREFLIGHT_READER`, `BUILD_READER`, `PROMOTE_READER`, `SMOKE_READER` = PASS; `READER_FLAG_CHANGES=none`; Miniflux, database and summary service unchanged).
- Closed since: NF-0402 real-corpus validation. The owner reviewed real groups, `GATE=PASS` on 2026-12-22 (at most 1 mixed group in 25, of three or more outlets). Relevance review: NF-0702, 2026-12-24.
- Open:
  - Physical-device QA on iPhone Duo and Z Fold 8 pending.
  - "Para você": approved to start with local signals (B6, 2026-12-20); `scoreHomeStory` already wires the `learned` weight from #370 when learning is on, and the Home tools switch and explanations for lifted cards are built. The NF-0905 14-day validation gate remains open.
  - Flaky test: FEED-TRIAGE-15 (from #456) failed once in CI on #465 with 12 unexpected mark-read mutations during scroll; passed on rerun and 8/8 locally. Cause: the scroll-read batch (50 ms) could land after the resume snapshot. The test waits for the batch since #493.

---

## 2026-12-20 — Owner request (8 items) and documentation reconciliation

- The owner asked for eight items: documentation reconciliation; RSS-reader feature research; a plan for per-source feed presentation and source selection; a blind code optimization audit; a pt-BR translation of the UI; a blind design audit of selection bars and accent colors; a true-black OLED option; and a blind dedup/ML/AI audit.
- Audit reports are kept outside the repository, in the owner's local audit folder.
- Work in progress: the OLED option in PR #475; pt-BR UI on branch `feat/i18n-ptbr` (not on main; it reopens the English-only rule); feed-triage correctness fixes; a Home grouping performance fix; the plan for item 3 is being drafted.
- Documentation reconciliation (branch `docs/reconcile-2026-12-20`): 30 of 40 discrepancies fixed across the roadmap, checklist, project state, README and service docs. One UNSURE item was resolved with no edit (PR numbers #286, #288, #289 and #298 confirmed merged). Nine items remain open for owner decisions or evidence.

## Design wave (2026-12-20 to 2026-12-22; PRs #475–#502)

The PRs of this work in this range are merged into `main`. The bullets below say what the person using the app now gets.

### Lists and Home

- Home and the lists keep working when one entry in a feed is bad: the bad entry is skipped and a short notice appears (#486).
- Home groups stories faster on large lists (#476).
- The "all read" message on Home and in the lists is readable in every theme (#495).
- A story can be marked clickbait or propaganda from the card menu or the multi-select bar, with Undo. The mark stays on the device (#487).
- On phones, "Mark all as read" is in the list's More menu; the floating button is gone (#501).
- Large stories in Home Latest follow the prominence score. Their order does not change (#501).
- Folder and source names are never cut: they wrap in the pickers, the menus and Discover (#501).
- On the open Fold, small highlights use the full width (#502).

### Reader

- Articles get a story-coloured top and footer, a Done and Next footer, and a Text (Aa) button on the side rail (#485).
- Folding the phone keeps the same sentence on screen, and the reader controls come back after a pointer change (#497).
- The reader tour names the status button correctly on read and unread stories (#495).
- On the open iPhone Duo, reader sheets and tours stay on the reader's page (#496).
- On phones, one bar at the bottom holds the story's actions; wide windows keep the side rail (#500).
- Folding or unfolding reflows the text once, on the same passage (#500).
- Going Back right after opening a story always returns to the list; the reader could stay over it (#501).
- On phones, the card's photo grows into the story's hero when a story opens (#502).

### Prominence score

- Home picks the lead and medium cards with a per-source prominence score (#484). The design is in `DESIGN.md` and a spec (#483).
- Matching titles across feeds now add to the score (#490). Embedding affinity from the story ranker adds to it too (#491). Both apply only when the ranker answers in time; otherwise the score uses the local values. OPERATOR_REPORTED: the owner deployed the story ranker, Caddy and the reader at `a411acb5` on 2026-12-21, which put both in production.
- A clickbait mark takes a story out of the lead and medium cards at once (#487).

### Settings, language and theme

- Dark theme has an opt-in pure black option for OLED screens. It is off by default (#475).
- Grey tones no longer change with the accent colour, and the bottom bar shrinks to a pill while scrolling (#488).
- The bottom bar shows up to four destinations, chosen in Settings (#489).
- The interface is available in Brazilian Portuguese, with a language selector (#477). Existing installs follow the device language until a language is chosen (#482).
- The server-default similarity profile can be chosen again (#480).
- Settings tabs wrap into view, so every category is visible (#497). Focus stays in the Settings dialog after unblocking a Discover source (#494).
- Text follows the size set in the phone or the browser, up to 200%, and passes contrast (#499). Second pass on 2026-12-23: at 200% the Essentials buttons left the screen, source names split letter by letter, "Add source" covered the Sources title and the Settings tabs ran into each other; fixed, with `e2e/large-text.spec.js`.
- The starred feature has one name everywhere: Save / Saved (#500).

### PWA and platforms

- The installed Android app has long-press shortcuts for Catch up, Saved and All (#498).
- NewsFlux appears in the Android Share sheet. A shared link opens Add source with the address filled in, and nothing is sent until the reader confirms (#498).
- Retry, Back to Home, Back to list, Logout and the Catch up section chips answer to at least 44 px on touch screens (#498).
- Screens on the open iPhone Duo keep the crease clear, as `DESIGN.md` requires (#496).
- The screen stays awake while Listen reads aloud. A story notification has a Save button. The app icon can show the unread count (off by default) (#500).
- Glass surfaces are blurred in Chromium too; the build used to drop the property (#501).

### Reliability, CI and release

- Feed triage groups duplicates more reliably, reuses results for unchanged scopes, and reader actions act on the stories shown (#478).
- The story ranker caches scores and stops abandoned ranking work early (#481).
- The release check accepts the live web-push proxy configuration as a prior state (#492).
- CI runs the Chromium end-to-end suite once more with story ranking on (#493). The UX-REACH-01 job, which tested the floating button, is gone with it (#501).
- Documentation: the roadmap, todo and QA register were reconciled with merged work (#479), and `DESIGN.md` and the prominence spec were added (#483).

### After this wave

- The Undo offer has a fixed place in the page's own controls and never covers a story: in the list header on phones, below the last side button on wide windows, before Search on Home. The Sources page keeps the notice at the bottom (#510).
- On wide windows, the owner chooses which round buttons stay beside the list, in Settings › Appearance › List buttons. The others move to a More button (#510).
- Lists can be cut to Today or the last 3, 7 or 30 days, and the cut can be saved as a view.

### Open, and why

- Prominence phase 2c (learned weights) waits for weeks of the owner's own reading data and an owner decision on replacing the weights.
- The personalization proposal of 2026-12-21 was rejected by the owner.
- The iPhone and Android apps are a separate track.
- These checks need a real device: enlarged system text on an iPhone; Android shortcuts, share, notification Save and badge; Listen controls on the lock screen.

## Wave close (2026-12-07; PRs #365–#383, #385–#389)

This addendum records what merged on `main` on 2026-12-07, up to `5bd2655c800a08a393caf7c22deae7fb2efd4d9b` (#388). It does not replace the verified 2026-11-26 snapshot above: runtime parity, production SHA and physical-device evidence stay as recorded there. Nothing here authorizes a merge, deployment, provider activation or new persistent state beyond what each PR states.

### Delivered in this wave

- **DONE Security and CI hardening:** #366 (Wave 0, closes the reader attack chain: Reader plus Caddyfile; optional `NEWSFLUX_CSP_CONNECT_SRC`; its HSTS line was later removed because the TLS edge owns HSTS and the header went out twice), #368 (pinned actions, all-required status job `ci-ok`, narrower `test:fonts`), #362 and #363 (story-ranker authentication and bounds; versioned SQLite, backups, bounded caches in the sidecars), #364 (repository hygiene), #382 (flaky mute-expiry test fixed; E2E job timeout 30 to 45 minutes).
- **DONE Robustness, offline and polish:** #365 (nav badges, Sources naming, focus rings, contrast, Home `h1`, `dvh`), #374 (lazy Arco styles, content error boundaries, throttled continuity), #369 (offline reading with saved articles, images and an action queue; default 100 articles).
- **DONE Touch and wide layouts (Duo):** #367 (row swipe with Undo, header folds on scroll, inline search), #371 (list and reader side by side on the open Duo; Sources page at every width), #376 (NF-STORY-2 E2E fix), #378 (navigation feedback tiers: Undo banner in the thumb zone, Settings in the list menu, leaner sidebar).
- **DONE Reader:** #372 (action hierarchy: compact bottom bar plus More sheet, Copy link; see [`design/READER_ACTION_HIERARCHY.md`](./design/READER_ACTION_HIERARCHY.md)), #375 (contrast and reading tokens), #379 (reading progress line and Listen), #380 (reader themes, line height and hyphenation; new persisted settings `readerTheme` and `readerLineHeight`, owner-approved), #385 (reader tools use the fetched full content; on an explicit AI tap Miniflux `update_content` is called first).
- **DONE Lists and Home:** #377 (Editorial list layout, opt-in; the default became Editorial with the 2026-12-20 owner decision; see [`design/EDITORIAL_LIST_LAYOUT.md`](./design/EDITORIAL_LIST_LAYOUT.md)), #373 (mute a word or source for a while; local storage per [`MUTES_STORAGE.md`](./MUTES_STORAGE.md)), #370 (story grouping with "+N sources", URL duplicate default, single Home score; the story-ranker `PAIR_WINDOW_HOURS` change from 168 to 24 needs a sidecar rebuild and restart), #386 (editorial efficiency items, read items allowed in Essentials, rolling "last 24 hours"), #387 (calibrated story grouping, threshold 0.40, 0.50 since the 2026-12-22 correction; "Group stories" switch disables it), #389 (each story shown once on Home, Essentials frozen per snapshot; E2E contract v46), #388 (React #185 fix: batched feed-icon writes).
- **DONE On-tap AI:** #383 ("Brief me" on Essentials and "Translate with AI" in the reader More menu; Summary API contract v4 on the existing route; Reader and `article_intel_summary` sidecar rebuild; nothing persisted).
- **DONE Web push (owner-only):** [ADR 0003](./adr/0003-web-push-priority-sources.md) was proposed in #381 and accepted on 2026-12-20; the sidecar and its deployment are #470 and #473.
- **DONE Title picker (DESIGN.md §6.2, item 3, F2.4):** a list's title opens the reader's pinned sources first, then the folders, with a search over folders and sources when there are more than 12; a source is pinned from its row there or from its menu (`pinnedSources`, on this device). Not reordered by hand yet. PR #600, which also keeps a closed Fold's layout while the Android keyboard is open.
- **DONE Source colour (DESIGN.md §2.3, item 3):** the mark in a source's own header wears the colour of its icon, with a soft halo in the Black theme; "Look" in the source's menu picks another colour or none (`sourceTints`, on this device). A story without an image glows in it too. The gradient that filled the wide header of a source or folder is gone: the source's colour never fills a bar.
- **DONE Hidden numbers (DESIGN.md §5.2, item 3, F4.2):** "Hide unread numbers" in Settings > Appearance (off by default) takes the unread and item totals out of the bars, the sidebar, the Sources page, the title picker, the folder chips and the list headers; the bottom bar and the rail keep a dot for unread stories. In the phone apps the widgets and the digest notification follow it (`hideCounts` of the native bridge); the app icon badge and Android's "Unread count" widget keep their number. Not seen on a device yet.
- **DONE Excerpt lines per source (DESIGN.md §5.1, item 3):** a story without a photo shows two lines of its text; the "Look" of a source sets none to four for its stories (`excerptLinesBySource`, on this device).
- **DONE Visual regression matrix (DESIGN.md §9, item 3, F4.4):** 16-row pairwise covering table across 3 themes (light, dark, Black), 4 accents, 2 locales and 4 priority sizes over 8 surfaces (128 shots per build), comparing the merge base with the current worktree via Playwright snapshots (`npm run test:visual`, `tests/aux/visual-matrix/`).
- **DONE Room beside a wide lead (DESIGN.md §9, F4.4):** the visual matrix showed a hole beside the first story on an open Duo and a first story without its text on an open Fold. Across the Duo the Editorial list now fills one page and then the other (`layOutFoldPages`), in the order of the list; beside the photo of a wide lead its text may take up to four lines.
- **Not done:** reader audit items for a tonal palette (new dependency), a control for letter/word spacing (the reader now brings the letter spacing each font needs, `getFontTracking`; extra word spacing looked worse in every font); self-hosted fonts are DONE (`a45702d7`, `public/styles/fonts.css`); Content Fallback as an AI source (retired 2026-11-29, see [ADR 0001](./adr/0001-content-fallback-service.md)); the PLANNED and HOLD_ARCHITECTURE items above are unchanged.

### Owner decisions pending

- **Decided on 2026-12-24:** the unread number caps at "99+" in the bottom bar, the rail and the sidebar, and at "999+" in the list of Sources, where it is exact up to 999 because that is where sources are compared (SOURCES-EXACT-COUNT-01, MOBILE-SOURCES-7). Fixed with it: in a closed category with an error and a stale source, the two warnings left the name 0 to 34 px on a phone; now they share the line of the number of sources (MOBILE-SOURCES-11). Also decided: a row swipe stays at 72 px, or 48 px with a quick flick.
- **Decided on 2026-12-24:** "Sources" / "Fontes" is the one name in the app, and "feed" is only the technical address (SOURCE-NAME-01, held by a test on both locales; the iPhone share sheet follows from app 1.5.14 on); the Home title, the split width on the open Duo and the tests on Node 22 and 24 stay as they are.
- **Decided since this list was written** (see "Owner decisions" of 2026-12-20 above): `ci-ok` stays optional; the account digest stays SHA-256; the in-house sanitizer stays; HSTS `preload` is dropped at the TLS edge, which owns HSTS; the CSP allows the app's own origin plus YouTube and Vimeo; mutes never hide Starred or History; URL duplicates are removed by default; the current setting defaults stay (editorial layout, Unread, 100 offline articles); Share and Listen stay in the reader; titles are never cut to one line; the translation language is kept; Content Fallback is retired; the briefing uses `aiSummaryLanguage`; the D1 caps stay; on-tap AI asks before it saves the full text.
- Judge at most 60 Home groups and near misses from a `scripts/story-calibration-export.sql` dump with `scripts/story-calibration-review.js`, which prints a GATE block of numbers without titles. First run by the owner on 2026-12-22: `GATE=FAIL` (14 of 44 judged groups mixed stories); the matcher is corrected before NF-0906 starts. Correction of 2026-12-22 (threshold 0.50; names weigh less than event words, years are not figures, overturning a veto is a later step): on headlines of those 44 groups the new rule joins none of the wrong pairs; it also joins fewer right ones. Second round by the owner on the same day, only entries not judged before: `GATE=FAIL` with 3 of 44 judged groups wrong (2 of 25 with three or more sources, 1 of 19 pairs), against 14 of 44 before; 7 of 15 near misses were one story (4 of 15 before). `--replay` on the first round: none of the 14 wrong groups is whole any more; of the 30 good ones, 8 are whole, 13 partly and 9 not at all. The three wrong groups had three causes, corrected next: a bill's procedural ending counted as evidence, a decision about an earlier decision, and a headline that repeats the other only after "após". The owner set the gate on 2026-12-22: of 25 groups with three or more outlets (two feeds of one site are one outlet), at most one may mix stories; pairs and near misses are counted but do not decide. The third round uses `--wide`, which asks only about those 25; run by the owner on 2026-12-22, it returned `GATE=PASS` with 1 of 25 wrong (two steps of one campaign). The review measures the local rule only, not the pairs the story ranker adds to Recent; NF-0906 must use the local groups.

---

## Approved product direction and sprint queue (2026-11-21; status reconciled 2026-11-26)

Owner endorsed the Red Team / RSS benchmark audit and requested its conversion into epics and sprints. This queue supersedes the older **recommended execution order**, not the recorded historical evidence or the standing architecture and production gates. Source reconciled at `664e404197e1eb9d9aeb52f921690a95b6559190` (post-#321). Live production SHA, flags and parity remain unverified. Planning approval is not implementation, merge, deployment, provider activation or persistent-state authorization.

**Execution plan:** [epics, dependencies, acceptance gates and baseline](../archive/tasks/plan.md). **Task register:** [sprint backlog](../tasks/todo.md). Both files are carried from PR #291 with statuses reconciled to `main`.

| Sprint        | Epic                               | Priority            | Delivery                                                                                                    | Status (2026-11-26)                                                                                                                                                                                             |
| ------------- | ---------------------------------- | ------------------- | ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0             | NF-E00 Foundation closeout         | P0                  | Close or disposition existing Summary, CI and local-consent work; release identity and focused device smoke | COMPLETED: closed with simulated smoke by owner instruction on 2026-11-26; #288 and #289 merged; #260 HOLD_ARCHITECTURE; physical-device smoke is EVIDENCE_GAP backlog (NF-0005)                                |
| 1             | NF-E01 Dedup integrity             | P0                  | Remove implicit read-state mutations; reversible duplicate presentation                                     | COMPLETED: delivered by #299 with residual validation (14 E2E scenarios, 3 store tests, `markDuplicatesAsRead` removed)                                                                                         |
| 2             | NF-E02 Smart Views MVP             | P1                  | Named reusable queries, supported filters, explicit storage decision                                        | COMPLETED: MVP delivered by #302                                                                                                                                                                                |
| 3             | NF-E02 / NF-E03 Reading continuity | P1                  | Smart View polish, Reader and list resume; account-scoped local storage gate                                | COMPLETED: Smart View polish delivered by #324; continuity delivered by #303                                                                                                                                    |
| 3 conditional | NF-E04 Interface locale            | P1 / HOLD           | pt-BR only after reconfirming the explicit English-only decision in #287                                    | COMPLETED: pt-BR interface locale and selector on main (#477); owner reopened NF-E04 on 2026-12-20                                                                                                              |
| 4             | NF-E05 Story Groups                | P1                  | Conservative Home-only related coverage; reuse Story research                                               | COMPLETED: #301, #370, #387, #392, #465, #508, #509; `GATE=PASS` on 2026-12-22                                                                                                                                  |
| 5             | NF-E05 Focus                       | P1                  | Explicit reversible preference signals and quiet-source diversity                                           | COMPLETED: source and category preferences (#301), kept on the device since 2026-12-24 (NF-0501, NF-0502); opt-in quiet-source balance (#462, `src/utils/home-source-diversity.js`)                             |
| 6             | NF-E05 Briefing                    | P1                  | Deterministic Essential of Today; optional authorized IA, never required                                    | COMPLETED: deterministic briefing sheet (#464, `src/utils/home-deterministic-briefing.js`); optional on-tap AI (#383), never required                                                                           |
| 7             | NF-E06 Feed quality                | P2                  | Provider-backed quality and health diagnostics                                                              | COMPLETED: feed health (#305), loaded-sample source review (#306), Feed Triage (#456) and the relevance review (NF-0702, 2026-12-24)                                                                            |
| 9             | NF-E08 Learned source affinity     | P2                  | Opt-in exposure/open/read-depth signals, per-source affinity on Home only, panorama band, suggestions       | IN_PROGRESS: NF-0901 to NF-0904, NF-0906 and NF-0907 COMPLETED; NF-0905 partial (`learned` weight wired in #370 when learning is on; Home tools switch and card reasons built, 14-day owner validation pending) |
| 8+            | NF-E07 Advanced workflows          | P2/P3 / conditional | Offline, rules, integrations, newsletters, annotations and TTS after evidence and architecture decisions    | Reading offline (#369) and Listen (#379) DONE; the other items HOLD_ARCHITECTURE                                                                                                                                |

**Next:** the open items and their gates are in [tasks/todo.md](../tasks/todo.md). No merge, production promotion or new implementation is implied by this roadmap. Physical-device smoke remains an EVIDENCE_GAP.

**Invariants:** Miniflux authority; chronological All/Unread; no implicit read mutations; explicit, explainable Home personalization; reuse-first; scoped PRs; independent upstream, design and function lanes; no new persistent state without architecture approval; WallHop A/B independent HOLD and protected NPM111/PR188. Suggested one-week relative timeboxes, with no calendar commitment. Advance on material criteria, avoiding non-blocking review loops.

**Locale reconciliation:** #287 records the owner English-only policy, reconfirmed on 2026-11-26. The owner reopened NF-E04 on 2026-12-20: the interface has English and pt-BR, with a language selector (#477). Summary-language choice is independent of interface locale.

**Status update 2026-12-20 (the table above is the 2026-11-26 snapshot):** Sprint 3: NF-0301 Smart View polish delivered via #324. NF-E04 interface locale REOPENED by owner decision; pt-BR delivered via #477. NF-E08: production wiring (#328) merged and sidecar deployed 2026-11-28/29 (OPERATOR_REPORTED); NF-0904 transparency page merged (#330); NF-0905 partial (weight wired in #370 when learning is on; Home tools switch and card reasons built, 14-day owner validation still open).

### Sprint exit gates and dependencies

| Sprint                            | Outcome                                       | Material exit gate                                                                                                                                                                                                             | Dependency                                              |
| --------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------- |
| 0 Foundation                      | Existing release fit for use                  | #288 consent/cost/automatic behavior independently reviewed; #289 preserves useful QA; #260 separately dispositioned; exact candidate SHA and release smoke plan; current state reconciled; real-device checks when authorized | Existing PRs; owner GO for any merge or deploy          |
| 1 Dedup                           | No implicit Mark Read from display filtering  | Zero unauthorized read/star changes across list reload, page append, filters, duplicate and starred cases; visible reversible groups; counts correct; chronology remains                                                       | 0 scoped baseline                                       |
| 2 Smart Views MVP                 | Open a named reusable query                   | Search semantics unchanged; account/storage decision approved; CRUD and clear empty/error states; no canonical mutations                                                                                                       | 1; storage gate                                         |
| 3 Continuity / Smart Views polish | Reopen view or article without losing context | Restore list anchor and article position safely; session/account isolation; keyboard/touch navigation; locale separately gated                                                                                                 | 2; storage decision                                     |
| 4 Story Groups                    | Group related Home coverage                   | Deterministic, expand every source, false-positive/false-negative fixture checks, no implicit read mutation                                                                                                                    | 1; existing research evaluation                         |
| 5 Focus                           | Explicit preference controls                  | Explainable and reversible; quiet-source diversity; comparison against V1; no All/Unread ranking                                                                                                                               | 4; preference storage decision                          |
| 6 Briefing                        | Essential-of-today view                       | Deterministic and useful without IA; optional authorized summary only; bounded source/time scope; no background inference                                                                                                      | 4–5                                                     |
| 7 Feed quality                    | Actionable health review                      | Provider-backed facts with unavailable data labeled; no silent unsubscribe; no intrusive tracking                                                                                                                              | 6; analytics gate if frequency or usage state is needed |
| 8+ Advanced                       | Evidence-driven expansion                     | Individual product/architecture decision and independent gates for each feature                                                                                                                                                | 7; not automatically scheduled                          |

### Sprint 0 live reconciliation

At `664e404`: #286 (model selector), #287 (English-only interface), #288 (Summary automatic-behavior and evidence-renewal changes) and #289 (retired phase workflows) are merged in local history. #260 local-only consent has no merge record and its disposition is EVIDENCE_GAP. #288 automatic summaries and the modified evidence freshness need the separate consent and cost verification from the Sprint 0 gate; this is not a design rejection or provider approval. #289 keeps archived local gates reproducible; any future WallHop activation requires requalification. Release history (#270–#285) is not evidence that the latest `main` is deployed. #190 merged as an offline evaluation, not a V2 launch. Closed PRs are not reactivated by this roadmap.

### Open decisions

- NF-E02/E03/E05: closed on 2026-12-24. Local storage per account: [Smart Views](./SMART_VIEWS_STORAGE.md), [reading continuity](./READING_CONTINUITY_STORAGE.md), [Home preferences](./HOME_PREFERENCES_STORAGE.md). Opt-in cross-device sync shipped 2027-01-01 (#651/#652, [CHOICES_SYNC.md](./CHOICES_SYNC.md)); reading continuity and offline copies stay on the device.
- NF-E04: closed; the owner reopened pt-BR on 2026-12-20 and #477 delivered it. UI locale is independent of summary language.
- NF-E05: evaluate existing V1 and Story code before adopting experimental functionality; reject silent ranking and auto-read.
- NF-E07: demand and architecture proof before offline cache, persistent notes or automatic mutations.
- NF-E08: [ADR 0002](./adr/0002-reading-signals-service.md) accepted on 2026-11-27 (server-side per-source daily aggregates, opt-in, off by default). The 2026-11-27 measurement showed Miniflux read timestamps alone cannot measure preference; see [NF-E08](./NF-E08_LEARNED_SOURCE_AFFINITY.md).
- WallHop HOLD remains intact; provider/source policy and real-device gate are independent from Summary priority.

### Next candidates from the 2026-11-26 review

Source: [2026-11-26 Quality & Product Design Review](./reviews/2026-11-26-quality-product-review.md). All items are PLANNED unless marked otherwise.

- Physical-device smoke on iPhone Duo and Galaxy Z Fold 8 (EVIDENCE_GAP). The viewports were measured on 2026-12-23: Duo 466×678 closed and 951×669 open, Fold 475×751 closed and 933×704 open (density 420, not 480).
- Verify the two WebKit hypotheses in real iOS Safari with Web Inspector: the intermittent access-control page error, and compact bottom-navigation blur (see the S0 record).
- **DONE (2026-12-23):** list age filter as a Smart View predicate. The date filter offers Today and the last 3, 7 or 30 days, says in the list that it is in force, and a view can be saved from a period alone. No new persistent state. The day filter also lost stories published at exactly midnight, because Miniflux leaves the limit itself out; it no longer does.
- **NOT BUILT (2026-12-23):** content-language filter. Miniflux neither stores the language of an entry nor filters by it, so the app would have to guess it and hide stories after the server had already counted and paged them: the totals would be wrong, and "Mark all as read" would write to stories the reader cannot see. Folders separate languages today. Look again if Miniflux learns the language of a feed.
- Documented keyboard-shortcut help. Waits: the owner asked for no work on keyboard paths for now.
- **DONE (2026-12-23):** the duplicate-grouping rule and how to turn it off are in the setting's own text, and its options say what they compare (Same link, Same title, Same ID, Off).
- **DONE (web, #369):** offline reading with full text and offline search (`src/utils/offline/entry-query.js`; full text kept up to 1 MiB per entry in `src/utils/offline/runtime.js`). The native apps keep full texts too (#517, #518). The default stays at 100 articles (owner, 2026-12-20). Storage design: [`OFFLINE_STORAGE.md`](./OFFLINE_STORAGE.md).
- Tags, highlights and notes (HOLD_ARCHITECTURE).
- **CLOSED (2026-12-24):** the editorial briefing no longer hides in the Home tools panel. "View briefing" is a button in the Essentials header (`src/components/Home/HomeEssentials.jsx`).
- Competitor claims from the review remain UNVERIFIED (external sources were unreachable). OPML import/export, mark-read-on-scroll, age-based mark-as-read and save-to-integration already exist in NewsFlux and are not gaps.

---

## Historical operational report (2026-11-21, post-#285; reconciled from #290)

- Source evidence: PR #290 (operational snapshot), reported production SHA `08929008e726273695e9e002df6cae41c3f4cda8`, release PREPARE/PREFLIGHT/BUILD/PROMOTE/SMOKE reported PASS. This is owner-reported evidence, not a current direct runtime verification. Main subsequently advanced through #286 to #321; parity is unverified.
- D1 enabled and 16-model catalog, real Reader Summary in Safari, WallHop path A explicit external link reported verified by owner. Preserve existing path A behavior; no new activation is authorized. Path B remains OFF by design; provider policy unresolved. PWA-03A2C remains NOT_VERIFIED.
- The 2026-11-21 owner-approved S0–S8+ queue above is the current planning order. #260 local-only consent remains a separately gated candidate; Mac mini model integration is not implicitly authorized by this roadmap.

---

## Historical canonical state (verified 2026-11-08; post-PR #193)

This snapshot was the live canonical state until the 2026-11-26 reconciliation above. It is now superseded for current-state questions. Section 24 remains intact as the 2026-11-06 historical record.

| Field                      | Verified state                                                                                                                     |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `CURRENT_MAIN_SHA`         | `e949fdd5fd1975cd3437d3981232b0dbe18a74e5`                                                                                         |
| `LAST_MERGED_PR`           | #193, squash merge `e949fdd5fd1975cd3437d3981232b0dbe18a74e5`                                                                      |
| `OPEN_DRAFT_PRS`           | #188, #190, and Story research #134–#140                                                                                           |
| `CURRENT_PRODUCT_BASELINE` | GitHub source baseline `e949fdd5fd1975cd3437d3981232b0dbe18a74e5`; production runtime not verified                                 |
| `CURRENT_QA_BASELINE`      | E2E contract v6, 46 frozen scenario identities; PR #193 exact-head Quality and E2E checks passed, with 46/46 scenarios passing     |
| `PRODUCTION_SHA_VERIFIED`  | `UNKNOWN_IN_THIS_AUDIT`                                                                                                            |
| `MAIN_PRODUCTION_PARITY`   | `NOT_VERIFIED`                                                                                                                     |
| `NEXT_RECOMMENDED_TRACK`   | `PERSONALIZATION_V2_EVAL_01_RECONCILIATION` — reconcile open PR #190 against post-PR #191 main; Personalization V2 remains on HOLD |
| `NEXT_AUTHORIZED_ACTION`   | PM review of this docs-only reconciliation; no follow-on implementation, merge, or deploy is authorized here                       |

### PRs #184–#193

PRs #184, #185, #186, #187, #189, #191, #192, and #193 are merged. PR #188 (read-only content fallback) and PR #190 (offline Personalization V2 evaluation) remain open Drafts. PRs #134–#140 remain Story research Drafts. PR #190 is not a V2 implementation and does not authorize ranking changes.

PR #191 corrected the false-positive disclosure case reported by PR #190: current code compares the baseline Home projection with the final composed projection and only exposes disclosure when a committed personalization projection changes the visible composition. The separate synthetic direct-star result in PR #190 (secondary-highlight change, unchanged diversity, adjacent same-source pairs 0→1) was not re-evaluated on post-#191 main in this audit. Keep it as an open evaluation question; do not treat it as a confirmed general defect or as grounds to adopt V2. The next candidate is an offline reconciliation of PR #190 against current main.

PR #193 changed the test harness only. Its exact-head automated checks passed; the owner reported PASS for the harness in all four physical conditions: Duo closed/Light, closed/Dark-OLED, open/Light, and open/Dark-OLED. That result is scoped to the harness and is not proof of general Safari, installed-PWA, Service Worker, or production-component behavior.

PR #192's source/build provenance and safe-output contract is documented in [`docs/qa/E2E.md`](./qa/E2E.md). Production was not inspected live for this reconciliation. Do not infer deployment of PRs #191–#193. The PWA architecture snapshot may remain historical, and the README needs no change for this state-only update.

---

## 1. Product north star

NewsFlux is a consciously maintained ReactFlux fork for Miniflux. The product direction is:

- editorial rather than dashboard-like;
- OLED-aware, with restrained near-black surfaces;
- predictable for RSS workflows, especially All/Unread/feed/category scopes;
- single-pane-first on phone, tablet and foldable layouts;
- focused in the reader, with content opaque and glass restricted to chrome;
- selectively synchronized with ReactFlux upstream;
- deterministic before intelligent, especially for personalization and ranking;
- provider-aware, preferring Miniflux-backed capabilities over NewsFlux-owned persistence where coherent;
- cohesive before decorative.

### Non-negotiable behavior boundaries

- Do not introduce silent ranking into **All** or **Unread**.
- Do not make a permanent three-pane layout the default architecture.
- Do not use translucent/glass content cards or reader surfaces.
- Do not create a NewsFlux-owned `Later`, `Bookmarks`, `Boards`, Tags, Smart folders or other persistent saved state until storage/sync/privacy are explicitly decided.
- Do not conflate Miniflux `starred` with a new persistent state.
- Provider-backed features may advance without new NewsFlux storage only when ownership, limitations and failure semantics are explicit.
- Do not broaden a PR because an adjacent file is already open.

### Reference-product interpretation

Reference products are inputs, not a checklist.

| Reference        | Learn from                                                                                            | Do not copy blindly                                                         |
| ---------------- | ----------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Apple News       | Editorial rhythm, edition header, focused reading, clear end states, touch-first chrome               | Oversized promotional imagery, ad-like blocks, opaque ranking               |
| NetNewsWire      | RSS clarity, source organization, redundant read-state cues, next-unread flow, keyboard-driven triage | Permanent three-pane architecture                                           |
| Fusion           | Predictable navigation state, URL-backed reader state                                                 | Provider/state semantics that conflict with Miniflux                        |
| Feedly           | Scoped mark-as-read undo, multi-select/range triage, compact action feedback                          | Toolbar proliferation, paid/AI assumptions, premature Boards                |
| Inoreader        | Explicit search/filter state, rules, tags/library concepts                                            | Dashboard-heavy IA and too many simultaneous controls                       |
| NewsBlur         | Per-feed preferences, explicit user rules/relevance controls                                          | Learned relevance in All/Unread and excessive visual density                |
| ReadKit / Reeder | External read-later handoff, list/reader continuity, progress, typography, saved-state taxonomy       | New internal state without a defined source of truth                        |
| Material 3       | Adaptive navigation patterns, verb-first confirmations, snackbar behavior, container transitions      | Adaptive navigation without a Fold/device decision and real-device evidence |

Current reference decisions:

- **ADOPT:** multi-select; mark-selected-as-read; keyboard navigation expansion; provider-backed range mark-as-read; visible feed-health signaling; stronger list/read-state redundancy; editorial typography/details that do not alter behavior.
- **ADAPT:** Favorites as Miniflux `starred`; density control using existing local settings; Miniflux block/keep rules; external-save/read-later handoff through Miniflux integrations; category rhythm on Home; Material-style confirmations/snackbars only where they preserve NewsFlux scope semantics.
- **PARTIAL / PLANNED:** HOME-VISUAL-02 is complete (category sections #186, Home composition #394, deterministic briefing #464, Latest prominence #484 and Panorama #511/#519 are merged; refresh recency and refresh button in Home's header are HOME-REFRESH-01); structural contextual-chrome consolidation remains gated on product decisions. NAV-VISUAL-01 PR0, PR1, PR4 and scoped PR5 work are complete; PR6 is an evidence gap and PR7 is product-held. The implementation inventory in Section 24 is a historical 2026-11-06 snapshot; the live operational state is recorded at the top of this roadmap.
- **HOLD:** NewsFlux-owned Saved umbrella, internal Read Later queue, internal Bookmarks, Boards, Tags, per-feed layout sync, ML. (Smart folders shipped as Smart Views #302/#324; story grouping shipped as the conservative Home grouping #370/#465/#508; row swipe shipped #367 on 2026-12-24.)
- **DO NOT COPY:** Apple News ad-like blocks/oversized imagery; Feedly/Inoreader toolbar density; NewsBlur visual density; glass over content; permanent three-pane UI; algorithmic For You outside Home.
- **NetNewsWire UX research track — ACCEPTED AS DESIGN INPUT** (`NETNEWSWIRE_UX_REFERENCE`): source identity, navigation density, contextual toolbar, reader source header and a research-only multi-pane study, each separating `REFERENCE_PATTERN` from `NEWSFLUX_PRODUCT_DECISION`. See `DESIGN_REFERENCES.md`. This is not a visual-clone request and does not reopen the single-pane, opaque-content, glass-as-chrome or `884×1104` decisions.

---

## 2. Status vocabulary

Current roadmap states use only:

- COMPLETED
- IN_PROGRESS
- NEXT
- PLANNED
- HOLD_PRODUCT
- HOLD_ARCHITECTURE
- BACKLOG
- EVIDENCE_GAP
- SUPERSEDED

Conditions such as BASELINE_AUDIT_REQUIRED, AFTER_DESIGN_00, DEVICE_REQUIRED and PHYSICAL_DEVICE_REQUIRED belong in gate or dependency fields, not in the primary status. Earlier dated snapshots may preserve their original labels as historical evidence.

---

## 3. Current product state

### 3.1 Completed design and product phases

| Item                   | Status        | Notes                                                 |
| ---------------------- | ------------- | ----------------------------------------------------- |
| Phase 1                | **COMPLETED** | Single-pane foundation                                |
| Phase 2A               | **COMPLETED** | Full-width browsing                                   |
| Phase 2B / 2B.1        | **COMPLETED** | Editorial cards + content intelligence                |
| Phase 2B.2A            | **COMPLETED** | OLED visual foundation                                |
| Phase 2B.2B            | **COMPLETED** | Liquid Glass chrome + article scroll underlay         |
| Phase 2B.2C            | **COMPLETED** | Rounded cards, text-only treatment, read-state polish |
| Phase 2C               | **COMPLETED** | Editorial Home                                        |
| Phase 2D V1            | **COMPLETED** | Deterministic Home personalization                    |
| NAV-02                 | **COMPLETED** | Unread-first source navigation                        |
| HOME-VISUAL-01         | **COMPLETED** | Primary hierarchy refinement                          |
| READER-VISUAL-01       | **COMPLETED** | Reading ergonomics refinement                         |
| UX/UI red-team round 2 | **COMPLETED** | `GOOD_WITH_DEBT`: 0 P0, 3 P1, 13 P2, 8 P3             |

### 3.2 Historical PR history snapshot (completed through PR #91 before later PWA work)

| PR   | Track                                      | Status                             | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ---- | ------------------------------------------ | ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #20  | BULK-01                                    | **COMPLETED**                      | Footer Mark All Read Undo; generation-scoped notification IDs; acknowledged-ID undo                                                                                                                                                                                                                                                                                                                                                    |
| #21  | ID-01R                                     | **COMPLETED**                      | Repository/document provenance and translated README reconciliation                                                                                                                                                                                                                                                                                                                                                                    |
| #22  | Documentation                              | **COMPLETED**                      | Canonical roadmap red-team R2 reconciliation                                                                                                                                                                                                                                                                                                                                                                                           |
| #23  | A11Y-RT-01                                 | **COMPLETED**                      | Reduced-transparency dark/OLED specificity fix                                                                                                                                                                                                                                                                                                                                                                                         |
| #24  | LIST-VISUAL-01 / monogram subset           | **COMPLETED**                      | Deterministic favicon monogram fallback                                                                                                                                                                                                                                                                                                                                                                                                |
| #25  | CHROME-01A / DatePicker subset             | **COMPLETED**                      | NewsFlux token styling for DatePicker                                                                                                                                                                                                                                                                                                                                                                                                  |
| #26  | Upstream sync                              | **COMPLETED**                      | Adapted upstream article code-block experience through `3045a5f8...`                                                                                                                                                                                                                                                                                                                                                                   |
| #27  | BULK-01F                                   | **COMPLETED**                      | Footer Mark All Read focus restoration                                                                                                                                                                                                                                                                                                                                                                                                 |
| #28  | LIST-VISUAL-01A                            | **COMPLETED**                      | Read-state + metadata/source hierarchy cohesion across Column/Card/List                                                                                                                                                                                                                                                                                                                                                                |
| #29  | Documentation                              | **COMPLETED**                      | Roadmap/project-state reconciliation after PR #28 production promotion                                                                                                                                                                                                                                                                                                                                                                 |
| #30  | BULK-01B                                   | **COMPLETED**                      | Sidebar Feed/Category Mark All confirmation + safe shared Undo; race hardening; exact merge-SHA deployed                                                                                                                                                                                                                                                                                                                               |
| #32  | ID-RUNTIME-01                              | **COMPLETED**                      | Approved head `1237f77ff2566015ef50939e268c4ec19f66fe88`; merged/deployed as `099bdcb0483ef516f6c325e67eefb41b618a4713`; post-merge browser smoke passed                                                                                                                                                                                                                                                                               |
| #34  | A11Y-01                                    | **COMPLETED**                      | Approved head `c62ce9160c928eedcdb09d25a1271253c8baf91c`; merged/deployed as `7b0a7e04d1e1052c33ccb23559467f1ed2dc9ac0`; tree parity, exact-SHA promotion and authenticated post-merge smoke passed                                                                                                                                                                                                                                    |
| #36  | HARNESS-UNDO-ID-01                         | **COMPLETED**                      | Feature head `ef90eb733dbc6a26c0b85bcf33a9a866569a92b7`; merge `b65f6f88b0c27f049723714a5338527ffc92fa1a`; repaired all nine stale fixed-notice-ID assertions (29/29)                                                                                                                                                                                                                                                                  |
| #38  | RUNTIME-BASE-01                            | **COMPLETED**                      | Feature head `07237ba7e8c773e9de88e9c533296b9700dde287`; merge `1af58a53c6fd85bcca95ec44a56e23c7c02b6145`; pins Node 24.22.0 Alpine 3.24 and Caddy 2.11.7 by digest                                                                                                                                                                                                                                                                    |
| #39  | FILTER-01B                                 | **COMPLETED**                      | Date/status filter transition behavior; merged as `cfef27e50fae9a153151cfc91bd0bf92c1270a37`                                                                                                                                                                                                                                                                                                                                           |
| #40  | FEED-HEALTH-01A                            | **COMPLETED**                      | Miniflux-reported feed update error indicator; merged as `2947169a68e5193f4cd9273d0bb7ed0faef00623`                                                                                                                                                                                                                                                                                                                                    |
| #41  | READER-VISUAL-02A1                         | **COMPLETED**                      | Editorial typography foundation; merged as `3f72d554177c10c9eee16649ea7297495b4f6977`                                                                                                                                                                                                                                                                                                                                                  |
| #42  | NAV-02 harness maintenance                 | **COMPLETED**                      | Mark-All expectation aligned with current batching; merged as `a21726365ce80b3f7883907228e27d9c5f693a87`                                                                                                                                                                                                                                                                                                                               |
| #43  | BULK-03A                                   | **COMPLETED**                      | Mark articles above/below as read; merged as `978d7b009755ae6750ce84b1e172792703e98e4f`                                                                                                                                                                                                                                                                                                                                                |
| #44  | READER-MEASURE-01                          | **COMPLETED**                      | Bounded responsive prose measure; merge and production promotion at `118ecb2c63f7df3583d0f2524b5cc8c62bd518c1`                                                                                                                                                                                                                                                                                                                         |
| #45  | Documentation                              | **COMPLETED**                      | Prior post-Reader Measure reconciliation, merge `c062a4ee9f7967ef254fde2cb2ed1ca2207735e9`; superseded by this post-BULK-03B reconciliation                                                                                                                                                                                                                                                                                            |
| #46  | READER-KEY-01                              | **COMPLETED**                      | Feature head `bbcbc3f51e66793e617d7286d4785a5eb5611091`; merge `3e21cbb197efbca0b577e06c705a1ef9997cb597`; layered Escape complete                                                                                                                                                                                                                                                                                                     |
| #47  | STATE-ERR-01                               | **COMPLETED**                      | Feature head `379fa241d8fa1a4d6d9e216c374b6409322a573d`; merge `e59295501cc51a6df2b64a435c0c32eb5431aed5`; unavailable-entry 404 behavior complete                                                                                                                                                                                                                                                                                     |
| #48  | CONTENT-01                                 | **COMPLETED**                      | Feature head `1032b5409298629382685a85935b85fdc2292f85`; merge `9f521edfd5f031e8e833a4854d896acc42a22fae`; deterministic untitled fallback complete                                                                                                                                                                                                                                                                                    |
| #49  | READER-VISUAL-02A2                         | **COMPLETED**                      | Feature head `cafe47e1ae19b6a203e8aef35339931015614c7c`; merge `e4752d290bdfb4961d379dd05548ef3da5da42ba`; quiet header aligned to prose column                                                                                                                                                                                                                                                                                        |
| #50  | BULK-03B                                   | **COMPLETED**                      | Feature head `dd9e68650f3f40080199b90107c2b35722166697`; merge `a8dbe15497f7d526298f223188955b82589a84a4`; 1/7/30-day age presets, strict cutoff, full discovery, scoped writes, acknowledged-only Undo                                                                                                                                                                                                                                |
| #51  | Documentation                              | **COMPLETED**                      | Project-state and roadmap reconciliation after BULK-03B; merge `0d3b1e9648d59018cdd1f9f17948c7d34b19924b`                                                                                                                                                                                                                                                                                                                              |
| #52  | FEED-HEALTH-01B                            | **COMPLETED**                      | Feature head `1b03865311993f7e72df0632ea662bbe94e926e9`; merge `051e461d1d1eb4408e15a0ebcd4e1331b546de7a`; provider-backed details/Retry and one final metadata reconciliation after bulk refresh                                                                                                                                                                                                                                      |
| #53  | Selective upstream maintenance             | **COMPLETED**                      | Feature head `f4db01106ca28fca3b7340be45cb87fa4059845d`; merge `046cd647c65583cdfdc7ab282701be79d4b34294`; pnpm hardening integrated, setup-node pin adapted                                                                                                                                                                                                                                                                           |
| #55  | FILTER-RULES-01                            | **COMPLETED**                      | Feature head `5b6abe28ae5e6b52f02461c4e3601165056900b1`; merge `1021cd5746eba2b3b90b1a863bada9043f126be1`; provider-backed per-feed raw Miniflux block/keep rules, no NewsFlux rule persistence                                                                                                                                                                                                                                        |
| #57  | BULK-02                                    | **COMPLETED**                      | Session multi-select; merge `85b9590bbc9f4d3488fd30694b0b45553fefda5b`                                                                                                                                                                                                                                                                                                                                                                 |
| #58  | MARK-ALL-REFRESH-01                        | **COMPLETED**                      | Suppresses transient empty state during the next-unread jump; merge `df4bea4dde5cca86a4b822d2e82f01156bb96f1a`; Undo-after-jump concern later investigated with no current defect reproduced                                                                                                                                                                                                                                           |
| #59  | HOME-01                                    | **COMPLETED**                      | Refresh, focus, reconnect and editorial-session continuity; merge `114eed13c5f66cd57a4448ece935de6cb5f4a11e`                                                                                                                                                                                                                                                                                                                           |
| #60  | NAV01                                      | **COMPLETED**                      | Canonical reader previous/next and next-unread continuity; merge `31c95ff835da3e716acfd6eb115db5c3b68dd71c`                                                                                                                                                                                                                                                                                                                            |
| #61  | INPUT-01a                                  | **COMPLETED**                      | Shared reader-command ownership; head `e2cbab710f00eb84c77b3df4ddc9701839a677d9`, merge `194a1db007902411abe91459b45a19b10c76e701`                                                                                                                                                                                                                                                                                                     |
| #62  | Documentation                              | **COMPLETED**                      | Post-PR65 reconciliation; merged as `389ed58731c38ffff8ceda0d0347222336960f3a`                                                                                                                                                                                                                                                                                                                                                         |
| #63  | ABOUT-RUNTIME-REVISION-01                  | **COMPLETED**                      | Feature head `9a64e9b45c6c76e6765fdaf82ee02c30f3bc57c8`; merge `723bdbb96e4445d267b443422a0be7a83e5b4f8a`; exact build identity, live About validation and production promotion passed                                                                                                                                                                                                                                                 |
| #64  | INPUT-PARITY-ESCAPE-FOCUS                  | **COMPLETED**                      | Feature head `ee412912ad43d4902459b12151bad81c570d58cf`; merge `23474d3f83c01c4355c892f46c77d2f66b046af0`; FooterPanel Escape/focus live canary passed at 390×844, 884×1104 and 1280×800                                                                                                                                                                                                                                               |
| #65  | ABOUT-ACCESSIBLE-BRAND-01                  | **COMPLETED**                      | Feature head `8a4d1cf358d39524e95027b13e10c0205b9aea27`; merge `405e9d7b1a3097dacef50c7908abf83d480d64dd`; six-locale accessible NewsFlux GitHub label correction; exact merge-SHA promotion passed                                                                                                                                                                                                                                    |
| #66  | Mark All cold-loaded All                   | **COMPLETED**                      | Feature head `1b6449597179ab3c832d0c658048d46f8bddda93`; merge `0553119de95ab5b9c2e131bbb4b2ef1d0ef58456`; current-list identity and filtered unread total reconciliation                                                                                                                                                                                                                                                              |
| #67  | INPUT-PARITY-TOUCH-TARGET-01               | **COMPLETED**                      | Feature head `ec15233215043d6a054cb6fb5eb43eebe8b1442e`; merge `7b6e474fcd50bb891e429a632849da371e126590`; interaction targets corrected with inert gaps preserved                                                                                                                                                                                                                                                                     |
| #68  | Harness maintenance                        | **COMPLETED**                      | Feature head `104671b51f99d0ad7c33d3514f8d4b2ad3558aee`; merge `b6b814c77160c2e61dedc7c10958f0712f59d728`; stale provider/button assumptions corrected                                                                                                                                                                                                                                                                                 |
| #69  | NAV-VISUAL PR0                             | **COMPLETED**                      | Feature head `b550634066ed129e4bb0e9b3ca18842469cb493e`; merge `cf37807a4d3b9da39d3c438861fac358d936fdaa`; window-class foundation                                                                                                                                                                                                                                                                                                     |
| #70  | READER-MEDIA-01A                           | **COMPLETED**                      | Merged as `2a858ede20e02c2c6532fa32bae4468cb64c30ea`; deferred media/player initialization completed                                                                                                                                                                                                                                                                                                                                   |
| #71  | NAV-VISUAL PR1                             | **COMPLETED**                      | Feature head `4712b3e49c94f560c0e83ce7c8519eb6bda9cba0`; merge and product/production promotion `d01e34fc2eb76da39467d1de9799b12194faec9c`; compact navigation and Reader/Drawer focus/resize hardening                                                                                                                                                                                                                                |
| #72  | Documentation                              | **COMPLETED**                      | Post-PR71 state reconciliation; docs-only merge `32244fa07b57c8bb3f5682f27b4d94917384ce63`; no deployment required                                                                                                                                                                                                                                                                                                                     |
| #74  | NAV-PR1-ROUTE-FOCUS-01 fix                 | **COMPLETED**                      | Merge `b6b7246642aa5ff15f3f8e7015d2efbd83a47be5` (head `0ee182ae4435a3928ffe9d3b1d06b8cb476fcbcb`); restores meaningful focus after drawer navigation. Recorded as completed historical NAV route-focus work (PM review of PR #86); absent from earlier snapshots                                                                                                                                                                      |
| #75  | DOCS-LINT-01                               | **COMPLETED**                      | Formatting-only reconciliation of three existing superpowers docs; merge `8807469296db5815b9fc6e961d4f12275234574b`                                                                                                                                                                                                                                                                                                                    |
| #76  | TABLET-HEADER-WIDTH-01 fix                 | **COMPLETED**                      | Merge `831ff514c3a572a41cd857dd51ffd4f5c87663c1` (head `cf09491e4875cdcc94bf8235db752499ddba5003`); expands the tablet list header to content width (`Content.jsx`). **Closes `TABLET-HEADER-WIDTH-01`** (PM review of PR #86); in current production ancestry (`PM_REPORTED`); absent from earlier snapshots                                                                                                                          |
| #77  | HOME id-only initial entries               | **COMPLETED**                      | Merge `e1c1285e717e626fc759b0bb52431cd9321df334` (head `82062eee246cf58def1ea5681dd90cbd530f2dde`); deduplicates initial Home entries by id. **Closes the initial canonical Home duplicate-ID root cause** (`HOME_DUP_ROOT_CAUSE_01` insofar as it referred to that case); does **not** close unrelated pagination/cursor findings (`HOME_PAGINATION_CURSOR_STALL_01` remains BACKLOG); in current production ancestry (`PM_REPORTED`) |
| #79  | Research archive                           | **COMPLETED**                      | Durable research archive and post-PR81 reconciliation; docs-only merge `313991e80c2b54a99819c2e267ef90a35a959752`                                                                                                                                                                                                                                                                                                                      |
| #80  | Discovery Benchmark V1                     | **CLOSED, NO MERGE**               | Research-only harness; no product authority. G1 remained a limited research signal, G2 had no useful signal; broad discovery remains HOLD.                                                                                                                                                                                                                                                                                             |
| #81  | ADD-FEED-DISCOVER-01                       | **COMPLETED**                      | Merged, deployed and validated as `dc72a6ed0069b539877f5b2b1f1327d66ad7d0a8`; website discovery requires explicit confirmation/selection before subscription.                                                                                                                                                                                                                                                                          |
| #82  | Documentation                              | **COMPLETED**                      | Project-state/roadmap reconciliation after PR #81; docs-only merge `68c1ef3c5d86bb1495c98da19f036215ac0c722d` (head `db272f58d4bb72749d1bf1a0ea1eaedbf6e84d8a`); no deployment required                                                                                                                                                                                                                                                |
| #83  | ADD-FEED-DISCOVERY-UX-01                   | **COMPLETED**                      | Merge `16311d0d6c3e2611fa09380ded33e63795ba0270` (head `935b1100ddb7f51358b41c7f575f0fe04a4fe25d`); duplicate-URL presentation polish resolved; included in production SHA `d7c0fc8e…` (`PM_REPORTED`)                                                                                                                                                                                                                                 |
| #84  | MINIFLUX-DELETE-CONTRACT-01                | **COMPLETED**                      | Merge `9b6f98cee745c2fed8dbe73cee2b1f2e4ad29ac7` (head `7f695d453e414057be6b6ed7e934e50f676ff0d6`); feed-deletion contract hardening (`src/apis/feeds.js`); historical 404 causation remains high-confidence but unproven                                                                                                                                                                                                              |
| #85  | Upstream sync (ADAPT `3b2b08fb`)           | **COMPLETED**                      | Merge `d7c0fc8e4ab7b5f0d959bea96cc04b086deb36fc` (head `7db4bcd8bc86b4f361890f13570003a4435547de`); empty `figcaption` elements render without children; merged, deployed and runtime-accepted (`PM_REPORTED`); upstream cycle closed                                                                                                                                                                                                  |
| #86  | PWA Foundation / NetNewsWire planning      | **COMPLETED**                      | Documentation-only merge `326f9be1dbc1c41d75cc3f76e149cc6bfa7db6c1`; PWA-00 and design research recorded, no implementation authority                                                                                                                                                                                                                                                                                                  |
| #87  | HOME_CURSOR_TIE_DRAIN_V1                   | **COMPLETED**                      | Home-only timestamp-boundary recovery; merge `68b39798fa6d823b2e5b1286aa42d4309c21c2ca`                                                                                                                                                                                                                                                                                                                                                |
| #88  | PWA-00 runtime baseline                    | **COMPLETED**                      | Evidence/documentation-only merge `3a1b2db07d9df08b8dde9f3148a02e6eb703ec7c`                                                                                                                                                                                                                                                                                                                                                           |
| #89  | ARTICLE_LIST_TEMPORAL_TIE_DRAIN_V1         | **COMPLETED**                      | Non-Home `published_at`/`changed_at` tie recovery; merge `7da97c04d296ef2cdff225ec37833df362ca1139`                                                                                                                                                                                                                                                                                                                                    |
| #90  | PWA-03A1 update activation safety          | **COMPLETED**                      | User-controlled service-worker update prompt; merge `5ea21363676dd93dde97fd5ff8548e89864495ec`; included in current production rollback baseline                                                                                                                                                                                                                                                                                       |
| #91  | PWA-03A2A runtime asset cache integrity    | **MERGED; PRODUCTION ROLLED BACK** | Code merge `de8b4645df1b8ce17b4b02c2d54adb694af25109`; implementation remains valid, but rollout is blocked pending PWA-03A2C chunk recovery and a successful transition canary                                                                                                                                                                                                                                                        |
| #92  | Documentation                              | **COMPLETED**                      | Post-PR91 state reconciliation; merge `f630fe8843a16a9ff810662632a7b6f253285151`                                                                                                                                                                                                                                                                                                                                                       |
| #93  | PWA-03A2C chunk recovery                   | **COMPLETED**                      | Runtime asset cache chunk recovery; merge `950ae61b71433a6fd9c11fed9ed266a17fee3185`                                                                                                                                                                                                                                                                                                                                                   |
| #94  | PWA-03A2C1 chunk guard                     | **COMPLETED**                      | Chunk recovery error guard; merge `6a8068e9809cafdecce0c695c78dcb151d95d4a4`                                                                                                                                                                                                                                                                                                                                                           |
| #95  | PWA-03A2B canary                           | **COMPLETED**                      | Update activation canary; merge `96bd1fe563571bfa322b2fd79f6fc12f49107a76`                                                                                                                                                                                                                                                                                                                                                             |
| #96  | API-NONIDEMPOTENT-RETRY-01                 | **COMPLETED**                      | Non-idempotent retry safety; safe GET retries preserved; merge `fa27a4cec1cae1e887041ee3999622c5b8f76681`                                                                                                                                                                                                                                                                                                                              |
| #97  | Documentation                              | **COMPLETED**                      | Post-PR96 state reconciliation; merge `a02dd5e7f3aa30253e228c40180f1c8b9e2972b1`                                                                                                                                                                                                                                                                                                                                                       |
| #98  | Dependabot governance                      | **COMPLETED**                      | Upstream Dependabot configuration & governance; merge `231809c7a74b833718a87e0cb78091f89dd00570`                                                                                                                                                                                                                                                                                                                                       |
| #99  | NNW01-P source icon privacy                | **COMPLETED**                      | Remove third-party favicon fallback; no external network leakage; merge `cb0b200eb5cfd4d8b7e8af3b97a4fa57008b814f`                                                                                                                                                                                                                                                                                                                     |
| #100 | NNW01-A SourceMark primitive               | **COMPLETED**                      | SourceMark reusable primitive; deterministic monogram and fallback; merge `1430674d4322a1703e946bd5fc69c8c3f5bc2fee`                                                                                                                                                                                                                                                                                                                   |
| #101 | NNW01-B SourceMark adoption                | **COMPLETED**                      | SourceMark adoption in Sidebar and article lists; merge `c7dd7835f90f433323d2c0360c2d34528f95ab61`                                                                                                                                                                                                                                                                                                                                     |
| #102 | NNW01-C SourceMark adoption                | **COMPLETED**                      | Reader source identity and Settings source list adoption; merge `6316f0993c4e45cc84459d84d46a955f2a021dae`                                                                                                                                                                                                                                                                                                                             |
| #103 | NNW01-D SourceMark adoption                | **COMPLETED**                      | SourceMark in Feed header; closes NNW01 source identity track; merge `36a78492fec4a673394a7b2b03f4b0a48cde987e`                                                                                                                                                                                                                                                                                                                        |
| #104 | NNW-02A navigation density audit           | **COMPLETED**                      | Navigation density and tap-target baseline audit; merge `b3dcb3c29ad1bb2352381cf79065a8f07167346c`                                                                                                                                                                                                                                                                                                                                     |
| #105 | NAV-VISUAL PR4 medium rail                 | **COMPLETED**                      | 80px responsive Medium Navigation Rail for viewports 768px–991px; merge `06e76dcef0f29ed4a104bfe5a3a935719ec46575`                                                                                                                                                                                                                                                                                                                     |
| #107 | Coarse-pointer safety overrides            | **COMPLETED**                      | Min 48px navigation targets for coarse pointers; compact 40px preserved for fine pointers; merge `e50a6b9c494e9fd5c47baa24791249c3f30f5906`                                                                                                                                                                                                                                                                                            |
| #108 | NNW-02C keyboard semantics                 | **COMPLETED**                      | Native links, button disclosures, and keyboard navigation semantics in sidebar; merge `bc9f175a3447a67b06d7deee12c6e19374bb7664`                                                                                                                                                                                                                                                                                                       |
| #109 | Documentation                              | **COMPLETED**                      | Post-PR108 canonical project state and roadmap reconciliation; merge `701895fd690fd3833d0f4a5b1d5a09e22e9731a2`                                                                                                                                                                                                                                                                                                                        |
| #106 | Story candidate ranking integration        | **COMPLETED**                      | Local candidate ranking pipeline dormant integration; zero runtime cost when disabled; merge `4cb99e196f88b01602a7fa53575430dd74ec5f94`                                                                                                                                                                                                                                                                                                |
| #111 | Security response headers                  | **COMPLETED**                      | Caddy response-header baseline: X-Content-Type-Options: nosniff and Referrer-Policy: strict-origin-when-cross-origin; merge `3c1eeb03501dd0993d201c588632fa3c59b0ff7e`                                                                                                                                                                                                                                                                 |
| #110 | NNW-05 multi-pane reference study          | **COMPLETED**                      | Multi-pane reference study; research document only; preserves single-pane-first boundary; merge `fac87b621a63393da6987cf89f6b85c12cede994`                                                                                                                                                                                                                                                                                             |
| #115 | Home Recent test stabilization             | **COMPLETED**                      | Stabilizes Home Recent empty-state recovery test harness in scripts/tests/phase2c-editorial-home.jsx (HARNESS_ONLY, PRODUCT_CODE_CHANGED=NO); merge `a62f53982dd7e0cff4fa2ee90a15574dc490a5d3`                                                                                                                                                                                                                                         |
| #116 | NAV-02F count semantics                    | **COMPLETED**                      | Plural-aware accessible count labels across locales (`Intl.PluralRules`); unresolved grouping/width on hold; merge `7c429766e24fd3fbb8a07e126f816d665d19b130`                                                                                                                                                                                                                                                                          |
| #117 | NNW-03 / CHROME-01 contextual controls     | **COMPLETED**                      | Contextual-chrome accessibility/touch-target hardening: FooterPanel radiogroup semantics, History visibility semantics, >=44x44 Home/SearchModal controls, and 12-surface control inventory; structural consolidation remains HOLD_PRODUCT_DECISION; merge `f79a4369677c45122faa8190269ff71eeec0ec76`                                                                                                                                  |
| #113 | Story Linux CPU runtime contract           | **COMPLETED**                      | CPU-only `torch==2.14.1+cpu` wheel; Policy E approved as contract; ranker runtime disabled; merge `dd2e9e6ec429d2a8c01a9736b3090b4d20f2c4eb`                                                                                                                                                                                                                                                                                           |
| #112 | AUTH_APIKEY_01 session migration           | **COMPLETED**                      | Dedicated API key provisioning; persistent fail-closed auth transaction journal; manual auth preserved; merge `3859e18d4744c7cbbdd97bdee9de3d6fe77ad99b`                                                                                                                                                                                                                                                                               |
| #114 | PWA-01A installability hardening           | **COMPLETED**                      | Cross-platform installability; D1/D2/D3 approved; real-device D3 gate PASS on Fold; non-blocking residuals recorded; deployed to production at `bf1f911f0e2d`; merge `bf1f911f0e2d405dbf84a04414a04cc0bc6530c9`                                                                                                                                                                                                                        |
| #123 | THEME_ACCENT_FAMILIES_01                   | **COMPLETED**                      | Editorial accent families (Gold, Crimson, Orange, Green, Blue, Violet); semantic tokens; resolves `A11Y_CONTRAST_COMPACT_NAV_01`; production promotion PASS at `104dd6bd0960`; merge `104dd6bd0960bd95bc2fab1500b6faf981f9d321`                                                                                                                                                                                                        |
| #124 | CHROME-01B feedback cohesion               | **COMPLETED**                      | Feedback and control cohesion across 6 locales, elevated dark confirm surfaces, mobile toast safe-area clearance, raw Arco control tokens, focus/selected semantic tokens; merge `44cca8127dfa3b0f4cb1285a69092f2c7e4a807d`                                                                                                                                                                                                            |
| #125 | READER-VISUAL-02B interaction chrome       | **COMPLETED**                      | Interaction-aware auto-hiding reader chrome; downward scroll hides ActionButtons, upward scroll/focus immediately restores; production smoke PASS; merge `99f108643f7bd4d31a991c868f2e66e66e519421`                                                                                                                                                                                                                                    |
| #126 | HARNESS-VIS-01A harness portability        | **COMPLETED**                      | Cross-platform real-browser discovery, explicit `CHROME_PATH` override support, actionable errors, and simulated multi-platform tests; merge `ba556d61bcf7dcdbfe1541cdbd40613b4ae43b9b`                                                                                                                                                                                                                                                |
| #127 | HARNESS-VIS-01B Arco selector fix          | **COMPLETED**                      | Feedback gate selector alignment with rendered Arco Design Web React roots (`.arco-message`, `.arco-notification`); merge `434f9519ad37dc499b2be8b0a3a64904389f5adf`                                                                                                                                                                                                                                                                   |
| #128 | NAV-02F-A unread source category rhythm    | **COMPLETED**                      | Category rhythm for unread feeds; non-collapsible category headers; preserves `showUnreadFeedsOnly` default (`false`), sidebar width, exact counts; production smoke PASS; merge `dc4154d7729204c65c8a1abaa50f9bfc9f92be64`                                                                                                                                                                                                            |
| #129 | STORY-01B-R NewsBlur ref & corpus contract | **COMPLETED**                      | Audited NewsBlur clustering reference (`d7c61b5b...`), Home-200 frozen corpus contract, pair universe (18,953), label queue (141), transitive chain candidates (12), offline deterministic harness; research only, zero product runtime changes; merge `de138bc961d665005fe3322082034963bf263b16`                                                                                                                                      |

### 3.3 Functional behavior and defect tracks

| Item                                         | Status        | Priority / dependency                                        | Notes                                                                                                                                                                        |
| -------------------------------------------- | ------------- | ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| BULK-01 — Footer Mark All Read Undo          | **COMPLETED** | PR #20                                                       | One-shot 8 s undo; repeated-operation behavior validated                                                                                                                     |
| BULK-01F — footer focus return               | **COMPLETED** | PR #27                                                       | Focus returns deterministically without stale-list refocus                                                                                                                   |
| BULK-01B — Sidebar context Mark All          | **COMPLETED** | PR #30, R2-01                                                | Feed/Category confirmation + acknowledged-ID Undo; shared Mark-All/Undo coordinator; no Sidebar jump; physical touch gate waived by owner, physical PASS not claimed         |
| BULK-01C — scoped undo copy                  | **COMPLETED** | PR #214, R2-09                                               | Name affected scope/count; remain separate from BULK-01B                                                                                                                     |
| BULK-03 — range/age mark-as-read             | **COMPLETED** | PRs #43 and #50                                              | Above/below actions plus 1/7/30-day presets; full scoped discovery before mutation, strict `published_at` cutoff, acknowledged-only Undo, and shared Today time snapshot     |
| FILTER-01A — search scope rules              | **COMPLETED** | PR #37; merged as `73f793f51ba3f81e04c2fbaaf3093fc6c5983078` | Search is source-scoped; changing source clears it, same-scope reader return/refresh/pagination preserve it; no global search or new persistence                             |
| FILTER-01B — date/status filter behavior     | **COMPLETED** | PR #39                                                       | Date/status transitions and scoped search behavior; merged before the Reader Measure production baseline                                                                     |
| FILTER-RULES-01                              | **COMPLETED** | PR #55; merged as `1021cd5746eba2b3b90b1a863bada9043f126be1` | Provider-backed per-feed raw Miniflux `blocklist_rules` / `keeplist_rules`; no NewsFlux rule persistence                                                                     |
| BULK-02 — Multi-select                       | **COMPLETED** | PR #57                                                       | Session-scoped multi-select and selected-read behavior completed                                                                                                             |
| MARK-ALL-REFRESH-01 — next-unread transition | **COMPLETED** | PR #58                                                       | Suppresses the transient empty state during an eligible next-unread jump                                                                                                     |
| MARK-ALL-UNDO-JUMP-01                        | **HOLD**      | Reopen only with real reproduction evidence                  | Current-base repro passed at 1280, 390 and 884; no current defect proven                                                                                                     |
| INPUT-PARITY-ESCAPE-FOCUS                    | **COMPLETED** | PR #64                                                       | Escape closes the age-based FooterPanel menu and restores focus to its trigger at compact, medium and desktop viewports                                                      |
| INPUT-PARITY-TOUCH-TARGET-01                 | **COMPLETED** | PR #67                                                       | Compact interaction targets corrected; visual icon size remains independent                                                                                                  |
| READER-KEY-01 — layered Escape               | **COMPLETED** | PR #46                                                       | Escape closes the topmost menu/popover before the reader                                                                                                                     |
| STATE-ERR-01 — unavailable entry route       | **COMPLETED** | PR #47                                                       | Unavailable entry routes present the explicit 404 behavior                                                                                                                   |
| CONTENT-01 — untitled entry fallback         | **COMPLETED** | PR #48                                                       | Deterministic accessible untitled-entry fallback; unread cue remains non-empty                                                                                               |
| HOME-01 — refresh/focus/reconnect            | **COMPLETED** | PR #59                                                       | Refresh, focus, reconnect and editorial-session continuity completed                                                                                                         |
| NAV01 — reader previous/next + next unread   | **COMPLETED** | PR #60                                                       | Canonical reader continuity and next-unread-source flow completed                                                                                                            |
| NAV-02F — navigation follow-ups              | **COMPLETED** | PR #116, #128; R2-13/R2-17/R2-18                             | Unread grouping and mode decisions (#128), plural-aware count labels (#116), names that wrap instead of being cut (`e2e/whole-names.spec.js`)                                |
| FEED-HEALTH-01                               | **COMPLETED** | 01A / PR #40 and 01B / PR #52 complete                       | Provider-owned error details, checked time and failure count; disabled feeds remain suppressed; Retry is provider-backed; bulk refresh has one final metadata reconciliation |

### 3.4 Accessibility and interaction foundation

| Item                                            | Status        | Notes                                                                                                                                                                             |
| ----------------------------------------------- | ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A11Y-RT-01                                      | **COMPLETED** | PR #23                                                                                                                                                                            |
| A11Y-01 — landmarks / heading / skip navigation | **COMPLETED** | PR #34; `<main>`, named navigation, one h1 per view, reader hierarchy and skip link; exact merge-SHA deploy + authenticated post-merge smoke passed                               |
| Keyboard/touch parity                           | **COMPLETED** | INPUT-01a, PR #64 Escape/focus return, and PR #67 touch-target parity are complete; icon sizing remains independent                                                               |
| SWIPE-ENTRY-01                                  | **PARTIAL**   | Code merged in PRs #367 and #434 (`src/utils/entry-swipe.js`); the mandatory real-device gate (Fold/back gestures may conflict) is still open                                     |
| READER-MEDIA-01A                                | **COMPLETED** | PR #70 merged as `2a858ede20e02c2c6532fa32bae4468cb64c30ea`; lazy media/player initialization is complete                                                                         |
| READER-MEASURE-01                               | **COMPLETED** | PR #44 merged and promoted at `118ecb2c63f7df3583d0f2524b5cc8c62bd518c1`; bounded 40–58ch prose measure; width 75 visually unchanged; real-device gate not executed (nonblocking) |
| READER-PROGRESS-01                              | **COMPLETED** | Stateless progress line (#379, `src/components/Article/ReadingProgress.jsx`); persisted reading position remains architecture-gated                                               |
| READER-PRESETS-01                               | **COMPLETED** | Six styles in the "Aa" sheet, own choices kept, the rest under Customize; one palette from opening to footer in the immersive reader (owner, 2026-12-24)                          |

### 3.5 Visual-cohesion packages

| Package                  | Status        | Scope / remainder                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------ | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| LIST-VISUAL-01           | **COMPLETED** | Monogram fallback (#24) + read-state/source/metadata cohesion (#28). Human-readable unread-count labels were rehomed to NAV-02F. No thumbnail redesign is authorized by this completion.                                                                                                                                                                                                                               |
| CHROME-01A               | **COMPLETED** | DatePicker token subset completed in PR #25; NNW-03 contextual controls completed in PR #117.                                                                                                                                                                                                                                                                                                                          |
| CHROME-01B               | **COMPLETED** | PR #124 merged and promoted at `44cca8127dfa3b0f4cb1285a69092f2c7e4a807d`. Feedback and control cohesion across 6 locales, elevated dark confirm surfaces, mobile toast safe-area clearance, raw Arco control tokens, focus/selected semantic tokens; primary button semantic safety strictly excludes danger/warning/success statuses from theme accents; touch target min-height >=44px; production validation PASS. |
| HOME-VISUAL-01           | **COMPLETED** | PR #18 merged the Primary hierarchy design; current physical perceptual review remains an evidence gap.                                                                                                                                                                                                                                                                                                                |
| HOME-VISUAL-02           | **COMPLETED** | Category sections (#186), Home composition (#394), deterministic briefing (#464), Latest prominence (#484) and Panorama (#511, #519) are merged; refresh recency and refresh button in Home's header are HOME-REFRESH-01                                                                                                                                                                                               |
| READER-VISUAL-02A        | **COMPLETED** | 02A1 in PR #41, Reader Measure in PR #44, and 02A2 / Quiet Column in PR #49; real header/prose alignment validated on the production element                                                                                                                                                                                                                                                                           |
| READER-VISUAL-02B        | **COMPLETED** | PR #125: interaction-aware Reader chrome auto-hide, immediate return on upward scroll/focus, reduced motion and focus safety; zero persistent state.                                                                                                                                                                                                                                                                   |
| NAV-VISUAL-01            | **COMPLETED** | PR0/#69, PR1/#71, PR4/#105 and scoped PR5 follow-ups (#74/#76/#107) are complete; PR6 optional glass expansion remains EVIDENCE_GAP and PR7 remains HOLD_PRODUCT                                                                                                                                                                                                                                                       |
| THEME_ACCENT_FAMILIES_01 | **COMPLETED** | PR #123 merged and promoted at `104dd6bd0960bd95bc2fab1500b6faf981f9d321`. Editorial accent families (Gold, Crimson, Orange, Green, Blue, Violet); semantic tokens (`--nf-accent`, `--nf-accent-surface`, `--nf-accent-hover`, `--nf-accent-border`, `--nf-on-accent`); resolves `A11Y_CONTRAST_COMPACT_NAV_01`; perceptual R1 PASS across 390x844, 884x1104, 1280x800.                                                |
| READER-COVER-01          | **COMPLETED** | PR #427 and PR #485 (`src/components/Article/ImmersiveHero.jsx`, `docs/design/immersive-reader.md`)                                                                                                                                                                                                                                                                                                                    |
| READER-FONT-01           | **COMPLETED** | Self-hosted fonts (`public/styles/fonts.css`), per-font tracking (#523, `getFontTracking`) and ready-made styles (#380, #485, `src/utils/reader-styles.js`)                                                                                                                                                                                                                                                            |
| HARNESS-VIS-01           | **BACKLOG**   | Test debt; not ordered                                                                                                                                                                                                                                                                                                                                                                                                 |
| TEST-ENV-01              | **BACKLOG**   | Verification required; not ordered                                                                                                                                                                                                                                                                                                                                                                                     |
| MOTION-01                | **PARTIAL**   | Card photo to reader View Transition shipped (#502, `src/utils/story-transition.js`); container transform not built; gated on main interaction architecture                                                                                                                                                                                                                                                            |

#### THEME_ACCENT_FAMILIES_01 design and accessibility contract (COMPLETED)

PR #123 merged and promoted to production at `104dd6bd0960bd95bc2fab1500b6faf981f9d321`.

- **Status:** **COMPLETED**
- **PR:** #123
- **MERGE_SHA:** `104dd6bd0960bd95bc2fab1500b6faf981f9d321`
- **PRODUCTION_SHA:** `104dd6bd0960bd95bc2fab1500b6faf981f9d321`
- **PRODUCTION_PROMOTION:** PASS
- **PERCEPTUAL_R1:** PASS
- **MOBILE_390x844:** PASS
- **MEDIUM_884x1104:** PASS
- **DESKTOP_1280x800:** PASS
- **A11Y_CONTRAST_COMPACT_NAV_01:** RESOLVED
- **PR122_RUNTIME_REGRESSION_GATE:** PASS
- **Perceptual conclusions:**
  - Editorial Gold: PASS
  - Editorial Crimson: PASS
  - `CRIMSON_READS_AS_DESTRUCTIVE`: NO

Isolated design and accessibility slice implementing editorial accent families and semantic tokens while resolving `A11Y_CONTRAST_COMPACT_NAV_01`:

- **Approved direction:**
  - Yellow → Editorial Gold (dark: accent `#E5B84B`, surface `#2A2314`, on-accent `#0B0D10`)
  - Red → Editorial Crimson (dark: accent `#F05257`, surface `#271315`, on-accent `#0B0D10`)
  - Orange → Editorial Orange (dark: accent `#FF8A3D`, surface `#2B1B12`, on-accent `#0B0D10`)
  - Green → Editorial Green (dark: accent `#34D071`, surface `#102519`, on-accent `#0B0D10`)
  - Blue → Editorial Blue (dark: accent `#5B8CFF`, surface `#121C31`, on-accent `#0B0D10`)
  - Violet → Editorial Violet (dark: accent `#A876E8`, surface `#21172E`, on-accent `#0B0D10`)
- **Semantic tokens applied:** `--nf-accent`, `--nf-accent-surface`, `--nf-accent-hover`, `--nf-accent-border`, `--nf-on-accent`, `--nf-accent-focus`, `--nf-accent-pressed`.
- **Contrast contract:** All dark theme text on accent surface and on-accent on accent achieve >=4.5:1 contrast (measured >=5.0:1). Resolves historical `A11Y_CONTRAST_COMPACT_NAV_01` where white badge text failed on saturated accents (e.g. 1.53:1 on Yellow, 3.47:1 on Crimson, 3.68:1 on Blue) by applying dark on-accent `#0B0D10`.
- **Canvas and surface boundaries:** Preserves OLED canvas `#0B0D10`. Persistent selection surfaces (e.g. `Unread / All` segmented control, CompactNav selected state) use dark tinted surfaces + accent text/icon rather than saturated/neon full-fill blocks.
- **Compatibility:** Preserves Arco `--primary-1` through `--primary-10` generation and persisted setting names (`Red`, `Orange`, `Yellow`, `Green`, `Blue`, `Violet`) with zero database/localStorage settings migration.
- **Geometry contract:** Preserves PR #122 sidebar layout contract (`SESSION_COUNT_GAP=8px`, `LABEL_SHRINK=UNCHANGED`, `LABEL_ELLIPSIS=UNCHANGED`, `COUNT_VISIBILITY=UNCHANGED`, `NO_HORIZONTAL_OVERFLOW`).

#### LIST-VISUAL-01 closure notes

- Read/unread is redundant rather than color-only.
- Column/Card/List share a more coherent source/metadata hierarchy.
- Missing favicons use deterministic monograms without persistent per-feed style state.
- Human-readable unread counts belong to navigation/count presentation and are tracked under NAV-02F.
- Untitled-entry semantics remain CONTENT-01.
- A trailing-thumbnail redesign was only a candidate direction and is not considered approved work.

#### Visual-cohesion decision reference

Safe/low-decision directions retained from the accepted design supplement:

- standardize source kicker placement and metadata rhythm;
- make read/unread redundant and accessible rather than color-only;
- align list-row visual language with Home secondary stories without turning lists into cards;
- improve blockquote, caption and link typography in Reader;
- allow stateless Reader progress only when it does not persist position;
- restyle raw Arco controls with NewsFlux tokens rather than adding another UI library;
- prefer verb-first confirmation labels;
- use deterministic favicon fallback monograms without persistent per-feed style state.

Product/real-device-gated directions remain:

- HOME-VISUAL-02 category/edition composition;
- contextual consolidation of floating/header/footer controls;
- scroll-aware opaque/glass chrome switching;
- auto-hiding Reader chrome;
- adaptive bottom-bar/rail/sidebar navigation;
- swipe gestures;
- View Transition/container transform;
- serif headline font unless self-hosted and validated for privacy/performance/readability.

Dependency rules remain:

- `Updated N minutes ago` depends on trustworthy HOME-01 refresh semantics;
- Reader `Next` depends on NAV01 canonical ordering;
- Reader auto-hide must respect reduced motion and keyboard focus;
- pull-to-refresh belongs with HOME-01 rather than a visual-only PR.

#### CHROME-01 contract retained

- Historical completed subset: `CHROME-01A / DatePicker` = COMPLETED (PR #25); `NNW-03 / CHROME-01 contextual controls` = COMPLETED (PR #117).
- Prefer verb-first confirmations such as `Mark all as read` / `Cancel` over generic `OK` / `Cancel` where semantics are already known.
- Keep Undo reachable on touch devices; any snackbar relocation must remain generation-safe and one-at-a-time.
- Raw Arco date selectors, popconfirms and notifications should use NewsFlux tokens rather than a parallel component system.
- Glass is a chrome behavior only and is justified when content actually passes beneath; reduced-transparency behavior must remain correct.
- Do not consolidate header/footer controls without a separate product decision.

#### CHROME-01B | FEEDBACK & CONTROL COHESION (COMPLETED)

PR #124 merged and promoted to production at `44cca8127dfa3b0f4cb1285a69092f2c7e4a807d`.

- **Status:** **COMPLETED**
- **PR:** #124
- **MERGE_SHA:** `44cca8127dfa3b0f4cb1285a69092f2c7e4a807d`
- **PRODUCTION_SHA:** `44cca8127dfa3b0f4cb1285a69092f2c7e4a807d`
- **PRODUCTION_VALIDATION:** PASS
- **MOBILE_390x844:** PASS
- **MEDIUM_884x1104:** PASS
- **DESKTOP_1280x800:** PASS
- **CRIMSON_DESTRUCTIVE_DISAMBIGUATION:** PASS
- **TOUCH_TARGET_GATE:** PASS
- **PROVIDER_WRITES:** 0
- **APPLICATION_STATE_MUTATIONS:** 0
- **Scope executed:**
  - Confirmation presentation: verb-first copy across all 6 shipped locales (`sidebar.context_menu.mark_all_as_read`, `search.cancel`, `sidebar.reset_settings`, `sidebar.logout`, `settings.import_settings`, `sidebar.context_menu.delete_category`, `sidebar.context_menu.delete_feed`); elevated dark surfaces (`#15191e`), subtle border (`#2a3037`), accessible focus outlines, `--nf-on-accent` text on primary action buttons.
  - Primary button semantic safety: theme accents strictly decoupled and excluded from status semantics (Danger, Warning, Success); destructive modal actions retain dark Danger-6 background `rgb(247, 105, 101)` and white text `#fff`.
  - Notification action target sizing: mobile touch target `min-height: 44px` enforced for `.arco-notification-btn-wrapper .arco-btn` and `.arco-notification-btn .arco-btn`.
  - Snackbar / notification placement: mobile message wrapper offset to clear compact navigation header (`top: calc(env(safe-area-inset-top, 0px) + 60px)`), dark elevated surface, subtle border, 8s Undo toast duration and generation-scoped IDs preserved.
  - Raw Arco controls cohesion: `.arco-btn-primary`, `.arco-radio-button.arco-radio-checked`, `.arco-select-popup`, `.arco-dropdown-menu`, `.mark-all-read-popconfirm` adapted using NewsFlux tokens (`--nf-accent`, `--nf-accent-surface`, `--nf-accent-border`, `--nf-on-accent`).
- **Non-negotiable structural holds preserved:**
  - `STRUCTURAL_FOOTERPANEL_SEARCHANDSORTBAR_CONSOLIDATION` = HOLD
  - `HIDING_MARK_OLDER_ON_TODAY` = HOLD
  - `MOBILE_SOURCES_DRAWER_DESTINATION_DEDUPLICATION` = HOLD
  - `WIDE_DESKTOP_MULTI_PANE` = HOLD
  - `DESKTOP_SIDEBAR_WIDTH_CHANGES` = HOLD
  - `SHOW_UNREAD_FEEDS_ONLY_DEFAULT_CHANGE` = HOLD
  - `SIDEBAR_VISUAL_COUNT_CAPPING` = HOLD
  - `UNREAD_CATEGORY_GROUPING` = HOLD

#### READER-VISUAL-02B | INTERACTION-AWARE READER CHROME (COMPLETED BY PR #125)

- **Status:** **COMPLETED**
- **Track:** `READER-VISUAL-02B`
- **Scope:**
  - Sticky `ActionButtons` chrome retreats on downward scroll past `SHOW_TOP_THRESHOLD` (~64px) and `DOWN_THRESHOLD` (~16px) to maximize reading space and sightline.
  - Returns immediately upon upward scroll (>12px), returning to top zone (`scrollTop <= 64px`), or focus entering chrome.
  - Focus safety: never hidden while chrome or its dropdowns/menus/TOC have focus; CSS `:focus-within` guarantees immediate visual recovery before focus is lost.
  - Reduced motion contract: instant visibility change without sliding animation when `prefersReducedMotion` is requested.
  - Liquid glass preserved: `nf-glass-group` chrome vacates visual space when hidden (`transform: translateY(-100%); opacity: 0; pointer-events: none;`); zero layout reflow or shift.
  - Canonical `useReaderCommands` and swipe behavior preserved.
  - Zero persistent reading state: ephemeral session state only.

#### HOME-VISUAL-02 contract retained

Current state: category sections (#186), Home composition (#394), deterministic briefing (#464), Latest prominence (#484), Panorama (#511, #519) and caught-up state (`HomeStates.jsx`) are merged; refresh recency and refresh button in Home's header are HOME-REFRESH-01.

- Candidate edition header: date + deterministic new/unread facts + trustworthy refresh recency + refresh affordance.
- Candidate rhythm: lead/secondary section, category sections and compact text-only Summary rather than one uniform grid.
- Candidate source kicker should be standardized across Home card types.
- Candidate caught-up end state is allowed only after the product composition decision.
- Home composition must not reorder All/Unread.

#### READER-VISUAL-02 contract retained

- Header hierarchy: source kicker -> title -> author/date/reading-time metadata -> hero/content frame.
- Blockquotes, captions and links should receive restrained editorial typography.
- Stateless reading progress is allowed; persisted reading position remains architecture-gated.
- Auto-hide is a later subtrack and must return on upward scroll/focus, respect reduced motion and never hide critical keyboard controls.
- `Next` is a later subtrack dependent on NAV01.

### 3.6 Home / presentation

| Item                     | Status        | Notes                                                                                                                                                                                                                |
| ------------------------ | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HOME-SKEL-01             | **COMPLETED** | The first load has the shape of Home at every width and on the open fold (`e2e/home-skeleton.spec.js`)                                                                                                               |
| HOME-VISUAL-02           | **COMPLETED** | Deterministic Home composition (#394), category sections (#186), briefing (#464), Latest prominence (#484) and Panorama (#511, #519) merged; refresh recency and refresh button in Home's header are HOME-REFRESH-01 |
| Home editorial hierarchy | **ACCEPTED**  | Latest remains more chronological than Highlights until HOME-VISUAL-02 is decided                                                                                                                                    |

### 3.7 Identity / distribution

| Item            | Status                | Notes                                                                                                                                                                                                               |
| --------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ID-01R          | **COMPLETED**         | PR #21                                                                                                                                                                                                              |
| ID-RUNTIME-01   | **COMPLETED**         | PR #32; approved head `1237f77ff2566015ef50939e268c4ec19f66fe88`; merge/deployed baseline `099bdcb0483ef516f6c325e67eefb41b618a4713`; post-merge browser smoke passed                                               |
| GitHub metadata | **NEXT**              | Description/homepage/topics remain a separate metadata write                                                                                                                                                        |
| ID-DEPLOY-01    | **HOLD_ARCHITECTURE** | Choose local-build vs registry/deployer contract before checked-in distribution changes                                                                                                                             |
| APP-BADGE-01    | **COMPLETED**         | Becomes **PWA-04A** (Badging API, capability-detected); shipped in #500 (`src/utils/app-badge.js`, `src/hooks/useAppBadge.js`, opt-in `appIconBadge`); uses Miniflux unread counts; no e2e or device check recorded |
| THEME-CHROME-01 | **ABSORBED**          | Becomes **PWA-01B** (theme and display-mode integration); see `PWA_ARCHITECTURE.md`                                                                                                                                 |

### 3.8 Upstream maintenance

| Item                                 | Status    | Current state                                                                                                                                        |
| ------------------------------------ | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Selective upstream maintenance model | COMPLETED | Never blindly merge or Sync fork; classify each commit INTEGRATE / ADAPT / SKIP / HOLD.                                                              |
| Last integrated upstream frontier    | COMPLETED | 3b2b08fb6036ef94f92a757ac6f3df889be8515c; selective PR #119/#120 integrations do not advance the contiguous frontier.                                |
| Last reviewed upstream               | COMPLETED | 6ceca12bd4221ad811b469d1cd7179c408f646d9, fetched and audited in Section 24.                                                                         |
| Next action                          | NEXT      | Visual evolution has priority; no sync PR is required now. Optional dependency/tooling maintenance remains BACKLOG and is not authorized as a batch. |

Section 24 records the live upstream head, previous review frontier, full 20-commit classification ledger, file-level diff categories, risks and package-specific validation requirements. A zero-src diff does not imply zero workflow, build, runtime or dependency risk.

### 3.9 Personalization and explicit rules

| Item                                           | Status                      | Notes                                                                                                                                     |
| ---------------------------------------------- | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Phase 2D V1 deterministic Home personalization | **COMPLETED**               | Home-only; All/Unread remain predictable                                                                                                  |
| FILTER-RULES-01                                | **COMPLETED**               | PR #55; explicit per-feed Miniflux-backed rules, no NewsFlux persistence                                                                  |
| Phase 2D V2 signal expansion                   | **PLANNED**                 | Deterministic signals only until architecture is proven                                                                                   |
| Story clustering                               | **SHIPPED (Home grouping)** | Conservative, explainable Home grouping shipped in #370/#465/#508; learned/ML clustering stays HOLD_ARCHITECTURE after Personalization V2 |
| User-controlled learned relevance              | **PARTIAL**                 | NF-E08: signals (#326) and "Your reading" (#330); weights wait for data                                                                   |
| ML ranking                                     | **HOLD_ARCHITECTURE**       | Last, after deterministic behavior/privacy/explainability/storage decisions                                                               |

### 3.10 Saved states / external save

| Item                           | Status                | Notes                                                                                                                                                               |
| ------------------------------ | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Favorites                      | **ADAPT**             | Miniflux `starred`; no second persistent state                                                                                                                      |
| SAVE-EXT-01                    | **COMPLETED**         | One-way external handoff through Miniflux integrations (`saveToThirdPartyServices` in `src/apis/entries.js`; `8b26496d`); wording must not imply a NewsFlux library |
| Internal Later / Read Later    | **HOLD_ARCHITECTURE** | Requires durable queue/source-of-truth only if NewsFlux must enumerate/manage it                                                                                    |
| Saved umbrella/library         | **HOLD_ARCHITECTURE** | No coherent first-party source of truth yet                                                                                                                         |
| Bookmarks                      | **HOLD_ARCHITECTURE** | Reject if semantically identical to starred; otherwise requires storage                                                                                             |
| Boards / collections           | **HOLD_ARCHITECTURE** | Requires ownership/privacy/export decisions                                                                                                                         |
| Tags                           | **HOLD_ARCHITECTURE** | Separate decision; do not infer from provider feed rules                                                                                                            |
| Smart folders / saved searches | **SHIPPED**           | Smart Views (#302, #324), kept in the browser per account; the same on every device when CHOICES-SYNC-01 is on                                                      |
| Per-feed layout                | **HOLD_ARCHITECTURE** | Decide source/sync after NAV-02F                                                                                                                                    |
| Swipe-save                     | **SHIPPED**           | Row swipe with Undo shipped in #367 (2026-12-24)                                                                                                                    |

### 3.11 Provider-backed capability inventory

The following opportunities do not require new persistent NewsFlux state:

| Item                           | Source of truth                                    | Current capability / gap                                                                                                                                                                                                                                                                   | Roadmap handling                                                                                                                 |
| ------------------------------ | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| BULK-03 range/age mark-as-read | Miniflux read state                                | Above/below and 1/7/30-day range/age actions; strict `published_at` cutoff, scoped discovery/writes, and acknowledged-only Undo                                                                                                                                                            | **COMPLETED** in PRs #43 and #50                                                                                                 |
| FEED-HEALTH-01                 | Miniflux feed metadata                             | 01A compact error indicator and 01B provider-backed details/checked time/Retry are complete in #40/#52; bulk refresh performs one final metadata reconciliation                                                                                                                            | **COMPLETED**                                                                                                                    |
| FILTER-RULES-01                | Miniflux feed `blocklist_rules` / `keeplist_rules` | Provider-backed per-feed raw editor; Miniflux source of truth, exact raw round-trip, explicit empty clears, absent fields preserve values, provider response authoritative; no NewsFlux rule database. Filter-rule saves disclose provider error reset; success does not imply feed health | **COMPLETED** in PR #55                                                                                                          |
| HOME-VISUAL-02                 | Miniflux categories + existing Home data           | Deterministic editorial grouping; no new ranking state                                                                                                                                                                                                                                     | **PARTIAL** (#186, #394, #464, #484, #511, #519 merged; refresh recency and refresh button in Home's header are HOME-REFRESH-01) |
| SAVE-EXT-01                    | Miniflux third-party integrations                  | Existing one-way provider action; NewsFlux cannot enumerate destination items back                                                                                                                                                                                                         | **COMPLETED** as external handoff (`src/apis/entries.js`, `8b26496d`), not internal Read Later                                   |

---

### 3.12 Discovery research, feed discovery and fetch security

- **PR #81 / ADD-FEED-DISCOVER-01 — COMPLETED, MERGED, DEPLOYED, VALIDATED** at `dc72a6ed0069b539877f5b2b1f1327d66ad7d0a8`. A normal website URL is sent to Miniflux `POST /v1/discover`; zero candidates produce explicit no-results feedback, one candidate requires confirmation, and multiple candidates require explicit selection and confirmation. `POST /v1/feeds` occurs only after that confirmation. Direct valid feed URL behavior, selected category and Fetch original content/crawler are preserved. Automated, Safari/browser, focus-lock, focus-return, controlled canary and cleanup reconciliation gates passed.
- **PR #80 / Discovery Benchmark V1 — CLOSED WITHOUT MERGE; RESEARCH ONLY.** Corpus sufficiency passed for continued research. G1 candidate generation is a limited signal (Recall@5 0.075, Recall@10 0.125, MRR 0.057); G2 produced no useful signal. No product ranking was adopted; broad source discovery remains HOLD. No raw/private benchmark artifacts were committed.
- **ADD_FEED_DISCOVERY_DUPLICATE_URL_01 — RESOLVED by PR #83** (merge `16311d0d6c3e2611fa09380ded33e63795ba0270`): the candidate URL is now rendered exactly once; distinct title → title plus URL, missing title or title equal to the URL → URL once. Presentation only; provider behavior unchanged.
- **MINIFLUX_DELETE_STATUS_01 — PR #84 MERGED** (merge `9b6f98cee745c2fed8dbe73cee2b1f2e4ad29ac7`): the DELETE retry hazard was hardened in `src/apis/feeds.js`; the historical 404 causation remains high-confidence but unproven, so no root-cause closure is claimed.
- **Miniflux fetch security migration — PASS:** global private-network fetch allowance is disabled; RSS-Bridge private access is restricted through the dedicated proxy to the intended `rss-bridge:80` target.

### 3.13 Historical PWA Foundation rollout snapshot (2026-10-22)

The table and rollout order below record the state before PRs #93–#95. Preserve it as history; the current PWA status is recorded in the canonical snapshot at the top of this roadmap.

PWA work has moved from planning into implementation. The code and production state intentionally differ after PR #91's failed old-to-new runtime canary; this is an operational rollback, not an indication that PR #91 was reverted from GitHub.

| Track                                            | State at the 2026-10-22 snapshot                                            | Dependency / gate                                                                                                                                                                   |
| ------------------------------------------------ | --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PWA-00 runtime baseline                          | **EXECUTED (PARTIAL)**                                                      | Public-origin/device evidence remains limited as described in `PWA_00_BASELINE.md`                                                                                                  |
| PWA-03A1 update activation safety / PR #90       | **MERGED; PRESENT IN PRODUCTION BASELINE**                                  | New service workers wait for explicit user choice; no silent mid-reading reload                                                                                                     |
| PWA-03A2A runtime asset cache integrity / PR #91 | **MERGED_VALID; PRODUCTION ROLLED BACK**                                    | Validates runtime JS/CSS status and MIME and uses `runtime-build-assets-v2`; production promotion remains blocked by the cross-build lazy-chunk failure below                       |
| PWA-03A2C chunk recovery                         | **COMPLETED** (#93, #94; `src/main.jsx`, `src/utils/pwa-chunk-recovery.js`) | Recovery must work before React mounts when a stale document requests a chunk from another build; it must preserve D6 user-controlled updates and must not silently activate/reload |
| PWA-03A2B true missing-asset 404                 | **FOLLOW-UP AFTER A2C**                                                     | Missing `/assets/*.js` and `.css` must return 404 while SPA navigation still serves `index.html`; identify the actual fallback owner before changing NPM                            |
| PWA-01A / PWA-01B installability and theme       | **01A COMPLETED (#114); 01B PARTIAL**                                       | 01A deployed, Fold gate passed (section 2 table). 01B: the app theme sets the browser colour; manifest colours stay static                                                          |
| PWA-01C serving contract                         | **HOLD_ARCHITECTURE**                                                       | Separate serving-contract decision/window; do not fold it into A2C                                                                                                                  |
| PWA authenticated/offline data caching           | **NOT AUTHORIZED**                                                          | No authenticated or user data caching; no new persistent state                                                                                                                      |
| PWA-04 optional capabilities                     | **PARTIAL**                                                                 | Shipped: app badge (#500), Android shortcuts and sharing (#498), owner-only push (#470, #473); real-device checks pending                                                           |

**PR #91 canary failure and recovery contract recorded on 2026-10-22:** the old build `5ea2136` references `RouterProtect-C7UKTYiv.js`, while build `de8b4645` emits `RouterProtect-Clm3raF1.js`. During the transition, a cross-build chunk request can reach SPA fallback HTML instead of the expected JavaScript, causing a dynamic-import failure before the normal update UI is available. Production was reported rolled back to `5ea21363676dd93dde97fd5ff8548e89864495ec`; GitHub `main` was at PR #91 merge `de8b4645df1b8ce17b4b02c2d54adb694af25109`. PWA-03A2C was the immediate deployment blocker at that snapshot. A2A's cache-integrity behavior remained in main and was not reverted.

Required ordering:

1. **PWA-03A2C recovery** — pass focused recovery tests and review before merge.
2. **Controlled exact-SHA deployment** — only after gates and explicit promotion authorization.
3. **Real old-to-new runtime transition canary** — verify chunk recovery, user-controlled update behavior and no app lockout.
4. **Production stable** — record the actual runtime SHA/image and successful transition evidence.
5. **PWA-03A2B serving correction** — implement true asset 404s after A2C is stable, preserving SPA navigation fallback.

Do not place another standalone deployment of A2A ahead of A2C. Do not rely solely on a control rendered inside `AppNotifications`: recovery must remain reachable if a lazy chunk failure prevents the React application from mounting. The source of the current SPA asset fallback is not yet proven; inspect the serving path before changing NPM or any proxy configuration.

### 3.14 Intelligence, statistics, Home briefing, automation and discovery gates (2026-10-22 planning snapshot; current queue at the top of this roadmap)

These accepted tracks preserve a deterministic and privacy-bounded direction. The status below is planning/research state, not a product implementation grant.

| Track                                      | Status                                                         | Accepted boundary / dependency                                                                                                                                                                                                                                                                        |
| ------------------------------------------ | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| STORY-00 story-identity calibration        | **AUTHORIZED — RESEARCH ONLY; NOT YET RUN**                    | Read-only measurement on the real corpus for pt-BR, en, es, fr, de, ja and zh; measure exact/near-duplicate, same-event, false-positive/negative and precision/recall-equivalent outcomes. Do not commit private/raw corpus data or freeze an overlap threshold before results.                       |
| STORY-01 deterministic story grouping      | **SHIPPED (#370, #387, #392, #508)**                           | If supported by calibration, use canonical URL, normalized title, multilingual tokenization/stopwords (including CJK), lexical overlap and bounded time/cap; pure and non-persistent, Home only. Derive thresholds from evidence. All/Unread remain chronological and unclustered.                    |
| STORY-02 explainable story groups          | **SHIPPED (#370, #465)**                                       | Representative +N coverage, expand, promote another representative and show grouping reason/tier; no silent disappearance. Existing `removeDuplicates` behavior (removal from list plus mark-read) is a dependency tension to resolve, not authorization to change here.                              |
| STORY-03 clustering V2                     | **HOLD — EVIDENCE REQUIRED**                                   | Optional local lexical/TF-IDF/BM25 or local embeddings only if justified; `EMBEDDING_STORAGE=NOT_AUTHORIZED`.                                                                                                                                                                                         |
| Representative selection                   | **CANDIDATE POLICY — TO VALIDATE**                             | Unread > source affinity > image > first published > ID is a candidate for measurement, not a finalized rule.                                                                                                                                                                                         |
| STATS-01 feed health/statistics            | **APPROVED IN PRINCIPLE; HELD UNTIL PWA PRODUCTION STABILITY** | Intrinsic/feed statistics without new persistence. Show the actual measurement window; never label a short window as permanent history or interpret read status as engagement/quality.                                                                                                                |
| STATS-02 cross-source redundancy           | **HOLD — STATS-01 + STORY-01**                                 | Explainable percentages only; no auto-unsubscribe, invisible penalty or hiding.                                                                                                                                                                                                                       |
| STATS-03 behavioral analytics              | **PARTIAL — NF-E08 (ADR 0002)**                                | Per-source signals (#326, #327) and the "Your reading" page (#330) shipped, opt-in. Home weight is wired in `scoreHomeStory` (#370) when learning is on; Home tools switch and reasons built, 14-day validation open (NF-0905).                                                                       |
| HOME-DAILY-01 on-demand briefing           | **SHIPPED (#464)**                                             | On-demand V1 only; no schedule, LLM, email or persistence. Explain why each item was included.                                                                                                                                                                                                        |
| HOME-DAILY-02 prose and scheduled delivery | **PROSE ON TAP SHIPPED (#383); SCHEDULE NOT BUILT**            | The owner accepted AI on tap only (2026-12). Scheduled delivery stays a future decision.                                                                                                                                                                                                              |
| AUTO-01 automation architecture            | **AUTHORIZED — ARCHITECTURE DECISION ONLY**                    | No generic automation engine or implementation. NewsFlux authors/previews/simulates; Miniflux owns native block/keep execution and webhook source/action destination; n8n is for richer execution. Rule-storage source of truth among Miniflux, YAML/JSON, n8n, DB or browser-only remains undecided. |
| AUTO-02 conditions/simulation builder      | **HOLD — AUTO-01 DECISION**                                    | No implementation until the architecture decision closes and separate authorization is given.                                                                                                                                                                                                         |
| AUTO-03 n8n recipes                        | **HOLD — AUTO-01 DECISION**                                    | Documentation/recipes only after architecture is resolved.                                                                                                                                                                                                                                            |
| DISC-01 static source catalog              | **SHIPPED (#314)**                                             | Curated catalog under a CC0 licence (`src/utils/feed-suggestions.js`).                                                                                                                                                                                                                                |
| DISC-02 provider-backed discovery          | **PARTIAL (#425, #426, #429)**                                 | RSS-Bridge, changedetection, Miniflux `/v1/discover` and Mastodon-handle verification remain bounded source-discovery options.                                                                                                                                                                        |
| DISC-03 similar-feed recommendations       | **HOLD — CORPUS / BENCHMARK GATE**                             | Depends on source catalog, corpus and useful benchmark evidence; no remote embedding default.                                                                                                                                                                                                         |

Global constraints:

```text
NEW_PERSISTENCE=NOT_AUTHORIZED  # exceptions: NF-E08 reading_signals per-source daily aggregates (ADR 0002); the reader's choices on every device (ADR 0006)
REMOTE_LLM_DEFAULT=NOT_AUTHORIZED
EMBEDDING_STORAGE=NOT_AUTHORIZED
ALL_UNREAD_HIDDEN_RANKING=PROHIBITED
STORY_CLUSTERING_SCOPE=HOME_ONLY_IF_ADOPTED
MINIFLUX_SOURCE_OF_TRUTH=PRESERVED
```

---

## 4. Red-team R2 accepted findings and disposition

P1 findings:

1. **R2-01 / BULK-01B** — **COMPLETED** in PR #30.
2. **R2-02 / FILTER-01A** — **COMPLETED** in PR #37; source-scoped search/reset behavior is frozen.
3. **R2-03 / A11Y-01** — **COMPLETED** in PR #34; exact merge-SHA production promotion and authenticated post-merge smoke passed.

P2 disposition:

- R2-04 reduced-transparency dark-mode specificity — **COMPLETED** in PR #23.
- R2-05 layered Escape — **COMPLETED** as READER-KEY-01 / PR #46; PR #64 later completed the bounded FooterPanel Escape/focus-return slice without reopening reader Escape semantics.
- R2-06 dead entry route — **COMPLETED** as STATE-ERR-01 / PR #47.
- R2-07 untitled entry fallback — **COMPLETED** as CONTENT-01 / PR #48.
- R2-08 mark-all focus return — **COMPLETED** in PR #27.
- R2-09 scoped undo wording — **COMPLETED** as BULK-01C (#214).
- R2-10 runtime identity — **COMPLETED** as ID-RUNTIME-01 / PR #32; exact merge-SHA deployment and post-merge browser smoke passed.
- R2-11 touch target size — **COMPLETED** under keyboard/touch parity in PR #67; effective interaction targets are corrected.
- R2-12 Home refresh — **COMPLETED** as HOME-01 / PR #59.
- R2-13 source-name truncation — partially improved in article Column via #28; navigation-specific source-name work was completed under NAV-02F.
- R2-14 next-unread flow — **COMPLETED** as NAV01 / PR #60.
- R2-15 reader edge-to-edge media — **COMPLETED** as an opt-in setting ("Edge-to-edge images"); corrected on 2026-12-24, see READER-MEDIA-WIDTH-01.
- R2-16 category keyboard tab-stop — re-check before fixing under keyboard/touch parity.

The P3 debt tracked under NAV-02F and HOME-SKEL-01 is closed. READER-VISUAL-02A, including 02A2 / Quiet Column, is complete in PR #49.

---

## 5. Product decisions required before implementation

### FILTER-RULES-01 — completed in PR #55

The shipped per-feed raw Miniflux rules editor retains Miniflux as source of truth; no NewsFlux rule database was added.

### HOME-VISUAL-02

Complete (#186, #394, #464, #484, #511, #519 merged; category lanes supplement Highlights and Latest, Home-only). Refresh recency and refresh button in Home's header: HOME-REFRESH-01.

### SAVE-EXT-01

Copy must distinguish external one-way save from a future first-party NewsFlux Read Later queue.

### NAV-02F

Completed: grouping, sidebar width, `showUnreadFeedsOnly` and counts were decided in #116 and #128, and names wrap in full (`e2e/whole-names.spec.js`).

### NAV-VISUAL-01

`NAV_CONTRACT_DRIFT_01` is resolved as `RESOLVED_ACCEPTED_CURRENT_BASELINE_EXCEPTION`. The approved historical contract specified a solid compact bar; PR #71 merged glass tokens and `backdrop-filter`, and that implementation is accepted as the current product baseline. Preserve the historical contract; future glass gates are not waived (`MOBILE-SCROLL-FLICKER-01` closed on 2026-12-23). PR0 / #69, PR1 / #71, Reader Media / PR #70, Medium Rail / PR4 (#105) and `TABLET-HEADER-WIDTH-01` (#76) are complete. Future slices still require explicit authorization and their own gates.

### CHROME-01 contextual consolidation

Decide whether footer/header context zones remain separate or become one contextual action bar. Do not resolve incidentally during styling.

### READER-MEASURE-01

**Status: COMPLETED** in PR #44; merged and promoted at exact SHA `118ecb2c63f7df3583d0f2524b5cc8c62bd518c1`.

The existing Article width control remains the only control. Prose uses `clamp(40ch, calc(var(--article-width) * 0.75ch), 58ch)` and stays within its frame; width 75 retains the prior visual measure. Automated Reader Measure, RV01 and 02A1 regression gates, protected-surface parity, production provenance, base-image parity and exact-SHA promotion passed. Real-device validation was not executed and remains nonblocking. PR #49 later completed the separate 02A2 real-element header/body alignment gate.

### PWA FOUNDATION — remaining decisions before future phases

The PM inputs below gate future PWA phases (details and owners in `PWA_ARCHITECTURE.md` §12): **D1** manifest `id` (**RESOLVED by PR #114**); **D2** `theme_color`/`background_color` policy (**RESOLVED by PR #114**: static OLED manifest colors in `vite.config.js`, dynamic `<meta>` theme color); **D3** maskable icon art (**RESOLVED by PR #114**); **D4** production topology (**partially resolved (`PM_REPORTED`)**: `https://reader.example.com/` behind Nginx Proxy Manager, Docker network `npm-proxyyml_default`, internal `http://newsflux:2000`, exact `newsflux-local:<shortcommit>` image contract; the Miniflux origin remains user-configurable and must not be assumed same-origin without measurement); **D5** `ID-DEPLOY-01` or a waiver for serving-contract changes (still open); **D6** update policy (**RESOLVED by PR #90** as `USER_CONTROLLED_UPDATE_PROMPT`); **D7** third-party icon fallback (**RESOLVED by PR #99**: no third-party favicon lookup); **D8** token-only authentication guidance (**RESOLVED by PR #112**: `src/utils/auth-apikey.js` provisions API keys and drops plaintext passwords); **D9** offline reading (**RESOLVED by PR #369**: `src/utils/offline/` and `docs/OFFLINE_STORAGE.md`).

### NetNewsWire UX tracks — product decisions

`NNW-02` depends on `NAV-02F`, `NAV-VISUAL-01` PR2/PR4/PR7 and its nine open decisions; `NNW-03` depends on the `CHROME-01` contextual-consolidation decision; `NNW-01B` depends on D7; `NNW-05` is research-only and may only produce an evidence-backed recommendation. **`SOURCE_IDENTITY` is confirmed** by the PM (review of PR #86) as publisher/feed/source-level visual identity reused across the sidebar, list and reader; `STORY_IDENTITY` (story-level identity and clustering semantics) is **not** part of `NNW-01`; the no-new-persistence constraint stays.

---

## 6. Architecture decisions required before first-party persistent state

Before an internal Later queue, Bookmarks, Boards, Tags, Saved umbrella, Smart folders, per-feed layout sync or learned relevance, decide:

1. source of truth;
2. single-device vs multi-device sync and conflicts;
3. privacy and stored behavioral/content metadata;
4. referential identity across feed deletion/server changes;
5. export/portability;
6. partial-failure reconciliation;
7. relationship to Miniflux read/starred/feeds/categories/history/integrations.

Provider-backed `SAVE-EXT-01`, `FILTER-RULES-01`, `BULK-03` and `FEED-HEALTH-01` are not blocked by this architecture gate because they do not create a second persistent NewsFlux source of truth.

Offline reading, feed notifications, third-party AI summaries and other new persistence/server services remain outside this provider-backed exception and require explicit architecture/privacy decisions.

---

## 7. Historical recommended execution order (PR #91 rollback snapshot)

This historical execution order reflected the PR #91 production rollback. It is preserved as a sequencing record, **not** authorization to implement, merge or deploy. The current state and queue are recorded in the canonical snapshot at the top of this roadmap.

### Critical production-safety lane

1. **PWA-03A2C chunk recovery** — recovery must be available before React mounts and preserve user-controlled update semantics.
2. **Review and merge only after its focused gates pass and explicit merge authorization is given.**
3. **Controlled promotion of an exact approved SHA** — only with explicit deployment authorization.
4. **Real old-to-new runtime transition canary** — verify a stale document can recover from a missing cross-build chunk and the update path remains user-controlled.
5. **Record production stable only after the canary passes.**
6. **PWA-03A2B true missing-asset 404** — follow A2C stability; distinguish static asset failure from SPA route fallback.

### Parallel, no functional change

- **STORY-00** — authorized, read-only real-corpus calibration only.
- **AUTO-01** — authorized architecture decision only; implementation remains unauthorized.

### After PWA runtime stability

- **STATS-01** — intrinsic/feed health statistics, no new persistent state.
- **STORY-01** and **STORY-02** shipped (#370, #387, #392, #465, #508); the owner's review of real groups returned `GATE=PASS` on 2026-12-22 (see NF-0906 under "Owner decisions pending").
- **HOME-DAILY-01** shipped as the on-demand briefing (#464).
- **STATS-02** remains held until STORY-01 and STATS-01 pass.
- STORY-03, AUTO-02/03 and DISC-03, the scheduled half of HOME-DAILY-02 and the weighting half of STATS-03 remain behind their stated evidence, architecture, privacy, source/license or authorization gates.

Other visual, navigation, saved-state, personalization and optional PWA tracks retain their existing gates. Never mix PWA runtime recovery with visual redesign, upstream sync or unrelated functional work.

## 8. BULK safety contracts

### BULK-02

Before implementation preserve:

- explicit Select entry point;
- selection cleared on route/scope/search/filter change;
- no select-all across unloaded pages;
- session-only selection state;
- acknowledged-ID mutations;
- partial-failure reconciliation;
- stale-session protection;
- counts/list invalidation;
- one-shot Undo;
- keyboard/screen-reader semantics;
- mobile/Fold interaction without permanent clutter;
- batching/performance gates.

### Mark-all-read regression gates

Any future mutation/sync touching mark-all-read must preserve:

- `MARK_ALL_READ_SUCCESS`;
- `MARK_ALL_READ_FILTER_SCOPE`;
- `MARK_ALL_READ_NO_JUMP_ON_FAILURE`;
- `MARK_ALL_READ_JUMP_TO_NEXT`;
- `STALE_SESSION_PROTECTION`;
- `PARTIAL_FAILURE_RECONCILIATION`;
- `COUNTS_REFRESH`.

The existing `markAllReadJumpToNext` behavior remains intentional. `MARK-ALL-UNDO-JUMP-01` may be reopened only with concrete current-runtime reproduction evidence.

---

## 9. Historical test debt and incidental findings (2026-10-22 snapshot; current dispositions are in Section 19)

> Record of 2026-10-22. Today: the short-article wording is in the phone apps' prompts too ([`SummaryText.swift`](../native/ios/App/Shared/SummaryText.swift) and the Android `SummaryText.kt`); highlights and notes sync opt-in across devices (#651/#652, [CHOICES_SYNC.md](./CHOICES_SYNC.md)) and Highlights can stand in the bars (#660).

- `HARNESS-UNDO-ID-01` was resolved by test-maintenance PR #36 (feature head `ef90eb733dbc6a26c0b85bcf33a9a866569a92b7`, merge `b65f6f88b0c27f049723714a5338527ffc92fa1a`); its focused list regression passed 29/29.
- `HARNESS-CODEBLOCK-SSR-01` is no longer open: PR #38 reports `CODEBLOCK_SSR_GATE=PASS` within the full Node suite on both main and candidate.
- **ARTICLE_CODE_BLOCK_CONTROLS_HISTORICAL_FAILURE — NOT_REPRODUCED IN THE LATEST BACKEND DIAGNOSTIC** (`PM_REPORTED`): at the pre-PR #91 baseline `d7c0fc8e…`, the focused `scripts/article-code-block-controls.test.js` passed 3/3 and `node --test scripts/*.test.js` passed 48/48. PR #91 changes only PWA runtime-cache code and harness, but the suite was not rerun at `de8b4645`; therefore `d7c0fc8e` is the exact evidence baseline, not the current `main`. Historical cloud-container failure remains unexplained: Vite SSR could not resolve named export `Select` from `@arco-design/web-react` inside `CodeBlock.jsx`; environment/toolchain sensitivity remains possible.
- The React 19 `element.ref` warning remains an incidental harness warning. Classify it as non-blocking backlog; no fix is claimed in this reconciliation.
- **LIST-NEXT-PAGE-01 — COMPLETED (2026-12-23):** lists asked for the next page only when their end came on screen, so every page (100 stories) ended in a wait. They now ask two screens before it. Measured with pages 700 ms away under touch flicks: about 1.4 s standing at the end over two pages before, 0 after, at 420 and 951 px (MOBILE-LIST-20 to -22). Home keeps asking at its end, because one page often does not fill it.
- **LIBRARY-SECURITY-01 — COMPLETED (2026-12-24):** the npm registry listed 8 published notices (4 high) against libraries shipped to the reader, and Dependabot opens no pull requests in this fork, so nobody had heard. None could be reached in the app: the two React Router notices need a server that renders pages, and `domutils` is left out of the browser bundle. React Router went from 8.4.0 to 8.5.5, `domutils` from 4.0.2 to 4.1.2, and Vite from 8.3.1 to 8.3.8 (its development server had a critical notice). Shipped libraries now have no known notice. `library-audit.yaml` asks again every Monday and on every change of the lockfile, and fails on a high or critical one. The new router also asks again for a screen whose code failed to load; before, that screen stayed broken until the app was reloaded. What is left (14 notices) is in build and lint tools that never reach a device.
- **OFFLINE-OFF-01 — COMPLETED (2026-12-23):** writing the storage record showed three faults in turning downloaded articles off, now fixed. Read and saved changes made while the server was out of reach were erased instead of sent; a copy turned off without a connection stayed on the device for good once the app was closed; and the copy held the user name, password and cookie of feeds that need them. The rules are in [`OFFLINE_STORAGE.md`](./OFFLINE_STORAGE.md) (OFFLINE-OFF-1).
- **OFFLINE-REOPEN-01 — COMPLETED (2026-12-24):** a story saved or read without the server, in an app closed before it could send that, looked unsaved or unread when the app opened online again: the lists loaded first, the change was sent when the app was idle, and nothing refreshed them. The app now sends what waits before asking for its first lists and counts; when the server takes more than 3 seconds it opens anyway and refreshes the screen after sending (OFFLINE-REOPEN-1 to -4). With nothing waiting, opening costs no extra request.
- **OFFLINE-SYNC-HOLD-01 — COMPLETED (2026-12-24):** while the copy was being refreshed, everything else about it waited for the server's lists. If the connection went at that moment, a story just saved or read showed as such but was not on the device until those requests gave up, and closing the app before that lost it; opening an article of the copy waited too. The lists are now requested without holding the copy: a change is on the device at once and ends that refresh, and the next one sends it first (OFFLINE-REOPEN-5). Found because OFFLINE-REOPEN-3 failed once in CI. Sending waiting changes does hold the copy, on purpose, so that an old value never reaches the server after a newer one; a server that never answers then delayed the rest, until OFFLINE-WEAK-SIGNAL-01 below. Still open: a refresh in one tab does not see a change that another tab saves meanwhile: the copy shows the old value until that change is sent, as before.
- **OFFLINE-OWN-CHANGES-01 — COMPLETED (2026-12-24):** a story opened with a connection and saved just after losing it was not saved, and nothing said so. Miniflux moves one time per article with every change; opening the story had moved it, and on sending the app took that for a change from another device, which wins over the one made offline. The same happened to the second of two offline changes when the connection went between them. The app now knows which articles it changed itself since the last sync and always sends what is done to them; what another device changed still wins otherwise. The copy also keeps what is done with a connection: a story read there no longer looks unread once the connection goes. Found by the review of OFFLINE-WEAK-SIGNAL-01; no test had shown it because the test server did not move that time (OFFLINE-REOPEN-6).
- **OFFLINE-WEAK-SIGNAL-01 — COMPLETED (2026-12-24):** offline reading only started when a request failed. With a weak signal, a Wi-Fi without internet or a dropped VPN nothing fails: the request just stays without an answer. Measured on a Mac, Chromium gives up after 75 seconds and WebKit after 5 minutes, and the app tried twice on opening and four times per list, so it stood on its opening screen for minutes with the articles already on the device, and a story read or saved then was lost if the app was closed. Now the app opens on its copy after 5 seconds, other screens turn to it in about 7 and then in 1, and a change left unanswered goes to the device after the same 7 seconds, at once when the server is known to be away or the app leaves the screen. Before giving up, the app asks the server for a sign of life, so a list that is only slow is still waited for. It also comes back by itself: before, only a new request, a return to the app or a notice from the browser made it try again. On coming back, the screen no longer waits for the images of the copy (OFFLINE-WEAK-1 to -4). This also closes the first point left open in OFFLINE-SYNC-HOLD-01: a new change ends the sending of the ones that waited, is on the device at once, and they go after it. Without downloaded articles nothing changes: the app goes on waiting. The rules are in [`OFFLINE_STORAGE.md`](./OFFLINE_STORAGE.md).
- **READER-MEDIA-WIDTH-01 — COMPLETED (2026-12-24):** with "Edge-to-edge images" on (off by default), a large photo was wider than the phone and lost about an eighth of itself on each side. Its size came from the Article width setting, a rule of 2024 from when that setting also set the column on phones. It now follows the reader's real width and is whole: from edge to edge, also beside the immersive reader's rail, where the text column is not in the middle (the strip the system keeps on the right stays free; between 481 and 768px the classic reader keeps its 10px side margins); inside a list, a quote or a table it keeps to its column. The invisible button over each photo had the same excess with the setting off, and an embedded player was 4px wider than the text; neither leaves the reader now. A story with a table of 12 columns, long code, a long address, a player and a video was measured at the priority sizes: nothing else leaves the column (READER-MEDIA-1 and -2). Text boxes with a fixed width would be cut, but Miniflux takes styles out before a story reaches the app.
- **CI-RANDOM-FAILURES-01 — COMPLETED (2026-12-24):** three checks failed at random on #536, a change of texts only; each had a cause. (1) OFFLINE-REOPEN-3 was a real fault of the app: OFFLINE-SYNC-HOLD-01 above. (2) NF-E02-5: the hint of a button stayed open for good, over the next button, when the mouse left in the instant between the hint's delay and its drawing. Only with a mouse: on touch screens there are no hints. It now closes (LIST-DATE-6). (3) The Docker gate of the summaries: its test backend said "completed" before the service had written its accounting and freed its only place, so on a slow disk the next test was refused with 503. It now says so afterwards. The fix of (2) is in `CustomTooltip`, which most hints use; the places that call Arco's `Tooltip` directly (some in Settings, the desktop sidebar button, the search syntax help, the clickbait badge and the marks on images) keep the old behaviour. (4) Found on #545: a scenario that ended while the app still asked for something failed after passing (`Response has been disposed`, NF-DISCOVERY-3-1); the shared base now lets go of the routes before it closes a page. Reproduced 5 times in 6 before, none in 6 after. (5) PROMINENCE-SRV-4 failed once on #545, not caused by it: the helper that leaves feed 1 for Starred and comes back waited only for the address, which changes before the list does. Going back in that instant leaves feed 1 mounted with its first seal, so the pairs from the server were never applied. Measured: back at once, 4 of 4 fail with the values of the CI run; back with Starred on the screen, 4 of 4 pass. The helper of PROMINENCE-AFF had the same gap. Both now share one, which goes to History (no part in prominence, so nothing is scored) and waits until the stories of feed 1 are gone. (6) **2026-12-25:** NF-E02-5 failed again, for another reason. In the trace the mouse went from the date button to Search in 196 ms, and a hint takes 200 ms to leave; the hint of the date button covers Search, and Arco keeps a hint open while the mouse is on it, so Search could not be clicked at all. It happened every time the mouse arrived in less than 200 ms, for a person with a mouse too. The mouse now goes through the hints of `CustomTooltip` (LIST-DATE-7).
- **PROMINENCE-WINDOW-01 — COMPLETED (2026-12-24):** the help of the story ranker for the lead story was lost on the first visit whenever the list was drawn again while the stories of the other sources were still loading; with 0.8 s of delay that is every time. The second drawing did not wait for the request in progress: it asked the ranker with the stories on the page only, which in the list of one source can never match, and nobody asked again when the others arrived. The help came one visit later. Now everyone waits for the same request, and one question goes out, with all the stories. A page that is already on the screen still never changes its layout. PROMINENCE-SRV-5; found while the cause of a random failure on #545 was looked for.
- **MOBILE-SCROLL-FLICKER-01 — CLOSED (2026-12-23):** the first report kept no recording, so the lists were measured frame by frame under touch flicks (four layouts, late images of unknown size). Three causes found. (1) Rows grew after their image loaded: fixed by #412, no case left. (2) The glass header (since #401) reserved its height in the middle of its opening animation, so every scroll back up moved the whole list 56px and eased it back: the reserve now keeps the open height (`MOBILE-LIST-18`). (3) Only 300px of rows were ready past the screen, and with a slowed processor a fast flick showed empty space 21 to 28 times per run: 900px brings it to 1 to 3 with the same opening time (`MOBILE-LIST-19`). Home, the open Duo and the reader do not flicker; the one case left is a code block in an article, which grows 49px when its full version loads (rare in news, not planned). Measured in Chromium; on the iPhone the evidence is daily use. The optional glass expansion is no longer blocked by this item, and still needs its own decision.
- **TABLET-HEADER-WIDTH-01 — CLOSED by PR #76** (PM review of PR #86; PR #76 is in current production ancestry, `PM_REPORTED`). Historical record preserved: an approximately 370 px header width with unused space was confirmed at 768×1024, 884×1104, 900×1100 and 992×1104 without overflow, and the earlier plan targeted NAV-VISUAL-01 / PR4 MEDIUM-RAIL; the PR #76 change to `Content.jsx` supersedes that plan.
- **LIST-RESUME-FIRST-01 — COMPLETED (2026-12-24):** "Resume list position" also showed when the saved place was the first story, where the list opens anyway: it led less than half a screen down, and pushed the list 56px down on every visit. It now shows only when the saved story is further down. Found through a CI failure (IMMERSIVE-7): that push made the test scroll more, and a list ignores taps while it moves and for 150ms after (virtua); the scenario now waits for the list to be still before it taps.
- **NF-0802 — COMPLETED (2026-12-25), chosen by the owner:** a word or phrase can be muted in one source only. In the menu of a story or of the reader, "Mute source or word…" now asks what to mute, the whole source or just a word; Settings › Reading & gestures has "Mute in" beside the word, with all sources or one. Before it is turned on, the reader is told how many of the 50 latest articles of that source it would hide, with the first three titles, by the same rule the lists use. It is a mute like the others ([`MUTES_STORAGE.md`](./MUTES_STORAGE.md)): kept on the device, for 1 day, 7 days or until undone, listed in Settings and in "View or undo" of the list, and never applied to Starred or History. Nothing is marked read, deleted or written to Miniflux; permanent rules stay the block and keep rules of Miniflux, per source. Folders are not offered: the headlines Home keeps do not say their folder. The dialog also keeps its title and buttons in view on a short screen, where a long text pushed the buttons out of it. Scenarios NF-MUTE-3 to -6.
- **NF-0803 — COMPLETED (2026-12-25), chosen by the owner:** several stories go to another app at once. "Select" in a list, a tap on each story, "Share": the share sheet of the system opens with the title and the link of each one, in the order of the list. One story goes as a link, like the Share of an open story. Where there is no sheet the button says "Copy links" and copies them; where the sheet does not open, the links are copied and the reader is told. Nothing is sent or kept by NewsFlux, and the selection stays, so the same stories can be marked as read next. The selection had only taken unread stories: it now takes read ones too and works in History; "Mark as read" acts on the unread ones. While selecting, a tap on the story selects it (it used to open). The bar has two rows on phones instead of three (one on the open Duo, with nothing on the fold), and its buttons, 32 and 36px high in wide windows, are 44px everywhere. Scenarios SHARE-SELECTED-1 to -6. With the setting that opens stories at the source, the row would still have opened the browser in the phone apps; while selecting, a story is therefore no link at all. The iPhone app takes a text without a link of its own since #564, which goes to the phones with the same app version as this; where the app refuses it, the links are copied instead (tested with a stub, not on a phone).
- **NF-0805 — COMPLETED (merged #569, deployed 2026-12-25), chosen by the owner:** highlights and notes in the reader. In an open story, select a passage and tap "Highlight" or "Note". Marks are amber (the Saved colour), and a passage with a note also has a dotted underline. A tap on a mark opens a sheet with the passage, the note (saved as it is typed), Copy, Share (passage, title and link, never the note) and Delete with Undo. The More menu of a story shows "N highlights" and lists them; the page `/highlights` lists all by story, newest first, with search from 13 items and a Markdown export. Sources shows "Highlights & Notes" under Views only when there are highlights. The settings backup carries them, and an import adds to what is there. Storage rules are in [HIGHLIGHTS_STORAGE](./HIGHLIGHTS_STORAGE.md): on the device only, per account, limits of 1,000 highlights and 4,000 characters, nothing sent to the server. Each device keeps its own list: the iPhone app, the Fold app and the site do not share it; the backup moves it. There is no entry in the bottom bar or the desktop sidebar yet. On the open book, the selection buttons and sheets stay on the right page, and `/highlights` is two columns with the crease between them. Fixed in the same branch: on the open book, a story opened from the Catch up spread stayed hidden behind the spread; the spread now steps aside while a story is open. Merged in #569 and deployed on 2026-12-25; the owner confirmed the deploy.
- **FLIT-01 — DEPLOYED 2026-12-25 (PR #571, main `b21593b8`):** on 2026-12-25 the owner sent about 36 screenshots of the app Flit as inspiration, and said its design logic (controls and layout that adapt to each posture of a folding phone, a magazine feel) should appear in the whole app and not only in Catch up; a feed showing one story at a time is not wanted. A sweep of every screen found that only Catch up has the full magazine treatment; the other screens have it in part. The owner was shown three prototype pictures of the reader (today, A, B) and chose arrangement A. Arrangement A (PR #571): under the headline, the source and the folder are two tappable chips (to the source's list and to the folder's list), with author, date and reading time on the line below; in the immersive reader's bottom bar, Save is a labelled pill ("Save" / "Saved") at the trailing end and every other action stays in the bar; the text fades softly behind the bar. The side rail of wide readers is unchanged. Scenario contract 142 → 143. Not chosen: arrangement B (the reading sheet and More in a pill at the top right, only two round buttons and Save at the bottom). The photo header for the lists of one source and one folder came later, as FLIT-04. Arrangement A (PR #571) is live since the deploy of `b21593b8` on 2026-12-25, and was seen the same day in the app on the Z Fold 8 (1.5.8).
- **NF-0602 — COMPLETED (verified 2026-12-25):** "Brief me", the briefing by AI under the Essentials, had shipped in #383, but the task list still had it as planned and its failures were only tested in parts. Two scenarios now run in the AI suite of CI: every failure is said in the panel, and the briefing can be asked for again, while the Essentials stay as they were, and a story can be read while the briefing is written. No app code changed. With it Sprint 6 is closed. Of the numbered items, NF-0802, NF-0804 and NF-0805 wait for a choice of the owner, NF-0905 for two weeks of reading data and his approval, and NF-0002 for its own hold.
- **AT-REST-01 — COMPLETED (2026-12-24):** the wheel at the end of a list turned from the moment the list opened, thousands of pixels below the screen, and a page with an endless animation is drawn all the time. Measured in Chromium at 420px, 5 seconds with "All" open and nobody touching it: 301 frames before, none after. Home, every list and the story opened from one had it, because the list stays behind the story. The wheel now turns only while the next page is on its way. AT-REST-1 looks for any endless animation on five pages at rest, and AT-REST-2 checks that the wheel still turns when it should. The first-time guides (app tour, reader) move on purpose and are not part of it.
- **TOUCH-SIZE-01 — COMPLETED (2026-12-24):** the controls found by one sweep of the app that answered in less than 44px on a touch screen: Brazil / World in Discover (38px), the two switches of Home tools (24px), "Choose folders" (32px), "Show the tour again" and "Show again" (28px) in Settings, and the page field under the list of sources on wide screens (40px). The switches and Brazil / World look the same; only the area that answers grew. TOUCH-SIZE-1 (420 and 951) replaces the check by hand: it goes through Home, All, Sources, Discover, a story, Home tools and every Settings tab but the shortcuts, and measures each control by what is really under the finger. Not covered: names in a line of text (the sources table on wide screens), the login page, menus and the dialogs opened from a list.
- **PLAYER-ICONS-01 — COMPLETED (2026-12-24):** the player of videos and podcasts asked `cdn.plyr.io` for the drawings of its buttons whenever it started in a newly opened app, and for a blank video each time a story with a player was left. The device kept the drawings after the first answer; where that site was never reached (blocked at home, or no network at the first video) all the buttons were empty: play, volume, full screen. The drawings now come with the app, in the code that loads with the first player, and nothing is asked of that site (READER-VIDEO-2, seen failing on the code before for both reasons). `scripts/reader-media-01a.test.js` keeps them equal to the ones of the installed Plyr. The comment in the two Caddyfiles that lists `cdn.plyr.io` for a narrower policy is out of date; it goes with their next change, because the live file is pinned by hash.
- **READER-BLUESKY-VIDEO-01 — COMPLETED (2026-12-24):** a feed of Bluesky brings a video as its thumbnail, and the reader puts the player there. When that thumbnail was the first photo of the story, the immersive opening took it and the text left it out as already shown, so the video could not be played. The opening still shows it, and the player keeps its place in the text. A thumbnail alone inside a link is as before (no player). Found while writing the first scenarios for streamed video (READER-VIDEO) and for the full-screen photos (READER-PHOTO: opens whole, next and previous, zoom, closes at the photo seen last), which come before the updates of hls.js and yet-another-react-lightbox (UPSTREAM-MAINT-01).
- **FLIT-02 — DEPLOYED 2026-12-25 (PR #578, main `3e4594eb`; site at `083e2d5f`), Home beside the story on the open iPhone Duo:** decided by the owner on 2026-12-25 after seeing a prototype: with the Duo open in landscape a story opened from Home shows split first, Home on the left page and the story on the right one, as the lists already did; a Full screen button in the reader gives the story both pages; held upright the story opens full screen. Until now the story always covered Home. The button is offered wherever a story opens split on the open book (Home and lists, immersive and classic reader), lasts until the story is closed, and becomes "Split view" while it is on. Home beside a story is one column; the tapped story stays under the finger when Home changes from two columns to one, and closing the story returns to the exact place it was opened from, if Home was not scrolled meanwhile. In full screen the text crosses the crease, by the owner's choice (exception recorded in `DESIGN.md`, section 7). Home on the Fold held upright and half folded (pages of about 308 px) is not split. Found by the review and fixed with it, in the lists too, where it was already live: with "mark read on scroll" on (off by default), the change of columns moved stories above the window without a scroll and marked them as read. Tests: `DUO-HOME-1..7`, `DUO-HOME-8-home` and `DUO-HOME-8-list` in WebKit; scenario contract 144 → 145. Not checked on a real Duo yet; the apps get it with the next app build, not with a web deploy.
- **FLIT-03 — DEPLOYED 2026-12-25 (PR #579, main `e1bab1df`; site at `083e2d5f`), Catch up beside the story on the open iPhone Duo:** the owner was asked how a story of Catch up should open on the open Duo (split like Home, as a book with photo and headline on the left and the text on the right, or full size as it was) and chose split. Until now it opened full size with the text across the crease. The two-page spread gives way to one page on the left, next to the navigation rail, and the story opens on the right with the same Full screen button as Home and the lists. The page on the left is the page of the open story, marked with a frame; it still turns (a forward turn marks what it leaves as read, with Undo), opens another story, and follows the reader to the next one. Closing the story brings the spread back to the place it was opened from, or to the page turned to. Held upright nothing changes. Tests: `DUO-CATCH-1..5` in WebKit; scenario contract 145 → 146. Not checked on a real Duo yet.
- **FLIT-04 — DEPLOYED 2026-12-25 (PR #583, main `8ca4d5f8`; site at `4af21f40`, apps 1.5.11), a cover for the lists of one source and one folder on phones:** decided by the owner on 2026-12-25 after seeing pictures (today, and with the cover). The photo of the first story opens the list from the very top of the screen, behind the clock and the header, with its headline on the faded end; the list stays a list, and on the iPhone Air the stories after it move up about 160px. In the list of one source the favicon stands beside the name in the header and the stories no longer repeat either; in folders they do, because the source varies. No large photo in the first story, no cover: neither an enlarged icon (many sites offer only small ones) nor the source's colour takes its place. The header has no glass over the photo, only a veil of the page's own colour that keeps the smallest text at 4.5:1 over a white photo in the dark theme and a black one in the light theme. Editorial appearance only; the wide windows keep the hero they already had. Tests: `LIST-COVER-*` (11); scenario contract 147 → 148. Not seen on the phones yet.
- **NOT-NEWS-03 — DEPLOYED 2026-12-27 (PR #623; site at `53d0fa9d`, apps 1.5.17), Home and Catch up without what is not news:** the same rule on the two pages that choose what to show. An offer, a lottery draw, a tutorial, a paid piece or bait is no longer an Essential, a Highlight, a story of the day's band or a page of Catch up; the next news takes its place. All of them wait in one closed row after the last story of Home and under "You're caught up", with the reason and "This is news", still unread: turning the pages of Catch up no longer marks them as read. A kind the reader keeps in place with a label is in Latest or on a page with that label, never in prominence. With nothing else unread, Home says so and shows the row open. On the open Duo Catch up's row is on the left page, clear of the fold. Tests: `NOT-NEWS-12-420` to `NOT-NEWS-18-420`; scenario contract 168 → 169. Details in [What is not news](design/not-news.md).
- **NOT-NEWS-02 — DEPLOYED 2026-12-27 (PR #621; site at `53d0fa9d`, apps 1.5.17), the app learns from the corrections:** the owner's choice of 2026-12-27 ("with the option of using ML from the wrong classifications I point out"). With "Learn from my corrections" (Settings › Reading › Outside the news, on by default) a small model trains on the device, in some milliseconds, from the types the reader set and the stories of the same source left alone. It starts after five corrections, takes effect when a list loads, works both ways, and always says why: "Like 6 you corrected in this source: “/finds/”". "Forget" starts over, with Undo. Measured on 90 sites, 125 corrections take what the rules miss from 31% to 27%, with news wrongly set aside at 0.8%; the first dozens change little. Tests: `NOT-NEWS-11-420`, `learn.test.js`, `notNewsLearningState.test.js`; scenario contract 166 → 167. Details in [What is not news](design/not-news.md).
- **NOT-NEWS-01 — DEPLOYED 2026-12-27 (PR #615; site at `53d0fa9d`, apps 1.5.17), what is not news leaves the way of the reading:** the owner asked for the feed to be cleaned of items that are really ads or bait dressed as news (lottery results, shop offers, tutorials made for search engines) and chose: gather them at the end, for every kind. The app now tells five kinds apart by rules it can explain (Sponsored, Lottery, Shop offer, Tip or how-to, Clickbait), on the device and in both languages, and puts them in one closed row after the last story, "Outside the news · 6". Each says why it is there and has "This is news"; a story's menu, its label and the multi-select bar set the right type, with Undo. Settings › Reading › Outside the news chooses, for each kind, the end of the list, its place with a label, or hidden. Nothing is marked read by itself, Starred, History and search are never touched, and none of them opens a page of the magazine. On 39 sites the rules had never seen, 51 of 56 items set aside were right and 5 of 648 news were wrong (their cause is fixed). It replaces the "Clickbait" label, which was wrong far more often than right (of 80 labels, 28 were on news and 1 on clickbait), and "Hide clickbait". Lists of a source, a folder, Today and All; Home and Catch up come next, and learning from the corrections on the device (NOT-NEWS-02). Tests: `NOT-NEWS-*` (10); scenario contract 162 → 163. Details in [What is not news](design/not-news.md) and `research/not-news/REPORT.md`.
- **SAME-STORY-01 — DEPLOYED 2026-12-27 (PRs #614, #618, #619 and #622; ranker and site at `53d0fa9d`, apps 1.5.17), the same story across sources:** the owner reads source by source and still meets the same story in each one. Decided by the owner: in the list of each source, a story that also ran elsewhere says so and names where; read once, it is read in all of them, with one Undo. **Server (PR #614):** the ranker keeps an index of the account's stories that are the same across sources, from titles alone and with the models already on the server. **Card and sheet (PR #618):** the grey "Hide 1 duplicate" strip and the "+N repeats" line, which the owner found very badly designed, are gone. The card says "Also in 2 sources" on the line of its reading time, with the icons of the sources, and never gets taller; a tap opens a short sheet over the list with one line per version, and the list neither grows nor moves. Copies from the card's own source are in "Other versions" of its "…" menu. A copy opened from the sheet keeps its card marked in the list, and previous and next go on from there. **List and index (PR #619):** the list of one source asks the index about the loaded stories, by id and with no title sent, so the card also counts the copies that are not loaded; the sheet fetches each of them while it is open, and one that no longer exists leaves it. The rule was measured on three sets of headlines judged by hand, two of them never used to choose its cuts at first: 312 of 322 pairs right. The second and third showed two weak points, both fixed here: a source that covers one subject for days gives no copy, and stories more than 18 hours apart must say nearly the same. Without the ranker, or with it stopped, the list stays as it was: only the copies the app finds among the loaded stories. **Read together (PR #622, main `cda4b031`):** a story marked as read, by a tap, a swipe, a selection or a whole source, takes its unread copies in the other sources with it, and whatever brings it back, Undo included, brings back the copies it took; the counters follow, a star never changes, and a whole source says how many copies went along. What the card says is exactly what is read together. Without a connection the index is asked once there is one, and what nobody could tell at once is asked again each minute while the app is open. Settings › Reading turns it off; it is on by default. The index lives in the ranker's memory: each new version of the ranker starts it over, and the labels of older stories come back over some hours. Tests: `SAME-STORY-*` (6), `FEED-MAG-beside-copy`, `SAME-SERVER-*` (5), `SAME-READ-*` (4) and `NF-E01-DUP-14`; scenario contract 164 → 166 and 167 → 168.
- **FLIT-05 — DEPLOYED 2026-12-25 (PR #586, main `4af21f40`; apps 1.5.11), Settings on the open Fold and Duo:** Settings there was a small dialog with up to nine tabs in two rows, a desktop form. It now fills the window. On the Fold held upright the list of categories opens one page at a time, as on phones; on the Fold on its side, and on the open Duo, the list stays on the left and the category opens on the right, with nothing on the crease. Turning the device keeps the open page. A search result opens beside the results. The desktop dialog is as it was. Fixed on the way: the longest font name was cut in its selector on the closed Fold and Duo; the pickers of the bottom bar and of the list buttons had their title far below their first row; the table of sources gave a column to addresses cut to a few letters (it is gone under the desktop width); and the search of Settings did not find Pure black or Story triage. Tests: `SETTINGS-PANES-*` (7) and `DUO-BOOK-3` in WebKit; scenario contract 149 → 150. Not seen on the phones yet.
- **UNDO-STAY-01 — DEPLOYED 2026-12-27 (PRs #617 and #620; site at `53d0fa9d`, apps 1.5.17), a permanent Undo in the lists:** the Undo that showed for a few seconds after a bulk mark as read now has its own button in every list, always in the same place and dim while there is nothing to undo. It keeps the last bulk mark until it is used, another one replaces it, or the session changes. Rules in `DESIGN.md` §5.3; scenarios UNDO-STAY-*.
- **LIST-NAME-01 — DEPLOYED 2026-12-27 (PR #616; site at `53d0fa9d`, apps 1.5.17), the source's name stays in sight:** on wide windows, once the title of a list has scrolled away, its icon and name stay in the bar at the top, never cut, and a tap goes back to the start. Phones already kept the name in their floating header. Rules in `docs/design/list-views.md`.
- **DUO-SETTINGS-01 — DEPLOYED 2026-12-27 (PR #612; site at `53d0fa9d`, apps 1.5.17), Settings and lists on the open iPhone Duo, and the learning switch:** on the open Duo the rows of Settings squeezed text and control into two narrow columns, and "Mark all as read" left the list's bar while a story was open beside it. Away from home, "Learn from my reading" could not be turned on, because its check went without the account key; it now carries it.
- **DUO-MESSAGE-01 — DEPLOYED 2026-12-29 (PR #626; site at `ee0b100c`, apps 1.5.18), passing messages clear of the iPhone Duo's strip:** a message at the top ("Your server did not answer…") ran the full width of the window, so on the Duo its end was under the clock's strip and, on the open phone, its middle was on the crease. It now stops before the strip and, on the open phone, sits on the right page. Scenario DUO-STRIP-message.
- **CHIPS-FADE-01 — DEPLOYED 2026-12-29 (PR #627; site at `ee0b100c`, apps 1.5.18), Catch up's row of categories shows that it goes on:** the row fades at the edge while more categories are hidden there, but it only watched the ones present when the page opened, and Catch up opens with "All" alone. With "Hide unread numbers" on the fade did not come until the row was scrolled, and a name was cut flat at the edge of the screen; otherwise it was missing now and then. Scenario AUDIT-SET-S5-catch-up.
- **MARK-ALL-PHONE-01 — DEPLOYED 2026-12-29 (PR #630; site at `ee0b100c`, apps 1.5.19), Mark all as read beside Undo on phones:** on the iPhone Air, the closed Duo and the closed Fold, Mark all as read was only in the list's More menu. It now has its own button in the header's second row, before Undo, the two right under Search and More. Neither moves when a list is marked: Undo no longer grows into a pill with its word, which would have landed under a second tap. The count and its time give up words where the room is short ("18 unread" and "44 min ago", then "18" and "44 min"), never digits. The menu keeps the item, for when that row is folded away. Rules in `DESIGN.md` §5.3 and `docs/design/list-views.md`; scenarios MOBILE-LIST-23 to MOBILE-LIST-27.
- **ANDROID-BUTTONS-01 — DEPLOYED 2026-12-30 (PR #632; apps 1.5.19), defect seen by the owner on the Fold:** with the phone's three buttons, or the taskbar of the open Fold, the lists, Home, Sources and Settings were drawn under them: only the open story kept clear (READER-CLOCK-BAND-01). In the Android app every page, sheet and message now ends above the system's own buttons, at the bottom or at the side of a phone on its side; the strip behind them has the page's color, the reading theme's or the photo viewer's black. A gesture line has no buttons: the page still runs under it to the edge. Second defect in the same place: after a turn or a fold the icons of the bars went back to the phone's own theme, white on a light page. Proven in the emulator, open and closed, in the two kinds of navigation, with the keyboard and in both themes; `SystemButtonsTest` and `system-bars.test.js`.
- **NEXT-SOURCE-01 — DEPLOYED 2026-12-30 (PR #633; site at `9ed018b0`, apps 1.5.19), chosen by the owner from the blind audit of 2026-12-29:** at the end of a source there was no way on: the reader went back to Sources and looked for the next name, and an empty source said "You're all caught up" with unread stories everywhere else. A button now names the next source, or folder, with unread stories and how many it has, under the last story and in the empty list, also right after "Mark all as read". It only goes with a tap; the setting that jumps by itself after marking all stays as it was, off. Scenarios NEXT-SOURCE-1 to -9.
- **HIGHLIGHTS-STAY-01 — DEPLOYED 2026-12-30 (PR #634; site at `9ed018b0`, apps 1.5.19), a story of Highlights keeps its place once it is read:** when Essentials shows a story that Highlights had chosen, an unread story of Latest takes the free place. It was chosen again at every change, among the ones still unread: opened or swiped as read, it left Highlights for Latest and another one came in, so the page had changed when the reader came back. The choice is now made among what was unread when the order was made. Older than HOME-REFRESH-01; found by its second review. Scenario HOME-REFRESH-16.
- **AUDIT-LISTS-01 — DEPLOYED 2026-12-30 (PR #635; site at `9ed018b0`, apps 1.5.19), five quick fixes of Home and lists from the blind audit of 2026-12-29:** (1) with the text at 200% the header of Home and the phone header of the lists no longer overlap or cut anything: Home measures its own line and lets the time, the date or the page's name give way whole; (2) after a search, a pill says what was searched, with a cross to clear it; (3) on the open iPhone Duo the search opens inside the list's page, not across the fold, and "My views" is only explained when there is something to save; (4) the rail's "Mark all as read" goes dim with nothing to mark, by the same rule as the phone's; (5) when a refresh of Home fails, the age of the news stays and the failure is added to it in words. Rules in `DESIGN.md` §5 and `docs/design/list-views.md`; scenarios AUDIT-LISTS-1 to -11.
- **AUDIT-READER-01 — DEPLOYED 2026-12-30 (PR #636; site at `9ed018b0`, apps 1.5.19), the other five quick fixes of the same audit:** (1) the summary sheet keeps "Read the article" and "Save" whole at its foot, at any text size, and only its text scrolls; (2) a Catch up page holds only whole cards, no longer cut above the pager; where the lead lies across the page the other cards share the whole row and its excerpt gives way before a story does, so long headlines do not empty the page, and neither the footer, a late font nor a refresh cuts the pages again under the reader; (3) Settings › Sources follows the width of its own pane: on the open iPhone Duo and Fold each source is a row, with 44px targets; (4) one icon for "Mark as read" (a circled check), one for "Mark as unread" (a dot) and one for "Mark all as read" (a check), with no red cross in the reader; (5) Catch up is a book everywhere, no longer the circled check. Scenarios AUDIT-READER-11 to -16, contract 176 → 177; rules in `DESIGN.md` §5.3 and `docs/design/morning-edition.md`.
- **FOLLOW-STORY-01 — MERGED 2027-01-02 (PR #679), the server's part of following a story (blind audit of 2027-01-01, batch F):** The ranker's index already knows, for a week, which headlines of different sources speak of the same thing. Asked about a story the reader follows, it now answers with what came after it, from any source, in order of time: a strong link to a piece already gathered, or two rare words in common with the first headline. No model runs and nothing is kept. Measured on two sets of real headlines judged by hand: 199 of 287 later pieces found, 5 wrong. Same address as the copies, so the proxy does not change. The screens and the phones' notice come next; until then nothing asks for it.
- **LIST-RETURN-01 — MERGED 2027-01-02 (PR #679; apps 1.5.24), a list that comes back no longer jumps:** Going back to a tab, or folding the phone, puts the story at the top back at its height. In most returns one frame was up to 78 px away, at times after the list was already on screen, because the virtualizer repeated an older jump while it measured the rows. Counted over 12 returns: 11 with a wrong frame before, none now.
- **SETTINGS-GROUPS-01 — MERGED 2027-01-02 (PR #678; apps 1.5.24), settings in three groups (blind audit of 2027-01-01, batch E):** Settings now has three groups, Appearance, Reading, and Sources and sync, in the same order on every screen. Every choice made before is kept; only the place of each control has changed. Settings opens from a list, a story or Home on the page that holds the control, and its search finds a page by its group or its old name and takes the reader to the control itself. Phones, folds and the desktop window show the same list and the same pages. This change also sets the version of the apps to 1.5.24 (31).
- **LISTEN-QUEUE-01 — MERGED 2027-01-02 (PR #677; apps 1.5.24), a queue of stories to listen to on the phones (blind audit of 2027-01-01, batch F):** On the phones the reader can line up stories to be read aloud, one after the other, from a story's menu, from a selection, or from a list's menu. The title on the player's bar opens the queue, where the reader can go to a story, open the one being read, or remove any other; the queue holds at most 30 stories and never adds one twice. A source set to always get full text has its full text fetched before its story joins the queue. The website has no player, so none of this shows there.
- **LIGHTER-LISTS-01 — MERGED 2027-01-02 (PR #676; apps 1.5.24), lighter lists, and two tabs that agree about offline reading (blind audit of 2027-01-01, batch E):** Lists, stories and the first opening now do only the work they need. The video player, HLS and code colours load when first used, which makes the site 18 % smaller to install (1.63 MB to 1.34 MB compressed). A list read without a connection takes under 1 ms instead of 21 ms with 1,000 stories. A tab that reads the offline copy sees what another tab of the same account marked as read or saved. The build fails when either total grows more than 5 % over today's.
- **SUMMARY-LINKS-01 — MERGED 2027-01-02 (PR #675; apps 1.5.24), a point of the summary leads to its paragraph (blind audit of 2027-01-01, batch F):** In the summary of an open story, a quiet arrow at the end of each point takes the reader to the part of the story it comes from. Tapping it closes the summary, brings that paragraph to a quarter of the screen from the top and tints it for two seconds, and the place is saved like any other reading place. The arrow appears only when the paragraph is found without doubt, so a point may have no arrow, but never a wrong one. Summaries made by the phone itself cite no paragraphs, so they have no arrow. The service needs no change.
- **READING-PLACE-01 — MERGED 2027-01-02 (PR #674; apps 1.5.24), a story's place follows the reader to another device (blind audit of 2027-01-01, batch F):** For readers who share their choices between devices, a story left halfway on one phone opens at the same line on the other, and nothing is asked or shown. A story finished on one device starts from the top on all of them. The twenty most recent places travel with the choices already shared, and each place names its line by its words, not by pixels, so it works on screens of any width. With sharing off, nothing is sent. When two readings clash, the device clocks decide the order, so a device an hour ahead wins for that hour.
- **SAVE-PAGE-01 — MERGED 2027-01-02 (PR #673; apps 1.5.24), save a shared page, or follow its source (blind audit of 2027-01-01, batch F):** Sharing a page to NewsFlux now offers Save beside Follow source, so a single page can be kept in the Saved list. The sheet shows the page's title, site and address, and Save reports whether the page was Saved, Already saved or Saved without its text, with an Open button. If the page cannot be saved, the sheet stays with its address and says why, with Try again when there is no connection. The pages go into one source of the reader's own Miniflux, Saved links, which is created paused on the first save. It works from the share sheet of both phone apps and from the installed site.
- **LISTS-PLACE-01 — MERGED 2027-01-02 (PRs #670, #671 and #672; apps 1.5.24), lists keep their place, and phone notices say what is true (blind audit of 2027-01-01, batch E):** Each tab keeps its place: coming back to a tab finds the same list at the same height, for up to eight tabs and 30 minutes of the same session. A tap on the tab the reader is already on goes to the top of its list, and Back holds after a footnote in a story. On Home, the person icon opens the same menu as on Sources, Home scrolls under the bar on phones, and the magazine keeps a pair of stories side by side only when it is at least 17em wide. The notice of no connection shrinks to a cloud mark on the bar after five seconds. The Android daily notice names the newest unread stories, and the iPhone keeps its last check time when the reader signs in again with the same account.
- **SMALL-LEFTOVERS-01 — MERGED 2027-01-02 (PRs #668 and #669), documents that say what is true and a few leftovers (blind audit of 2027-01-01, batch G):** the heads of the documents point at the newest entry, dated records keep their text with one line above them, and what never ran in this repository is gone (nine workflows and the root compose file of the upstream project). The notification service waits for Miniflux when the server boots instead of exiting and starting again. The rate limit and the client address of two services exist once. Not done on purpose: the WallHop action stays, as it is in use on the live site (the audit had taken it for dormant); the price helpers of the summary service stay, as they guard the spending when the gateway does not report a cost.
- **STEADY-UPKEEP-01 — MERGED 2027-01-02 (PRs #664 to #667; the phone part goes in apps 1.5.24), upkeep that looks after itself (blind audit of 2027-01-01, batch D):** the weekly library check covers the Python services and the ranker installs from a locked, hashed list. The browser tests run in six parts that end within three minutes of each other, and a test that freezes says where the page stood. A deploy that fails its health check brings the former version back by itself and says so, and every service has a ceiling of memory, processor, processes and log. The phones keep a short record of what went wrong in the background (Settings, one note per run, no titles or addresses), which the reader can read, share or erase.
- **NEWS-CONNECTOR-01 — MERGED 2027-01-02 (PR #656), not published: a read-only connector for questions about the news.** An assistant the reader authorizes can ask for the latest stories, the sources, one story's text and a search. It writes nothing, in Miniflux or in the reader's choices. Publishing it needs its own address, a key and a proxy that waits for complete headers, and a reading-signals service with the read-only exchange. Service and contract: `services/news_mcp/README.md`.
- **MAGAZINE-ALL-01 — MERGED 2027-01-02 (PR #663; apps 1.5.23), All and Today are a magazine (owner's decision of 2027-01-01):** in the Editorial layout they look like a source or a folder, and every card names its source; Saved, History and search results stay a list. Also, in every magazine: both columns of the open iPhone Duo end together after the app folds repeated stories, and the header and notices stand on the cover at any width. Design: `docs/design/FEED_MAGAZINE.md`. This change also sets the version of the apps to 1.5.23 (30).
- **FIND-AND-CLEAR-01 — MERGED 2027-01-02 (PRs #658 to #662; apps 1.5.23), finding and clearing (blind audit of 2027-01-01, batch B):** search looks at every story, read ones too, and a date range means the days of the list on screen; "Mark all read and go" at the end of a source marks it and opens the next one, with "Next" left as it was; the lists say what Mark all and Undo did; the mute window opened from a story asks whether the word counts in that source or in all; "Always get full text" is in the story's More menu; lists keep loading after a slow answer of the one before; Highlights can stand in the bars, and nine items fit the closed Duo on its side; a quick tap on the open Duo leaves the list in place.
- **KEEP-CHANGES-01 — MERGED 2027-01-02 (PRs #655 and #657; apps 1.5.23), nothing waiting is lost (blind audit of 2027-01-01, batch A):** a change the server refuses is told apart from one that only failed on the way; one that fails no longer holds the ones behind it on the phones; a server that refuses the key does not erase what waits; an export that was not saved says so; the notifications service backs up its data every day, and tests prove that the backups of both services come back. Open: a copy of the services' data outside the server.
- **CHOICES-SYNC-01 — DEPLOYED 2027-01-01 (PRs #651 and #652, main `4fe5ed68`; apps 1.5.22), the reader's choices on every device (owner's decision of 2027-01-01, notes included):** muted words and sources, My views, pinned sources and their colours, More and Less on Home, highlights and notes pass between the apps and the site through the reader's own server. Off until turned on, in each device, in Settings › Offline & data › Your devices; text size, layout and bars stay per device. Joining never deletes: the two sides are added together; after that the later choice stays, deletions included. "Erase my choices from the server" deletes the server's copy and every device keeps its own. Two halves: the service (PR #651; second database in the reading-signals service, no new container) and the app. Decision and contract in ADR 0006, the app's side in `docs/CHOICES_SYNC.md`; both halves replay the same examples (`services/reading_signals/tests/choices_contract.json`). Reviewed by two other model families; what they found is fixed and under test, among it: an answer from before sharing was turned off or erased changes nothing, a change made while a device joins counts, and what the server itself sent never passes for a change made here. Scenarios `CHOICES-1` to `-8`, contract 189 → 190. Needs three deploys: service, Caddy route and site; an app in front of an older server says so and stays off. This change also sets the version of the apps to 1.5.22 (29).
- **RAIL-WORDS-01 — DEPLOYED 2027-01-01 (PR #650; site at `1e2809f2`, apps 1.5.21), the names under the rail's buttons with larger text:** with the reader's text at 200% the names under the buttons of the list's rail and of the open story's grew with it, broke in the middle of a word and ran over the next button. They were meant to stay at 12px, like the names of the navigation rail, but the build turns a bare pixel size into one that follows the text; they are now capped, as the bottom bar's are. `LIST-WORDS-B` now also measures the rail at 200%. This change also sets the version of the apps to 1.5.21 (28).
- **FOLD-PLACE-01 — DEPLOYED 2027-01-01 (PR #650; site at `1e2809f2`, apps 1.5.21), a list keeps the reader's story when the phone folds or unfolds (left open by AUDIT-REST-01):** measured on the iPhone Duo and the Z Fold 8, in the four layouts, almost every fold left the story somewhere else (up to 1458px away) and each further fold added its own error, because the place was noted by the first row with any pixel in sight. The list now notes the first story whose headline is whole below the pinned bar, and its height there; puts it back while the new rows are measured, half a second at most and never against the reader's finger; and keeps it through fold after fold until the list is scrolled. In the 118 cases measured again the headline stood at the same height after one fold, and after folding back. On two columns another story may stand beside or above it. The top of the list, a window that only turns and an open story behave as before. Code in `src/utils/fold-place.js`; rule in `docs/design/list-views.md`; scenarios `FOLD-PLACE-*`, contract 188 → 189. Measured with simulated folds in Chromium; not seen on the phones yet.
- **MEASURED-01 — DEPLOYED 2027-01-01 (PR #649; site at `1e2809f2`, apps 1.5.21), doubts of a code reading settled in a browser (leftovers of the audits of 2026-12-21 and 2026-12-29):** twelve doubts that reading the code could not settle were measured on the sizes of the owner's phones. Two were real and are fixed: (1) a story read without a connection was counted as unread again in the offline copy, because the sync that follows a reconnection kept the numbers loaded before it; it now asks the server again. (2) In Catch up the shadow of the cards was cut in a straight line at both sides of the page; it is now no wider than its card. Also, the scenario of the model list that always failed on a Mac now passes: its scrollbars have no width there to press. Measured and not a defect: the letter of a source without an icon (8.9:1 at least), the words when the server limits requests, the notice that a story changed after its summary, the summary sheet at 320px with text at 200%, and the last line of a story under the pinned bar. Left as they are: a faint seam beside the camera of the closed Duo in the light theme (1.13:1); the magazine's page that ends before the crease (6px and 18px at its sides); read stories that leave Home when the connection returns, as with any refresh. **Open, rare:** the speeds menu of a video that a source puts inside a table is cut by the table's box (the menu would have to be placed by script). Tests: `MEASURED-SHADOW`, `MEASURED-COUNT`; scenario contract 187 → 188.
- **WORDS-01 — DEPLOYED 2026-12-30 (PR #645; site at `c252916d`, apps 1.5.20), one word for each thing (blind audit of 2026-12-29):** a story was also an article, an entry and an item; a folder was a category; the reader met "Miniflux", "gateway", "operator" and "snapshot" on ordinary screens. Every text of the interface now follows the word list of `DESIGN.md`, in both languages, and `src/utils/words.test.js` fails when a retired word comes back (the few exceptions are listed there with their reason). With it: the reader's list of models says "Available" or "Not available now" and a price, or that the price is not confirmed; summaries with a Shortcut are offered only on Apple devices; the menu of a story has the most used actions first; Settings › Sources stays a table for screen readers when a narrow pane draws it as rows; and the longest page name in the footer of Catch up is measured for each folder, also when names differ only by a number. Scenario contract 186 → 187.
- **LIST-WORDS-01 — DEPLOYED 2026-12-30 (PR #644; site at `c252916d`, apps 1.5.20), nobody has to guess what a number or a button means (blind audit of 2026-12-29):** (1) On the phones the header of a list says "18 unread", never "18" alone, in both languages and whatever the number: the age of the list gives way first, then the count takes two lines, then the selected pill gives up its word. Where the age leaves the row it is still in the "…" menu, beside Refresh. (2) On wide windows each button of the list's rail has its name written under it. The rail starts with Search, More, Mark all and Undo; date, sort, select, mark older and refresh are in More, by name, and Settings › Appearance › List buttons brings any of them back. The setting has a new key (`listTools`): the old one is read once, and the full set of seven, which was only the default, becomes the new default. (3) The side rail of the open story has its names too; where they do not all fit, actions fold into More from the least used up. When the height does not hold the words, all of them go together. Rules in `DESIGN.md` §4 and §5.3, `docs/design/list-views.md` and `docs/design/immersive-reader.md`; scenarios `LIST-WORDS-A` to `-C`; scenario contract 185 → 186.
- **AUDIT-REST-01 — DEPLOYED 2026-12-30 (PR #643; site at `c252916d`, apps 1.5.20), seven leftovers of the blind audit of 2026-12-29:** (1) A sheet with more below (More, text settings, the summary) ended exactly after a row, so nothing told that "Share" came next; its last 28px now fade into the sheet's colour until the end is reached. (2) The reading progress line ran under the 84px strip of the iPhone Duo and now ends where the text does. (3) A video or an audio that cannot play left dead controls and a dark red line far below; the notice now stands in its place, with "Open the file" and "Try again", says when there is no connection, and tries by itself when it returns. (4) The type chips of "Outside the news" and the names in Settings › Sources are 44px targets; the switches and the buttons of the search dialog already were. (5) The first-run card covered the side rail; it now stands inside the page, clear of the rail and of the crease. Did not reproduce, and is now under test: the text of a read story on the selected row (4.68:1 at least), and the line being read after folding and unfolding in a long story. Left open then, and closed by FOLD-PLACE-01: in a LIST, closing and opening the Duo again came back a few rows away. Tests: `AUDIT-REST-A` to `-G`; scenario contract 184 → 185.
- **LEFTOVERS-01 — DEPLOYED 2026-12-30 (PR #642; site at `c252916d`, apps 1.5.20), small things left from earlier reviews:** the search dialog of the open iPhone Duo and Fold lay over the navigation rail, and is now centred between the rail and the crease; a tap on Undo while another bulk change is being saved did nothing, and now says so and keeps the offer; "Outside the news", open, closed itself after an Undo of a bulk mark; the circles of Focus and Structure (Settings, AI) sat almost 4px above their text; an address the server refuses has its own words in the summary; the Shortcut's request asks for less when the article is short. Tests: `LEFTOVERS-SEARCH-DUO`, `LEFTOVERS-AI-CIRCLES`, `MAGAZINE-PHOTO-1` (a photo that fails in Catch up), and the prominence scenario now proves the reason it names; scenario contract 183 → 184. Left: the same words for short articles in the requests to the models of the phones (`native/`).
- **OPEN-DUO-LISTS-01 — DEPLOYED 2026-12-30 (PR #641; site at `c252916d`, apps 1.5.20), the lists of the open iPhone Duo (blind audit of 2026-12-29):** (1) The two pages of the editorial list ended up to 411px apart, because every kind of row counted as one fixed height. The list is now laid out in pages about one screen high; the height of each row is estimated from its headline, its source, its photo, the width of its column and the size of the text, the page turns where the two columns come closest, and what is left (up to 160px, more with larger text) goes to the photos and then between the stories. Every spread but the last ends level. A story keeps its page and side while the list is open; one that was muted comes back to its place and with its shape, and stories that arrive among the others make only the pages they left uneven be laid out again, as do the repeated stories that the app folds into one. "Outside the news" follows the same rules, and starts over with a refresh. (2) Beside an open story a column of eight round buttons kept a gutter in a list that was one page wide. More, Mark all as read and Undo are now in the pinned bar of the filters, always at hand, and the stories have 56px more. The question of Mark all as read stays inside the list's page, in Portuguese and at 200% text too, with 44px answers; every icon of the rail is 20px; and leaving a selection started from More gives the focus back to it. (3) A story opened with the list near its top stood up to 44px behind that bar, which grows when the name of the list joins it, and opening the cover scrolled it 124px away; both stay whole. (4) On every screen: with repeated stories folded, each load of more stories first gave back, for half a second, the ones the server had joined, and a longer version that loaded later took the place of the one already in the list, further down. What the server said of a list now holds while it answers again, and once a list is on screen the first version of a story in it is the one that stays. Scenarios OPEN-DUO-*, `FEED-MAG-beside-top` and `FEED-TRIAGE-STAY-*`, contract 182 → 183; rules in `DESIGN.md`, `docs/design/EDITORIAL_LIST_LAYOUT.md`, `docs/design/list-views.md` and `docs/design/feed-triage.md`.
- **SOURCES-FIRST-01 — DEPLOYED 2026-12-30 (PR #639; site at `c252916d`, apps 1.5.20), any source in two or three taps, and folders first (blind audit of 2026-12-29):** the owner reads by opening one source after the other, and two things stood in the way. (1) The title menu of the lists stopped at the folders: a source inside one took a visit to its folder's list or to Sources. Now a down arrow at the end of each folder's row opens its sources in place; the row itself still goes to the folder's list; the folder on screen starts open and the current source is in sight when the menu opens. (2) On the Sources page the folders came after two tall cards of shortcuts and one of attention. They now come right after search and filters: the shortcuts share one line (only Highlights where the side rail already has the others), Stale and Error are filters only when they have something to show, and a closed folder shows its first sources' marks. On the open iPhone Duo the page is two columns that stack on their own, one on each page, with no hole; what opens pushes only what is under it. The rule of the arrows, everywhere: a right arrow goes somewhere, a down arrow opens here. Also: "All" and "Unread" say no number until the server has given it. Scenarios SOURCES-FIRST-*, contract 180 → 181; rules in `DESIGN.md` §5.3 and §6.2 and `docs/design/list-views.md`.
- **STORY-PAGE-01 — DEPLOYED 2026-12-30 (PR #640; site at `c252916d`, apps 1.5.20), the story's page, the summary and small targets (blind audit of 2026-12-29):** (1) The summary sheet said "Summary" three times, and repeated the headline of the story it was opened over, before its first line, which was smaller than the story's text. It now starts with the summary, at the size of the story's text; a section with nothing in it is left out; one quiet line at the end says who wrote it (the server's model, the phone, the Shortcut), and while it is being written the sheet says whether the server or the phone is at work. (2) Save stands beside Done where the text ends, in step with the bar's; the classic reader has it there where its bar is at the bottom. (3) A story without a photo opens right under Back on every screen (it left up to 132px empty); a photo that fails after 300 ms keeps its room, so that the text does not jump. (4) The controls of a video are 44px targets (32 before), Back, Play and Forward together; on a narrow player (its own width, not the screen's) Full screen ends the row of the time, so that Safari's seven other buttons fit in one, the large Play keeps clear of the rows, or leaves when they need the whole picture (`src/utils/big-play.js`), and the eight speeds stand in two columns, all in sight. (5) The picture of the sign-in page is dimmed at night (mean luminance 26% → 4%). Every control of the lists, their chips, Catch up, Discover, Sources and the summary sheet was measured with its real target on the five devices: none is under 44px. Scenarios STORY-PAGE-*, contract 181 → 182; rules in `DESIGN.md` §4 and `docs/design/{immersive-reader,morning-edition}.md`.
- **OPEN-AT-ONCE-01 — DEPLOYED 2026-12-30 (PR #638; site at `c252916d`, apps 1.5.20), the app opens at once (blind audit of 2026-12-29, slow start):** every visit stood behind a ring until the server had said its version, and Home then waited once more for the account; with a weak signal the downloaded stories came after 5 seconds. The app now remembers, beside the sign-in and erased with it, the version of the server it last verified and which account signed in (`src/utils/session-memory.js`, no key in it), shows its frame straight away and asks the server again meanwhile (`src/utils/verified-server.js`). A server that answers nothing gets a small notice after 1 second and gives way to the downloaded stories after 2.5; that short limit counts once, any answer ends it, and what is only slow, or is not on the device, is waited for as before. The first visit, and one with changes still to send, keep the old order. Also fixed: a server that had become too old signed the reader out without saying why; the notice lay across the crease of the open iPhone Duo; Catch up said "All 0" while it was still counting. Scenarios OPEN-AT-ONCE-1 to -8, contract 177 → 180; rule in `DESIGN.md` §5.
- **HOME-REFRESH-01 — DEPLOYED 2026-12-29 (PR #631; site at `ee0b100c`, apps 1.5.19), how old Home is, and the newest stories on top when asked:** a reload of Home put the new stories at the very end of Latest (the rule of HOME-01, so that nothing moved under the reader), and nothing said how old the page was: with the app kept open for hours, Home looked stopped. Beside "Home" there is now "Updated 5 min ago" ("5 min ago" on the iPhone Air, "5 min" on the closed Duo beside its strip); a tap on it, or a pull from the top as in the lists, makes a new edition with the newest stories on top. Coming back to the app does the same by itself only when Home is at the top, no story is open and the edition is at least 15 minutes old (the pace at which the server looks for news); in the middle of the page nothing moves and the old time stays, Essentials, the panorama band and Highlights included. A refresh that fails says so in the same place and leaves the page as it was. Rule in `src/utils/home-edition.js`; design in `DESIGN.md` §5; scenarios `HOME-REFRESH-*`, contract 172 → 173. Not seen on the phones yet.
- **FLIT-06 — DEPLOYED 2026-12-26 (PR #588, main `92286dd6`; apps 1.5.16), the list layouts as pictures:** the layout of the lists was chosen from a menu of four names (Column, List, Card, Editorial) that say little before they are tried. Settings › Appearance now shows a small picture of each, in the theme's greys, with its name and a radio under it: two by two on phones, four in a line on wider pages, in the desktop dialog too. Finding the setting by search focuses the layout in force. Also: turning the Fold with a page of Settings open keeps the setting that was at the top exactly where it was (the page crept down over repeated turns). Tests: `SETTINGS-PANES-layouts` (new) and `-turn`; scenario contract 150 → 151. Not seen on the phones yet.
- **FLIT-07 — DEPLOYED 2026-12-26 (PR #591, main `7e941917`; apps 1.5.16), the feed as a magazine:** the owner asked that the news of a feed not be simply a list, but something more immersive, and chose from three mockups: "A, with the rounded corners of C". In the Editorial layout, the list of one source or one folder now gives each story a shape by its photo and its score: a cover from the top edge of the screen, posters, pairs of tiles, wide photos that dissolve into the text, pages of text. Each story takes its own photo's colour, from a blurred copy of the photo itself, because most sites do not allow their pixels to be read. On the open Duo, the Fold on its side and wider windows it is a spread of two columns, with nothing on the crease; the photo of the first story is no longer shown twice there. The order never changes, headlines are whole, and swipe, long press and selection work as before. Design: `docs/design/FEED_MAGAZINE.md`. Tests: `FEED-MAG-*` (16) and `LIST-COVER-*`; scenario contract 151 → 152. Next: once the owner approves it on the phones, the look goes to the other lists. Not seen on the phones yet.
- **HOME-LEAD-01 — DEPLOYED 2026-12-27 (PR #602, main e1578c74; apps 1.5.17), Essential #1 as a magazine lead:** on Home, the first Essential renders as a magazine lead when its photo passes the large-photo rule (full-width photo fading into the card's neutral surface, capped at 40% of window height, whole `--nf-type-title-l` headline below on the neutral surface, shared primary link; items 2–5 stay the compact numbered list in the same card; left page lead + right page stack on the open iPhone Duo clear of crease and 84px strip; side-by-side photo at >= 640px card width without a fold; no photo, small photo or failed photo falls back to today's row). Tests: `HOME-LEAD-1..7`; scenario contract 157 → 158.
- **READ-SCROLL-02 — DEPLOYED 2026-12-26 (PR #601, main `02590597`; apps 1.5.16), two more ways a story became read by itself:** with "mark as read on scroll" on, going to the next story with the list beside the reader (open iPhone Duo and Fold) moved the list, and the stories it left above were marked, even with marking set to manual. The app now says when a scroll is its own (next and previous, unfolding, a story opening beside the list) and nothing is marked until the reader scrolls. And with "mark as read when opened", a story set back to unread became read again when the app reloaded with it still open; the choice now lasts as long as that visit. Tests: `READ-SCROLL-next`, `READ-SCROLL-kept`; scenario contract 156 → 157.
- **MAG-RESUME-01 — DEPLOYED 2026-12-26 (PR #599, main `f26a1707`; apps 1.5.16), "Resume list position" in the magazine on two columns:** it went back to the top of the page of the magazine, several stories before the one the reader had left. It now finds the story inside its page, and keeps it there while the rows around it settle; the reader's touch ends that. On phones the story came back 56px off, the height of the button that goes away: that is gone too. Tests: `FEED-MAG-resume-duo-open`, `FEED-MAG-resume-phone`; scenario contract 155 → 156.
- **READ-SCROLL-01 — DEPLOYED 2026-12-26 (PR #598, main `c5774bb4`; apps 1.5.16), stories marked read without being passed:** with "mark as read on scroll" on (off by default), stories were marked that the reader never scrolled past: muting a word or a source pulled the next stories up and up to three of them were taken as read; so did a section folding away on Home; and a story cut by the top of the list was taken as read when it was saved. Now a story is marked only when the list scrolled just before it left the screen. While stories leave from the screen or above it and the rows find their places, the list only notes what is on screen. Found on the way: picking an item in a story's menu made the list jump about half a screen when that story was cut by the top, because the menu gives the focus back with a scroll; the focus stays and the list does not move. Tests: `READ-SCROLL-mute-list`, `-mute-editorial`, `-mute-magazine`, `-mute-home`, `-star`, `-shift`, `-momentum`; scenario contract 154 → 155.
- **FLIT-08 — DEPLOYED 2026-12-26 (PR #593, main `31d2bd83`; apps 1.5.16), the open iPhone Duo as iOS 27.3 really lays it out:** held flat it keeps its clock and battery in an 84px strip at the right, which the page gets as a safe-area inset (34px at the bottom; the right whichever way the phone is turned). Catch up's spread, drawn over the whole screen, put stars and its Next button under it; now only its paper reaches there, and the picker dialogs and the reader's first hint keep clear too. A strip at the left, which iOS does not use, no longer pushes the pages over the crease either. In the magazine, a tall right page stretched the cover past the screen and its headline out of sight: the cover is now one screen high and stays in view beside it. A story opened from two columns was lost when the list became one: it stays where it was tapped, with a ring around it. The same holds in the other lists that pair their stories across the fold (All, Today, the List layout). Closing it brings the list back exactly where it was, and with marking on scroll on, that movement marks nothing. The counts and "Updated" over the cover of a wide window had too little contrast (light theme: the grey text; dark theme: a thin veil over a white photo) and now keep 4.5:1. Tests: `DUO-STRIP-*` (7 screens, 3 sheets and the first-steps cards, against the strip and the crease), `FEED-MAG-duo-cover`, `FEED-MAG-beside*` (7), `LIST-COVER-contrast-wide-*`. Scenario contract 153 → 154. The fold itself is recognised there since DUO-IOS27-01.
- **DUO-IOS27-01 — DEPLOYED 2026-12-26 (PR #594, main `368fc894`; apps 1.5.16), the open iPhone Duo is a book again:** the first look at the app on an open Duo (simulator, iOS 27.3) showed every screen as one page, with headlines across the crease: the list and the reader, Home, Catch up and the magazine never split there. WebKit now has the Viewport Segments API and reports one segment while the phone lies flat, and `screen` keeps the size of the cover screen after the phone is opened; the detection refused both. It now goes by the two screens of the Duo and the size of the window, and real segments still win. Tests: `BOOK-FOLD-15`, `BOOK-FOLD-16`, `DUO-BOOK-15` in WebKit, and `testFold` in the iPhone app now asks for the story beside Catch up; scenario contract 152 → 153.
- **READER-CLOCK-BAND-01 — DEPLOYED 2026-12-25 (PR #581, main `083e2d5f`), defect seen on the Fold:** in an open story the text scrolled through the phone's clock and, on Android, through its three buttons; the lists, Sources and Catch up already kept clear. The reader now has a band of the page's own colour behind each. The top one waits for the headline, so the photo still opens the story from the very edge, and softens over 28px so the end of the photo does not look cut; in the classic reader the glass bar is the band while it shows. A gesture line (24px, 34px on iPhone) is meant to lie over the page and gets none. With Bars or Blurred on a wide screen the bands keep to the story's column. CLOCK-BAND-reader-420, -475, -704, -933, -style and -theme, with the insets measured on the Fold; not yet seen on the phones.
- **TAP-AFTER-FLICK-01 — DEPLOYED 2026-12-25 (PR #577, main `07156eed`; site at `083e2d5f`), defect confirmed on the Fold:** found on 2026-12-24 in CI (Chromium 153 on Linux): a quick flick over an area that does not scroll by itself (`touch-action: none` or `pan-y`) makes the browser take the next tap as the one that stops a scroll: the touch arrives, the click does not. It is the browser, not the app: a page with only a button does the same, and Chromium on macOS does not. On 2026-12-25 the same page was measured on the Z Fold 8 (Chrome 159, touches injected by the system over Wi-Fi debugging): the click is lost for about half a second after an ordinary flick (lost at 0.3 s, back at 0.6 s) and for up to two seconds after a very fast one (lost at 1.6 s, back at 2.2 s), and never when the finger stops before it leaves. Cancelling the touch's moves cures it, but only from the very first move: with one let through, the rest can no longer be cancelled. Vertical scrolling over the same area did not change. The fix (PR #577): where the app handles a sideways drag itself (list rows, the reader, Catch up pages, the photo viewer) it cancels the moves of a one-finger touch that starts sideways (in the photo viewer, which does not scroll, in any direction); a touch that starts by scrolling, a block that scrolls sideways and, on list rows, a screen edge are left alone. Only Chromium does this, and only on https or localhost, where it says what it is: WebKit reports moves of a pixel or two, where a first sideways one could stop a scroll. Tests: `READER-PHOTO-7-951` (a real flick and a tap at once) and `FLICK-TAP-1..4-420`; scenario contract 143 → 144. The cure was measured on the Fold with a test page; the fixed app itself has not been tried on a device yet. The app on the phones gets it with the next app build, not with a web deploy.
- **READER-MEDIA-LIBRARIES-01 — COMPLETED (2026-12-24):** the two libraries behind video and photos in the reader were updated together, with nothing else: hls.js from 1.7.3 to 1.7.5 (fixes for live streams that stop, seeking, and a duration that stays infinite in Safari) and yet-another-react-lightbox from 3.32.2 to 3.33.2 (fixes in zoom and in the choice of image size). The notice against the second one (CVE-2026-150689) is in its download plugin, which the app does not use. The same scenarios passed before and after, in Chromium and WebKit (READER-VIDEO, READER-PHOTO).
- **BACK-CLOSES-PHOTO-01 — COMPLETED (2026-12-24):** in the web app, going back with a photo open full screen left the story. Now Back (and the edge swipe, which is the same step) closes the photo and the story stays where it was: the open viewer has a history entry of its own (`src/hooks/usePhotoSliderHistory.js`). Closing it with its button, or a reload with a photo open, leaves nothing extra to go back through (READER-PHOTO-3 and -4). Back pressed while the code of the viewer still loads (it comes with the first photo) also closes it: before, the viewer opened afterwards and stayed (READER-PHOTO-5; -6 taps the photo again in that moment).
- **NF-0501 and NF-0502 — COMPLETED (2026-12-24):** "More" and "Less" from a source or category, in Home tools, stay on the device until the reader changes them (owner GO of 2026-12-24); before, they were cleared on leaving Home. Every kept choice is listed with a button to clear it. The preference has its own source picker: it used to share "Focus on source", so asking for more of a source also hid all the others. Essentials only; per account; nothing sent. Details in [Home preferences](HOME_PREFERENCES_STORAGE.md).
- **NF-0702 — COMPLETED (2026-12-24):** the relevance review of the sources, the part of NF-E06 that waited for reading data. The "Rarely opened" list of Sources now shows both sides on each source: what was opened, and how many of its stories of the last day other sources also ran. It uses the headlines Home already keeps on the device: no request, nothing stored, nothing changed in Miniflux, no advice. Details in [NF-E08](NF-E08_LEARNED_SOURCE_AFFINITY.md). The statuses of NF-0304, NF-0401, NF-0402, NF-0801, NF-0806 and NF-0906 in `tasks/todo.md` were behind and are corrected.
- **BACK-CLOSES-SHEETS-01 — COMPLETED (2026-12-24):** the same happened in the web app, and with the edge swipe of the iPhone app, with anything else open over the page: Back with "More actions" open left the story, and with a story's long-press menu open left the list. Now Back closes first what is open (a menu, a sheet, a dialog, Settings one page at a time, a selection of stories), as the Android app already did, and by the same rule (`closeTopLayer`). One place answers for all of them: the router's blocker, which undoes the step (`src/utils/back-closes-layer.js`). No sheet has a history entry for this, so links and actions that go to another page are untouched. Beside an open story (wide screens) the list keeps its selection and Back leaves the story, as before. Fixed with it: Escape in a dialog opened from a story, such as "Mute source", also closed the story; Back in the Android app goes the same way in the code (not measured there). Closed on 2027-01-02: a link to a note inside a story started the router's count again, so a jump of several steps (a long press on Back) with a menu open could load the app again. Such a link now makes a router entry (`src/hooks/useReaderFragments.js`), and BACK-CLOSES-1 goes back through one. To look at on the iPhone: whether the previous page shows for an instant when the swipe is undone (BACK-CLOSES-1 to -8).
- **DOCS-LINT-01 — COMPLETED:** PR #75 formatted the three existing superpowers documents; this is no longer the current primary track. Any newly observed formatter findings require fresh verification.
- **ABOUT-ACCESSIBLE-BRAND-01 — COMPLETED:** PR #65 corrected the accessible NewsFlux GitHub link label in all six shipped locales; no longer an open finding.
- **RUNTIME-IDENTITY-02 — CLOSED / NON-PRODUCT:** `OLD_DOCUMENT_SESSION`; the old loaded document continued running old JavaScript while fresh asset requests returned the R5 asset. Server, asset, Service Worker and Cache Storage were not the cause.
- **HOME-HARNESS-STABILITY-01 — CLOSED (2026-12-24), page retired:** the five failing checks lived only in `phase2c-editorial-home.jsx`, a page of October opened by hand that no script, test or CI job runs. Why they failed was never found, and nobody will look for it there: the page measured the app of that time (Article width 75 by default, 69 now). CI covers the same ground on the built app: search, sort and dates in a list (F07, F08, LIST-DATE); a wide photo as wide as the column, and no media wider than it (READER-MEDIA); the average characters per line at the default width (AUDIT-READER-4). Without a successor: the ceiling of 74 characters for the longest line at wider settings, the caption as wide as its photo, the title in line with the text, and the parity with width 75. The page and the other 27 files under `scripts/tests` (28 files in PR #544) that nothing opens or reads moved to `archive/scripts/tests`; the 17 entries that a test uses stay.
- **ADD_FEED_DISCOVERY_DUPLICATE_URL_01 — RESOLVED by PR #83.**
- **MINIFLUX_DELETE_STATUS_01 — PR #84 MERGED:** retry hazard hardened; historical HTTP 404 causation remains high-confidence but unproven.
- **HOME_PAGINATION_CURSOR_STALL_01 — CLOSED, not reproduced after PR #87** (deterministic Home suite 10/10, 23/23 entries in the equal-second case; recorded below).
- **HOME_DUP_ROOT_CAUSE_01 — CLOSED for the initial canonical Home duplicate-ID root cause by PR #77** (PM review of PR #86). This does **not** close unrelated pagination/cursor findings.
- **FOOTERPANEL_CLIPPING — NEEDS REPRODUCTION.**
- **NAV_HARNESS_DESKTOP_MODEL — LOW PRIORITY.**
- **REACT19_ARCO_ELEMENT_REF — LOW PRIORITY.**
- **RESIZEOBSERVER — NEEDS REPRODUCTION.**
- **SOURCE_IDENTITY / STORY_IDENTITY — ARCHITECTURE / RESEARCH GATES; `SOURCE_IDENTITY` CONFIRMED.** `SOURCE_IDENTITY` is publisher/feed/source-level visual identity reused across the sidebar, list and reader and is planned as `NNW-01` inside the no-persistence constraint; `STORY_IDENTITY` (story-level identity and clustering semantics) stays out of `NNW-01`; anything needing storage stays gated.
- **Historical PWA findings and rollout snapshot (2026-10-22):** manifest/runtime theme-color mismatch (`PWA_THEME`), no maskable icon (`PWA_INSTALL`), navigation-route scope behavior (`PWA_SCOPE`), plaintext `password` in `localStorage` (`SECURITY`, pre-existing), hostname disclosure/multi-part public-suffix handling in third-party icon fallback (`PRIVACY` / `BUG`), and per-profile storage separation between installed iOS app and Safari (`STATE_PERSISTENCE`) were tracked as separate findings. The PR #91 cross-build recovery and PR #95 asset-serving blockers recorded here were subsequently closed by PRs #93–#95. Current PWA and production status is in Section 19 and `PWA_ARCHITECTURE.md` §16.
- **DOCS_DRIFT — RESOLVED (PM review of PR #86):** PRs #74, #76 and #77 are listed as completed in Section 3.2; `TABLET-HEADER-WIDTH-01` is closed by PR #76, the initial Home duplicate-ID case of `HOME_DUP_ROOT_CAUSE_01` by PR #77, and the NAV route-focus slice is recorded as completed historical work (PR #74). `NEWSFLUX_NAV_VISUAL_01.md` retains its 2026-10-20 statements as history. `docs/UPSTREAM_TRACKING.md` does not exist.
- **PREFERENCE_STORAGE — ARCHITECTURE / SOURCE-OF-TRUTH / PRIVACY DECISION REQUIRED.**
- Broad source discovery remains **HOLD**; do not broaden personalized ranking without explicit architecture/product authorization.

Do not fix incidental findings in unrelated work.

### Completed finding — ABOUT-RUNTIME-REVISION-01

```text
STATUS=COMPLETED / RESOLVED
PR=63
FEATURE_HEAD=9a64e9b45c6c76e6765fdaf82ee02c30f3bc57c8
MERGE_SHA=723bdbb96e4445d267b443422a0be7a83e5b4f8a
RESULT=PASS
RESOLUTION=Exact SOURCE_COMMIT is the deterministic build identity embedded in frontend metadata and the OCI org.opencontainers.image.revision label.
LIVE_VALIDATION=PASS
ABOUT_COMMIT=exact promoted merge SHA, displayed in shortened form
UNKNOWN_COMMIT=RESOLVED
```

---

## 10. Definition of ready

An item should not enter implementation until it has:

- one-sentence user/problem outcome;
- explicit in/out-of-scope boundaries;
- source-of-truth decision where state is involved;
- dependency/order declaration;
- acceptance gates;
- regression surfaces;
- browser/real-device gate where relevant;
- dedicated branch/PR plan.

Roadmap acceptance is not merge authorization.

---

## 11. Overnight-safe execution policy

An unattended/overnight development session may advance only items that satisfy all of the following:

- no unresolved product, storage, privacy or architecture decision;
- no upstream sync;
- no merge or production deployment;
- no dependence on a real-device PASS for correctness;
- each independently meaningful change receives its own branch/PR;
- tests/build/static gates can run autonomously;
- browser/harness evidence may be collected when available, but absence of a physical-device gate must leave the PR unmerged unless the owner later makes an explicit attended waiver decision;
- incidental discoveries are reported and routed back to the roadmap rather than fixed opportunistically.

Current overnight-safe candidates must be re-evaluated against the current baseline before work begins. Completed tracks such as A11Y-RT-01, BULK-01F, LIST-VISUAL-01 and BULK-01B must not be reopened merely because they were historically listed as safe candidates. Candidate work that remains low-decision includes bounded subsets such as READER-VISUAL-02A or CHROME token/copy work, but only after a fresh live-state and scope check.

The unattended agent must stop rather than guess if a candidate unexpectedly requires product semantics, touches upstream-sensitive behavior, overlaps another active PR or cannot be proven with available automated gates.

---

## 12. Governance invariants

- **No merge without explicit user authorization.**
- **No implicit deployment of `latest`; deploy exact approved SHA only.**
- **No upstream sync mixed with design or feature work.**
- **No design work mixed with unrelated functional fixes.**
- **Incidental findings go to roadmap/backlog rather than being fixed opportunistically.**
- **Miniflux remains source of truth for feeds, categories, read/unread, starred and adopted provider-backed features.**
- **New persistent NewsFlux state requires explicit architecture.**
- **All/Unread remain chronological and predictable.**
- **Glass is chrome; content remains opaque.**
- **Mobile/tablet/Fold remain single-pane-first.**
- **Critical visual acceptance remains 884×1104 where the track requires it.**

### Documentation closure rule

Every completed task must classify documentation before closure:

- `DOCUMENTATION_ACTION=NONE`, `UPDATE_IN_SCOPE`, or `FOLLOW_UP_DOCS_PR`;
- `DOCUMENTATION_REASON`;
- `DOCUMENTATION_TARGETS`;
- `DOCUMENTATION_CHANGES_REQUIRED`;
- `DOCUMENTATION_BLOCKS_NEXT`;
- `PROJECT_STATE_RECONCILED`.

When a completed task changes roadmap status, sequencing, architectural/product decisions, current/production SHA, upstream baseline, known debt or the next recommended action, the project state must be reconciled in-scope or by an explicitly scheduled docs-only PR.

---

## 13. Historical reconciliation snapshot: GitHub main and product/production state (2026-10-20)

Historical snapshot only: at the PR #73 reconciliation on 2026-10-20, GitHub `main` was `32244fa07b57c8bb3f5682f27b4d94917384ce63`, and the product/production baseline was `d01e34fc2eb76da39467d1de9799b12194faec9c`. These values and sequencing are superseded by the current 2026-10-21 snapshot below.

```text
DOCS_DATE=2026-10-20
DOCUMENTATION_SNAPSHOT_BASE_SHA=32244fa07b57c8bb3f5682f27b4d94917384ce63
GITHUB_MAIN_AT_RECONCILIATION=32244fa07b57c8bb3f5682f27b4d94917384ce63
CURRENT_PRODUCT_BASELINE=d01e34fc2eb76da39467d1de9799b12194faec9c
PRODUCTION_SHA=d01e34fc2eb76da39467d1de9799b12194faec9c
PRODUCT_PRODUCTION_PARITY=PASS
MAIN_MAY_ADVANCE_WITH_DOCS_ONLY_COMMITS=YES
DEPLOY_REQUIRED_FOR_DOCS_ONLY_COMMITS=NO
PR62_STATUS=COMPLETED
PR62_DRAFT=NO
PR62_BASE_SHA=405e9d7b1a3097dacef50c7908abf83d480d64dd
PR62_MERGE_SHA=389ed58731c38ffff8ceda0d0347222336960f3a

PR57_STATUS=COMPLETED
PR57_MERGE_SHA=85b9590bbc9f4d3488fd30694b0b45553fefda5b
PR58_STATUS=COMPLETED
PR58_MERGE_SHA=df4bea4dde5cca86a4b822d2e82f01156bb96f1a
PR59_STATUS=COMPLETED
PR59_MERGE_SHA=114eed13c5f66cd57a4448ece935de6cb5f4a11e
PR60_STATUS=COMPLETED
PR60_MERGE_SHA=31c95ff835da3e716acfd6eb115db5c3b68dd71c
PR61_STATUS=COMPLETED
PR61_MERGED=YES
PR61_DRAFT=NO
PR61_BASE_SHA=31c95ff835da3e716acfd6eb115db5c3b68dd71c
PR61_HEAD_SHA=e2cbab710f00eb84c77b3df4ddc9701839a677d9
PR61_MERGE_SHA=194a1db007902411abe91459b45a19b10c76e701

PR63_STATUS=COMPLETED
PR63=ABOUT-RUNTIME-REVISION-01
PR63_FEATURE_HEAD=9a64e9b45c6c76e6765fdaf82ee02c30f3bc57c8
PR63_MERGE_SHA=723bdbb96e4445d267b443422a0be7a83e5b4f8a
PR63_PERMANENT_PROMOTION=PASS
ABOUT-RUNTIME-REVISION-01_STATUS=COMPLETED / RESOLVED
PR64_STATUS=COMPLETED
PR64=INPUT-PARITY-ESCAPE-FOCUS
PR64_FEATURE_HEAD=ee412912ad43d4902459b12151bad81c570d58cf
PR64_MERGE_SHA=23474d3f83c01c4355c892f46c77d2f66b046af0
PR64_PERMANENT_PROMOTION=PASS
INPUT_PARITY_ESCAPE_FOCUS_STATUS=COMPLETED
PR65_STATUS=COMPLETED
PR65=ABOUT-ACCESSIBLE-BRAND-01
PR65_FEATURE_HEAD=8a4d1cf358d39524e95027b13e10c0205b9aea27
PR65_MERGE_SHA=405e9d7b1a3097dacef50c7908abf83d480d64dd
PR65_PERMANENT_PROMOTION=PASS
ABOUT_ACCESSIBLE_BRAND_01_STATUS=COMPLETED / RESOLVED

PR70_STATUS=OPEN_DRAFT
PR70_SEQUENCE=AFTER_DOCS_LINT_01
PR70_BRANCH=codex/reader-media-01a-lazy-player-lifecycle
PR70_HEAD_SHA=0cda102f4e57e2beddfec8d4517fd9b8b4893fb2
PR70_BASE_SHA=cf37807a4d3b9da39d3c438861fac358d936fdaa
PR70_BASE_STALE=YES
PR70_TRACK=READER-MEDIA-01A
PR70_NEXT_FUNCTIONAL_CANDIDATE=YES
PR71_STATUS=COMPLETED
PR71_FEATURE_HEAD=4712b3e49c94f560c0e83ce7c8519eb6bda9cba0
PR71_MERGE_SHA=d01e34fc2eb76da39467d1de9799b12194faec9c
PR71_PERMANENT_PROMOTION=PASS
PR72_STATUS=COMPLETED
PR72_MERGE_SHA=32244fa07b57c8bb3f5682f27b4d94917384ce63
PR72_SCOPE=DOCUMENTATION_ONLY
PR73_SCOPE=DOCUMENTATION_ONLY
POST_PR72_MAIN_PRODUCT_BASELINE_RECONCILIATION=COMPLETED_BY_PR73

PRODUCTION_SHA=d01e34fc2eb76da39467d1de9799b12194faec9c
PRODUCTION_IMAGE=newsflux-local:d01e34fc2eb7
PRODUCTION_IMAGE_ID=sha256:d52df4be8afa1f39b79cd53f2e84466482fec3d3962fd8102d71e77e54427c
PRODUCTION_REVISION_LABEL=d01e34fc2eb76da39467d1de9799b12194faec9c
PRODUCTION_SOURCE_LABEL=https://github.com/jfsdias/NewsFlux
PRODUCTION_STATUS=running
HTTP_GATE=200
CANONICAL_COMPOSE_IMAGE=newsflux-local:d01e34fc2eb7
CANDIDATE_OVERRIDE_ACTIVE=NO
CANDIDATE_OVERRIDE_PRESERVED=YES
PERMANENT_PROMOTION=PASS
ROLLBACK_USED=NO
PRODUCT_PRODUCTION_PARITY=PASS
CANONICAL_RUNTIME_PARITY=PASS
RUNTIME_CANONICAL_PARITY=PASS

CURRENT_PRIMARY_TRACK=DOCS_LINT_01
CURRENT_PHASE=DOCUMENTATION_MAINTENANCE
CURRENT_TRACK=DOCS_LINT_01_FORMATTING_ONLY
KEYBOARD_TOUCH_PARITY_STATUS=COMPLETED
INPUT_01A_STATUS=COMPLETED
INPUT_PARITY_ESCAPE_FOCUS_STATUS=COMPLETED
INPUT_PARITY_TOUCH_TARGET_01_STATUS=COMPLETED
NEXT_FUNCTIONAL_CANDIDATE=READER-MEDIA-01A / PR #70 (AFTER_DOCS_LINT_01)
TOUCH_TARGET_REQUIREMENT=>=44px interaction target
MARK_ALL_UNDO_JUMP_01_STATUS=INVESTIGATED_NO_REPRODUCTION_ON_CURRENT_BASE
MARK_ALL_UNDO_JUMP_01_DISPOSITION=HOLD_FOR_REAL_REPRO_EVIDENCE
CURRENT_PRODUCT_PR=NONE
OPEN_RUNTIME_PR=NONE

LAST_COMPLETED_FUNCTIONAL=INPUT-PARITY-TOUCH-TARGET-01 / PR #67
LAST_COMPLETED_MAINTENANCE=HARNESS_MAINTENANCE / PR #68
LAST_PRODUCTION_PROMOTION=NAV-VISUAL PR1 / PR #71 / d01e34fc2eb76da39467d1de9799b12194faec9c

UPSTREAM_REPOSITORY=electh/ReactFlux
UPSTREAM_INTEGRATION_MODE=SELECTIVE_NON_LINEAR
LAST_FORMALLY_REVIEWED_UPSTREAM_SHA=ed0be6db9a8126d8bfdfc5afe41d2e058b7e5036
LAST_INTEGRATED_UPSTREAM_SHA=3045a5f8f69ffd7f571f73540031efa8b4ff6e6d
LAST_LINEAR_INTEGRATED_UPSTREAM_BASELINE=3045a5f8f69ffd7f571f73540031efa8b4ff6e6d
NEXT_UPSTREAM_AUDIT_FROM=ed0be6db9a8126d8bfdfc5afe41d2e058b7e5036
SELECTIVELY_INTEGRATED=e46d92ab64adcbd0bb8ac2caf6048fa37f527939
SELECTIVELY_ADAPTED=0c28762de6987c980306b8553753e549e753b4e0
UPSTREAM_HOLD_VITE=4a2d4ce540cc0e3dd88bfd8d386e4c6645c47abe (8.3.1 to 8.3.4; dedicated bundler/lockfile/harness regression gate required)
UPSTREAM_HOLD_FRAMER_MOTION=ed0be6db9a8126d8bfdfc5afe41d2e058b7e5036 (14.0.0 to 14.2.0; dedicated production visual/motion regression gate required)

NAV_VISUAL_01_STATUS=IN_PROGRESS
NAV_VISUAL_01_IMPLEMENTATION=PARTIALLY_IMPLEMENTED
NAV_VISUAL_01_IMPLEMENTATION_AUTHORIZED=NO_FOR_REMAINING_SLICES
NAV_VISUAL_PR0=COMPLETED / PR #69 / cf37807a4d3b9da39d3c438861fac358d936fdaa
NAV_VISUAL_PR1=COMPLETED / PR #71 / d01e34fc2eb76da39467d1de9799b12194faec9c
NAV_VISUAL_NEXT_SLICE=MEDIUM_RAIL / PR4 / AFTER_PR70
NAV_CONTRACT_DRIFT_01=RESOLVED_ACCEPTED_CURRENT_BASELINE_EXCEPTION
NAV_CONTRACT_DRIFT_01_DISPOSITION=RESOLVED_ACCEPTED_CURRENT_BASELINE_EXCEPTION
HISTORICAL_APPROVED_COMPACT_NAV_V1=SOLID
CURRENT_PR71_COMPACT_BASELINE=GLASS_TOKENS_AND_BACKDROP_FILTER
HISTORICAL_CONTRACT_PRESERVED=YES
CURRENT_PR71_BASELINE_ACCEPTED=YES
FUTURE_GLASS_GATES_WAIVED=NO
NAV-PR1-HARNESS-DESKTOP-MODEL-01=OPEN_P3
NAV-PR1-ROUTE-FOCUS-01=OPEN_P3
MOBILE_SCROLL_FLICKER_01=OPEN
MOBILE_SCROLL_FLICKER_01_SCOPE=SEPARATE_FUTURE_GLASS_GATE
TABLET_HEADER_WIDTH_01=CONFIRMED / TARGET_MEDIUM_RAIL
RUNTIME_IDENTITY_02_STATUS=CLOSED_NON_PRODUCT
RUNTIME_IDENTITY_02_CLASSIFICATION=OLD_DOCUMENT_SESSION
DOCS_LINT_01_STATUS=OPEN_BASELINE_DEBT
IMPLEMENTATION_AUTHORIZED=NO
MERGE_AUTHORIZED=NO
PERMANENT_PROMOTION_AUTHORIZED=NO

NEXT_RECOMMENDED_ACTION=DOCS_LINT_01_FORMATTING_ONLY_PR
PRODUCT_IMPLEMENTATION_AUTHORIZED=NO
```

At the reconciliation snapshot, GitHub `main` was `32244fa07b57c8bb3f5682f27b4d94917384ce63`, while the product and production baseline was `d01e34fc2eb76da39467d1de9799b12194faec9c`. Documentation-only merges may advance `main` without changing the product/runtime baseline or requiring deployment. No candidate override is active, the archived candidate override remains preserved, and product/production parity remains intact. NAV-VISUAL PR0/PR1 are complete, and remaining slices retain their separate authorization gates. `NAV_CONTRACT_DRIFT_01` is resolved as an accepted current-baseline exception; future glass gates remain separate and `MOBILE-SCROLL-FLICKER-01` remains open.

## 14. Original pre-reconciliation snapshot: GitHub main and product/production state (2026-10-21)

```text
GITHUB_MAIN=313991e80c2b54a99819c2e267ef90a35a959752
CURRENT_PRODUCT_BASELINE=dc72a6ed0069b539877f5b2b1f1327d66ad7d0a8
PRODUCTION_SHA=dc72a6ed0069b539877f5b2b1f1327d66ad7d0a8
PRODUCTION_IMAGE=newsflux-local:dc72a6ed0069
PRODUCTION_IMAGE_ID=sha256:3ada4fb3ef18c3fd1398a67aa6ce5118c8cb88c6533775e534779cb820bde83b
PRODUCTION_STATUS=running
INTERNAL_HTTP=PASS
PUBLIC_HTTP=200
PRODUCTION_REVISION_LABEL=dc72a6ed0069b539877f5b2b1f1327d66ad7d0a8
EXACT_IMAGE_REVISION=PASS
PRODUCT_PRODUCTION_PARITY=PASS
MAIN_AHEAD_OF_RUNTIME_REASON=DOCUMENTATION_ONLY_PR79
DEPLOY_REQUIRED_FOR_PR79=NO
OPEN_PRS_AT_SNAPSHOT=NONE

PR70_STATUS=MERGED
PR70_MERGE_SHA=2a858ede20e02c2c6532fa32bae4468cb64c30ea
PR75_STATUS=MERGED / DOCS_LINT_01_COMPLETED
PR75_MERGE_SHA=8807469296db5815b9fc6e961d4f12275234574b
PR79_STATUS=MERGED / DOCUMENTATION_ONLY
PR79_HEAD_SHA=4e25d25ba945666adbe741b98483ef54cd64682f
PR79_MERGE_SHA=313991e80c2b54a99819c2e267ef90a35a959752
PR80_STATUS=CLOSED_WITHOUT_MERGE / RESEARCH_ONLY
PR80_HEAD_SHA=5dda6c6abb47bf829dafc646e33fa6c6713ad9c1
PR80_PRODUCT_AUTHORITY=NO
PR80_G1_RECALL_AT_5=0.075
PR80_G1_RECALL_AT_10=0.125
PR80_G1_MRR=0.057
PR80_G2=NO_USEFUL_SIGNAL
BROAD_SOURCE_DISCOVERY=HOLD
PR81_STATUS=MERGED_DEPLOYED_VALIDATED
PR81_MERGE_SHA=dc72a6ed0069b539877f5b2b1f1327d66ad7d0a8
PR81_FEATURE=ADD-FEED-DISCOVER-01

CURRENT_PHASE=PROJECT_STATE_RECONCILIATION
CURRENT_PRIMARY_TRACK=DOCUMENTATION_MAINTENANCE
CURRENT_PR=NONE_BEFORE_THIS_RECONCILIATION
LAST_COMPLETED_FUNCTIONAL=ADD-FEED-DISCOVER-01 / PR #81
LAST_COMPLETED_DOCUMENTATION=RESEARCH_ARCHIVE / PR #79
NEXT_FUNCTIONAL_TRACK=DEDICATED_UPSTREAM_SYNC
NEXT_UPSTREAM_ITEM=ADAPT_3b2b08fb_EMPTY_CAPTION_ELEMENT_RENDERING
NEXT_UPSTREAM_ITEM_INTEGRATED=NO
3b2b08fb_NOT_INTEGRATED=YES

UPSTREAM_MAIN=3b2b08fb6036ef94f92a757ac6f3df889be8515c
UPSTREAM_LAST_REVIEWED_SHA=3b2b08fb6036ef94f92a757ac6f3df889be8515c
LAST_INTEGRATED_UPSTREAM_SHA=0887f714c36cc6c999f8b4559fa14c7948598629
LAST_UPSTREAM_SYNC_PR=11
LAST_UPSTREAM_SYNC_MERGE_SHA=cef9d8faf543d297e3393b1de314c57b01d99af9
PR11_AA68CB53=INTEGRATED_FILTERED_EMPTY_COUNTS
PR11_6963069B=INTEGRATED_MARK_ALL_FILTER_SESSION_HARDENING
PR11_B587A964=INTEGRATED_MUTATION_TOTAL_REFRESH
PR11_0887F714=RETAINED_IN_UPSTREAM_ANCESTRY
PR11_SEARCH_AUTOFOCUS_TREE_CHANGE=SKIPPED_EQUIVALENT_BEHAVIOR_ALREADY_EXISTED
NEXT_UPSTREAM_AUDIT_FROM=3b2b08fb6036ef94f92a757ac6f3df889be8515c
NEXT_UPSTREAM_CLASSIFICATION=ADAPT_LOW_RISK_NOT_YET_INTEGRATED

DOCS_LINT_01_STATUS=COMPLETED_BY_PR75
BROAD_SOURCE_DISCOVERY=HOLD
PERSONALIZED_RANKING=NO_BROADENING_WITHOUT_EXPLICIT_AUTHORIZATION
```

This original 2026-10-21 pre-reconciliation snapshot preserves `OPEN_PRS_AT_SNAPSHOT=NONE` as observed before that reconciliation began; it is not the live candidate state. PR #79 advanced GitHub `main` without changing the product/runtime baseline, and no deployment was required for docs-only advancement. The live PR #82/#83/#84 state and current integration order are recorded separately in Section 15. The dedicated upstream-sync item remains queued, not integrated. This documentation-only reconciliation does not authorize a merge or deploy.

## 15. Historical: active parallel candidates and integration order (2026-10-22 morning; superseded by Section 19)

The 2026-10-21 snapshot above is retained as the original pre-reconciliation record. Live GitHub state checked on 2026-10-22 shows PR #82 open as a Draft documentation reconciliation, with two isolated, PM-reviewed Draft candidates behind it. PR #84 handles backend delete-contract hardening; PR #83 handles duplicate-URL presentation polish after the backend refresh. Neither is merged or deployed.

```text
LIVE_GITHUB_MAIN=313991e80c2b54a99819c2e267ef90a35a959752
PR82_STATUS=OPEN_DRAFT
PR83_STATUS=OPEN_DRAFT
PR83_TRACK=ADD-FEED-DISCOVERY-UX-01
PR83_HEAD=07883336becf7f16855af5736da4dafb33a34146
PR83_PM_REVIEW=PASS
PR83_MERGED=NO
PR83_DEPLOYED=NO
ADD_FEED_DISCOVERY_DUPLICATE_URL_01=ACTIVE_CANDIDATE_PR83_NOT_YET_RESOLVED_IN_MAIN
PR84_STATUS=OPEN_DRAFT
PR84_TRACK=MINIFLUX-DELETE-CONTRACT-01
PR84_HEAD=1328e5f469b322c6059e7e998a1dff9aa8eb4f00
PR84_PM_REVIEW=PASS
PR84_MERGED=NO
PR84_DEPLOYED=NO
MINIFLUX_DELETE_STATUS_01=ACTIVE_CANDIDATE_PR84_NOT_YET_RESOLVED_IN_MAIN
MINIFLUX_DELETE_RETRY_HAZARD_CONFIRMED=YES
HISTORICAL_404_CAUSATION=HIGH_CONFIDENCE_NOT_PROVEN
ACTIVE_PARALLEL_CANDIDATES=PR83_ADD_FEED_DISCOVERY_UX_01;PR84_MINIFLUX_DELETE_CONTRACT_01
CURRENT_INTEGRATION_ORDER=PR82_DOCUMENTATION;PR84_BACKEND;PR83_DESIGN_AFTER_REFRESH;DEDICATED_UPSTREAM_SYNC_3b2b08fb
NEXT_ORDERED_MAINTENANCE_AFTER_ACTIVE_CANDIDATES=DEDICATED_UPSTREAM_SYNC_3b2b08fb
UPSTREAM_3b2b08fb_STATUS=QUEUED_NOT_INTEGRATED
```

The dedicated upstream sync for `3b2b08fb` remains queued after the active candidates; it is not cancelled or permanently deprioritized. The order is a sequencing record, not authorization to merge or deploy any candidate.

This section is superseded: PR #82, PR #83, PR #84 and the dedicated upstream item (PR #85) are all merged. See Section 16.

## 16. Historical reconciliation snapshot: post-PR #85 (2026-10-22)

This was the current reconciliation snapshot before PRs #86–#91 updated main, product and production state. Production and runtime values were `PM_REPORTED` and are not independently verifiable from the repository; the merge facts are verified from git history. Section 17 is the current snapshot.

```text
DOCS_DATE=2026-10-22
CURRENT_MAIN=d7c0fc8e4ab7b5f0d959bea96cc04b086deb36fc
PRODUCTION_SHA=d7c0fc8e4ab7b5f0d959bea96cc04b086deb36fc
PRODUCT_PRODUCTION_PARITY=PASS
PR85_STATUS=MERGED_DEPLOYED_VALIDATED
PR85_RUNTIME_ACCEPTANCE=PASS
UPSTREAM_LAST_REVIEWED_SHA=3b2b08fb6036ef94f92a757ac6f3df889be8515c
LAST_INTEGRATED_UPSTREAM_SHA=3b2b08fb6036ef94f92a757ac6f3df889be8515c
LAST_UPSTREAM_SYNC_PR=85
LAST_UPSTREAM_SYNC_MERGE_SHA=d7c0fc8e4ab7b5f0d959bea96cc04b086deb36fc
UPSTREAM_CYCLE=CLOSED

PR82_STATUS=MERGED
PR83_STATUS=MERGED
PR84_STATUS=MERGED
PR74_STATUS=COMPLETED_HISTORICAL_NAV_ROUTE_FOCUS_SLICE
PR76_STATUS=COMPLETED_CLOSES_TABLET_HEADER_WIDTH_01
PR77_STATUS=COMPLETED_CLOSES_INITIAL_CANONICAL_HOME_DUPLICATE_IDS
TABLET_HEADER_WIDTH_01=CLOSED_BY_PR76
HOME_DUP_ROOT_CAUSE_01=CLOSED_INITIAL_CANONICAL_HOME_DUPLICATE_IDS_BY_PR77
HOME_PAGINATION_CURSOR_STALL_01=BACKLOG_NOT_CLOSED_BY_PR77
ARTICLE_CODE_BLOCK_CONTROLS_HISTORICAL_FAILURE=NOT_REPRODUCED_CURRENTLY
OPEN_PRS_BEFORE_PLANNING_DOCS_PR=NONE

PWA_FOUNDATION=PLANNED
NETNEWSWIRE_UX_REFERENCE=ACCEPTED_AS_DESIGN_INPUT
PWA_PARTIALLY_EXISTS_IN_MAIN=YES
PWA_IMPLEMENTATION_AUTHORIZED=NO
NNW_IMPLEMENTATION_AUTHORIZED=NO
PM_REVIEW_PR86=PASS_WITH_DOCUMENTATION_AMENDMENTS
PWA_00_AUTHORIZED_PLANNING_VALIDATION_CANDIDATE=YES
PWA_01A_AUTHORIZED=NO
PWA_03A_OUTRANKS_PWA_01A_IF_PWA_00_CONFIRMS_MIDREAD_RELOAD=YES
RECOMMENDED_FIRST_IMPLEMENTATION_PR=NONE_AUTHORIZED
PWA_00_STARTED=YES
PWA_00_RESULT=LOCAL_AND_REPO_BASELINE_RECORDED__PUBLIC_ORIGIN_NOT_MEASURED
PWA_00_MEASURED_AGAINST_MAIN=68b39798fa6d823b2e5b1286aa42d4309c21c2ca
MID_READING_UPDATE_DISRUPTION=CONFIRMED_LOCAL_EXPERIMENT
PWA_03A_PRIORITY_RECOMMENDATION=YES
SOURCE_IDENTITY_DEFINITION=CONFIRMED_PUBLISHER_FEED_SOURCE_LEVEL_VISUAL_IDENTITY
STORY_IDENTITY_IN_NNW01=NO

PRODUCTION_TOPOLOGY=PARTIALLY_RESOLVED_PM_REPORTED
PUBLIC_ORIGIN=https://reader.example.com/
TLS_REVERSE_PROXY=NGINX_PROXY_MANAGER
DOCKER_NETWORK=npm-proxyyml_default
INTERNAL_SERVICE=http://newsflux:2000
PRODUCTION_IMAGE_CONTRACT=EXACT_newsflux-local_SHORTCOMMIT_NEVER_LATEST_OR_BRANCH
MINIFLUX_SAME_ORIGIN_AS_NEWSFLUX_ASSUMED=NO
MERGE_AUTHORIZED=NO
DEPLOY_AUTHORIZED=NO

DOCUMENTATION_ACTION=UPDATE_IN_SCOPE
DOCUMENTATION_REASON=UPSTREAM_CYCLE_CLOSED_AND_NEW_ARCHITECTURE_TRACKS_INTRODUCED
DOCUMENTATION_TARGETS=NEWSFLUX_PROJECT_STATE.md;NEWSFLUX_ROADMAP.md;PWA_ARCHITECTURE.md;DESIGN_REFERENCES.md
DOCUMENTATION_BLOCKS_NEXT=NO
PROJECT_STATE_RECONCILED=YES
```

These tracks do **not** authorize implementation: `PWA_FOUNDATION=PLANNED` and `NETNEWSWIRE_UX_REFERENCE=ACCEPTED_AS_DESIGN_INPUT` record the planning/design input state at that historical snapshot. The PM review of PR #86 and the PWA-00 outcome are retained as historical evidence; later runtime completions and the current installability decision gates are summarized in Section 19.

## 17. Historical reconciliation snapshot: PR #91 code merged; production rolled back (2026-10-22)

GitHub state was checked live before this documentation PR: `main` is `de8b4645df1b8ce17b4b02c2d54adb694af25109`; PR #91 is merged, PR #88 is closed/merged, and the open-PR list was empty. Production values below are the owner-provided canary/rollback receipt and remain explicitly distinguished from Git-verified merge state.

```text
DOCS_DATE=2026-10-22
GITHUB_MAIN=de8b4645df1b8ce17b4b02c2d54adb694af25109
OPEN_PRS_BEFORE_THIS_ROADMAP_PR=NONE

PR88_STATUS=MERGED
PR88_MERGE_SHA=3a1b2db07d9df08b8dde9f3148a02e6eb703ec7c
PR89_STATUS=MERGED
PR89_MERGE_SHA=7da97c04d296ef2cdff225ec37833df362ca1139
PR90_STATUS=MERGED
PR90_MERGE_SHA=5ea21363676dd93dde97fd5ff8548e89864495ec
PR91_STATUS=MERGED_VALID
PR91_FEATURE_HEAD=7eff4e6dd0b4dbaef1ad5eae91afbd66661cafd6
PR91_MERGE_SHA=de8b4645df1b8ce17b4b02c2d54adb694af25109

PRODUCTION_STATUS=ROLLED_BACK_AFTER_FAILED_EXACT_SHA_CANARY
PRODUCTION_SHA=5ea21363676dd93dde97fd5ff8548e89864495ec
PRODUCTION_IMAGE=newsflux-local:5ea21363676d
PRODUCTION_IMAGE_ID=NOT_RECORDED_IN_THIS_ROLLBACK_RECEIPT
PRODUCTION_HTTP=NOT_RECORDED_IN_ROLLBACK_RECEIPT
CLIENT_PWA_RECOVERY_AFTER_ROLLBACK=PASS
RECOVERY_METHOD=TARGETED_SW_UNREGISTER_AND_NEWSFLUX_CACHE_RESET
PRODUCTION_BASELINE_CONFIRMED_AFTER_CLIENT_RECOVERY=5ea21363676dd93dde97fd5ff8548e89864495ec
OLD_SW_UNREGISTERED=PASS
FRESH_SW_ACTIVE=PASS
WAITING_WORKER_AFTER_RECOVERY=NO
STALE_PWA_CACHES_REMOVED=PASS
RUNTIME_BUILD_ASSETS_V2=ABSENT_EXPECTED
MAIN_PRODUCTION_PARITY=NO_INTENTIONAL_PWA_DEPLOY_BLOCKER
MAIN_AHEAD_OF_PRODUCTION_REASON=PR91_MERGED_A2A_CANARY_ROLLED_BACK_PENDING_A2C
DEPLOYMENT_MUTATION_FOR_THIS_DOCUMENTATION_PR=NO

PR91_CODE_STATUS=MERGED_VALID
PR91_PRODUCTION_STATUS=ROLLED_BACK
PWA03A2A=MERGED_CODE_NOT_CURRENTLY_IN_PRODUCTION
PWA03A2C=DEPLOY_BLOCKER
PWA03A2B=FOLLOW_UP_AFTER_A2C
A2C_RECOVERY_MUST_WORK_BEFORE_REACT_MOUNTS=YES
A2C_MUST_PRESERVE_D6_USER_CONTROLLED_UPDATE_PROMPT=YES
A2C_SILENT_SKIP_WAITING_AND_RELOAD=PROHIBITED

OLD_BUILD=5ea2136
OLD_CHUNK=RouterProtect-C7UKTYiv.js
NEW_BUILD=de8b4645
NEW_CHUNK=RouterProtect-Clm3raF1.js
FAILURE_CHAIN=CROSS_BUILD_CHUNK_REFERENCE;MISSING_HASHED_ASSET;SPA_FALLBACK_HTML;DYNAMIC_IMPORT_FAILURE;NORMAL_UPDATE_UI_UNREACHABLE

PWA_RUNTIME_ORDER=PWA03A2C;EXACT_SHA_CONTROLLED_DEPLOY;REAL_OLD_TO_NEW_TRANSITION_CANARY;PRODUCTION_STABLE;PWA03A2B_TRUE_ASSET_404
STORY00=AUTHORIZED_RESEARCH_ONLY
AUTO01=AUTHORIZED_ARCHITECTURE_ONLY
STATS01=HELD_UNTIL_PWA_PRODUCTION_STABILITY
STORY01=HOLD_PENDING_STORY00
STORY02=HOLD_PENDING_STORY01_AND_DESIGN_GATE
STORY03=HOLD_EVIDENCE_REQUIRED
STATS02=HOLD_PENDING_STORY01_AND_STATS01
STATS03=HOLD_PRIVACY_AND_PERSISTENCE_DECISION
HOME_DAILY_01=HOLD_PENDING_STORY01_AND_STATS01
HOME_DAILY_02=HOLD_FUTURE_LOCAL_MODEL_AND_SCHEDULED_DELIVERY_DECISION
AUTO01_IMPLEMENTATION=NOT_AUTHORIZED
AUTO02=HOLD_PENDING_AUTO01
AUTO03=HOLD_PENDING_AUTO01
DISC01=HOLD_SOURCE_LICENSE_AND_CATALOG_QUALITY
DISC02=BOUNDED_BACKLOG
DISC03=HOLD_CORPUS_AND_BENCHMARK_EVIDENCE

NEW_PERSISTENCE=NOT_AUTHORIZED
REMOTE_LLM_DEFAULT=NOT_AUTHORIZED
EMBEDDING_STORAGE=NOT_AUTHORIZED
ALL_UNREAD_HIDDEN_RANKING=PROHIBITED
STORY_CLUSTERING_SCOPE=HOME_ONLY_IF_ADOPTED
MINIFLUX_SOURCE_OF_TRUTH=PRESERVED
REPRESENTATIVE_POLICY_FINALIZED=NO

MERGE_AUTHORIZED=NO
DEPLOY_AUTHORIZED=NO
```

The PR #91 canary exposed a cross-build lazy-chunk recovery gap: the earlier client can request a hashed chunk from another build, receive SPA fallback HTML for a missing asset and fail its dynamic import before the normal React update interface can mount. After rollback, the client recovery is now confirmed: the app boots, About reports `5ea21363676dd93dde97fd5ff8548e89864495ec`, the old service worker was unregistered, a fresh worker is active with no waiting worker, and stale NewsFlux CacheStorage entries were removed (`runtime-build-assets-v2` is absent as expected). This closes the current operational browser-recovery task; it does not revert PR #91 from GitHub or close the PWA-03A2C implementation blocker. A2C still needs to provide safe pre-React recovery so a future A2A promotion can be attempted safely. The actual owner of the production SPA fallback remains unverified; A2B must identify it before any proxy/config change.

### Accepted intelligence and automation sequencing

- **STORY-00** may proceed as read-only corpus calibration. Keep raw/private article data out of committed artifacts; cover pt-BR, en, es, fr, de, ja and zh; derive thresholds from measured results.
- **AUTO-01** may proceed only as an architecture decision. This does not authorize an automation UI, generic rule engine, storage choice or implementation.
- **STATS-01** follows a stable PWA runtime in production. It uses intrinsic/feed-health measurements, adds no persistence and must show the real observation window.
- After STORY-00 evidence, STORY-01 may be considered for deterministic, non-persistent Home-only grouping. STORY-02 additionally requires its design gate. HOME-DAILY-01 and STATS-02 remain dependent on STORY-01 and STATS-01.
- Story representatives, remote LLM defaults, embedding storage, behavioral persistence, broad discovery ranking and user-facing automation execution remain unapproved.

At the 2026-10-22 snapshot, this superseded Section 16 for code/production state. The recovery recorded above closed the operational browser recovery task; Section 19 supersedes this snapshot for current state.

## 18. Historical reconciliation snapshot: post-PR #95 before PR #96 disposition (2026-10-23)

This is the state recorded before PR #96 was merged. Its `main`, PR #96 open-state/head, STORY-00R2B and production-parity fields are a dated historical snapshot and are superseded by Section 19. No historical evidence has been rewritten.

```text
DOCS_DATE=2026-10-23
GITHUB_MAIN=96bd1fe563571bfa322b2fd79f6fc12f49107a76
PRODUCTION_ABOUT_REVISION=96bd1fe563571bfa322b2fd79f6fc12f49107a76
PRODUCTION_SHA=96bd1fe563571bfa322b2fd79f6fc12f49107a76
PRODUCTION_IMAGE=PM_REPORTED_newsflux-local:96bd1fe56357
PRODUCTION_APP_LOAD=PASS
PRODUCTION_DOCKER_IMAGE_INSPECTION=NOT_PERFORMED

PR88_STATUS=MERGED
PR88_MERGE_SHA=3a1b2db07d9df08b8dde9f3148a02e6eb703ec7c
PR90_STATUS=MERGED_PWA03A1
PR90_MERGE_SHA=5ea21363676dd93dde97fd5ff8548e89864495ec
PR91_STATUS=MERGED_PWA03A2A
PR91_MERGE_SHA=de8b4645df1b8ce17b4b02c2d54adb694af25109
PR92_STATUS=MERGED_DOCUMENTATION
PR92_MERGE_SHA=f630fe8843a16a9ff810662632a7b6f253285151
PR93_STATUS=MERGED_PWA03A2C
PR93_MERGE_SHA=950ae61b71433a6fd9c11fed9ed266a17fee3185
PR94_STATUS=MERGED_PWA03A2C1
PR94_MERGE_SHA=6a8068e9809cafdecce0c695c78dcb151d95d4a4
PR95_STATUS=MERGED_PWA03A2B
PR95_MERGE_SHA=96bd1fe563571bfa322b2fd79f6fc12f49107a76
PWA03A2A=COMPLETE_MERGED
PWA03A2C=COMPLETE_MERGED
PWA03A2C1=COMPLETE_MERGED
PWA03A2B=COMPLETE_MERGED
PWA03A2=COMPLETE_PRODUCTION_AT_ABOUT_REVISION

PWA01A_AUDIT=COMPLETE
PWA01A_RESULT=NO_IMPLEMENTATION;D1_MANIFEST_ID_AND_D3_MASKABLE_ICON_DECISIONS_REMAIN_OPEN
PWA01A_PHYSICAL_INSTALL_AND_DEEP_LINK_GATES=NOT_RUN
PWA01B_AUDIT=COMPLETE
PWA01B_RESULT=NO_IMPLEMENTATION;D2_MANIFEST_THEME_AND_BACKGROUND_POLICY_REMAINS_OPEN
PWA01B_RUNTIME_THEME_META=UPDATES_DURING_THEME_CHANGE

STATS01_READINESS=HOLD_PRODUCT_DEFINITION_REQUIRED
STATS01_IMPLEMENTED=NO
STATS01_NEW_PERSISTENCE=NO
STORY00R2B_STATUS=NOT_OBSERVED_IN_THIS_SESSION
STORY00R2B_RESULTS=NOT_CLAIMED

API_NONIDEMPOTENT_RETRY_01=OPEN_DRAFT_PR96
PR96_BASE=96bd1fe563571bfa322b2fd79f6fc12f49107a76
PR96_HEAD=88dc4d7ade30b1576f1c77cab954d7ea187bcbd8
PR96_BRANCH=codex/api-nonidempotent-retry-01
PR96_RED_GREEN=PASS
PR96_NODE_SUITE=509_PASS_2_SKIPPED_511_TOTAL
PR96_LIVE_MINIFLUX_WRITES=0

HOME_PAGINATION_CURSOR_STALL_01=NOT_REPRODUCED_AFTER_PR87
HOME_CURSOR_HARNESS=10_OF_10_PASS
HOME_TIE_RECOVERY=23_OF_23_INCLUDING_PREVIOUSLY_OMITTED_ID
HOME_IMPLEMENTATION_CHANGED_IN_THIS_QUEUE=NO
HOME_DUP_ROOT_CAUSE_01=SEPARATE_INITIAL_DUPLICATE_ID_FINDING_CLOSED_BY_PR77

STORY_IDENTITY=RESEARCH_STATUS_NOT_OBSERVED;NO_RESULT_CLAIMED
MERGE_AUTHORIZED=NO
DEPLOY_AUTHORIZED=NO
PRODUCTION_MUTATIONS=NO
```

### Queue disposition recorded at this historical snapshot

- **PWA-01A installability audit — complete, no implementation.** The generated manifest already follows the configured base path for `start_url` and `scope`; the referenced icons exist, but no maskable icon is present and manifest `id` is not explicitly configured. Root and non-root builds passed. Decisions D1 (stable manifest ID) and D3 (maskable icon art) are still required before implementation. Physical installed-app and deep-link gates were not run.
- **PWA-01B theme audit — complete, no implementation.** Runtime theme-color metadata follows the app theme, while the manifest has one static theme/background pair. Decision D2 is required before changing that policy.
- **STATS-01 — held.** Provider-backed fields exist, but no accepted definition for metric, observation window and presentation semantics was available. No product code or persistence was added.
- **STORY-00R2B — parallel lane status not observed here.** No result is inferred or recorded.
- **API-NONIDEMPOTENT-RETRY-01 / PR #96 — open Draft for PM review.** A transport failure can replay a mutating request under the former shared retry policy; isolated regression coverage and local gates passed. The change disables default POST/PUT retries while preserving GET retries, so consumers of shared POST/PUT calls should be reviewed.
- **HOME_PAGINATION_CURSOR_STALL_01 — not reproduced after PR #87.** The deterministic Home suite passed 10/10; the previous equal-second case loaded 23/23 entries, including the formerly omitted ID. This is a Home cursor result and does not conflate the separate `HOME_DUP_ROOT_CAUSE_01` finding closed by PR #77.

The audit-only PWA phases changed no product code. This historical snapshot records no implementation, merge or deployment authorization.

## 19. Historical canonical state: post-PR #96 (2026-10-23; superseded by Section 20)

GitHub `main` is `fa27a4cec1cae1e887041ee3999622c5b8f76681` after PR #96 merged. Production remains at `96bd1fe563571bfa322b2fd79f6fc12f49107a76`; PR #96 has not been deployed, so main and production are not at parity. PR #95 production evidence is owner-provided and retained as `PM_REPORTED`: exact image/revision, internal and public HTTP checks including the asset-404 canary passed, and rollback image plus compose backup were preserved. The receipt did not report a restart count.

```text
DOCS_DATE=2026-10-23
GITHUB_MAIN=fa27a4cec1cae1e887041ee3999622c5b8f76681
PRODUCT_MAIN_BASELINE=fa27a4cec1cae1e887041ee3999622c5b8f76681
PRODUCTION_SHA=96bd1fe563571bfa322b2fd79f6fc12f49107a76
PRODUCTION_IMAGE=newsflux-local:96bd1fe56357
PRODUCTION_RECEIPT=PM_REPORTED_OWNER_PROVIDED_PR95_EXACT_SHA
PRODUCTION_IMAGE_REVISION=PASS
PRODUCTION_INTERNAL_HTTP=PASS
PRODUCTION_PUBLIC_HTTP=200
PRODUCTION_ASSET_404_CANARY=PASS
PRODUCTION_ROLLBACK_IMAGE_AND_COMPOSE_BACKUP=PRESERVED
PRODUCTION_RESTART_COUNT=NOT_REPORTED
MAIN_PRODUCTION_PARITY=NO
PR96_DEPLOYED=NO

PR96_STATUS=MERGED
PR96_FEATURE_HEAD=98a1f93f9a9ccb411230c041726c4dece1f4e1b9
PR96_MERGE_SHA=fa27a4cec1cae1e887041ee3999622c5b8f76681
API_NONIDEMPOTENT_RETRY_01=COMPLETE
PR96_SIDE_EFFECTING_GET_UPDATE_CONTENT_TRUE=RETRY_FALSE
PR96_RAW_MUTATING_METHODS=POST_PUT_PATCH_DELETE_RETRY_FALSE_BY_DEFAULT
PR96_SAFE_GET_RETRIES=PRESERVED
PR96_EXPLICIT_RETRY_OPT_IN=PRESERVED
PR96_FOCUSED_API_TESTS=20_OF_20_PASS
PR96_FULL_NODE=513_PASS_2_SKIPPED
PR96_LINT_PRETTIER_BUILD_DIFF_CHECK=PASS
PR96_LIVE_MINIFLUX_WRITES=0

STORY00R2B_STATUS=COMPLETE_REJECT
STORY00R2B_PRIMARY_MODEL=mDeBERTa_FULL_ONNX_FP32
STORY00R2B_PRIMARY_POOLED_S1_AUC=0.647
STORY00R2B_SECOND_MODEL=NO
STORY00R2B_LEXICAL_STAGE0_AUC=0.904_DEVELOPMENT_EVIDENCE_ONLY_NOT_ADOPTED
STORY00R2B_POSITIVES_NEVER_CANDIDATES=47_OF_113
STORY00R2B_POSITIVES_VETOED=7
STORY00R2B_PERFECT_VERIFIER_RECALL_CEILING=0.522
STORY00R2B_NEXT=STORY00_R3A_CANDIDATE_GENERATION_FORENSICS

STORY01_ARCHITECTURE=DETERMINISTIC_CONSERVATIVE_V1
STORY01_P1=APPROVED_B_UNREAD_NEWEST_PUBLISHED_LOWEST_ID
STORY01_P2=APPROVED_A_FROZEN_BLIND_SAMPLE_GE72_AUTO_MERGES_0_FALSE_MERGES
STORY01_P3=APPROVED_A_FOR_ENGINE_B_FOR_RELEASE
STORY01_P4=HOLD_PENDING_HOME_COVERAGE_MEASUREMENT
STORY01_IMPLEMENTATION_AUTHORIZED=NO

AUTO01_D1=RESOLVED
AUTO01_V1=MINIFLUX_NATIVE_BLOCK_KEEP_RULES__NEW_ENTRIES_WEBHOOK_TO_N8N__SAVE_ENTRY_WEBHOOK_TO_N8N
NEWSFLUX_TO_N8N_DIRECT_PATH=NO
AUTO01_NEW_PERSISTENCE=NO
AUTO01_D5=RESOLVED_BY_PR96
AUTO01_D3_D4=ENVIRONMENT_DIAGNOSTICS

NNW01_D7=NO_THIRD_PARTY_FAVICON_LOOKUP
NNW01_ICON_PRIORITY=MINIFLUX_PROVIDER_ICON__LOCAL_DETERMINISTIC_MONOGRAM__LOCAL_DEFAULT_ICON
NNW01_READY_FOR_DESIGN=YES
NNW01_IMPLEMENTATION_AUTHORIZED=NO

AUTH_APIKEY_01=ARCHITECTURE_APPROVED_IMPLEMENTATION_HOLD
AUTH_APIKEY_01_LIFECYCLE=CONSENT_PASSWORD_LOGIN_CREATE_KEY_VERIFY_V1_ME_STORE_TOKEN_AND_KEY_ID_THEN_DROP_PASSWORD_LOGOUT_REVOKES_OWN_KEY_FIRST
SECURITY_HEADERS_01=SEPARATE_BACKLOG
SECURITY_HEADERS_01_MIX_WITH_NNW_OR_PWA=NO
STATS01_STATUS=HOLD_PRODUCT_DEFINITION_REQUIRED
HOME_PAGINATION_CURSOR_STALL_01=NOT_REPRODUCED_AFTER_PR87

LAST_COMPLETED_FUNCTIONAL=API_NONIDEMPOTENT_RETRY_01 / PR #96
CURRENT_DOCS_PR=97_DRAFT
MERGE_AUTHORIZED=NO
DEPLOY_AUTHORIZED=NO
```

`AUTH_APIKEY_01` retains the approved consent/create/verify/store/drop-password/revoke lifecycle: after consent, log in with the password, create an app key, verify it through `/v1/me`, store the token and `apiKeyId`, and only then remove the stored password; logout revokes the installation's own key first. `STORY-01` remains unimplemented. Security-header work stays in a separate backlog item and is not combined with NNW or PWA installability.

Historical snapshots may retain earlier values such as `PR96_STATUS=OPEN`, the former PR #96 head, `STORY00R2B_STATUS=NOT_OBSERVED_IN_THIS_SESSION`, and `LAST_COMPLETED_FUNCTIONAL=...PR #85`; those values are not current. PR #96 is merged at the SHA above, production remains at PR #95, and the current functional completion is PR #96.

## 20. Historical canonical state: post-PR #108 (2026-10-24; superseded by Section 21)

> Record of 2026-10-24. Today: PWA-01A is merged and deployed (#114), the `Caddyfile` security headers and CSP shipped, API-key login works (#112), and sidebar width and unread grouping are settled (#116/#128); see the newest entry below.

GitHub `main` is `bc9f175a3447a67b06d7deee12c6e19374bb7664` after PR #108 merged. Production has been deployed and verified live via read-only SSH container inspection to the same commit (`newsflux-local:bc9f175a3447`, OCI revision `bc9f175a3447a67b06d7deee12c6e19374bb7664`, container `newsflux`, 0 restarts, internal HTTP 200, public root HTTP 200, public `/all` SPA fallback HTTP 200, static 404 canary HTTP 404). Main and production are in full parity (`MAIN_PRODUCTION_PARITY=YES`).

```text
DOCS_DATE=2026-10-24
GITHUB_MAIN=bc9f175a3447a67b06d7deee12c6e19374bb7664
PRODUCT_MAIN_BASELINE=bc9f175a3447a67b06d7deee12c6e19374bb7664
PRODUCTION_SHA=bc9f175a3447a67b06d7deee12c6e19374bb7664
PRODUCTION_IMAGE=newsflux-local:bc9f175a3447
PRODUCTION_VERIFICATION=LIVE_VERIFIED_READ_ONLY_SSH_EXACT_SHA
PRODUCTION_CONTAINER=newsflux
PRODUCTION_CONTAINER_STARTED_AT=2026-10-24T04:41:41Z
PRODUCTION_RESTART_COUNT=0
PRODUCTION_IMAGE_REVISION=PASS_bc9f175a3447a67b06d7deee12c6e19374bb7664
PRODUCTION_COMPOSE_CONFIG=/dockerdata/compose/newsflux/compose.yaml
PRODUCTION_INTERNAL_HTTP=PASS_200
PRODUCTION_PUBLIC_HTTP=200
PRODUCTION_PUBLIC_ALL_HTTP=200
PRODUCTION_ASSET_404_CANARY=PASS_404
MAIN_PRODUCTION_PARITY=YES
PR108_DEPLOYED=YES

PR97_STATUS=MERGED_DOCUMENTATION
PR97_MERGE_SHA=a02dd5e7f3aa30253e228c40180f1c8b9e2972b1
PR98_STATUS=MERGED_DEPENDABOT_GOVERNANCE
PR98_MERGE_SHA=231809c7a74b833718a87e0cb78091f89dd00570
PR99_STATUS=MERGED_NNW01P_SOURCE_ICON_PRIVACY
PR99_MERGE_SHA=cb0b200eb5cfd4d8b7e8af3b97a4fa57008b814f
PR100_STATUS=MERGED_NNW01A_SOURCEMARK_PRIMITIVE
PR100_MERGE_SHA=1430674d4322a1703e946bd5fc69c8c3f5bc2fee
PR101_STATUS=MERGED_NNW01B_SOURCEMARK_ADOPTION_SIDEBAR_LISTS
PR101_MERGE_SHA=c7dd7835f90f433323d2c0360c2d34528f95ab61
PR102_STATUS=MERGED_NNW01C_SOURCEMARK_ADOPTION_READER_SETTINGS
PR102_MERGE_SHA=6316f0993c4e45cc84459d84d46a955f2a021dae
PR103_STATUS=MERGED_NNW01D_SOURCEMARK_ADOPTION_FEED_HEADER
PR103_MERGE_SHA=36a78492fec4a673394a7b2b03f4b0a48cde987e
PR104_STATUS=MERGED_NNW02A_NAVIGATION_DENSITY_AUDIT
PR104_MERGE_SHA=b3dcb3c29ad1bb2352381cf79065a8f07167346c
PR105_STATUS=MERGED_NAV_VISUAL_MEDIUM_RAIL
PR105_MERGE_SHA=06e76dcef0f29ed4a104bfe5a3a935719ec46575
PR106_STATUS=OPEN_PARALLEL_STORY_CANDIDATE_RANKING_INCOMPLETE
PR106_HEAD=8f8e59cc1151680cfce3f8475a99aa671de4829b
PR106_DRAFT=YES
PR107_STATUS=MERGED_DESKTOP_COARSE_POINTER_SAFETY
PR107_MERGE_SHA=e50a6b9c494e9fd5c47baa24791249c3f30f5906
PR108_STATUS=MERGED_NNW02C_DISCLOSURE_KEYBOARD_SEMANTICS
PR108_MERGE_SHA=bc9f175a3447a67b06d7deee12c6e19374bb7664

NNW01_SOURCE_IDENTITY=COMPLETED_THROUGH_SLICES_P_A_B_C_D
NNW02A_NAVIGATION_DENSITY_AUDIT=COMPLETED
NAV_VISUAL_MEDIUM_RAIL=COMPLETED
DESKTOP_COARSE_POINTER_SAFETY=COMPLETED
NNW02C_DISCLOSURE_KEYBOARD_SEMANTICS=COMPLETED
PR106_STORY_CANDIDATE_RANKING=PARALLEL_OPEN_INCOMPLETE

NON_NEGOTIABLE_BOUNDARIES=MINIFLUX_IS_SOURCE_OF_TRUTH;NO_NEW_PERSISTENT_STATE_WITHOUT_DECISION;CHRONOLOGICAL_UNREAD_ALL_NO_SILENT_RANKING;GLASS_CHROME_ONLY_OPAQUE_CONTENT;SINGLE_PANE_FIRST_MOBILE_TABLET_FOLD;CRITICAL_MEDIUM_884X1104;NO_BLIND_UPSTREAM_SYNC;EXACT_SHA_DEPLOY_ONLY

PRESERVED_FINDINGS=REACT19_ARCO_ELEMENT_REF;RESIZEOBSERVER_LOOP;MOBILE_SCROLL_FLICKER_01;FOOTERPANEL_CLIPPING;HOME_PAGINATION_CURSOR_STALL_01_NOT_REPRODUCED

CURRENT_PHASE=POST_PR108_CANONICAL_RECONCILIATION
LAST_COMPLETED_FUNCTIONAL=NNW02C_DISCLOSURE_KEYBOARD_SEMANTICS / PR #108
RECOMMENDED_NEXT_TRACK=NNW-05_RESEARCH_STUDY
MERGE_AUTHORIZED=NO
DEPLOY_AUTHORIZED=NO
PRODUCTION_MUTATIONS=NO
```

### Live PR inventory (PRs #97 – #108)

- **PR #97 (`a02dd5e7f3aa30253e228c40180f1c8b9e2972b1`):** docs: reconcile post-PR96 and overnight NewsFlux state. Completed canonical documentation synchronization.
- **PR #98 (`231809c7a74b833718a87e0cb78091f89dd00570`):** chore(ci): integrate upstream Dependabot governance. Harmonized Dependabot rules and update policies with ReactFlux upstream.
- **PR #99 (`cb0b200eb5cfd4d8b7e8af3b97a4fa57008b814f`):** fix(source-identity): remove third-party favicon fallback. Completed NNW01-P privacy baseline, eliminating external favicon network requests.
- **PR #100 (`1430674d4322a1703e946bd5fc69c8c3f5bc2fee`):** feat(source-identity): add SourceMark primitive. Completed NNW01-A, implementing deterministic local monogram and fallback styling.
- **PR #101 (`c7dd7835f90f433323d2c0360c2d34528f95ab61`):** feat(source-identity): adopt SourceMark in Sidebar and article lists. Completed NNW01-B.
- **PR #102 (`6316f0993c4e45cc84459d84d46a955f2a021dae`):** feat(source-identity): complete Reader source identity adoption. Completed NNW01-C in reader view and Settings source lists.
- **PR #103 (`36a78492fec4a673394a7b2b03f4b0a48cde987e`):** feat(source-identity): add SourceMark to Feed header. Completed NNW01-D, closing the NNW01 source identity track.
- **PR #104 (`b3dcb3c29ad1bb2352381cf79065a8f07167346c`):** docs(nav): audit navigation density baseline. Completed NNW-02A audit across mobile, tablet, and desktop viewports.
- **PR #105 (`06e76dcef0f29ed4a104bfe5a3a935719ec46575`):** feat(nav): add medium navigation rail. Implemented 80px responsive Medium Navigation Rail for viewports 768px–991px.
- **PR #106 (`8f8e59cc1151680cfce3f8475a99aa671de4829b`):** feat(story): integrate local candidate ranking pipeline. Active parallel draft track; incomplete pending PM review and runtime parity gates. Must remain isolated.
- **PR #107 (`e50a6b9c494e9fd5c47baa24791249c3f30f5906`):** fix: ensure 48px navigation targets for coarse pointers. Implemented touch safety overrides for coarse pointers while preserving 40px fine-pointer compact density.
- **PR #108 (`bc9f175a3447a67b06d7deee12c6e19374bb7664`):** feat(a11y): use native sidebar navigation semantics. Completed NNW-02C, replacing composite role emulation with native links and button disclosures, native radio arrow keys, and proper drawer Escape delegation.

### Ordered next-track decision matrix

| Candidate | Track Name                    | Status   | Dependencies                         | Decision Required                                                                                                                 | Overlap with PR #106 | Recommended Next             | Rationale                                                                                                          |
| --------- | ----------------------------- | -------- | ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- | -------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| A         | PR106_STORY_CANDIDATE_RANKING | PARALLEL | None (open draft PR #106)            | PM runtime-parity review & gate closure                                                                                           | YES (is PR #106)     | NO                           | Active parallel lane; must remain isolated without duplication or modification.                                    |
| B         | NAV-02F                       | HOLD     | NAV-02 R2 baseline (PR105, 107, 108) | Product decisions on: unread category grouping, desktop sidebar width, showUnreadFeedsOnly persistence, unread count badge format | NO                   | NO                           | Unresolved product decisions; guessing semantics violates core project boundaries.                                 |
| C         | NNW-02B                       | HOLD     | NNW-02A audit (PR104)                | None (PM decided NOT to pursue general density/count-group redesign now)                                                          | NO                   | NO                           | Preserves explicit PM decision to defer general density redesign.                                                  |
| D         | NNW-03 / CHROME-01            | HOLD     | None                                 | Product decisions on contextual control consolidation across top bar and reader header                                            | NO                   | NO                           | `HOLD_PRODUCT_DECISION`. Contextual chrome consolidation remains unresolved.                                       |
| E         | NNW-05                        | READY    | None                                 | PM authorization for bounded research study                                                                                       | NO                   | **YES (Recommended)**        | Bounded research-only study of multi-pane and reference architectures strictly within single-pane-first boundary.  |
| F         | PWA-01A Installability        | HOLD     | PWA-00 baseline                      | Product/design decisions on D1 (manifest ID), D2 (manifest theme colors), D3 (maskable icon art)                                  | NO                   | NO                           | Implementation blocked on open PM decisions D1, D2, D3.                                                            |
| G1        | AUTH_APIKEY_01                | HOLD     | Approved consent lifecycle           | PM authorization to begin implementation                                                                                          | NO                   | NO                           | Implementation on hold preserving consent/verification lifecycle.                                                  |
| G2        | SECURITY_HEADERS_01           | READY    | None                                 | Confirmation of Caddy security header policy (CSP, X-Content-Type-Options, etc.)                                                  | NO                   | ALTERNATIVE (Implementation) | Bounded, identifiable scope in Caddyfile/compose; alternative next implementation track once CSP policy is locked. |

### Enduring governance and implementation guidelines

- **Miniflux Source of Truth:** Miniflux remains authoritative for feeds, categories, entries, read status, and starred status. No client-only persistent database or divergence.
- **Predictable Ordering:** Feeds and entries in All and Unread scopes remain strictly reverse-chronological or chronological. No hidden ranking outside the dedicated Home lane.
- **Glass Restricted to Chrome:** Glassmorphism and translucent tokens apply solely to navigation bars, headers, and floating chrome. Reader cards, article text, and content views remain solid and fully opaque.
- **Single-Pane-First:** Phone, tablet, and foldable devices maintain single-pane-first presentation. Multi-pane layouts are restricted to wide desktop landscape screens.
- **Exact-SHA Deployments:** Production is updated strictly with verified exact OCI revision hashes, never moving branch tags or `latest`.

---

## 21. Historical canonical state: post-PR #114 (2026-10-24; superseded by Section 22)

GitHub `main` is `bf1f911f0e2d405dbf84a04414a04cc0bc6530c9` after PR #114 merged. Production has been deployed and verified live via read-only SSH container inspection to the same commit (`newsflux-local:bf1f911f0e2d`, OCI revision `bf1f911f0e2d405dbf84a04414a04cc0bc6530c9`, image ID `sha256:368310dd4e8080571eb8ab72500cce4b6ac27524f4c04e891bc7d45295b8ba2f`, canonical compose SHA `8cac8c8c2a9ceecdbd5f9cad4a3b026b3e65bb6024fc88123e41843b4549a8f4`, container `newsflux`, 0 restarts, internal HTTP 200, public root HTTP 200 at `https://reader.example.com/`, public `/all` SPA fallback HTTP 200, PWA manifest HTTP 200, static 404 canary HTTP 404, story ranker port 8000 absent). Main and production are in full parity (`MAIN_PRODUCTION_PARITY=YES`). Prior to this reconciliation PR (#118, currently Draft), there were zero open pull requests on GitHub (`OPEN_PRS_BEFORE_RECONCILIATION=NONE`, `OPEN_OTHER_PRS=NONE`). PR #118 is expected to close upon merge, restoring a clean queue.

```text
DOCS_DATE=2026-10-24
GITHUB_MAIN=bf1f911f0e2d405dbf84a04414a04cc0bc6530c9
PRODUCT_MAIN_BASELINE=bf1f911f0e2d405dbf84a04414a04cc0bc6530c9
PRODUCTION_SHA=bf1f911f0e2d405dbf84a04414a04cc0bc6530c9
PRODUCTION_IMAGE=newsflux-local:bf1f911f0e2d
PRODUCTION_IMAGE_ID=sha256:368310dd4e8080571eb8ab72500cce4b6ac27524f4c04e891bc7d45295b8ba2f
PRODUCTION_VERIFICATION=LIVE_VERIFIED_READ_ONLY_SSH_EXACT_SHA
PRODUCTION_CONTAINER=newsflux
PRODUCTION_CONTAINER_STARTED_AT=2026-10-24T20:28:11Z
PRODUCTION_RESTART_COUNT=0
PRODUCTION_IMAGE_REVISION=PASS_bf1f911f0e2d405dbf84a04414a04cc0bc6530c9
PRODUCTION_COMPOSE_CONFIG=/dockerdata/compose/newsflux/compose.yaml
PRODUCTION_COMPOSE_SHA=8cac8c8c2a9ceecdbd5f9cad4a3b026b3e65bb6024fc88123e41843b4549a8f4
PRODUCTION_ROLLBACK_COMPOSE=/dockerdata/compose/newsflux/compose.yaml.pre-bf1f911f0e2d-20261024-172809
PRODUCTION_ROLLBACK_SCRIPT=/root/newsflux-rollback-bf1f911f0e2d-20261024-172809.sh
PRODUCTION_INTERNAL_HTTP=PASS_200
PRODUCTION_PUBLIC_HTTP=200
PRODUCTION_PUBLIC_ALL_HTTP=200
PRODUCTION_PWA_MANIFEST_HTTP=200
PRODUCTION_ASSET_404_CANARY=PASS_404
LIVE_PUBLIC_EDGE_HSTS=OBSERVED
MAIN_PRODUCTION_PARITY=YES
OPEN_PRS_BEFORE_RECONCILIATION=NONE
CURRENT_RECONCILIATION_PR=118_DRAFT
OPEN_OTHER_PRS=NONE

PR109_STATUS=MERGED_DOCUMENTATION
PR109_MERGE_SHA=701895fd690fd3833d0f4a5b1d5a09e22e9731a2
PR106_STATUS=MERGED_DORMANT
PR106_MERGE_SHA=4cb99e196f88b01602a7fa53575430dd74ec5f94
PR111_STATUS=MERGED_SECURITY_HEADERS_BASELINE
PR111_MERGE_SHA=3c1eeb03501dd0993d201c588632fa3c59b0ff7e
PR110_STATUS=MERGED_RESEARCH_STUDY
PR110_MERGE_SHA=fac87b621a63393da6987cf89f6b85c12cede994
PR115_STATUS=MERGED_TEST_STABILIZATION
PR115_MERGE_SHA=a62f53982dd7e0cff4fa2ee90a15574dc490a5d3
PR116_STATUS=MERGED_NAV_COUNT_SEMANTICS
PR116_MERGE_SHA=7c429766e24fd3fbb8a07e126f816d665d19b130
PR117_STATUS=MERGED_CONTEXTUAL_CHROME
PR117_MERGE_SHA=f79a4369677c45122faa8190269ff71eeec0ec76
PR113_STATUS=MERGED_CPU_RUNTIME_CONTRACT
PR113_MERGE_SHA=dd2e9e6ec429d2a8c01a9736b3090b4d20f2c4eb
PR112_STATUS=MERGED_AUTH_APIKEY
PR112_MERGE_SHA=3859e18d4744c7cbbdd97bdee9de3d6fe77ad99b
PR114_STATUS=MERGED_DEPLOYED_COMPLETE
PR114_MERGE_SHA=bf1f911f0e2d405dbf84a04414a04cc0bc6530c9

PR114_DEPLOYMENT_STATUS=PASS
PWA_D1=APPROVED
PWA_D2=APPROVED
PWA_D3=APPROVED
REAL_DEVICE_D3_GATE=PASS

AUTH_APIKEY_01=MERGED_DEPLOYED
MANUAL_TOKEN_AUTH_PRESERVED=YES
AUTH_TRANSACTION_JOURNAL=FAIL_CLOSED_PERSISTENT

STORY_CANDIDATE_RANKING_CODE=MERGED
STORY_CANDIDATE_RANKING_RUNTIME=DISABLED
STORY_CANDIDATE_RANKING_PRODUCTION_ACTIVATION=NOT_AUTHORIZED
STORY_POLICY_E=APPROVED_AS_FUTURE_ACTIVATION_CONTRACT
FULL_POLICY_E_ACTIVATION_GATE=NOT_PROVEN

NNW05_RESEARCH=COMPLETED
SECURITY_HEADERS_BASELINE=COMPLETED
NAV02F_DETERMINED_SLICE=COMPLETED
NNW03_CHROME01_DETERMINED_SLICE=COMPLETED

NON_NEGOTIABLE_BOUNDARIES=MINIFLUX_IS_SOURCE_OF_TRUTH;NO_NEW_PERSISTENT_STATE_WITHOUT_DECISION;CHRONOLOGICAL_UNREAD_ALL_NO_SILENT_RANKING;GLASS_CHROME_ONLY_OPAQUE_CONTENT;SINGLE_PANE_FIRST_MOBILE_TABLET_FOLD;CRITICAL_MEDIUM_884X1104;NO_BLIND_UPSTREAM_SYNC;EXACT_SHA_DEPLOY_ONLY

EXPLICIT_HOLDS=WIDE_DESKTOP_MULTI_PANE_ACTIVATION;AUTOMATIC_VS_OPT_IN_MULTI_PANE;MULTI_PANE_THRESHOLD;HOME_MULTI_PANE_INCLUSION;UNREAD_CATEGORY_GROUPING;DESKTOP_SIDEBAR_WIDTH_CHANGES;SHOW_UNREAD_FEEDS_ONLY_DEFAULT_CHANGE;SIDEBAR_VISUAL_COUNT_CAPPING;STRUCTURAL_FOOTERPANEL_SEARCHANDSORTBAR_CONSOLIDATION;HIDING_MARK_OLDER_ON_TODAY;MOBILE_SOURCES_DRAWER_DESTINATION_DEDUPLICATION;STORY_RANKER_ACTIVATION;NEW_NEWSFLUX_PERSISTENT_CONTENT_STATE;ML_PERSONALIZATION

PRESERVED_FINDINGS=REACT19_ARCO_ELEMENT_REF;RESIZEOBSERVER_LOOP;MOBILE_SCROLL_FLICKER_01;FOOTERPANEL_CLIPPING;HOME_PAGINATION_CURSOR_STALL_01_NOT_REPRODUCED;CHROME_ANDROID_3_BUTTON_NAV_BAR;OLED_SYSTEM_BAR_CANVAS_SEAM

UPSTREAM_LAST_REVIEWED_SHA=3b2b08fb6036ef94f92a757ac6f3df889be8515c
UPSTREAM_CURRENT_MAIN_OBSERVED=f4dfd1c9999d1d72a1164d7fbbe08da972e4ab1b
UPSTREAM_COMMITS_SINCE_REVIEW=13
UPSTREAM_AUDIT_STATUS=PENDING_RECOMMENDED_NEXT

CURRENT_PHASE=POST_PR114_CANONICAL_RECONCILIATION
LAST_COMPLETED_FUNCTIONAL=PWA-01A_INSTALLABILITY / PR #114
RECOMMENDED_NEXT_TRACK=UPSTREAM_AUDIT_02
MERGE_AUTHORIZED=NO
DEPLOY_AUTHORIZED=NO
PRODUCTION_MUTATIONS=NO
```

### Live PR inventory (PRs #109 – #117)

- **PR #109 (`701895fd690fd3833d0f4a5b1d5a09e22e9731a2`):** docs: reconcile post-PR108 canonical project state and roadmap. Completed post-PR108 canonical documentation synchronization.
- **PR #106 (`4cb99e196f88b01602a7fa53575430dd74ec5f94`):** feat(story): integrate local candidate ranking pipeline. Integrated dormant story candidate ranking pipeline; zero runtime cost when disabled; runtime inactive.
- **PR #111 (`3c1eeb03501dd0993d201c588632fa3c59b0ff7e`):** security: add conservative response header baseline. Caddy response-header baseline: X-Content-Type-Options: nosniff and Referrer-Policy: strict-origin-when-cross-origin.
- **PR #110 (`fac87b621a63393da6987cf89f6b85c12cede994`):** docs(design): study wide-desktop multi-pane architecture. Completed NNW-05 research study; affirmed single-pane-first boundary; multi-pane on desktop remains on hold.
- **PR #115 (`a62f53982dd7e0cff4fa2ee90a15574dc490a5d3`):** test(home): stabilize Home Recent state-recovery harness. Stabilizes Home Recent empty-state recovery test harness in scripts/tests/phase2c-editorial-home.jsx (HARNESS_ONLY, PRODUCT_CODE_CHANGED=NO).
- **PR #116 (`7c429766e24fd3fbb8a07e126f816d665d19b130`):** feat(nav): harden NAV-02F count semantics. Implemented plural-aware accessible count labels across locales using `Intl.PluralRules`; unresolved grouping/width remain on hold.
- **PR #117 (`f79a4369677c45122faa8190269ff71eeec0ec76`):** feat(chrome): harden contextual controls and touch targets. Contextual-chrome accessibility/touch-target hardening: FooterPanel radiogroup semantics, History visibility semantics, >=44x44 Home/SearchModal controls, and 12-surface control inventory; structural consolidation remains HOLD_PRODUCT_DECISION.
- **PR #113 (`dd2e9e6ec429d2a8c01a9736b3090b4d20f2c4eb`):** chore(story): harden Linux CPU runtime reproducibility. Enforced CPU-only `torch==2.14.1+cpu` wheel via PyTorch CPU wheel index; Policy E approved as future contract; ranker runtime remains disabled and dormant.
- **PR #112 (`3859e18d4744c7cbbdd97bdee9de3d6fe77ad99b`):** feat(auth): migrate NewsFlux sessions to dedicated API keys. Dedicated API key provisioning; manual token authentication preserved; persistent fail-closed auth transaction journal in `localStorage` for lost-create-response orphan key recovery and stale/corrupt/foreign-scope safety.
- **PR #114 (`bf1f911f0e2d405dbf84a04414a04cc0bc6530c9`):** feat(pwa): harden cross-platform installability. PWA-01A installability hardening; D1/D2/D3 approved; real-device D3 gate PASS on Fold; non-blocking residuals recorded; deployed to production at `bf1f911f0e2d`.

### Ordered next-track decision matrix

| Candidate | Track Name                            | Status  | Dependencies                                                         | Decision Required                                                                                                                                         | Recommended Next      | Rationale                                                                                                                                     |
| --------- | ------------------------------------- | ------- | -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| A         | UPSTREAM_AUDIT_02                     | READY   | PR #118 canonical reconciliation must close first; no other open PRs | Authorization to audit `electh/ReactFlux` from `3b2b08fb` against current upstream main (`f4dfd1c9999d1d72a1164d7fbbe08da972e4ab1b`, 13 commits observed) | **YES (Recommended)** | Governance priority: review upstream drift after closing PRs #106–#117. Last audited at PR #85. Read-only classification only, no blind sync. |
| B         | NAV-02F (Unresolved Areas)            | HOLD    | NAV-02F determined slice merged (PR #116)                            | Product decisions on: unread category grouping, desktop sidebar width, showUnreadFeedsOnly default change, badge count capping                            | NO                    | Unresolved product decisions remain on hold; guessing semantics violates core project boundaries.                                             |
| C         | NNW-03 / CHROME-01 (Unresolved Areas) | HOLD    | NNW-03 determined slice merged (PR #117)                             | Product decisions on: structural FooterPanel/SearchAndSortBar consolidation, hiding Mark older as read on /today                                          | NO                    | Unresolved product decisions remain on hold.                                                                                                  |
| D         | NNW-05 (Wide Desktop Multi-Pane)      | HOLD    | NNW-05 research study merged (PR #110)                               | PM product decisions on wide-desktop activation, threshold, automatic vs opt-in, Home inclusion                                                           | NO                    | Single-pane-first boundary remains binding; multi-pane layout activation remains on hold.                                                     |
| E         | STORY_01 (Production Activation)      | HOLD    | Runtime contract merged (PR #106, #113)                              | PM production activation authorization & execution of full Policy E evidence gate                                                                         | NO                    | Story ranker runtime remains disabled and dormant; Policy E approved as future contract; activation not authorized.                           |
| F         | PWA-02 / PWA-03A Follow-ups           | PLANNED | PWA-01A merged & deployed (PR #114)                                  | PM prioritization of update-safety / service-worker lifecycle (PWA-03A) or device defect adaptation (PWA-02)                                              | NO                    | PWA-01A installability is complete; residual findings (`CHROME_ANDROID_3_BUTTON_NAV_BAR`, `OLED_SYSTEM_BAR_CANVAS_SEAM`) are non-blocking.    |

### Enduring governance and implementation guidelines

- **Miniflux Source of Truth:** Miniflux remains authoritative for feeds, categories, entries, read status, and starred status. No client-only persistent database or divergence.
- **Predictable Ordering:** Feeds and entries in All and Unread scopes remain strictly reverse-chronological or chronological. No hidden ranking outside the dedicated Home lane.
- **Glass Restricted to Chrome:** Glassmorphism and translucent tokens apply solely to navigation bars, headers, and floating chrome. Reader cards, article text, and content views remain solid and fully opaque.
- **Single-Pane-First:** Phone, tablet, and foldable devices maintain single-pane-first presentation. Multi-pane layouts are restricted to wide desktop landscape screens.
- **Exact-SHA Deployments:** Production is updated strictly with verified exact OCI revision hashes, never moving branch tags or `latest`.

---

## 22. Historical snapshot: post-UPSTREAM_AUDIT_02 and PR #120 (2026-10-24)

This section records the 2026-10-24 snapshot and supersedes the post-PR #114 record only within that historical sequence. The current canonical state is at the top of this roadmap. Live GitHub checks on 2026-10-24 found `main` at `4c91f25f0ac92c9806f31ea7b766d28d22eb0d28` and no open PRs before that documentation reconciliation. Production was described from the owner-reported PR #114 runtime baseline; it was not re-inspected or modified by that documentation task.

```text
GITHUB_MAIN=4c91f25f0ac92c9806f31ea7b766d28d22eb0d28
PRODUCTION_SHA=bf1f911f0e2d405dbf84a04414a04cc0bc6530c9
PRODUCTION_IMAGE=newsflux-local:bf1f911f0e2d
PRODUCTION_IMAGE_ID=sha256:368310dd4e8080571eb8ab72500cce4b6ac27524f4c04e891bc7d45295b8ba2f
PRODUCTION_COMPOSE_SHA=8cac8c8c2a9ceecdbd5f9cad4a3b026b3e65bb6024fc88123e41843b4549a8f4
PRODUCTION_STATE_SOURCE=OWNER_REPORTED_EXACT_SHA_HANDOFF
PRODUCTION_STATE=UNCHANGED_INTENTIONALLY
MAIN_PRODUCTION_SHA_PARITY=NO
APPLICATION_RUNTIME_DELTA_SINCE_PRODUCTION=NO
DEPLOYMENT_REQUIRED_FOR_PRS_118_119_120=NO

PR118_STATUS=MERGED_DOCUMENTATION
PR118_MERGE_SHA=27ace63bf524304fe28b9fffb61e3da049c5a6a8
PR119_STATUS=MERGED_UPSTREAM_INTEGRATE
PR119_MERGE_SHA=aed1459f2546fd987718723ab11293793a7afa13
PR120_STATUS=MERGED_UPSTREAM_ADAPT
PR120_MERGE_SHA=4c91f25f0ac92c9806f31ea7b766d28d22eb0d28

UPSTREAM_AUDIT_02=COMPLETE_ACCEPTED
UPSTREAM_LAST_REVIEWED_BEFORE=3b2b08fb6036ef94f92a757ac6f3df889be8515c
UPSTREAM_LAST_REVIEWED_AFTER=f4dfd1c9999d1d72a1164d7fbbe08da972e4ab1b
UPSTREAM_CURRENT_MAIN=f4dfd1c9999d1d72a1164d7fbbe08da972e4ab1b
UNREVIEWED_UPSTREAM_COMMITS_AFTER_AUDIT=0
UPSTREAM_COMMITS_REVIEWED=13
LAST_INTEGRATED_UPSTREAM_SHA=3b2b08fb6036ef94f92a757ac6f3df889be8515c

LATEST_RUNTIME_DEPLOYED_TRACK=PWA-01A / PR #114
LATEST_MERGED_TRACK=UPSTREAM_AUDIT_02_ACTIONABLE_INTEGRATIONS / PR #120
LAST_COMPLETED_TRACK=UPSTREAM_AUDIT_02_ACTIONABLE_INTEGRATIONS / PR #120
CURRENT_PHASE=POST_UPSTREAM_AUDIT_02_CANONICAL_RECONCILIATION
RECOMMENDED_NEXT_TRACK=PWA-VAL-01_RUNTIME_DEVICE_VALIDATION (EVIDENCE_ONLY; PM PRIORITIZATION REQUIRED)
IMPLEMENTATION_AUTHORIZED=NO
MERGE_AUTHORIZED=NO
DEPLOY_AUTHORIZED=NO
```

### UPSTREAM_AUDIT_02 outcome

The PM accepted the formal review of 13 commits from `3b2b08fb6036ef94f92a757ac6f3df889be8515c` through the live upstream `main` at `f4dfd1c9999d1d72a1164d7fbbe08da972e4ab1b`. Live upstream `main` remained at that reviewed SHA; there are zero unreviewed commits after the audit. The reviewed frontier is not the integrated code frontier: `LAST_INTEGRATED_UPSTREAM_SHA` remains `3b2b08fb...`.

| Classification | Upstream commit(s)                                                                                                                                                                                                                                                                                                                                             | Disposition                                                                                                                                                                                                          |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| INTEGRATE (1)  | `df1690e454ef62b6d3fe143c2f17595eb4d1842b`                                                                                                                                                                                                                                                                                                                     | Implemented by PR #119 (`aed1459f2546fd987718723ab11293793a7afa13`); font failure-report comments now use `GITHUB_REPOSITORY`.                                                                                       |
| ADAPT (1)      | `d55916e8f8e67474bc500d6a01abcbdcb7d18eb8`                                                                                                                                                                                                                                                                                                                     | Adapted by PR #120 (`4c91f25f0ac92c9806f31ea7b766d28d22eb0d28`); preserves restricted Docker GHA cache exports, fatal build/push errors and existing provenance/publishing authorization.                            |
| SKIP (3)       | `2edb62a1c1156cae9f51a119cd16625be8756470`; `bb4c2c0c318cc6d8fee68026a133ec8db2b0a4fc`; `8b38b1b0c779da34fec5278bb301a082c54ffd9a`                                                                                                                                                                                                                             | Knip is dev-tooling maintenance outside sync scope; Dependabot grouping and `--ignore-scripts` are already covered in NewsFlux.                                                                                      |
| HOLD (8)       | `28bb8d625bde098f0c6a0f163a77beffb441ca9f`; `ece96d8a2739f3fa4d5c3372caedeb7c96ad6b36`; `83fa55b7cc5a12b76a0a1dd1536eac5efa3f73b3`; `6920689085a76ccb6b904bdd431aae8a313cc75d`; `ff0357fd07f5fd79bebdd0fe697bf31b0ac9efd1`; `77973ed1f655089433edb7c1beef39d57179a150`; `5f9507b93b2cf61d9f5d0a7eef99fe6bd98a2170`; `f4dfd1c9999d1d72a1164d7fbbe08da972e4ab1b` | React 19.3.1, ReactDOM 19.3.1, PostCSS 8.5.31, Virtua 0.53.6, html-react-parser 6.1.9, Vite 8.3.5, React Router 8.5.0 and Framer Motion 14.6.0 remain separate dependency regressions; no bulk update is authorized. |

### Production and merged PR state

| PR   | Current result                                                          | Runtime effect                                       |
| ---- | ----------------------------------------------------------------------- | ---------------------------------------------------- |
| #118 | Merged documentation at `27ace63bf524304fe28b9fffb61e3da049c5a6a8`      | Documentation only; no application runtime change.   |
| #119 | Merged upstream INTEGRATE at `aed1459f2546fd987718723ab11293793a7afa13` | GitHub font workflow only; no deployment required.   |
| #120 | Merged upstream ADAPT at `4c91f25f0ac92c9806f31ea7b766d28d22eb0d28`     | GitHub deploy workflow only; no deployment required. |

Production remains `bf1f911f0e2d405dbf84a04414a04cc0bc6530c9` (`newsflux-local:bf1f911f0e2d`, image ID `sha256:368310dd4e8080571eb8ab72500cce4b6ac27524f4c04e891bc7d45295b8ba2f`, compose SHA `8cac8c8c2a9ceecdbd5f9cad4a3b026b3e65bb6024fc88123e41843b4549a8f4`). These exact production identifiers are from the owner-reported handoff, not a fresh server inspection. The main/production SHA parity is NO, but there is no application runtime delta since production because the intervening main commits were documentation and workflow-only. No catch-up deploy is required for #118–#120; production intentionally remains unchanged.

### Product baseline and holds recorded on 2026-10-24

- **PWA:** PWA-01A / PR #114 is complete, merged and deployed; D1/D2/D3 are approved and the real-device D3 gate passed. PWA-03A update safety/recovery is complete in the deployed baseline. PWA-VAL-01 remains a planned evidence-only device/runtime validation; PWA-02 stays defect-driven. This roadmap does not authorize implementation or promotion.
- **Authentication:** AUTH_APIKEY_01 is complete, merged and deployed; manual token authentication remains supported and the consent/create/verify/store/drop-password/revoke lifecycle is preserved.
- **Story:** ranking code is merged but runtime-disabled; production activation is not authorized. CPU acceptance is a proposed policy awaiting PM decision; recorded measurements do not constitute adoption or authorization.
- **NNW/navigation:** NNW-05 research, NAV-02F determined slice and NNW-03/CHROME-01 determined slice are complete; unresolved product decisions remain held below.
- **Source of truth:** Miniflux remains authoritative for feeds, categories, read and starred state. All/Unread remain chronological and predictable; no silent ranking. New persistent NewsFlux content state and ML personalization remain unauthorized.
- **Open product holds:** wide-desktop multi-pane activation; automatic vs. opt-in mode; threshold; Home inclusion; unread category grouping; desktop Sidebar width; changing the `showUnreadFeedsOnly` default; visual count capping; FooterPanel/SearchAndSortBar consolidation; hiding Mark older as read on `/today`; mobile Sources drawer destination deduplication; Story production activation; new persistent content state; ML personalization.
- **Open findings:** React 19 Arco `element.ref`; ResizeObserver loop; MOBILE_SCROLL_FLICKER_01; FooterPanel clipping; HOME_PAGINATION_CURSOR_STALL_01 (not reproduced after PR #87); Chrome Android three-button navigation bar; OLED system-bar canvas seam.

### Docker publishing identity — separate architecture backlog

`DOCKER_PUBLISHING_IDENTITY_01` is `BACKLOG_HOLD` (`HOLD_ARCHITECTURE_AUDIT_REQUIRED`). Nine workflows gated on the upstream repository's name never ran in this fork and were removed on 2027-01-02, together with the root compose file that started the upstream image; `dependabot-auto-merge.yml` stays: its first job checks Dependabot's pull requests here, and the two that comment and merge are still gated on the upstream name and never run. Publishing remains blocked for `jfsdias/NewsFlux`. A separate decision must establish whether NewsFlux wants GitHub/Docker Hub publishing given its self-hosted exact-SHA local-image production model. Do not enable publishing, change guards or destination, add credentials, or alter topology in this roadmap reconciliation.

### Next-track decision matrix recorded on 2026-10-24

At the 2026-10-24 snapshot, UPSTREAM_AUDIT_02 was removed from that snapshot's ready/recommended queue. PWA-VAL-01 was listed as an evidence-only validation candidate, subject to PM prioritization, device availability and its runbook; this historical recommendation does not describe the current queue or authorize implementation.

| Candidate                            | Status                            | Gate / decision                                                                                                                                                | Recommended order              |
| ------------------------------------ | --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| PWA-VAL-01 runtime/device validation | PLANNED — evidence-only           | PM prioritization and physical-device availability; no code, deploy or inferred screen-reader PASS.                                                            | **Recommended next candidate** |
| NAV-02F decisions                    | HOLD — product                    | Decide unread category grouping, Sidebar width, unread-only default and count capping.                                                                         | Later, after decisions         |
| NNW-03 / CHROME-01 decisions         | HOLD — product                    | Decide structural FooterPanel/SearchAndSortBar consolidation and `/today` Mark older behavior.                                                                 | Later, after decisions         |
| NNW-05 wide-desktop multi-pane       | HOLD — product                    | Decide activation, automatic vs. opt-in, threshold and Home inclusion.                                                                                         | Later, after decisions         |
| Story activation                     | HOLD — product/evidence           | Runtime stays disabled; CPU acceptance policy remains proposed and PM-decision-required; complete activation evidence and explicit authorization are required. | No activation authorized       |
| Eight upstream dependency updates    | HOLD — isolated regression slices | Assess each production/build/visual/lockfile impact independently.                                                                                             | No bulk update                 |
| DOCKER_PUBLISHING_IDENTITY_01        | BACKLOG — architecture            | Decide whether to establish registry publishing before changing identity, guards, credentials or release topology.                                             | Unordered                      |

The next step is a prioritization decision for PWA-VAL-01, not automatic execution. Every item remains subject to the project rules: one purpose per PR, no blind upstream sync, no new persistent state without architecture approval, and no merge without explicit user authorization.

## 23. Historical canonical state: post-PR #129 / STORY-01B-R (2026-10-25; followed by the 2026-11-06 snapshot in Section 24)

This section supersedes the historical post-NAV-02F-A state. GitHub main was live-verified at `de138bc961d665005fe3322082034963bf263b16` following the merge of STORY-01B-R (PR #129). Deployed production application revision remains `dc4154d7729204c65c8a1abaa50f9bfc9f92be64` (image `newsflux-local:dc4154d77292`). Main/production SHA parity is NO, but MAIN_PRODUCTION_PARITY_REQUIRED is NO: PR #129 was exclusively research documentation and offline harness tooling, introducing zero product runtime changes and zero production import changes. This divergence is intentional (`INTENTIONAL_DIVERGENCE=YES`, `DEPLOYMENT_DRIFT_REQUIRING_REMEDIATION=NO`); no deployment or canary is required (`DEPLOY_REQUIRED=NO`, `CANARY_REQUIRED=NO`).

NAV-02F-A is completed (`PR128_MERGE_SHA=dc4154d7729204c65c8a1abaa50f9bfc9f92be64`). Unread source navigation regained category rhythm without collapsible hierarchy or persistent state. `showUnreadFeedsOnly` default remains false; sidebar width unchanged; exact unread counts preserved.

STORY-01B-R is completed (`PR129_MERGE_SHA=de138bc961d665005fe3322082034963bf263b16`). Mode was bounded research, reference audit, corpus contract, offline feature extraction harness, and draft PR. No product activation, no home clustering, no All/Unread change, no deploy.

The active track is `STORY-01B-D` (`GOLD DATASET`, `IN_PROGRESS`), which is authorized and has reached the `HUMAN_LABELING_GATE` (`STORY_01B_D_PREFLIGHT=PASS`, `READY_FOR_HUMAN_LABELING=YES`, `NEXT_AUTHORIZED_ACTION=HUMAN_LABELING_ONLY`). Essential private annotation artifacts remain preserved locally (`STORY01B_D_TOOLING_PERSISTENCE=PARTIAL`, `STORY01B_D_PRIVATE_ANNOTATION_UI_PRESENT=YES`, `STORY01B_D_PRIVATE_QUEUE_PRESENT=YES`), while dedicated development branch/worktree are not present (`STORY01B_D_LOCAL_BRANCH_PRESENT=NO`, `STORY01B_D_WORKTREE_PRESENT=NO`). Open PR inventory includes PR #130 (`codex/docs-reconcile-post-pr129`, draft documentation reconciliation). Downstream modeling and clustering tracks remain unauthorized (`STORY_01B_M=NOT_AUTHORIZED`, `STORY_01B_C=NOT_AUTHORIZED`, `STORY_02=NOT_AUTHORIZED`).

### NAV-02F Product Decisions (Completed in PR #128)

- **A. Unread category grouping (ADAPT):** COMPLETED in PR #128. Unread feed navigation displays non-collapsible, non-interactive category headings with existing feed rows underneath. Only categories containing at least one matching unread feed appear.
- **B. Default mode:** `showUnreadFeedsOnly` default remains `false` in `src/utils/settings-schema.js` (`NO_DEFAULT_BEHAVIOR_CHANGE=YES`). Existing explicit Unread / All radio toggle remains canonical.
- **C. Sidebar width:** Current contract preserved (`SIDEBAR_WIDTH_CHANGED=NO`). No sidebar width changes.
- **D. Count capping:** No capping (`COUNT_CAPPING=NONE`). Exact unread counts are preserved without 99+, 999+, abbreviated, or K-format counts for RSS predictability and accessible count labels.

### STORY-01B Track Progress and Invariants

- **STORY-01B-R (Completed in PR #129):**
  - Audited NewsBlur reference (`samuelclay/NewsBlur` @ `d7c61b5b3ed7a991a2385b1991449085029711d6`), analyzing two-tier clustering, Redis storage, river view folding, and transitive chaining failure modes in `docs/research/STORY01B_NEWSBLUR_REFERENCE.md`.
  - Formalized frozen Home-200 corpus (`c12842f11c2bb3e941f182ed946e6a98ae6c70bb69ea8e7908285506af8a2ed8` via `HISTORICAL_ARTIFACT_DECLARATION`, byte SHA256 `0dbd48cdb37063f3a1683f7ef8fc9a2582196a2e8d42c34485b85e12242178f0`, 200 articles, 18,953 cross-feed pairs), pairwise feature schema (`story01b-pair-v1`), 4-class label taxonomy (`SAME_EVENT`, `RELATED_TOPIC`, `DIFFERENT_EVENT`, `UNCERTAIN`), asymmetric loss policy (`FALSE_MERGE_COST > FALSE_SPLIT_COST`), and rejection of unrestricted union-find (`UNRESTRICTED_UNION_FIND_FOR_FINAL_CLUSTERING=REJECTED`) in `docs/research/STORY01B_CORPUS_AND_LABEL_CONTRACT.md`. Storage governance: `STORY_IDENTITY_PRODUCTION_STORAGE=HOLD_ARCHITECTURE_DECISION`, `CLUSTER_WIDE_MARK_READ=HOLD_PRODUCT_DECISION`, `NEW_PRODUCTION_PERSISTENT_STATE_AUTHORIZED=NO`.
  - Implemented reproducible offline research harness in `scripts/research/story-identity-v1/` (moved to `research/` on 2026-11-26) (`harness.py`, `test_harness.py`) validating corpus integrity, Qwen/Mistral embeddings, candidate universe, mathematical semantic vector cosine parity (`PAIR_SCORE_PARITY_GATE=PASS`), transitive chain candidate detection (`TRANSITIVE_CHAIN_CANDIDATE_COUNT=12`), deterministic feature extraction, and 10-strata empirical sampling (`RANDOM_SEED=20261025`, 141 candidate pairs).
- **STORY-01B-D (Completed):**
  - Completed model-blinded human labeling, boundary adjudication, and diversity hardening.
  - Frozen canonical gold dataset `story01b-gold-v1` (Byte SHA256: `150db715c499835c5ec4d7b2d4d0ea5875913f5c4717aa30258af4dfed640b2b`, 156 deduplicated pairs) outside git in read-only storage (`0444`).
  - Class distribution: `SAME_EVENT=57` (36.54%), `RELATED_TOPIC=19` (12.18%), `DIFFERENT_EVENT=80` (51.28%), `UNCERTAIN=0` (0.00%).
  - Ten distinct episode families established for `SAME_EVENT`, reducing dominant family concentration from 89.4% to 73.68% (`IPHONE_DUO_FIRST_GEN_LAUNCH` = 42 pairs; 15 non-Duo positive pairs across 9 families).
- **STORY-01B-D4 (Current Documentation Reconciliation):**
  - Reconciled operational story identity contract in `docs/research/STORY01B_CORPUS_AND_LABEL_CONTRACT.md` and roadmap: `SAME_EVENT` defined as articles whose primary editorial subject belongs to the same coherent developing news episode; enshrinement of `PRIMARY_SUBJECT_REQUIRED=YES`, `MULTI_TOPIC_INHERITANCE=NO`, `SAME_SUBJECT != SAME_EVENT`, conservative separation under asymmetric cost, rejection of unrestricted union-find transitivity, binary ML objective formulation with `RELATED_TOPIC` as critical hard-negative, prohibition of naive pair random splitting, article-disjoint cross-validation contract, and episode-macro evaluation metrics.
- **Invariants:** Zero product code modifications; zero network inference (`MISTRAL_API_CALLS=0`, `OLLAMA_CALLS=0`); zero Miniflux mutations (`MINIFLUX_WRITES=0`); private artifacts excluded from git (`PRIVATE_ARTIFACT_TRACKED_BY_GIT=NO`).

```text
GITHUB_MAIN=84183b78e56dc4f20f5ff8e40c7944f35707b143
PRODUCTION_SHA=dc4154d7729204c65c8a1abaa50f9bfc9f92be64
PRODUCTION_IMAGE=newsflux-local:dc4154d77292
MAIN_PRODUCTION_SHA_PARITY=NO
MAIN_PRODUCTION_PARITY_REQUIRED=NO
INTENTIONAL_DIVERGENCE=YES
DEPLOYMENT_DRIFT_REQUIRING_REMEDIATION=NO
APPLICATION_RUNTIME_DELTA_SINCE_PRODUCTION=NO
DEPLOY_REQUIRED=NO
CANARY_REQUIRED=NO

UPSTREAM_LAST_REVIEWED=f4dfd1c9999d1d72a1164d7fbbe08da972e4ab1b
UPSTREAM_DRIFT_FROM_REVIEWED_BASELINE=NO

PR130_MERGE_SHA=84183b78e56dc4f20f5ff8e40c7944f35707b143
PR130_SCOPE=DOCUMENTATION_RECONCILIATION_POST_PR129
CURRENT_OPEN_PR=NONE_PRE_PR131
CURRENT_PR_SCOPE=STORY_01B_D4_CONTRACT_RECONCILIATION

NAV-02F-A=COMPLETED
PR128_MERGE_SHA=dc4154d7729204c65c8a1abaa50f9bfc9f92be64
PR128_PRODUCTION_SHA=dc4154d7729204c65c8a1abaa50f9bfc9f92be64
PR128_PRODUCTION_SMOKE=PASS
UNREAD_CATEGORY_GROUPING=PASS
SHOW_UNREAD_DEFAULT_CHANGED=NO
SHOW_UNREAD_DEFAULT=false
SIDEBAR_WIDTH_CHANGED=NO
COUNT_CAPPING=NONE

STORY-01B-R=COMPLETED
PR129_MERGE_SHA=de138bc961d665005fe3322082034963bf263b16
PR129_SCOPE=RESEARCH_DOCUMENTATION_OFFLINE_HARNESS
PR129_PRODUCT_RUNTIME_CHANGE=NO
PR129_PRODUCTION_IMPORT_CHANGE=NO
NEWSBLUR_REFERENCE_AUDIT=COMPLETE
NEWSBLUR_REFERENCE_SHA=d7c61b5b3ed7a991a2385b1991449085029711d6
CORPUS_CONTRACT=COMPLETE
CORPUS_FINGERPRINT=c12842f11c2bb3e941f182ed946e6a98ae6c70bb69ea8e7908285506af8a2ed8
CORPUS_FILE_SHA256=0dbd48cdb37063f3a1683f7ef8fc9a2582196a2e8d42c34485b85e12242178f0
PAIR_UNIVERSE=18953
TRANSITIVE_CHAIN_CANDIDATE_TRIPLES=12
UNRESTRICTED_UNION_FIND_FOR_FINAL_CLUSTERING=REJECTED
FALSE_MERGE_COST_GT_FALSE_SPLIT_COST=YES
RESEARCH_HARNESS_TESTS=PASS
MISTRAL_API_CALLS=0
OLLAMA_CALLS=0
MINIFLUX_WRITES=0
PRODUCTION_REQUESTS=0
PRIVATE_ARTIFACT_TRACKED_BY_GIT=NO

STORY-01B-D=COMPLETED
GOLD_DATASET_VERSION=story01b-gold-v1
GOLD_DATASET_SHA256=150db715c499835c5ec4d7b2d4d0ea5875913f5c4717aa30258af4dfed640b2b
TOTAL_PAIRS=156
SAME_EVENT=57
RELATED_TOPIC=19
DIFFERENT_EVENT=80
UNCERTAIN=0
SAME_EVENT_DISTINCT_EPISODE_FAMILIES=10
LARGEST_EPISODE_FAMILY=IPHONE_DUO_FIRST_GEN_LAUNCH
LARGEST_EPISODE_FAMILY_PAIR_COUNT=42
LARGEST_EPISODE_FAMILY_SHARE=73.68%
NON_DUO_SAME_EVENT_PAIR_COUNT=15
MODEL_BLINDING_GATE=PASS
AUDIT_TRAIL_GATE=PASS
PRIVATE_DATA_GIT_GATE=PASS
DATASET_FREEZE_GATE=PASS

STORY-01B-D4=DOCUMENTATION_RECONCILIATION
STORY-01B-M=NEXT_AFTER_D4
STORY-01B-M_STATUS=NOT_AUTHORIZED
STORY-01B-C=PLANNED
STORY-02=PLANNED

STORY_RANKER=DORMANT
STORY_RANKER_DEFAULT=DISABLED
STORY_CLUSTERING=NOT_ACTIVE
STORY_IDENTITY_PRODUCTION_STORAGE=HOLD_ARCHITECTURE_DECISION
CLUSTER_WIDE_MARK_READ=HOLD_PRODUCT_DECISION

STALE_DEPLOY_SCRIPT_TARGET=cf37807a4d3b9da39d3c438861fac358d936fdaa
STALE_DEPLOY_SCRIPT=YES
STALE_SCRIPT_EXECUTED=NO
STALE_SCRIPT_RETARGETED=NO
STALE_SCRIPT_REJECTED=YES

LATEST_RUNTIME_DEPLOYED_TRACK=NAV-02F-A / PR #128
LATEST_MERGED_TRACK=DOCS_RECONCILE / PR #130
LAST_COMPLETED_TRACK=STORY-01B-D / GOLD_FREEZE
LAST_MERGED_PR=#130
CURRENT_PHASE=STORY_01B_D4_CONTRACT_RECONCILIATION
CURRENT_TRACK=STORY-01B-D4
RECOMMENDED_NEXT_TRACK=STORY-01B-D4 (DOC_PR) -> STORY-01B-M (UPON_PM_AUTHORIZATION)
NEXT_TRACK_AUTHORIZED=STORY-01B-D4_DOCS_ONLY
IMPLEMENTATION_AUTHORIZED=DOCS_ONLY
MERGE_AUTHORIZED=NO
DEPLOY_AUTHORIZED=NO
```

### Next-track decision matrix recorded on 2026-11-06

With STORY-01B-R and PR #130 merged to main, and STORY-01B-D gold dataset curation successfully completed and frozen in `story01b-gold-v1`, the active track is STORY-01B-D4 (documentation reconciliation of the story identity contract and gold metadata). Downstream modeling (STORY-01B-M), clustering (STORY-01B-C), production story integration (STORY-02), and all product runtime modifications remain unauthorized pending PM authorization.

| Candidate                                   | Status            | Gate / decision                                                                                                                                                             | Recommended order        |
| ------------------------------------------- | ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| STORY-01B-D4 contract reconciliation        | IN PROGRESS       | Align canonical repository documentation with operational story identity contract, leakage guardrails, and gold freeze metadata; PR in progress.                            | **Current track**        |
| STORY-01B-D gold dataset freeze             | COMPLETED         | Complete model-blinded annotation, Duo boundary audit, non-Duo adjudication, supplemental diversity queue, and freeze `story01b-gold-v1` (156 pairs, SHA256 `150db715...`). | Complete                 |
| STORY-01B-R NewsBlur ref & corpus contract  | COMPLETED         | Audit NewsBlur clustering, establish Home-200 corpus contract, feature schema, label taxonomy, and offline harness; research only; merged in PR #129.                       | Complete                 |
| NAV-02F-A unread source category rhythm     | COMPLETED         | Non-collapsible category headings + feed rows; showUnreadFeedsOnly default=false; exact unread counts; merged in PR #128.                                                   | Complete                 |
| HARNESS-VIS-01B Arco selector correction    | COMPLETED         | Correct stale `.arco-message-notice` / `.arco-notification-notice` selectors in `chrome01b-visual-gate.js` to match current rendered roots; merged in PR #127.              | Complete                 |
| HARNESS-VIS-01A browser harness portability | COMPLETED         | Replace hardcoded macOS Chrome paths with cross-platform discovery, `CHROME_PATH` override, and host-independent unit tests; merged in PR #126.                             | Complete                 |
| READER-VISUAL-02B interaction-aware chrome  | COMPLETED         | Auto-hide sticky ActionButtons on downward reading; immediate return on upward scroll/focus; focus safety and reduced motion; production smoke PASS.                        | Complete                 |
| PWA-VAL-01 runtime/device validation        | PARTIAL_ACCEPTED  | Real-device PWA validation executed; PWA_02_TRIGGERED=NO; do not reopen PWA work.                                                                                           | Complete                 |
| STORY-01B-M modeling & benchmarking         | NEXT_AFTER_D4     | Offline binary classifier training/benchmarking; requires article-disjoint cross-validation audit and multi-family macro metrics; NOT AUTHORIZED.                           | Next after D4 approval   |
| NNW-03 / CHROME-01 decisions                | HOLD — product    | Decide structural FooterPanel/SearchAndSortBar consolidation and `/today` Mark older behavior.                                                                              | Later, after decisions   |
| NNW-05 wide-desktop multi-pane              | HOLD — product    | Decide activation, automatic vs. opt-in, threshold and Home inclusion.                                                                                                      | Later, after decisions   |
| Story activation                            | HOLD — product    | Runtime stays disabled; CPU acceptance policy remains proposed and PM-decision-required; complete activation evidence and explicit authorization are required.              | No activation authorized |
| Eight upstream dependency updates           | HOLD — regression | Assess each production/build/visual/lockfile impact independently.                                                                                                          | No bulk update           |
| DOCKER_PUBLISHING_IDENTITY_01               | BACKLOG           | Decide whether to establish registry publishing before changing identity, guards, credentials or release topology.                                                          | Unordered                |

The active track is STORY-01B-D4 (documentation reconciliation only). Downstream modeling, clustering, and runtime activation remain unauthorized. Every item remains subject to the project rules: one purpose per PR, no blind upstream sync, no new persistent state without architecture approval, and no merge without explicit user authorization.

---

## 24. Historical snapshot: audited commit fbbd2357caaa2d9d4a0a6b4cf3ed1bc2e8f71063, post-PR #183 (2026-11-06)

This section preserves the state as recorded on 2026-11-06. The current canonical state is at the top of this roadmap.

Reconciled for PR #184 R2 against the exact audited main SHA fbbd2357caaa2d9d4a0a6b4cf3ed1bc2e8f71063. This section records the historical state as of 2026-11-06; the current canonical state is at the top of this roadmap. Earlier dated sections remain historical and have not been rewritten. This documentation change does not authorize implementation, merge or deployment.

### Repository, production and quality snapshot at 2026-11-06

| Field                              | Current value and evidence                                                                                                                                                                                                                                                                                       |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GITHUB_MAIN                        | fbbd2357caaa2d9d4a0a6b4cf3ed1bc2e8f71063                                                                                                                                                                                                                                                                         |
| LAST_USER_VALIDATED_PRODUCTION_SHA | fbbd2357caaa2d9d4a0a6b4cf3ed1bc2e8f71063                                                                                                                                                                                                                                                                         |
| PRODUCTION_EVIDENCE                | USER_REPORTED_AND_RECEIPT_VERIFIED                                                                                                                                                                                                                                                                               |
| LIVE_HOST_INSPECTION_IN_THIS_RUN   | NO                                                                                                                                                                                                                                                                                                               |
| DIRECT_MAIN_PRODUCTION_PARITY      | NOT_VERIFIED                                                                                                                                                                                                                                                                                                     |
| CURRENT_OPEN_PRS                   | #134–#140 Story-01B research drafts; #184 is this Draft documentation reconciliation                                                                                                                                                                                                                             |
| PRODUCT STATE                      | PRs #178–#183 are merged. QA-001 through QA-004 were verified in emulated Chromium with synthetic Miniflux; this reconciliation ran no new physical-device, Safari/WebKit, installed-PWA or real-Miniflux gates. Historical device receipts, including PR #114 PWA-01A Fold D3, remain valid in their own scope. |
| SOURCE OF TRUTH                    | Miniflux remains authoritative for feeds, categories, read and starred state. All/Unread stay chronological; no silent ranking.                                                                                                                                                                                  |

The old PWA production values in PWA_ARCHITECTURE.md §16 and roadmap Sections 17–23 are dated snapshots. They remain useful history and are superseded as current state by PWA_ARCHITECTURE.md §17 and this section.

### Engineering and QA state

| Gate              | Verified result                                                                                                                                                                                                                        |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Source tests      | 624 PASS                                                                                                                                                                                                                               |
| Script tests      | 206 PASS                                                                                                                                                                                                                               |
| Full Node total   | 830 PASS (624 source + 206 scripts), on Node 22 and Node 24                                                                                                                                                                            |
| Knip              | 44 accepted; 0 new; 0 stale                                                                                                                                                                                                            |
| E2E inventory     | 46 fixed scenario identities; each verified run: 46 PASSED, 0 FAILED, 0 SKIPPED                                                                                                                                                        |
| QA classification | 46 PASSED; 0 KNOWN_DEFECT; 0 REQUIREMENT_PENDING after QA-004 resolution                                                                                                                                                               |
| Evidence boundary | Chromium emulation with synthetic Miniflux and static/code evidence for this snapshot; no new physical-device, Safari/WebKit, installed-PWA or live Miniflux gate ran. Historical scoped physical receipts remain recorded separately. |

The 206 script tests are a subtotal and must not be described as the full Node suite. The 44-entry Knip baseline is accepted policy, not a target to expand.

### Upstream audit: 3b2b08fb through live head 6ceca12b

The upstream remote was fetched before this reconciliation. Current upstream main is 6ceca12bd4221ad811b469d1cd7179c408f646d9. The audit covers 20 commits from 3b2b08fb6036ef94f92a757ac6f3df889be8515c through that head inclusive.

LAST_INTEGRATED_UPSTREAM_SHA=3b2b08fb6036ef94f92a757ac6f3df889be8515c
PREVIOUS_LAST_REVIEWED_UPSTREAM_SHA=f4dfd1c9999d1d72a1164d7fbbe08da972e4ab1b
LAST_REVIEWED_UPSTREAM_SHA=6ceca12bd4221ad811b469d1cd7179c408f646d9
CURRENT_UPSTREAM_HEAD=6ceca12bd4221ad811b469d1cd7179c408f646d9
UPSTREAM_COMMITS_REVIEWED=20
UPSTREAM_CLASSIFICATIONS=INTEGRATE:3;ADAPT:1;SKIP:2;HOLD:14
UPSTREAM_SRC_DIFF=0
UPSTREAM_WORKFLOW_DIFF=6 files
UPSTREAM_DEPENDENCY_DIFF=package.json and pnpm-lock.yaml; Dependabot policy file also changed
UPSTREAM_TOOLCHAIN_RISK=YES
UPSTREAM_PRESENTATION_RISK=YES
UNREVIEWED_COMMITS_AFTER_AUDIT=0
NO_SYNC_PR_REQUIRED_NOW

The reviewed range includes Dependabot version bumps and manually authored CI corrections; not every commit was generated by Dependabot. No application source change in the range does not mean there is no build, runtime, CI or dependency risk. The net diff contains six workflow files, .github/dependabot.yml, package.json and pnpm-lock.yaml. PR #98 incorporates the Dependabot governance changes; PR #119 integrates the font failure-report repository-context fix; PR #120 adapts the Docker cache permission behavior. These selective integrations do not move the contiguous integrated baseline beyond 3b2b08fb. The current upstream dependency versions are not adopted by this audit.

| Full upstream SHA                        | Subject                                                                                                                        | Classification and disposition | NewsFlux impact, rationale and future gates                                                                                                                                       |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 28bb8d625bde098f0c6a0f163a77beffb441ca9f | React 19.3.0 → 19.3.1                                                                                                          | HOLD                           | Production React runtime; validate Node 22/24, full Node, React/Arco behavior, E2E and build before a dedicated upgrade.                                                          |
| 83fa55b7cc5a12b76a0a1dd1536eac5efa3f73b3 | PostCSS 8.5.30 → 8.5.31                                                                                                        | HOLD                           | CSS build toolchain and lockfile; run format/lint/build and visual regression on dark/light and critical viewports.                                                               |
| 2edb62a1c1156cae9f51a119cd16625be8756470 | Knip 6.39.0 → 6.42.1                                                                                                           | SKIP                           | Optional developer-tool maintenance; the current accepted-baseline gate is passing and does not require this bump.                                                                |
| 6920689085a76ccb6b904bdd431aae8a313cc75d | Virtua 0.53.3 → 0.53.6                                                                                                         | HOLD                           | Production list virtualization; require scroll, pagination, stale-session and viewport regression coverage.                                                                       |
| ff0357fd07f5fd79bebdd0fe697bf31b0ac9efd1 | html-react-parser 6.1.8 → 6.1.9                                                                                                | HOLD                           | Production article parsing; require reader, media, code-block, malformed-content and safe-response regression gates.                                                              |
| 77973ed1f655089433edb7c1beef39d57179a150 | Vite 8.3.4 → 8.3.5                                                                                                             | HOLD                           | Production build pipeline and PWA assets; validate exact builds, PWA serving/recovery, Node 22/24 and lockfile behavior.                                                          |
| d55916e8f8e67474bc500d6a01abcbdcb7d18eb8 | Respect Docker cache write restrictions                                                                                        | ADAPT                          | Adapted in PR #120 to preserve restricted cache exports and existing build/publish failure semantics; no broad workflow sync.                                                     |
| bb4c2c0c318cc6d8fee68026a133ec8db2b0a4fc | Align Dependabot install validation with linter                                                                                | INTEGRATE                      | Integrated by PR #98 as a narrow governance change; retain NewsFlux repository guards and permissions.                                                                            |
| 8b38b1b0c779da34fec5278bb301a082c54ffd9a | Group npm patch updates                                                                                                        | INTEGRATE                      | Integrated by PR #98; Dependabot grouping and validation parity only, with no dependency version changes.                                                                         |
| df1690e454ef62b6d3fe143c2f17595eb4d1842b | Use repository context for font failure reports                                                                                | INTEGRATE                      | Integrated by PR #119; failure comment uses GITHUB_REPOSITORY. No synthetic or live failure comment was needed.                                                                   |
| ece96d8a2739f3fa4d5c3372caedeb7c96ad6b36 | ReactDOM 19.3.0 → 19.3.1                                                                                                       | HOLD                           | Production renderer paired with React; require Node suites, React/Arco browser gates, E2E and build.                                                                              |
| 5f9507b93b2cf61d9f5d0a7eef99fe6bd98a2170 | React Router 8.4.0 → 8.5.0                                                                                                     | HOLD                           | Production routing/deep links; require route, reader return, PWA navigation, stale-session and E2E regression gates.                                                              |
| f4dfd1c9999d1d72a1164d7fbbe08da972e4ab1b | Framer Motion 14.2.0 → 14.6.0                                                                                                  | HOLD                           | Production animation/presentation; require reduced-motion, transition, navigation, Reader and visual performance regressions.                                                     |
| 2bd6ae88e3696f6dff35d970a1fefbe6b7dc438d | Patch group: hls.js 1.7.3→1.7.4; React Router 8.5.0→8.5.1; Babel 8.0.7→8.0.9; @types/node 26.6.5→26.6.6; PostCSS 8.5.31→8.5.32 | HOLD                           | Mixed runtime and toolchain/typing group with lockfile impact. Separate production media/routing validation from build, test and type-tooling checks before considering adoption. |
| 89510b94845fa0fa11decbbc5e880f10e2b17a2c | Knip 6.42.1 → 6.43.0                                                                                                           | SKIP                           | Optional developer-only maintenance; no product need, and accepted Knip baseline verification already passes.                                                                     |
| 6ef3c2510ba83dfd03e095ad730d8ea4921ef4a9 | issues-translate action 2.9.2 → 2.9.3                                                                                          | HOLD                           | Third-party workflow action pinned by SHA; review action diff, permissions, outputs and workflow tests before a dedicated CI change.                                              |
| d661b3d16499f7652406a9489f1962d7123bc203 | pnpm/action-setup 6.1.0 → 6.1.1                                                                                                | HOLD                           | Package-manager bootstrap action across workflows; validate pinned action, pnpm version, Node matrix, install and lockfile consistency.                                           |
| 1b96306592db700b8479282140d494cc223b420d | Patch group: plugin visualizer 7.1.1→7.1.2; Vite 8.3.5→8.3.6                                                                   | HOLD                           | Vite/Rolldown build chain and lockfile; validate PWA manifests/assets, production build and bundle analysis.                                                                      |
| a2ba03bf401837e00903d0435778753d45fc5cf4 | globals 17.13.0 → 17.14.0                                                                                                      | HOLD                           | ESLint environment definitions; run the complete lint gate and verify no newly masked or introduced globals.                                                                      |
| 6ceca12bd4221ad811b469d1cd7179c408f646d9 | @babel/core 8.0.9 → 8.1.0                                                                                                      | HOLD                           | Build/test transform toolchain; validate Node 22/24, source/scripts, PWA builds and exact lockfile before adoption.                                                               |

The current NewsFlux package baseline in `package.json` includes React/ReactDOM ^19.3.0, React Router ^8.5.5, hls.js ^1.7.5, yet-another-react-lightbox ^3.33.2, Vite ^8.3.8, PostCSS 8.5.29, Framer Motion ^14.0.0, Virtua ^0.53.3, html-react-parser ^6.1.8 and Knip ^6.39.0. Production dependencies require dedicated regression slices; visual and routing surfaces make patch-only insufficient evidence. The audit found no immediate correctness fix requiring sync. UPSTREAM-MAINT-01 remains optional backlog and is not a commitment to batch these upgrades.

### Visual phase and implementation inventory

| Phase or foundation | Status    | Verified implementation and evidence                            | Validation boundary or next action                                        |
| ------------------- | --------- | --------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Phase 1             | COMPLETED | Single-pane foundation.                                         | No reopen without a specific reproduced finding.                          |
| Phase 2A            | COMPLETED | Full-width browsing.                                            | No open phase-level gate recorded.                                        |
| Phase 2B / 2B.1     | COMPLETED | Editorial cards and content intelligence.                       | Existing behavior remains the baseline.                                   |
| Phase 2B.2A         | COMPLETED | OLED visual foundation.                                         | No palette recalibration without measured evidence.                       |
| Phase 2B.2B         | COMPLETED | Liquid Glass chrome and article scroll underlay.                | Glass remains chrome-only; MOBILE-SCROLL-FLICKER-01 closed on 2026-12-23. |
| Phase 2B.2C         | COMPLETED | Rounded cards, text-only card treatment and read-state polish.  | No new global token change is presumed low risk.                          |
| Phase 2C            | COMPLETED | Editorial Home. HOME-VISUAL-01 implementation merged by PR #18. | Physical perceptual review remains EVIDENCE_GAP.                          |
| Phase 2D V1         | COMPLETED | Deterministic Home personalization.                             | No silent ranking in All/Unread; later personalization remains held.      |

#### NAV-VISUAL-01 — PR0 to PR7

| Slice                                | Status       | Current evidence and implemented components                                                                                     | Open findings / decision                                                                                                                                                                                                          | Next action                                                          |
| ------------------------------------ | ------------ | ------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| PR0 Window class foundation          | COMPLETED    | PR #69; shared window-class model.                                                                                              | None recorded for the foundation.                                                                                                                                                                                                 | Preserve shared model.                                               |
| PR1 Compact renderer                 | COMPLETED    | PR #71 compact bottom navigation; focus/resize follow-up PR #74.                                                                | Historical COMPACT_NAV_V1=SOLID differs from the accepted glass-token/backdrop-filter baseline; NAV_CONTRACT_DRIFT_01 is a resolved accepted exception. Route-focus and desktop harness findings remain low-priority audit items. | Do not reopen; future glass expansion has separate gates.            |
| PR2 Sources panel                    | COMPLETED    | Sources destination/drawer is present in compact navigation; native navigation semantics were completed in PR #108.             | The original decomposition is historical; this row records current functionality, not a separate PR gate receipt.                                                                                                                 | Keep source-browser behavior and semantics.                          |
| PR3 Compact bottom bar               | COMPLETED    | Implemented with PR #71; current glass material is accepted under NAV_CONTRACT_DRIFT_01.                                        | Historical solid contract remains documented; current glass does not waive future expansion gates.                                                                                                                                | Preserve current baseline.                                           |
| PR4 Medium rail                      | COMPLETED    | 80px medium rail in PR #105; tablet header width finding closed by PR #76; coarse-pointer targets hardened by PR #107.          | Physical-device verification remains unclaimed.                                                                                                                                                                                   | Preserve 884×1104 single-pane behavior.                              |
| PR5 Resize/Fold focus polish         | COMPLETED    | PR #71 and #74 resize/focus continuity; #76 header width and #107 coarse-pointer targets.                                       | No physical Fold run is asserted.                                                                                                                                                                                                 | Reopen only for a new reproducible defect.                           |
| PR6 Optional glass underlay          | EVIDENCE_GAP | Existing compact chrome has accepted glass styling.                                                                             | MOBILE-SCROLL-FLICKER-01 closed on 2026-12-23; the glass underlay itself still needs a decision.                                                                                                                                  | Do not broaden glass; separate evidence-only reproduction is needed. |
| PR7 Optional Sidebar model alignment | HOLD_PRODUCT | Current Sidebar, category grouping and native disclosures exist; NNW-02 product semantics remain bounded by existing decisions. | No authorization for general density redesign, additional grouping, count changes or navigation IA changes.                                                                                                                       | Await a concrete product decision/finding.                           |

#### Home, Reader and visual-cohesion tracks

| Track                    | Status    | Current evidence / implemented components                                                                                            | Open finding, decision and dependencies                                                                                                                     | Required tests, device gate and next action                                                                                        |
| ------------------------ | --------- | ------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| HOME-VISUAL-01           | COMPLETED | PR #18 merged at 8127c6ee99b2adb301c98c0466ee1311a92d2b32; editorial Primary hierarchy and scoped 4:3 Secondary thumbnail exception. | The candidate doc’s old “not merged” and “reapply after Phase 2D” lines are historical and superseded. Physical perceptual validation is not verified here. | Existing HOME-VISUAL-01 A–E harness and 390×844 / 884×1104 / desktop evidence; actual phone/Fold/OLED review remains EVIDENCE_GAP. |
| HOME-VISUAL-02           | COMPLETED | Category sections (#186), Home composition (#394), briefing (#464), Latest prominence (#484) and Panorama (#511, #519) are merged.   | Refresh recency and refresh button in Home's header: HOME-REFRESH-01.                                                                                       | None.                                                                                                                              |
| READER-VISUAL-01         | COMPLETED | Long-form ergonomics, Reader measure, media frame and typography gates are recorded in NEWSFLUX_READER_VISUAL_01.md.                 | Physical comfort and OLED review were not run for this reconciliation.                                                                                      | Keep Reader as single-pane; optionally schedule physical review within DESIGN-CLOSE-03.                                            |
| READER-VISUAL-02A        | COMPLETED | PRs #41, #44 and #49: typography, Reader measure and aligned quiet header.                                                           | No new header redesign authorization.                                                                                                                       | Existing Reader harness; physical review is separate evidence gap.                                                                 |
| READER-VISUAL-02B        | COMPLETED | PR #125 interaction-aware auto-hide and immediate return on upward scroll/focus, with reduced-motion and focus safety.               | No known blocker in the merged slice.                                                                                                                       | Preserve existing automated regressions; no new interaction change implied.                                                        |
| LIST-VISUAL-01           | COMPLETED | PRs #24/#28: deterministic mark fallback and source/read-state/metadata hierarchy across layouts.                                    | Thumbnail redesign was not included.                                                                                                                        | No reopen absent a concrete visual defect.                                                                                         |
| CHROME-01A               | COMPLETED | DatePicker token subset in PR #25; scoped interaction work recorded with NNW-03/PR #117.                                             | Structural contextual-control consolidation is separate and held.                                                                                           | Preserve current action reachability and scope.                                                                                    |
| CHROME-01B               | COMPLETED | PR #124 feedback/control cohesion, locale parity, focus/selected tokens, safe mobile toast clearance and touch sizing.               | No broader token or control redesign authorized.                                                                                                            | Existing chrome regressions only.                                                                                                  |
| THEME_ACCENT_FAMILIES_01 | COMPLETED | PR #123 accent families and semantic tokens; perceptual R1 recorded at 390×844, 884×1104 and 1280×800.                               | This does not establish all future light/dark or physical-device gates.                                                                                     | Retain recorded contrast and theme regressions.                                                                                    |
| TABLET-HEADER-WIDTH-01   | COMPLETED | Closed by PR #76; later Medium Rail was completed by PR #105.                                                                        | Historical measured widths are retained; no current regression is asserted.                                                                                 | Reopen only with a current reproduction.                                                                                           |

#### NetNewsWire-derived tracks

| Track                                    | Status       | Current evidence and implementation                                                                                                    | Open decision / dependency                                                                                 | Required gates and next action                                                                             |
| ---------------------------------------- | ------------ | -------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| NNW-01 Source identity (P/A/B/C/D)       | COMPLETED    | PRs #99–#103: privacy-safe provider/local icon identity, SourceMark and adoption in Sidebar, lists, Reader and Feed header.            | No third-party favicon lookup; no new persistent source state.                                             | Existing NNW-P/A/B/C/D regression suites; final physical/accessibility coverage is not inferred.           |
| NNW-02A density audit                    | COMPLETED    | PR #104 measured navigation density and touch-target baselines.                                                                        | Audit does not authorize general redesign.                                                                 | Preserve audit as baseline.                                                                                |
| NNW-02B fine-pointer density tokens      | HOLD_PRODUCT | PM chose not to pursue general density/count/group redesign; separate coarse-pointer safety work is already implemented.               | Any new density or count presentation requires a new product decision.                                     | Do not implement; only reconsider with an approved objective and before/after measurement plan.            |
| NNW-02C disclosure/keyboard semantics    | COMPLETED    | PR #108 native links, disclosure buttons and keyboard semantics.                                                                       | Arrow-key redesign is not implied.                                                                         | Preserve native semantics; physical screen-reader gates remain unrun.                                      |
| NNW-02D grouping                         | COMPLETED    | NAV-02F category grouping, including PR #128, supplies the scoped grouping behavior after the prerequisite decisions.                  | Broader optional grouping remains held.                                                                    | Do not expand grouping without separate decision.                                                          |
| NNW-03 contextual toolbar                | COMPLETED    | PR #117 and PR #124 harden reachability, semantics and feedback; NNW03_CHROME01_CONTROL_INVENTORY.md records the 12-surface inventory. | Structural FooterPanel/SearchAndSortBar consolidation and hiding Mark older on /today remain HOLD_PRODUCT. | Require per-surface parity, keyboard/touch and Mark-All/Undo regression for any later structural proposal. |
| NNW-04 Reader source header              | COMPLETED    | Implemented as part of NNW-01-C / PR #102; Reader uses shared source identity. Do not duplicate the implementation.                    | No separate Reader source-identity primitive or preference.                                                | Existing Reader source/name/accessibility gates.                                                           |
| NNW-05 multi-pane reference research     | COMPLETED    | PR #110 is research-only and preserves single-pane-first.                                                                              | Research does not authorize product behavior.                                                              | Preserve research record.                                                                                  |
| NNW-05 multi-pane product implementation | HOLD_PRODUCT | No product implementation is authorized.                                                                                               | Activation, automatic vs opt-in, threshold and Home inclusion remain product decisions.                    | Require explicit decision and 884×1104/Fold evidence before implementation.                                |

#### Other visual and device-related tracks

| Track                                                            | Status       | Current evidence                                                                                                                                          | Dependencies / conflicts                                                                  | Real-device gate and next action                                                            |
| ---------------------------------------------------------------- | ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| READER-COVER-01                                                  | COMPLETED    | PR #427 and PR #485 (`src/components/Article/ImmersiveHero.jsx`, `docs/design/immersive-reader.md`).                                                      | Reader hierarchy and image behavior; not part of Reader source identity.                  | Done.                                                                                       |
| READER-FONT-01                                                   | COMPLETED    | Self-hosted fonts (`public/styles/fonts.css`), per-font tracking (#523, `getFontTracking`), ready-made styles (#380, #485, `src/utils/reader-styles.js`). | Reader settings and typography contract.                                                  | Done.                                                                                       |
| MOTION-01                                                        | BACKLOG      | No motion package ordered.                                                                                                                                | Depends on stable interaction architecture and reduced-motion review.                     | No physical gate scheduled.                                                                 |
| MOBILE-SCROLL-FLICKER-01                                         | COMPLETED    | Closed on 2026-12-23: measured frame by frame, causes fixed (see the open findings list).                                                                 | Do not conflate with the accepted compact glass baseline or Article scroll-underlay work. | Measured in Chromium; daily use on the iPhone is the device evidence.                       |
| UXRT-019                                                         | EVIDENCE_GAP | Historical Home candidate reported text-only Recent cards stretching to image-neighbor height.                                                            | No current-base remeasurement in this reconciliation.                                     | Re-audit actual Home rendering before proposing a fix.                                      |
| UXRT-022                                                         | COMPLETED    | PR #117 records a >=44×44 coarse-pointer hit-area extension for the Home personalization info control.                                                    | Do not infer the old 28px hit-target observation still applies.                           | Verify only if a new current-base reproduction appears.                                     |
| UXRT-006 / 008 / 011                                             | COMPLETED    | HOME-01 PR #59 covers refresh/resume and reader-return session continuity; compact Home destination is in PR #71.                                         | This does not resolve unrelated visual hierarchy proposals.                               | Existing HOME-01 lifecycle and navigation regressions.                                      |
| UXRT-002                                                         | COMPLETED    | Search scope/state behavior is in PR #37.                                                                                                                 | Does not imply a global search feature.                                                   | Preserve list scope/reset tests.                                                            |
| UXRT-001 / 012                                                   | COMPLETED    | MARK-ALL-REFRESH-01 PR #58 and UX-REACH-01 PR #181 preserve the existing operation and reachability.                                                      | Do not alter Miniflux mutation semantics incidentally.                                    | Preserve Mark-All failure, Undo and jump tests.                                             |
| UXRT-003 / 004 / 005 / 027 and 769–992 drawer-width observations | EVIDENCE_GAP | Later NAV-VISUAL, NNW-02 and coarse-pointer work superseded some original assumptions; the legacy UXRT candidate list is not a live reproduction.         | No current viewport-by-viewport re-audit has been run.                                    | Retest only against current scenarios before any implementation.                            |
| UXRT-014 / 015                                                   | COMPLETED    | Reader measure PR #44 and canonical previous/next PR #60 are merged.                                                                                      | Physical comfort review is not equivalent to automated geometry.                          | Use Reader device review only as evidence, not as a new design mandate.                     |
| UXRT-007 / 016 / 017                                             | EVIDENCE_GAP | Accessibility baseline and native navigation semantics are implemented; current docs do not establish physical screen-reader coverage.                    | No current VoiceOver/TalkBack run is claimed.                                             | Re-audit with keyboard, zoom and available screen readers before declaring broader closure. |
| UXRT-023                                                         | EVIDENCE_GAP | Accessible brand wording was addressed separately; the legacy combined branding/issue-routing observation lacks a current independent recheck here.       | Do not infer a new product defect.                                                        | Re-audit before reopening.                                                                  |

### Security baseline and deferred hardening

State of 2026-11-06 (superseded by the update below): static inspection of the current Caddyfile confirms X-Content-Type-Options: nosniff and Referrer-Policy: strict-origin-when-cross-origin. It does not contain a Content-Security-Policy directive. ArticleDetail parses article iframe attributes and supplies lazy loading/referrer policy but does not add a sandbox attribute. The entry-preview extraction code removes embedded media from preview extraction; that is not evidence of a comprehensive security sanitizer for full Reader content. No malformed or unsafe payload from a real Miniflux was observed in this reconciliation, and no critical severity finding is established by this static inspection.

BASELINE_HEADERS_STATUS=COMPLETED
CSP_STATUS=PLANNED
IFRAME_SANDBOX_STATUS=EVIDENCE_GAP
CLIENT_SANITIZATION_STATUS=EVIDENCE_GAP
SECURITY_TRACK_PRIORITY=DEFERRED_AFTER_VISUAL_AND_UPSTREAM
CRITICAL_SECURITY_FINDING_PROVEN=NO

No security behavior, Caddy configuration or Reader parsing was changed here. A future security-hardening review must define the content trust boundary, browser policy compatibility and test corpus before implementation.

**Update (2026-12-24).** The three open lines above are done and were not marked: both Caddyfiles send a Content-Security-Policy (scripts only from the app itself, frames only of two video players), the reader keeps a video frame only with a `sandbox`, and the HTML of a story goes through the app's own sanitizer (`src/utils/article-html-sanitizer.js`). What was missing was proof that the policy lets the app work: the browser scenarios ran without those headers, so a photo, a video or a request that the policy refuses passed the tests and failed only on the live site, in silence. They now run under the headers read from the live Caddyfile, and a scenario fails by name when something is refused (SECURITY-HEADERS-1 checks that the headers do arrive, -2 that a refusal is seen). First run, over the whole suite: nothing of the app was refused; the only refusals came from a helper of the tests. Not seen by this: what a worker is refused, and addresses that no scenario uses. The separate threat model that this section asked for was not written.

CSP_STATUS=COMPLETED
IFRAME_SANDBOX_STATUS=COMPLETED
CLIENT_SANITIZATION_STATUS=COMPLETED

Left for the next change of the policy, which needs the owner: `cdn.jsdelivr.net` is there only for the optional LXGW WenKai font of the reader, and could go if that font went or came with the app.

### DESIGN-CLOSE completion and ordered queues

DESIGN-CLOSE-00 is the first visual activity and is a read-only audit. No token harmonization, empty-state redesign, or visual polish package is approved before concrete current-base findings exist. Global token changes are not presumed low risk.

**Result (2026-12-23).** The audit covered 16 screens at the five priority sizes in the dark theme, the phone in the light theme, the open Duo in WebKit, and 12 empty or failed pages. Measured on every capture: no sideways overflow, no page error, no text under 11px, no headline cut. Fixed, each with a scenario that fails on the code before it:

- Failed pages had six different Retry buttons, two of them 32px high. There is now one notice for every empty or failed page (`src/components/ui/StateNotice.jsx`; VISUAL-CLOSE-1). Catch up keeps its own magazine look on purpose.
- An empty Saved or History said only that it was empty; it now says how it fills (VISUAL-CLOSE-2).
- A list said "0 unread" over unread stories until the feed counts arrived, and for good if they failed to load; it now shows no number until the server has answered that count, and neither does the app icon (VISUAL-CLOSE-3).
- On the open Fold, Done at the end of a story was a box up to 300px high, and a 32px strip of another colour closed the page on every device (VISUAL-CLOSE-4 and -5).
- A medium story alone in its row spread its image over the whole width of a wide pane, larger than the lead's (VISUAL-CLOSE-6), and the Home lead had bands above and below its image on the open Fold (VISUAL-CLOSE-7).
- On the open Duo, the list header stood 20px off its stories, and Follow squeezed the Discover headlines (DUO-BOOK-14).

Seen and left alone: the time of the Home lead wraps at 616px; the Discover "Brazil/World" switch is 38px high and its chips 36px; the fields of the login page are 42px high.

#### DESIGN_COMPLETION_QUEUE — Priority 1

| Item                                    | Status       | Gate/dependency                                                             | Definition of done and next action                                                                                                                                                                                                                                                                        |
| --------------------------------------- | ------------ | --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DESIGN-CLOSE-00 — VISUAL BASELINE AUDIT | COMPLETED    | 2026-12-23.                                                                 | Result above.                                                                                                                                                                                                                                                                                             |
| DESIGN-CLOSE-01                         | COMPLETED    | Findings of DESIGN-CLOSE-00.                                                | End of a story, medium stories, open Duo alignment, Home lead, counts (VISUAL-CLOSE-3 to -7, DUO-BOOK-14).                                                                                                                                                                                                |
| DESIGN-CLOSE-02                         | COMPLETED    | Findings of DESIGN-CLOSE-00.                                                | One notice for empty and failed pages (VISUAL-CLOSE-1 and -2).                                                                                                                                                                                                                                            |
| DESIGN-CLOSE-03 — physical validation   | EVIDENCE_GAP | Device availability; never infer physical behavior from viewport emulation. | Run phone/Fold closed and open/tablet around 884×1104 where practical, plus desktop keyboard. Check reachability, clipping, overlap, SourceMark distinction, showFeedIcon, single-pane, source navigation, scroll, focus and meaningful accessible names. Record VoiceOver/TalkBack only if actually run. |

#### UPSTREAM_INTEGRATION_QUEUE — Priority 2

| Item              | Status    | Gate/dependency                                                                                           | Next action                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ----------------- | --------- | --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| UPSTREAM-AUDIT-03 | COMPLETED | Live audit through 6ceca12b; 20 commits individually classified; no immediate code integration is needed. | Checked again on 2026-12-24 through e851b2b4: since 6ceca12b only dependency updates, nothing to integrate. Keep reviewed and integrated SHAs separate; restart audit at the next live upstream check.                                                                                                                                                                                                                                                                                                                                                                 |
| UPSTREAM-MAINT-01 | ACTIVE    | Grouping must be justified per package/action; all 14 HOLDs remain isolated.                              | Security slice done on 2026-12-24 (see LIBRARY-SECURITY-01), then video and photos (see READER-MEDIA-LIBRARIES-01). Read on 2026-12-24 and left out, because no fix in them reaches this app: React 19.3.1 (Server Components only), Arco 2.66.17 to 2.66.20 (Drawer, Cascader, week ranges and a new popup option; the app has none of them) and html-react-parser 6.1.9 to 6.1.13 (attributes that the app's own sanitizer already removes or renames). Next slices stay one purpose each; run the package-specific tests listed in the commit ledger; no bulk sync. |

#### DEFERRED_ROADMAP_QUEUE — Priority 3

| Item                                                                      | Status            | Decision / next gate                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------------------------------------------------------- | ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HOME-VISUAL-02                                                            | COMPLETED         | Category sections (#186), Home composition (#394), briefing (#464), Latest prominence (#484) and Panorama (#511, #519) merged; refresh recency and refresh button in Home's header are HOME-REFRESH-01.                                                                                                                                                                                |
| Story identity production, Story-02 ranking and Draft PRs #134–#140       | PARTIAL           | Deterministic Home grouping (`STORY-01/02`) shipped in #370, #465 and #508; `story_ranker` deployed behind `READER_STORY_RANKING` (#395, #396, #484); Draft PRs #134–#140 are no longer open; `STORY-03` clustering V2 remains on hold. The story identity runtime stays off (`VITE_STORY_IDENTITY_ENABLED`): preserve the Story product, privacy and acceptance gates; no activation. |
| Saved / Bookmarks / Later / Boards / Tags / Smart folders                 | HOLD_ARCHITECTURE | No approved source-of-truth, persistence, export or sync architecture for the rest; Smart folders shipped as Smart Views (#302/#324, synced when CHOICES-SYNC-01 is on)                                                                                                                                                                                                                |
| PWA expansion (push, background sync, share target, offline account data) | HOLD_ARCHITECTURE | Separate storage, lifecycle and privacy decision required.                                                                                                                                                                                                                                                                                                                             |
| SECURITY_HEADERS_01 hardening beyond baseline headers                     | COMPLETED         | CSP, iframe sandbox and sanitizer are in place, and since 2026-12-24 the browser scenarios run under the live headers (see "Security baseline").                                                                                                                                                                                                                                       |
| Podcast/self-hosted audio                                                 | BACKLOG           | No implementation commitment.                                                                                                                                                                                                                                                                                                                                                          |
| Personalization V2 / ML expansion                                         | HOLD_ARCHITECTURE | Do not broaden ranking or add persistent signals without product and privacy authorization.                                                                                                                                                                                                                                                                                            |
| Docker publishing identity                                                | BACKLOG           | Separate architecture decision before changing registry, identity, credentials or release topology.                                                                                                                                                                                                                                                                                    |
| PWA installability/device follow-up                                       | EVIDENCE_GAP      | Preserve the current runtime; collect physical-device evidence without treating it as a release/deploy gate for this docs task.                                                                                                                                                                                                                                                        |

### Ordering and governance recorded on 2026-11-06

The owner-approved order is: (1) finish visual evolution through evidence-led work, beginning with the read-only DESIGN-CLOSE-00 audit; (2) conclude selective upstream review/integration without bulk sync, then consider optional package maintenance only if justified; (3) resume deferred roadmap items after their product or architecture gates. There is no automatic implementation queue beyond DESIGN-CLOSE-00.

Update (2026-12-23): DESIGN-CLOSE-00 to -02 are completed; of priority 1, only the physical validation (DESIGN-CLOSE-03) is open.

All earlier snapshots remain historical. One purpose per PR; no blind upstream sync; Miniflux remains source of truth; no new persistent NewsFlux content state without an architecture decision; All/Unread remain chronological; deploy exact approved SHA only; no merge without explicit authorization.

---

## AI-UI-01 — current implementation and residual gates

This section reconciles the old AI-UI-01 draft against GitHub main `4ea6581d1c8641e8619aa974e04b856695831e10` on 2026-11-15. It is a documentation-only proposal for closing stale requirements; it does not retroactively authorize activation or supersede the original evidence.

**AI-UI-01A — implemented in source, runtime disabled.** The operator-policy catalog, an authenticated catalog GET, model-specific availability and safe routing are present in `services/article_intel_summary/catalog.py` and `src/apis/article-intelligence.js`, following PRs #240/#248. Gateway discovery remains optional and was absent/default OFF at the latest operator-reported runtime check. Provider price, key scope, budgets, retention, legal terms and permission for external transfer require separate live gates.

**AI-UI-01B — implemented in source, visual QA reported.** `src/components/Settings/ArticleIntelligence.jsx` provides model choices, notices, pricing, constraints and primary/fallback consent; `src/utils/article-intelligence-profile.js` builds the request. PRs #241/#249/#250 cover this code. Mac, iPhone and Fold/Tab tests were user-reported PASS. This does not authorize model execution.

**AI-UI-01C — client persistence already present; architecture review pending.** The original draft's request/session-only assumption is inaccurate: `src/store/settingsState.js` uses `persistentAtom("settings", ...)`, and `src/utils/settings-schema.js` includes `aiSummaryModel`, fallback model and consent. This is browser-local persistence, not a Miniflux or backend database. New server storage, account sync, preference revocation and privacy semantics remain HOLD pending a separate architecture decision.

**AI-UI-01D — hold.** Any extension to editorial features requires separate function contracts and authorization.

**Sequencing:** review this current-main documentation PR independently of WallHop. Do not merge the old #236 as written, reactivate inference, change paid/external transfer or model discovery, or alter NPM host 111, PR188, LiteLLM, Miniflux, Reader, Caddy or production. PR #244 remains Draft/HOLD. Deploy only an exact user-approved commit in a separate later release.
