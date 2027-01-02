# NewsFlux Project State

- **Purpose:** concise operational state for PM handoffs and future sessions. The roadmap remains the source for sequencing and product/architecture detail.
- **Status (2027-01-02):** `main` is at PR #663 and the phone apps are built at version 1.5.23; the batches of the audit of 2027-01-01 are under way. The current part starts at the newest dated entry below — no commit number is kept here, it would be old tomorrow.
- **Last reconciled:** 2026-11-26 (post-PR #321); the addenda and wave sections below carry the newer state. Earlier snapshots remain historical records.
- **Related planning documents:** [`PWA_ARCHITECTURE.md`](./PWA_ARCHITECTURE.md) and [`DESIGN_REFERENCES.md`](./DESIGN_REFERENCES.md) (planning only; no implementation authorized).

## Current canonical state (verified 2026-11-26; post-PR #321)

> Record of 2026-11-26. Today: `main` is at PR #663 and the apps are built at 1.5.23; see the newest entry below for the current part.

**2026-12-20 addendum:** main is d716d80f (#474). Production (OPERATOR_REPORTED): reader, Caddy and web-push sidecar at 8467d43e (reader first promoted at 0f44e78d for #462–#465, then at 8467d43e with #468–#473; #456 triage routes via #472). Current status is in the "Wave close (2026-12-20)", "Items 1–2 close" and "Item 4 delivery" sections of the roadmap; the field values above are historical.

This section is the current operational snapshot. It supersedes the 2026-11-08 post-PR #193 state and every dated section below it for current-state questions. The roadmap's Current canonical state section carries the same field values, plus the grouped list of work delivered since PR #193.

### Current authority snapshot

| Field                        | Verified value                                                                                                                                                                                                                                                                                                                                                        |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CURRENT_MAIN_SHA`           | `664e404197e1eb9d9aeb52f921690a95b6559190`                                                                                                                                                                                                                                                                                                                            |
| `LAST_VERIFIED_GITHUB_STATE` | 2026-11-26; local git history of `main` (GitHub API unreachable in this session)                                                                                                                                                                                                                                                                                      |
| `LAST_MERGED_PR`             | #321, squash commit `664e404197e1eb9d9aeb52f921690a95b6559190`                                                                                                                                                                                                                                                                                                        |
| `OPEN_DRAFT_PRS`             | Verified on GitHub 2026-11-26: #318 (Draft), #313 (Draft), #296 (Draft), #295 (Draft), #294 (Draft), #293, #292 (Draft), #291 (Draft), #290, #260 (Draft). No longer open: #188, #134–#140. Dispositions are planned, not yet executed (see the roadmap).                                                                                                             |
| `CURRENT_PRODUCT_BASELINE`   | Source baseline `main` `664e404197e1eb9d9aeb52f921690a95b6559190`; not a production-runtime assertion                                                                                                                                                                                                                                                                 |
| `CURRENT_QA_BASELINE`        | Unit tests 796/796 PASS and production build PASS on a clean `main` checkout (2026-11-26). Integration candidate `qd/integration` on `fa56a12b`: unit tests src 803/803, scripts 258/258, ops 2/2, research 58/58; ESLint 0 errors; knip:check PASS; canonical Playwright E2E 111/111 PASS, contract v23. Earlier E2E 94/94 ×3 for #320/#321 is REPORTED, not re-run. |
| `PRODUCTION_SHA_VERIFIED`    | `UNKNOWN_IN_THIS_AUDIT`                                                                                                                                                                                                                                                                                                                                               |
| `PRODUCTION`                 | OPERATOR_REPORTED: Reader deploy at `664e404197e1eb9d9aeb52f921690a95b6559190` on 2026-11-26; live parity NOT_VERIFIED                                                                                                                                                                                                                                                |
| `MAIN_PRODUCTION_PARITY`     | `NOT_VERIFIED`                                                                                                                                                                                                                                                                                                                                                        |
| `PHYSICAL_DEVICE_SMOKE`      | EVIDENCE_GAP: physical device smoke pending; simulated smoke recorded in the S0 record, not physical evidence                                                                                                                                                                                                                                                         |
| `S0_CHECKPOINT`              | COMPLETED: closed with simulated smoke by owner instruction on 2026-11-26; NF-0005 physical smoke remains EVIDENCE_GAP backlog                                                                                                                                                                                                                                        |
| `S1_CHECKPOINT`              | COMPLETED: NF-E01 evidence (14 E2E scenarios, 3 store tests, `markDuplicatesAsRead` removed)                                                                                                                                                                                                                                                                          |
| `INTEGRATION_CANDIDATE`      | `qd/integration` at `b2633a99`: not merged, not a PR; workstreams and gates as recorded in the roadmap; any merge requires owner GO                                                                                                                                                                                                                                   |
| `NEXT_RECOMMENDED_TRACK`     | Sprint 3 polish (NF-0301, PLANNED), then the 2026-11-26 review candidates in the roadmap planning queue; physical-device smoke stays EVIDENCE_GAP                                                                                                                                                                                                                     |
| `NEXT_AUTHORIZED_ACTION`     | Review of this documentation update and the coordinator's planned PR dispositions only; no merge, PR closure, deployment, provider activation or implementation is authorized here                                                                                                                                                                                    |

### Current product, QA, and evidence boundaries

- **Delivered since PR #193:** grouped PR numbers are listed in the roadmap section of the same date. Items whose PR number is not verified are labeled as such there.
- **Product boundaries:** Miniflux remains the source of truth for feeds, categories, read/unread, and starred state. All/Unread remain chronological.
- **PR #190:** merged as an offline Personalization V2 evaluation only; not a V2 implementation or adoption. Personalization V2 remains on hold. The direct-star synthetic observation is a research finding, not proof of a general product defect.
- **PR #193:** `HARNESS_LIGHT_01=COMPLETED`; exact-head GitHub checks and 46/46 E2E passed at merge time; owner-reported physical harness matrix: Duo closed/Light, closed/Dark-OLED, open/Light, and open/Dark-OLED. This result is limited to the PR #193 harness; it does not establish general Safari, installed-PWA, Service Worker, or production-component validation.
- **Production:** OPERATOR_REPORTED Reader deploy at `664e404197e1eb9d9aeb52f921690a95b6559190` on 2026-11-26. Live parity is NOT_VERIFIED, and `PRODUCTION_SHA_VERIFIED` remains `UNKNOWN_IN_THIS_AUDIT`. Earlier PR #193 harness evidence does not establish production behavior.
- **Physical device:** smoke is an EVIDENCE_GAP until performed and recorded. Simulated browser smoke of 2026-11-26 is in [`qa/S0_SIMULATED_SMOKE_2026-11-26.md`](./qa/S0_SIMULATED_SMOKE_2026-11-26.md); it is emulation only.
- **Review:** [2026-11-26 Quality & Product Design Review](./reviews/2026-11-26-quality-product-review.md), with its execution addendum.
- **Repository layout (2026-11-26):** product, ops, research, auxiliary tests and archive are separated; see [`REPOSITORY_LAYOUT.md`](../REPOSITORY_LAYOUT.md). Historical sections keep their original paths.
- **README:** no change in this reconciliation.

---

## Wave close addendum (2026-12-07; PRs #365–#383, #385–#389)

The verified snapshot above is unchanged. On 2026-12-07 `main` advanced to `5bd2655c800a08a393caf7c22deae7fb2efd4d9b` (#388). Delivered work (security wave, offline reading, touch and wide layouts, reader themes and actions, Editorial layout, mutes, calibrated story grouping, show-each-story-once Home, on-tap AI briefing and translation) and the owner decisions still pending are listed in the Roadmap section "Wave close (2026-12-07; PRs #365–#383, #385–#389)". ADR 0003 (web push, #381) is PROPOSED; no implementation is started. Production parity remains NOT_VERIFIED.

## Historical state (verified GitHub main `e949fdd5fd1975cd3437d3981232b0dbe18a74e5`, post-PR #193, 2026-11-08)

This section was the current operational snapshot until the 2026-11-26 reconciliation above. The dated post-PR #183 section below and all older snapshots are historical and do not override the current section.

### Current authority snapshot

| Field                        | Verified value                                                                                                       |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `CURRENT_MAIN_SHA`           | `e949fdd5fd1975cd3437d3981232b0dbe18a74e5`                                                                           |
| `LAST_VERIFIED_GITHUB_STATE` | 2026-11-08; GitHub API and fetched `origin/main`                                                                     |
| `LAST_MERGED_PR`             | #193; squash merge SHA `e949fdd5fd1975cd3437d3981232b0dbe18a74e5`                                                    |
| `OPEN_DRAFT_PRS`             | #188, #190, #134–#140                                                                                                |
| `CURRENT_PRODUCT_BASELINE`   | GitHub source baseline `e949fdd5fd1975cd3437d3981232b0dbe18a74e5`; this is not a production-runtime assertion        |
| `CURRENT_QA_BASELINE`        | E2E scenario contract v6: 46 frozen identities; PR #193 exact-head E2E and Quality gates passed                      |
| `PRODUCTION_SHA_VERIFIED`    | `UNKNOWN_IN_THIS_AUDIT`                                                                                              |
| `MAIN_PRODUCTION_PARITY`     | `NOT_VERIFIED`                                                                                                       |
| `NEXT_RECOMMENDED_TRACK`     | `PERSONALIZATION_V2_EVAL_01_RECONCILIATION` — re-evaluate open PR #190 against post-PR #191 main; V2 remains on hold |
| `NEXT_AUTHORIZED_ACTION`     | PM review of this documentation-only PR; no implementation, merge, or deployment is authorized by this snapshot      |

### PRs #184–#193 reconciled against GitHub

| PR   | Current state | Merge SHA / disposition                                                                              |
| ---- | ------------- | ---------------------------------------------------------------------------------------------------- |
| #184 | Merged        | `eca7d0d94cb88933693887f2de16fa1f40e67b31` — prior documentation reconciliation                      |
| #185 | Merged        | `c6c0483934885e981edd1ca1c0be1d64a487d1e9` — unfolded Duo floating Mark All correction               |
| #186 | Merged        | `4c691bc549d48daf6fea7e090f1b41e9113841a7` — Home category lanes                                     |
| #187 | Merged        | `7dbb366c090c022ea02c54c07acb98aed51d9f99` — category-label ordinal presentation                     |
| #188 | Open, Draft   | Read-only content fallback service; separate track                                                   |
| #189 | Merged        | `430026000f2fe8c7f4e823e17ab39b38254198bf` — ordinal formatting independent of Miniflux category IDs |
| #190 | Open, Draft   | Offline Personalization V2 evaluation; research only, not a V2 implementation or adoption            |
| #191 | Merged        | `cc9402e8df077ae106dc76927cd95f91046a9c3b` — disclosure visibility follows final Home presentation   |
| #192 | Merged        | `61bc852a7b9a56b737efe3e0311c1dec321a3a5b` — E2E provenance and safe build-directory guard           |
| #193 | Merged        | `e949fdd5fd1975cd3437d3981232b0dbe18a74e5` — harness-only Light/Dark synchronization                 |

The open PR inventory also contains Story research PRs #134–#140, all Draft and separate from product activation. No open documentation PR overlapped this reconciliation at the time of the audit.

### Historical product, QA, and evidence boundaries (post-PR #193, 2026-11-08)

- **Product/source baseline:** #185–#189 contain the recorded Mark All, Home category-lane, and category-label updates; #191 corrects the personalization disclosure behavior. All/Unread remain chronological and Miniflux remains the source of truth for feeds, categories, read/unread, and starred state.
- **Reader content recovery (candidate only):** this Draft adds the build-time `VITE_CONTENT_FALLBACK_READER_BASE_PATH` switch. It is absent by default, so recovery stays unavailable unless a same-origin private bridge is explicitly configured; no production route, sidecar, or deployment is included or implied.
- **WallHop external open (Draft, dark):** the build-time `VITE_WALLHOP_EXTERNAL_OPEN_ENABLED` switch enables the explicit, consent-gated "Open with WallHop" Reader action only when it is exactly `true`. It is absent by default, so the action is hidden; the provider contract is on HOLD and nothing is deployed or implied.
- **Discover (ADR 0004):** the build-time `VITE_DISCOVER` switch (exactly `1`) enables the `/discover` page, its navigation entry points and Settings tab, read through `discoverHeadlinesEndpoint` in `src/utils/discover-api.js`. It is absent by default, so every entry point is hidden and `/discover` redirects Home; headlines come only from the `services/discover_headlines` sidecar, which the owner deploys separately, and never touch Miniflux.
- **Article Intelligence Reader (PR #223 candidate):** the summary action is gated by build-time `VITE_ARTICLE_INTELLIGENCE_ENABLED=1` and remains hidden by default. Enable it only after the same-origin backend is configured and operational; this flag does not enable inference or authorize external article transfer by itself.
- **PR #190 reconciliation:** its offline synthetic report, based on pre-#191 main, recorded (1) a disclosure mismatch when an intermediate recent-order change did not alter final composed Home output, and (2) a direct-star fixture that changed a secondary highlight, did not improve measured diversity, and increased adjacent same-source pairs from 0 to 1. The first finding is addressed by #191: current Home code compares baseline with the final composed projection (`hasHomeEditorialCompositionChanged`) and only exposes disclosure when the committed projection is applied and the final composition differs. The direct-star observation has not been re-evaluated on post-#191 main in this audit; it remains an offline research finding, not proof of a general product defect or approval for V2. PR #190 remains OPEN/DRAFT pending that reconciliation.
- **PR #192 QA contract:** E2E source/build provenance, per-run inventory and server receipts, fail-closed checks, and output-directory safety are documented in [`qa/E2E.md`](./qa/E2E.md).
- **PR #193:** `HARNESS_LIGHT_01=COMPLETED`; exact-head GitHub checks and 46/46 E2E passed (`CODE_GATE=PASS`); harness result `HARNESS_GATE=PASS`; owner-reported physical harness matrix `REAL_DEVICE_GATE=PASS`: Duo closed/Light, closed/Dark-OLED, open/Light, and open/Dark-OLED. This result is limited to the PR #193 harness; it does not establish general Safari, installed-PWA, Service Worker, or production-component validation.
- **Production:** PRs #191–#193 are not asserted to be deployed. No live runtime read was performed for this reconciliation, so `PRODUCTION_SHA_VERIFIED=UNKNOWN_IN_THIS_AUDIT` and parity remains unverified. The historical PWA snapshot in [`PWA_ARCHITECTURE.md`](./PWA_ARCHITECTURE.md) is preserved without new runtime or device claims.
- **README:** no change; it contains no verified-state assertion that requires reconciliation.

## Historical snapshot (audited GitHub main `fbbd2357caaa2d9d4a0a6b4cf3ed1bc2e8f71063`, post-PR #183, 2026-11-06)

> Record of 2026-11-06. Today: the draggable floating Mark All control was removed in PR #501 (Mark All is in the list's More menu on phones), and the interface ships in `en-US` and `pt-BR` (#477/#482), following the browser or device language until changed — see [DESIGN.md](../../DESIGN.md) WORDS-01.

**Historical record:** reconciled 2026-11-06 against `fbbd2357caaa2d9d4a0a6b4cf3ed1bc2e8f71063` as the post-PR #183 snapshot. The statements below describe that date only; the current operational state is above. Earlier snapshots below this section are also historical.

### What this reconciliation does and does not claim

- **Repository state (verified at the audited-main snapshot):** GitHub main is fbbd2357caaa2d9d4a0a6b4cf3ed1bc2e8f71063. Open PRs at that snapshot: #134 to #140 (draft Story-01B research, open since 2026-10-26). PR #184 is this Draft documentation reconciliation. PRs #78 and #80 were closed without merge. There are no open or closed GitHub issues; the backlog lives in these documents and in PRs. There are 50+ remote working branches, most already integrated; unintegrated work beyond the draft PRs was not audited branch by branch.
- **Production (not verified here):** this reconciliation did not access the production server live. The last owner-validated and receipt-verified production revision is `fbbd2357caaa2d9d4a0a6b4cf3ed1bc2e8f71063` (post-PR #183, `USER_REPORTED_AND_RECEIPT_VERIFIED`). **Main/production parity is unknown** by direct live inspection in this execution.
- **Earlier statements corrected:** `STABILIZATION-01` (PR #178), `QA-001` (PR #179), `QA-002` (PR #180), `UX-REACH-01` (PR #181), `QA-003` (PR #182) and `QA-004` (PR #183) are all merged into `main`. The Medium Navigation Rail is implemented and merged in PR #105; Reader Chrome auto-hide is implemented and merged in PR #125.
- **Verification labels:** QA-001 through QA-004 were verified with emulated Chromium and synthetic Miniflux; Nothing has been verified on a physical device in this reconciliation; Safari/WebKit, installed-PWA and real-Miniflux gates were not run here. Historical physical-device receipts remain valid where recorded (including the PWA-01A Fold D3 gate in PR #114); each remaining device gate is tracked separately.

### Product functionality at the audited commit

| Area                                                                                                                           | State        | Notes                                                                                                                                                                                           |
| ------------------------------------------------------------------------------------------------------------------------------ | ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Miniflux integration (feeds, categories, entries, counters, icons) and the version gate (Miniflux 2.3.2 or newer)              | COMPLETED    | Source of truth stays Miniflux; mutations are not retried automatically (PR #96).                                                                                                               |
| Editorial Home (Highlights and Latest) with starred-affinity personalization                                                   | COMPLETED    | Personalization affects Home selection only; All and Unread stay chronological.                                                                                                                 |
| Layouts Card, Column and List                                                                                                  | COMPLETED    | Implemented and unit-tested; Column/List are not covered by the current e2e gate.                                                                                                               |
| Reader (content, table of contents, code blocks, lightbox, enclosures, source identity, auto-hiding chrome)                    | COMPLETED    | Media/HLS paths are not covered by e2e. Auto-hiding reader chrome merged in PR #125.                                                                                                            |
| Read and unread (mark on card click, toggle, mark all, older, relative, multi-select, undo, direct links)                      | COMPLETED    | Direct-link read state implemented and verified in PR #180 (QA-002).                                                                                                                            |
| Reachable Mark All on touch / mobile browsing                                                                                  | COMPLETED    | In the list's More menu on phones since PR #501, which removed the draggable floating control of UX-REACH-01 (PR #181).                                                                         |
| Search, date and status filters, sorting, per-feed filter rules                                                                | COMPLETED    | Search and sorting covered by e2e; filters unit-tested.                                                                                                                                         |
| Add feed from a website URL (Miniflux discover), feed health and retry                                                         | COMPLETED    | Not covered by e2e.                                                                                                                                                                             |
| Authentication with dedicated API keys (create, verify, store, drop the password, revoke)                                      | COMPLETED    | Token and API key id stay in `localStorage`; a legacy password is dropped on migration.                                                                                                         |
| Navigation by window class (compact bottom bar, medium rail, desktop sidebar)                                                  | COMPLETED    | Medium Navigation Rail merged in PR #105; compact bar merged in PR #71.                                                                                                                         |
| PWA: installable manifest, service worker updated only after user consent, stale-chunk recovery, validated runtime asset cache | COMPLETED    | Current implementation was inspected and emulated here; the historical PWA-01A Fold D3 device gate passed in PR #114. Remaining device/runtime evidence is listed in `PWA_ARCHITECTURE.md` §17. |
| OLED palette and restrained Liquid Glass chrome                                                                                | COMPLETED    | Visual checks only.                                                                                                                                                                             |
| Accessibility baseline (landmarks, skip link, native navigation semantics, reduced motion and transparency)                    | EVIDENCE_GAP | axe reported no violations in emulation; physical screen-reader, zoom and light-theme passes are not established in this reconciliation.                                                        |
| Languages: en (English only)                                                                                                   | DECIDED      | Owner decision 2026-11-21: the de, es, fr, ja and zh locales were removed to simplify development; saved choices fall back to English. No Portuguese locale yet; `<html lang>` is `en`.         |
| Response headers: `nosniff` and `Referrer-Policy`                                                                              | COMPLETED    | Static Caddy baseline includes these headers; no CSP, no compression directive in the `Caddyfile`; production proxy headers unknown.                                                            |
| Close the reader by touch between 769 and 992 px (QA-001)                                                                      | COMPLETED    | Resolved in PR #179: action bar separates touch targets; center tap closes reader.                                                                                                              |
| Resilience on background refresh failure (QA-003)                                                                              | COMPLETED    | Resolved in PR #182: preserves loaded article list snapshot with localized nonblocking retry.                                                                                                   |
| Safe unexpected server response handling (QA-004)                                                                              | COMPLETED    | Resolved in PR #183: safe recovery distinguishes malformed responses without crashing.                                                                                                          |

### Experimental research (not product functionality)

| Item                                                                                    | State        | Notes                                                                                                                                                                         |
| --------------------------------------------------------------------------------------- | ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Story identity runtime plumbing (PR #142): worker, projection, Home adapter             | HOLD_PRODUCT | Merged experimental plumbing remains off by default; `VITE_STORY_IDENTITY_ENABLED=1` enables it in Home, but activation is not authorized.                                    |
| Story candidate ranking (client and Python sidecar)                                     | HOLD_PRODUCT | Merged experimental code remains off by default; `VITE_STORY_CANDIDATE_RANKING` must be `1`. Product activation is not authorized.                                            |
| Story-01B and Story-02 research (gold datasets, A2D packs, content capture, benchmarks) | HOLD_PRODUCT | Research artifacts are under `scripts/research/` (moved to `research/` on 2026-11-26) and `docs/research/`; private data stays outside git and no product link is authorized. |
| Draft PRs #134 to #140                                                                  | HOLD_PRODUCT | Research-only candidates; do not promote without separate authorization.                                                                                                      |

### Planned and on hold

| Item                                                | State                                                                                                                                    |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Dual-pane reader and a Fold-specific open layout    | HOLD_ARCHITECTURE (`SINGLE_PANE_REQUIRED` at 884x1104; multi-pane is a product decision)                                                 |
| Offline reading and cached account data             | HOLD_ARCHITECTURE (architecture decision)                                                                                                |
| Publisher HTTP fetch, Candidate D and reranker work | HOLD_PRODUCT                                                                                                                             |
| Self-hosted podcast                                 | BACKLOG; no implementation found                                                                                                         |
| Security hardening beyond baseline headers          | PLANNED, deferred after visual and upstream work (CSP not configured; iframe sandbox and full-content sanitization remain evidence gaps) |
| Push, background sync, share target                 | HOLD_ARCHITECTURE; not scheduled                                                                                                         |
| Telemetry and observability                         | BACKLOG                                                                                                                                  |
| Upstream dependency/toolchain updates               | HOLD_ARCHITECTURE; no batch upgrade is authorized                                                                                        |
| Docker publishing identity                          | BACKLOG; separate architecture decision required                                                                                         |

### PR ledger after PR #129 (verified)

Historical snapshot; it does not override the current-state section above.

| PRs          | Purpose                                                                                                                                                                                                                                                                                     | Runtime impact          |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| #130, #131   | Documentation reconciliation; Story identity contract and gold freeze metadata                                                                                                                                                                                                              | none                    |
| #132, #133   | Offline split-feasibility test and pair-classifier benchmark (STORY-01B-M0, M1)                                                                                                                                                                                                             | none                    |
| #141         | Story-02 runtime architecture reconciliation (A0)                                                                                                                                                                                                                                           | none                    |
| **#142**     | **Home-only Story identity runtime plumbing (A1)**                                                                                                                                                                                                                                          | **yes, off by default** |
| #143, #144   | Browser lifecycle gate harness (A2A); gold v2 annotation tooling                                                                                                                                                                                                                            | none (test and tooling) |
| #145 to #177 | Story-02 research: gold v2 safety, safety-aware scorers, targeted and fresh gold packs, human review sessions and label ingestion, graph-context retrieval, Miniflux content capture, positive-evidence analysis, B1 expansion pack, outcome analysis, private diagnostic validation design | none                    |
| **#178**     | **STABILIZATION-01: Quality gates and independent QA infrastructure [CI validation]**                                                                                                                                                                                                       | **none (QA and CI)**    |
| **#179**     | **QA-001: fix reader close and sidebar touch overlap on coarse pointers**                                                                                                                                                                                                                   | **yes (reader header)** |
| **#180**     | **QA-002: mark directly opened articles read after display**                                                                                                                                                                                                                                | **yes (read state)**    |
| **#181**     | **UX-REACH-01: draggable floating Mark All control on mobile/touch**                                                                                                                                                                                                                        | **yes (floating chip)** |
| **#182**     | **QA-003: preserve loaded articles after refresh failure**                                                                                                                                                                                                                                  | **yes (resilience)**    |
| **#183**     | **QA-004: safely handle unexpected server responses**                                                                                                                                                                                                                                       | **yes (safe recovery)** |

Earlier history (PRs #1 to #129) is summarized in the historical sections below. Notable product PRs in that range include editorial Home (#15, #16, #18), compact and medium navigation (#71, #105), API-key authentication (#112), PWA update safety and recovery (#90 to #96, #114), NAV-02F (#116, #128), and reader chrome (#117, #125).

### Engineering and QA state (post-QA stabilization and bug fixes)

- **Tests:** 624 source tests + 206 script tests = 830 total pass on Node 22 and Node 24 (pnpm test). The 206 figure is the script-suite subtotal, not the full total. Tests use node:test.
- **CI:** `.github/workflows/quality.yaml`, `.github/workflows/e2e.yaml`, and `.github/workflows/linter.yaml` are active and passing. The deploy and maintenance workflows that were gated on the upstream repository's name never ran in this fork and were removed on 2027-01-02.
- **knip:** pnpm knip:check passes with 44 accepted findings, 0 new and 0 stale.
- **Upstream review:** current/reviewed upstream head `6ceca12bd4221ad811b469d1cd7179c408f646d9`; integrated frontier remains `3b2b08fb6036ef94f92a757ac6f3df889be8515c`. The 20-commit audit classifies 3 INTEGRATE, 1 ADAPT, 2 SKIP and 14 HOLD; no sync PR is required now. Dependency maintenance is not considered complete or authorized as a batch.
- **Current order:** visual evolution was priority 1 and its closing pass is done (`DESIGN-CLOSE-00` to `-02`, 2026-12-23; results in the roadmap), except the physical validation (`DESIGN-CLOSE-03`); selective upstream integration is priority 2; deferred roadmap tracks are priority 3.
- **E2E:** 46 Playwright scenarios against a synthetic Miniflux: 46 pass, 0 fail, 0 skipped in the verified three-run stability gate (F01–F16 and QA-001 through QA-004). These are emulated Chromium runs, not physical-device or real-Miniflux validation.
- **QA policy:** `docs/qa/QA_CHARTER.md`, the pull request template and `docs/qa/FINDINGS_REGISTER.md` define evidence types, review states and acceptance. QA approval never authorizes a merge or a deploy.
- **Real-browser gates under `scripts/tests/`:** not deterministic (QA-005); they are kept out of required CI.
- **Remaining physical validation:** feature-specific device gaps remain; PWA follow-ups are listed in `PWA_ARCHITECTURE.md` §17. Historical physical receipts such as the PWA-01A Fold D3 pass in PR #114 remain valid and are not erased by this snapshot.

## Historical state (post-PR #177, 2026-11-04; superseded by the audited-commit state above)

This is the authoritative project-state snapshot following the completion and merge of STORY-01B-R (PR #129) and the authorization and preflight of STORY-01B-D. GitHub `main` was verified live at `de138bc961d665005fe3322082034963bf263b16`. Open PR inventory includes PR #130 (`codex/docs-reconcile-post-pr129`, draft documentation reconciliation). Production remains at `dc4154d7729204c65c8a1abaa50f9bfc9f92be64` (`newsflux-local:dc4154d77292`); main/production SHA parity is NO, but MAIN_PRODUCTION_PARITY_REQUIRED is NO: PR #129 was exclusively research documentation and offline harness tooling, introducing zero product runtime changes and zero production import changes. This divergence is intentional (`INTENTIONAL_DIVERGENCE=YES`, `DEPLOYMENT_DRIFT_REQUIRING_REMEDIATION=NO`). No deployment or canary is required (`DEPLOY_REQUIRED=NO`, `CANARY_REQUIRED=NO`).

```text
DOCS_DATE=2026-10-25
GITHUB_MAIN=de138bc961d665005fe3322082034963bf263b16
CURRENT_OPEN_PR=#130
CURRENT_PR_SCOPE=DOCUMENTATION_RECONCILIATION
CURRENT_PR_STATE=DRAFT
OPEN_PRS_BEFORE_THIS_RECONCILIATION=NONE

PRODUCTION_SHA=dc4154d7729204c65c8a1abaa50f9bfc9f92be64
PRODUCTION_IMAGE=newsflux-local:dc4154d77292
PRODUCTION_STATE=UNCHANGED_INTENTIONALLY
MAIN_PRODUCTION_SHA_PARITY=NO
MAIN_PRODUCTION_PARITY_REQUIRED=NO
INTENTIONAL_DIVERGENCE=YES
DEPLOYMENT_DRIFT_REQUIRING_REMEDIATION=NO
APPLICATION_RUNTIME_DELTA_SINCE_PRODUCTION=NO
DEPLOY_REQUIRED=NO
CANARY_REQUIRED=NO
PRODUCTION_MUTATIONS_IN_THIS_RECONCILIATION=NO

UPSTREAM_LAST_REVIEWED_SHA=f4dfd1c9999d1d72a1164d7fbbe08da972e4ab1b
UPSTREAM_CURRENT_MAIN=f4dfd1c9999d1d72a1164d7fbbe08da972e4ab1b
UPSTREAM_DRIFT_FROM_REVIEWED_BASELINE=NO
UNREVIEWED_UPSTREAM_COMMITS_AFTER_AUDIT=0
LAST_INTEGRATED_UPSTREAM_SHA=3b2b08fb6036ef94f92a757ac6f3df889be8515c

PR128_STATUS=MERGED_AND_DEPLOYED
PR128_MERGE_SHA=dc4154d7729204c65c8a1abaa50f9bfc9f92be64
PR128_PRODUCTION_SHA=dc4154d7729204c65c8a1abaa50f9bfc9f92be64
PR128_PRODUCTION_SMOKE=PASS
UNREAD_CATEGORY_GROUPING=PASS
SHOW_UNREAD_DEFAULT_CHANGED=NO
SHOW_UNREAD_DEFAULT=false
SIDEBAR_WIDTH_CHANGED=NO
COUNT_CAPPING=NONE

PR129_STATUS=MERGED_RESEARCH_CONTRACT_AND_HARNESS
PR129_MERGE_SHA=de138bc961d665005fe3322082034963bf263b16
PR129_SCOPE=RESEARCH_DOCUMENTATION_OFFLINE_HARNESS
PR129_PRODUCT_RUNTIME_CHANGE=NO
PR129_PRODUCTION_IMPORT_CHANGE=NO
NEWSBLUR_REFERENCE_SHA=d7c61b5b3ed7a991a2385b1991449085029711d6
CORPUS_FINGERPRINT=c12842f11c2bb3e941f182ed946e6a98ae6c70bb69ea8e7908285506af8a2ed8
CORPUS_FILE_SHA256=0dbd48cdb37063f3a1683f7ef8fc9a2582196a2e8d42c34485b85e12242178f0
PAIR_UNIVERSE=18953
LABEL_QUEUE=141
TRANSITIVE_CHAIN_CANDIDATE_TRIPLES=12
UNRESTRICTED_UNION_FIND_FOR_FINAL_CLUSTERING=REJECTED
FALSE_MERGE_COST_GT_FALSE_SPLIT_COST=YES

STORY-01B-D=IN_PROGRESS
STORY_01B_D_STAGE=HUMAN_LABELING_GATE
STORY_01B_D_PREFLIGHT=PASS
READY_FOR_HUMAN_LABELING=YES
CORPUS_HASH_GATE=PASS
QUEUE_PAIR_COUNT=141
QUEUE_REPRODUCIBILITY_GATE=PASS
MODEL_BLINDING_GATE=PASS
PRIVATE_DATA_GIT_GATE=PASS
NEXT_AUTHORIZED_ACTION=HUMAN_LABELING_ONLY
STORY01B_D_TOOLING_PERSISTENCE=PARTIAL
STORY01B_D_LOCAL_BRANCH_PRESENT=NO
STORY01B_D_WORKTREE_PRESENT=NO
STORY01B_D_PRIVATE_ANNOTATION_UI_PRESENT=YES
STORY01B_D_PRIVATE_QUEUE_PRESENT=YES

STORY_01B_M=NOT_AUTHORIZED
STORY_01B_C=NOT_AUTHORIZED
STORY_02=NOT_AUTHORIZED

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
LATEST_MERGED_TRACK=STORY-01B-R / PR #129
LAST_COMPLETED_TRACK=STORY-01B-R / PR #129
LAST_MERGED_PR=#129
CURRENT_PHASE=STORY_01B_D_GOLD_DATASET
CURRENT_TRACK=STORY-01B-D
RECOMMENDED_NEXT_TRACK=STORY-01B-D (HUMAN_LABELING_GATE)
NEXT_TRACK_AUTHORIZED=STORY-01B-D_HUMAN_LABELING_ONLY
IMPLEMENTATION_AUTHORIZED=HUMAN_LABELING_ONLY
NEXT_AUTHORIZED_ACTION=HUMAN_LABELING_ONLY
MERGE_AUTHORIZED=NO
DEPLOY_AUTHORIZED=NO
```

### Recent tracks summary (PR #128 and PR #129)

| PR   | Track                                      | Status                  | Merge SHA                                  | Scope and runtime consequence                                                                                                                                                                                                                               |
| ---- | ------------------------------------------ | ----------------------- | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #128 | NAV-02F-A unread source category rhythm    | Merged and deployed     | `dc4154d7729204c65c8a1abaa50f9bfc9f92be64` | Category rhythm for unread feeds; non-collapsible category headers; `showUnreadFeedsOnly` default `false`; sidebar width unchanged; exact unread counts preserved; production smoke PASS.                                                                   |
| #129 | STORY-01B-R NewsBlur ref & corpus contract | Merged research/harness | `de138bc961d665005fe3322082034963bf263b16` | NewsBlur reference audit (`d7c61b5b...`), Home-200 frozen corpus contract, pair universe (18,953), label queue (141), transitive chain candidates (12), offline deterministic harness; research only, zero product runtime changes; no deployment required. |

#### Historical preserved product baseline and holds (post-PR #129)

- **PWA:** PWA-01A / PR #114 is complete, merged and deployed; D1/D2/D3 approved; real-device D3 gate passed. PWA-03A update safety and recovery slices complete in production. PWA-VAL-01 remains an evidence-only device/runtime validation candidate; PWA-02 remains defect-driven. No implementation or promotion authorized.
- **Auth:** AUTH_APIKEY_01 is complete, merged and deployed; manual token authentication remains supported and the consent/create/verify/store/drop-password/revoke lifecycle remains canonical.
- **Story identity & clustering:** Candidate-ranking code is merged but runtime-disabled; production activation is not authorized. Story identity research (STORY-01B-R) completed offline reference audit and corpus contract in PR #129. STORY-01B-D (gold dataset curation) is authorized and currently IN_PROGRESS at `HUMAN_LABELING_GATE`; downstream tracks (STORY-01B-M, STORY-01B-C, STORY-02) remain NOT_AUTHORIZED. Essential private annotation artifacts remain preserved locally (`STORY01B_D_TOOLING_PERSISTENCE=PARTIAL`, `STORY01B_D_PRIVATE_ANNOTATION_UI_PRESENT=YES`, `STORY01B_D_PRIVATE_QUEUE_PRESENT=YES`), while dedicated development branch/worktree are not present (`STORY01B_D_LOCAL_BRANCH_PRESENT=NO`, `STORY01B_D_WORKTREE_PRESENT=NO`). Story clustering remains NOT_ACTIVE; `STORY_IDENTITY_PRODUCTION_STORAGE` is `HOLD_ARCHITECTURE_DECISION`; `CLUSTER_WIDE_MARK_READ` is `HOLD_PRODUCT_DECISION`.
- **Source of truth and ordering:** Miniflux remains authoritative for feeds, categories, read and starred status. All/Unread remain chronological and predictable; no silent ranking. No new persistent NewsFlux content state without an explicit architecture decision.
- **Existing product/architecture holds:** wide-desktop multi-pane activation; automatic vs. opt-in multi-pane; threshold and Home inclusion; FooterPanel/SearchAndSortBar consolidation; hiding Mark older as read on `/today`; mobile Sources drawer destination deduplication; Story production activation; new persistent content state; and ML personalization.
- **Upstream holds:** 14 reviewed upstream commits remain classified HOLD across runtime dependencies, build/toolchain dependencies and CI actions; no bulk upgrade or workflow adoption is authorized.
- **Open findings retained:** React 19 Arco `element.ref`; ResizeObserver loop; MOBILE_SCROLL_FLICKER_01; FooterPanel clipping; HOME_PAGINATION_CURSOR_STALL_01 (not reproduced after PR #87); Chrome Android three-button navigation bar; OLED system-bar canvas seam.

#### Historical next-track decision matrix (post-PR #129)

| Candidate                               | Current disposition               | Scope / decision                                                                                                                                                                         | Ordering                 |
| --------------------------------------- | --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| STORY-01B-D dataset curation & labeling | IN PROGRESS                       | Human labeling and review of the 141 candidate pairs; preserve UNCERTAIN and record any later adjudication auditably. `HUMAN_LABELING_GATE` reached.                                     | **Current track**        |
| NAV-02F-A unread source category rhythm | COMPLETED                         | Non-collapsible category headings + feed rows; showUnreadFeedsOnly default=false; exact unread counts; merged in PR #128.                                                                | Complete                 |
| PWA-VAL-01 runtime/device validation    | Planned; evidence-only            | Validate the deployed PWA/runtime and physical-device behavior using the existing runbook; record unrun screen-reader gates honestly. PM prioritization required; no code or deployment. | After prioritization     |
| NNW-03 / CHROME-01 unresolved decisions | Hold — product                    | FooterPanel/SearchAndSortBar consolidation and `/today` Mark older behavior.                                                                                                             | After explicit decisions |
| NNW-05 wide-desktop multi-pane          | Hold — product                    | Activation, automatic vs. opt-in, threshold and Home inclusion.                                                                                                                          | After explicit decisions |
| Story activation                        | Hold — product/evidence           | Runtime stays disabled; CPU acceptance policy remains proposed and PM-decision-required; complete activation evidence and explicit authorization are required.                           | No activation authorized |
| Eight upstream dependency updates       | Hold — isolated regression slices | Assess each production/build/visual/lockfile impact independently.                                                                                                                       | No bulk update           |
| DOCKER_PUBLISHING_IDENTITY_01           | Backlog — architecture            | Decide whether to establish registry publishing before changing identity, guards, credentials or release topology.                                                                       | Unordered                |

The active track is STORY-01B-D (human labeling only). Downstream modeling, clustering, and runtime activation remain unauthorized.

## Previous state (post-PR #120, 2026-10-24)

This is the authoritative project-state snapshot after the accepted UPSTREAM_AUDIT_02 and its isolated PR #118–#120 follow-through. GitHub `main` and open-PR inventory were checked live on 2026-10-24; `main` is `4c91f25f0ac92c9806f31ea7b766d28d22eb0d28`, and there were no open PRs before this documentation reconciliation. The production values below are the owner-reported exact-SHA handoff supplied for this reconciliation; production was not re-inspected or changed here.

```text
DOCS_DATE=2026-10-24
GITHUB_MAIN=4c91f25f0ac92c9806f31ea7b766d28d22eb0d28
OPEN_PRS_BEFORE_THIS_RECONCILIATION=NONE

PRODUCTION_SHA=bf1f911f0e2d405dbf84a04414a04cc0bc6530c9
PRODUCTION_IMAGE=newsflux-local:bf1f911f0e2d
PRODUCTION_IMAGE_ID=sha256:368310dd4e8080571eb8ab72500cce4b6ac27524f4c04e891bc7d45295b8ba2f
PRODUCTION_COMPOSE_SHA=8cac8c8c2a9ceecdbd5f9cad4a3b026b3e65bb6024fc88123e41843b4549a8f4
PRODUCTION_STATE_SOURCE=OWNER_REPORTED_EXACT_SHA_HANDOFF
PRODUCTION_STATE=UNCHANGED_INTENTIONALLY
MAIN_PRODUCTION_SHA_PARITY=NO
APPLICATION_RUNTIME_DELTA_SINCE_PRODUCTION=NO
DEPLOYMENT_REQUIRED_FOR_PRS_118_119_120=NO
PRODUCTION_MUTATIONS_IN_THIS_RECONCILIATION=NO

PR118_STATUS=MERGED_DOCUMENTATION
PR118_MERGE_SHA=27ace63bf524304fe28b9fffb61e3da049c5a6a8
PR119_STATUS=MERGED_UPSTREAM_INTEGRATE
PR119_MERGE_SHA=aed1459f2546fd987718723ab11293793a7afa13
PR120_STATUS=MERGED_UPSTREAM_ADAPT
PR120_MERGE_SHA=4c91f25f0ac92c9806f31ea7b766d28d22eb0d28

UPSTREAM_AUDIT_02_STATUS=COMPLETE_ACCEPTED
UPSTREAM_REVIEWED_FROM=3b2b08fb6036ef94f92a757ac6f3df889be8515c
UPSTREAM_LAST_REVIEWED_SHA=f4dfd1c9999d1d72a1164d7fbbe08da972e4ab1b
UPSTREAM_CURRENT_MAIN=f4dfd1c9999d1d72a1164d7fbbe08da972e4ab1b
UNREVIEWED_UPSTREAM_COMMITS_AFTER_AUDIT=0
UPSTREAM_COMMITS_REVIEWED=13
UPSTREAM_CLASSIFICATION_COUNTS=INTEGRATE:1;ADAPT:1;SKIP:3;HOLD:8
LAST_INTEGRATED_UPSTREAM_SHA=3b2b08fb6036ef94f92a757ac6f3df889be8515c

LATEST_RUNTIME_DEPLOYED_TRACK=PWA-01A / PR #114
LATEST_MERGED_TRACK=UPSTREAM_AUDIT_02_ACTIONABLE_INTEGRATIONS / PR #120
CURRENT_PHASE=POST_UPSTREAM_AUDIT_02_CANONICAL_RECONCILIATION
LAST_COMPLETED_TRACK=UPSTREAM_AUDIT_02_ACTIONABLE_INTEGRATIONS / PR #120
RECOMMENDED_NEXT_TRACK=PWA-VAL-01_RUNTIME_DEVICE_VALIDATION (EVIDENCE_ONLY; PM PRIORITIZATION REQUIRED)
IMPLEMENTATION_AUTHORIZED=NO
MERGE_AUTHORIZED=NO
DEPLOY_AUTHORIZED=NO
```

### PR #118–#120 disposition

| PR   | Status                    | Merge SHA                                  | Scope and runtime consequence                                                                                                                                                                                 |
| ---- | ------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #118 | Merged documentation      | `27ace63bf524304fe28b9fffb61e3da049c5a6a8` | Canonical documentation reconciliation only; no application runtime change.                                                                                                                                   |
| #119 | Merged upstream INTEGRATE | `aed1459f2546fd987718723ab11293793a7afa13` | a workflow file since removed on 2027-01-02 (never ran in this fork); uses `GITHUB_REPOSITORY` in the failure-report comment path; no deployment required.                                                    |
| #120 | Merged upstream ADAPT     | `4c91f25f0ac92c9806f31ea7b766d28d22eb0d28` | a workflow file since removed on 2027-01-02 (never ran in this fork); preserves cache reads, narrows authorized cache exports and preserves fatal build/push failures and provenance; no deployment required. |

The deployed application remains at PR #114's exact SHA. Main is ahead only through the documentation and GitHub workflow merges listed above; this is a literal SHA mismatch, not an application runtime delta. A deployment to “catch up” with #118, #119 or #120 is not required and was not performed.

### UPSTREAM_AUDIT_02 accepted record

The formal audit reviewed 13 commits from `3b2b08fb6036ef94f92a757ac6f3df889be8515c` through the live upstream `main` at `f4dfd1c9999d1d72a1164d7fbbe08da972e4ab1b`. Upstream `main` remained at that reviewed SHA on the final live check, so there are no unseen commits after the accepted range.

- **INTEGRATE — `df1690e454ef62b6d3fe143c2f17595eb4d1842b`:** implemented by PR #119 (`aed1459f2546fd987718723ab11293793a7afa13`), replacing an undefined repository variable in the font failure-report comment endpoint.
- **ADAPT — `d55916e8f8e67474bc500d6a01abcbdcb7d18eb8`:** adapted by PR #120 (`4c91f25f0ac92c9806f31ea7b766d28d22eb0d28`) to preserve NewsFlux's Docker publishing authorization and failure semantics while restricting cache-export behavior.
- **SKIP (3):** `2edb62a1c1156cae9f51a119cd16625be8756470` (Knip maintenance outside sync scope); `bb4c2c0c318cc6d8fee68026a133ec8db2b0a4fc` and `8b38b1b0c779da34fec5278bb301a082c54ffd9a` (already covered by NewsFlux).
- **HOLD (8 dependency updates):** React 19.3.1 (`28bb8d625bde098f0c6a0f163a77beffb441ca9f`), ReactDOM 19.3.1 (`ece96d8a2739f3fa4d5c3372caedeb7c96ad6b36`), PostCSS 8.5.31 (`83fa55b7cc5a12b76a0a1dd1536eac5efa3f73b3`), Virtua 0.53.6 (`6920689085a76ccb6b904bdd431aae8a313cc75d`), html-react-parser 6.1.9 (`ff0357fd07f5fd79bebdd0fe697bf31b0ac9efd1`), Vite 8.3.5 (`77973ed1f655089433edb7c1beef39d57179a150`), React Router 8.5.0 (`5f9507b93b2cf61d9f5d0a7eef99fe6bd98a2170`) and Framer Motion 14.6.0 (`f4dfd1c9999d1d72a1164d7fbbe08da972e4ab1b`). Each remains for an isolated dependency regression slice; no dependency bump is authorized by this reconciliation.

`LAST_INTEGRATED_UPSTREAM_SHA=3b2b08fb6036ef94f92a757ac6f3df889be8515c` remains the integrated code frontier. The accepted audit's `f4dfd1c...` is the reviewed frontier, not an assertion that every reviewed commit was integrated.

### Product baseline and preserved holds

- **PWA:** PWA-01A / PR #114 is complete, merged and deployed; D1/D2/D3 are approved and the real-device D3 gate passed. PWA-03A update safety and its recovery slices are complete in the deployed PR #114 baseline. PWA-VAL-01 remains an evidence-only device/runtime validation candidate; PWA-02 remains defect-driven. This documentation authorizes neither implementation nor promotion.
- **Auth:** AUTH_APIKEY_01 is complete, merged and deployed; manual token authentication remains supported and the consent/create/verify/store/drop-password/revoke lifecycle remains canonical.
- **Story:** candidate-ranking code is merged but runtime-disabled; production activation is not authorized. CPU acceptance remains `PROPOSED_CPU_ACCEPTANCE_POLICY` and `PM_DECISION_REQUIRED`; measured evidence does not itself authorize activation.
- **Source/navigation:** NNW-05 research, the NAV-02F determined slice and NNW-03/CHROME-01 determined slice are complete. Product decisions below remain held.
- **Source of truth and ordering:** Miniflux remains authoritative for feeds, categories, read and starred status. All/Unread remain chronological and predictable; no silent ranking is allowed there. No new persistent NewsFlux content state without an explicit architecture decision.
- **Existing product/architecture holds:** wide-desktop multi-pane activation; automatic vs. opt-in multi-pane; threshold and Home inclusion; unread category grouping; desktop Sidebar width changes; changing the `showUnreadFeedsOnly` default; Sidebar visual count capping; FooterPanel/SearchAndSortBar consolidation; hiding Mark older as read on `/today`; mobile Sources drawer destination deduplication; Story production activation; new persistent content state; and ML personalization.
- **Dependency holds:** all eight dependency updates listed under the audit remain isolated and unapproved.
- **Open findings retained:** React 19 Arco `element.ref`; ResizeObserver loop; MOBILE_SCROLL_FLICKER_01; FooterPanel clipping; HOME_PAGINATION_CURSOR_STALL_01 (not reproduced after PR #87); Chrome Android three-button navigation bar; OLED system-bar canvas seam.

### Separate Docker publishing identity finding

`DOCKER_PUBLISHING_IDENTITY_01` is `BACKLOG_HOLD` / `HOLD_ARCHITECTURE_AUDIT_REQUIRED`. Nine workflows gated on the upstream repository's name never ran in this fork and were removed on 2027-01-02, together with the root compose file that started the upstream image; `dependabot-auto-merge.yml` keeps its guard because `.github/scripts/retry-dependabot-release-age.sh` retries its runs, so publishing remains disabled for `jfsdias/NewsFlux`. A future bounded architecture audit must decide whether a GitHub/Docker Hub publishing pipeline is wanted given production's self-hosted exact-SHA local-image model. Do not enable publishing, change repository guards or destination, add credentials, or alter release topology without that decision.

#### Historical next-track decision matrix (post-PR #129)

The audit itself and the two selected workflow actions are complete. The next candidate is an already-planned, evidence-only PWA-VAL-01 runtime/device validation, subject to PM prioritization and physical-device availability. This is a recommendation for sequencing only; it grants no implementation authority. PWA-03A is complete, so it is not a pending implementation candidate.

| Candidate                               | Current disposition             | Scope / decision                                                                                                                                                                         | Ordering                       |
| --------------------------------------- | ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| PWA-VAL-01 runtime/device validation    | Planned; evidence-only          | Validate the deployed PWA/runtime and physical-device behavior using the existing runbook; record unrun screen-reader gates honestly. PM prioritization required; no code or deployment. | **Recommended next candidate** |
| NAV-02F unresolved decisions            | Hold — product                  | Unread grouping, Sidebar width, unread-only default and count presentation.                                                                                                              | After explicit decisions       |
| NNW-03 / CHROME-01 unresolved decisions | Hold — product                  | FooterPanel/SearchAndSortBar consolidation and `/today` Mark older behavior.                                                                                                             | After explicit decisions       |
| NNW-05 wide-desktop multi-pane          | Hold — product                  | Activation, automatic vs. opt-in, threshold and Home inclusion.                                                                                                                          | After explicit decisions       |
| Story production activation             | Hold — product/evidence         | Runtime stays disabled; CPU acceptance is a proposed policy awaiting PM decision and complete activation evidence.                                                                       | No activation authorized       |
| Dependency updates (8)                  | Hold — isolated regression work | One bounded dependency slice at a time; assess production, build, visual and lockfile impact.                                                                                            | No bulk update                 |
| DOCKER_PUBLISHING_IDENTITY_01           | Backlog — architecture hold     | Decide whether registry publishing is desired before changing identity/guards/credentials/topology.                                                                                      | Unordered                      |

`PWA-VAL-01` is recommended because it is already a planned validation stage and requires no application change; it is preferable to promoting a held product/architecture track without decisions. No implementation, merge or deployment is authorized.

### PR inventory recorded at the 2026-10-24 snapshot

At the live pre-edit check, there were no open PRs. PR #118, #119 and #120 are closed by merge as recorded above. The Draft PR created for this documentation reconciliation will be the only new PR from this task.

## Historical snapshot: post-PR #114 (2026-10-24; superseded by the current post-PR #120 state above)

> Record of 2026-10-24. Today: PWA-01A is merged and deployed (#114), the `Caddyfile` security headers and CSP shipped, API-key login works (#112), and sidebar width and unread grouping are settled (#116/#128); see the current sections above.

GitHub merge facts and production runtime state are verified live from the repository and read-only SSH container inspection. PR #114 is merged into `main` and promoted to production at SHA `bf1f911f0e2d405dbf84a04414a04cc0bc6530c9`. The production container `newsflux` is running `newsflux-local:bf1f911f0e2d` with OCI revision `bf1f911f0e2d405dbf84a04414a04cc0bc6530c9`, image ID `sha256:368310dd4e8080571eb8ab72500cce4b6ac27524f4c04e891bc7d45295b8ba2f`, compose configuration SHA `8cac8c8c2a9ceecdbd5f9cad4a3b026b3e65bb6024fc88123e41843b4549a8f4`, 0 restarts, internal HTTP 200, public root HTTP 200 (at `https://reader.example.com/`), public `/all` SPA fallback HTTP 200, PWA webmanifest HTTP 200, and static 404 canary returning true 404. Story ranker port 8000 is absent and no story containers exist. Main and production have full parity (`MAIN_PRODUCTION_PARITY=YES`). Prior to this reconciliation PR (#118, currently Draft), there were zero open pull requests on GitHub (`OPEN_PRS_BEFORE_RECONCILIATION=NONE`, `OPEN_OTHER_PRS=NONE`). PR #118 is expected to close upon merge, restoring a clean queue.

```text
DOCS_DATE=2026-10-24
CURRENT_MAIN=bf1f911f0e2d405dbf84a04414a04cc0bc6530c9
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

| PR   | Title                                                          | Status | Merge SHA                                  | Description                                                                                                                                                                                                                                         |
| ---- | -------------------------------------------------------------- | ------ | ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #109 | docs: reconcile post-PR108 canonical project state and roadmap | MERGED | `701895fd690fd3833d0f4a5b1d5a09e22e9731a2` | Post-PR108 documentation reconciliation                                                                                                                                                                                                             |
| #106 | feat(story): integrate local candidate ranking pipeline        | MERGED | `4cb99e196f88b01602a7fa53575430dd74ec5f94` | Story Candidate Ranking dormant integration; zero-cost when disabled; runtime inactive                                                                                                                                                              |
| #111 | security: add conservative response header baseline            | MERGED | `3c1eeb03501dd0993d201c588632fa3c59b0ff7e` | Caddy response-header baseline: X-Content-Type-Options: nosniff and Referrer-Policy: strict-origin-when-cross-origin                                                                                                                                |
| #110 | docs(design): study wide-desktop multi-pane architecture       | MERGED | `fac87b621a63393da6987cf89f6b85c12cede994` | NNW-05 reference study; preserves single-pane-first boundary; multi-pane on desktop on hold                                                                                                                                                         |
| #115 | test(home): stabilize Home Recent state-recovery harness       | MERGED | `a62f53982dd7e0cff4fa2ee90a15574dc490a5d3` | Stabilizes Home Recent empty-state recovery test harness in scripts/tests/phase2c-editorial-home.jsx (HARNESS_ONLY, PRODUCT_CODE_CHANGED=NO)                                                                                                        |
| #116 | feat(nav): harden NAV-02F count semantics                      | MERGED | `7c429766e24fd3fbb8a07e126f816d665d19b130` | Plural-aware accessible count labels across locales; unresolved grouping/width remain on hold                                                                                                                                                       |
| #117 | feat(chrome): harden contextual controls and touch targets     | MERGED | `f79a4369677c45122faa8190269ff71eeec0ec76` | Contextual-chrome accessibility/touch-target hardening: FooterPanel radiogroup semantics, History visibility semantics, >=44x44 Home/SearchModal controls, and 12-surface control inventory; structural consolidation remains HOLD_PRODUCT_DECISION |
| #113 | chore(story): harden Linux CPU runtime reproducibility         | MERGED | `dd2e9e6ec429d2a8c01a9736b3090b4d20f2c4eb` | CPU-only `torch==2.14.1+cpu` wheel; Policy E approved as contract; ranker disabled                                                                                                                                                                  |
| #112 | feat(auth): migrate NewsFlux sessions to dedicated API keys    | MERGED | `3859e18d4744c7cbbdd97bdee9de3d6fe77ad99b` | Dedicated API key provisioning; persistent fail-closed transaction journal; manual auth preserved                                                                                                                                                   |
| #114 | feat(pwa): harden cross-platform installability                | MERGED | `bf1f911f0e2d405dbf84a04414a04cc0bc6530c9` | PWA-01A installability; D1/D2/D3 approved; real-device D3 gate PASS; deployed to production                                                                                                                                                         |

#### Historical next-track decision matrix (post-PR #129)

| Candidate | Track Name                            | Status  | Dependencies                                                         | Decision Required                                                                                                                                         | Recommended Next      | Rationale                                                                                                                                     |
| --------- | ------------------------------------- | ------- | -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| A         | UPSTREAM_AUDIT_02                     | READY   | PR #118 canonical reconciliation must close first; no other open PRs | Authorization to audit `electh/ReactFlux` from `3b2b08fb` against current upstream main (`f4dfd1c9999d1d72a1164d7fbbe08da972e4ab1b`, 13 commits observed) | **YES (Recommended)** | Governance priority: review upstream drift after closing PRs #106–#117. Last audited at PR #85. Read-only classification only, no blind sync. |
| B         | NAV-02F (Unresolved Areas)            | HOLD    | NAV-02F determined slice merged (PR #116)                            | Product decisions on: unread category grouping, desktop sidebar width, showUnreadFeedsOnly default change, badge count capping                            | NO                    | Unresolved product decisions remain on hold; guessing semantics violates core project boundaries.                                             |
| C         | NNW-03 / CHROME-01 (Unresolved Areas) | HOLD    | NNW-03 determined slice merged (PR #117)                             | Product decisions on: structural FooterPanel/SearchAndSortBar consolidation, hiding Mark older as read on /today                                          | NO                    | Unresolved product decisions remain on hold.                                                                                                  |
| D         | NNW-05 (Wide Desktop Multi-Pane)      | HOLD    | NNW-05 research study merged (PR #110)                               | PM product decisions on wide-desktop activation, threshold, automatic vs opt-in, Home inclusion                                                           | NO                    | Single-pane-first boundary remains binding; multi-pane layout activation remains on hold.                                                     |
| E         | STORY_01 (Production Activation)      | HOLD    | Runtime contract merged (PR #106, #113)                              | PM production activation authorization & execution of full Policy E evidence gate                                                                         | NO                    | Story ranker runtime remains disabled and dormant; Policy E approved as future contract; activation not authorized.                           |
| F         | PWA-02 / PWA-03A Follow-ups           | PLANNED | PWA-01A merged & deployed (PR #114)                                  | PM prioritization of update-safety / service-worker lifecycle (PWA-03A) or device defect adaptation (PWA-02)                                              | NO                    | PWA-01A installability is complete; residual findings (`CHROME_ANDROID_3_BUTTON_NAV_BAR`, `OLED_SYSTEM_BAR_CANVAS_SEAM`) are non-blocking.    |

## Historical state (post-PR #108, 2026-10-24; superseded by post-PR #114 section above)

> Record of 2026-10-24. Today: PWA-01A is merged and deployed (#114), the `Caddyfile` security headers and CSP shipped, API-key login works (#112), and sidebar width and unread grouping are settled (#116/#128); see the current sections above.

GitHub merge facts and production runtime state are verified live from the repository and read-only SSH container inspection. PR #108 is merged into `main` and promoted to production at SHA `bc9f175a3447a67b06d7deee12c6e19374bb7664`. The production container `newsflux` is running `newsflux-local:bc9f175a3447` with OCI revision `bc9f175a3447a67b06d7deee12c6e19374bb7664`, 0 restarts, internal HTTP 200, public root HTTP 200, public `/all` SPA fallback HTTP 200, and static 404 canary returning true 404. Main and production have full parity. PR #106 remains an open parallel draft track and is incomplete.

```text
DOCS_DATE=2026-10-24
CURRENT_MAIN=bc9f175a3447a67b06d7deee12c6e19374bb7664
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

| PR   | Title                                                                | Status       | Merge / Head SHA                           | Description                                                      |
| ---- | -------------------------------------------------------------------- | ------------ | ------------------------------------------ | ---------------------------------------------------------------- |
| #97  | docs: reconcile post-PR96 and overnight NewsFlux state               | MERGED       | `a02dd5e7f3aa30253e228c40180f1c8b9e2972b1` | Post-PR96 documentation reconciliation                           |
| #98  | chore(ci): integrate upstream Dependabot governance                  | MERGED       | `231809c7a74b833718a87e0cb78091f89dd00570` | Upstream Dependabot configuration & governance                   |
| #99  | fix(source-identity): remove third-party favicon fallback            | MERGED       | `cb0b200eb5cfd4d8b7e8af3b97a4fa57008b814f` | NNW01-P privacy/network source icon baseline (no 3P leakage)     |
| #100 | feat(source-identity): add SourceMark primitive                      | MERGED       | `1430674d4322a1703e946bd5fc69c8c3f5bc2fee` | NNW01-A SourceMark reusable primitive                            |
| #101 | feat(source-identity): adopt SourceMark in Sidebar and article lists | MERGED       | `c7dd7835f90f433323d2c0360c2d34528f95ab61` | NNW01-B SourceMark adoption in Sidebar and article lists         |
| #102 | feat(source-identity): complete Reader source identity adoption      | MERGED       | `6316f0993c4e45cc84459d84d46a955f2a021dae` | NNW01-C SourceMark adoption in Reader and Settings               |
| #103 | feat(source-identity): add SourceMark to Feed header                 | MERGED       | `36a78492fec4a673394a7b2b03f4b0a48cde987e` | NNW01-D SourceMark adoption in Feed header                       |
| #104 | docs(nav): audit navigation density baseline                         | MERGED       | `b3dcb3c29ad1bb2352381cf79065a8f07167346c` | NNW-02A navigation density and tap-target audit                  |
| #105 | feat(nav): add medium navigation rail                                | MERGED       | `06e76dcef0f29ed4a104bfe5a3a935719ec46575` | 80px Medium Navigation Rail for viewports 768px-991px            |
| #106 | feat(story): integrate local candidate ranking pipeline              | OPEN (Draft) | `8f8e59cc1151680cfce3f8475a99aa671de4829b` | Story Candidate Ranking parallel lane (INCOMPLETE, DO NOT TOUCH) |
| #107 | fix: ensure 48px navigation targets for coarse pointers              | MERGED       | `e50a6b9c494e9fd5c47baa24791249c3f30f5906` | Desktop and coarse-pointer safety overrides (min 48px targets)   |
| #108 | feat(a11y): use native sidebar navigation semantics                  | MERGED       | `bc9f175a3447a67b06d7deee12c6e19374bb7664` | Native links, button disclosures, and keyboard semantics         |

#### Historical next-track decision matrix (post-PR #129)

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

## Historical state (post-PR #96, 2026-10-23; superseded by post-PR #108 section above)

GitHub merge facts are verified from the live repository. The production receipt for PR #95 is owner-provided (`PM_REPORTED`): it records the exact image/revision, internal and public HTTP checks including the asset-404 canary as passing, and preservation of the rollback image and compose backup. A separate fresh-browser About check reported the same production revision. The supplied receipt did not include a restart count. PR #96 is merged into `main` but has not been deployed; the historical snapshots below remain dated evidence and do not override this current state.

```text
DOCS_DATE=2026-10-23
CURRENT_MAIN=fa27a4cec1cae1e887041ee3999622c5b8f76681
PRODUCT_MAIN_BASELINE=fa27a4cec1cae1e887041ee3999622c5b8f76681
PRODUCTION_ABOUT_REVISION=96bd1fe563571bfa322b2fd79f6fc12f49107a76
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
PWA03A2=COMPLETE_IN_PRODUCTION_AT_96bd1fe

PR96_STATUS=MERGED
PR96_FEATURE_HEAD=98a1f93f9a9ccb411230c041726c4dece1f4e1b9
PR96_MERGE_SHA=fa27a4cec1cae1e887041ee3999622c5b8f76681
API_NONIDEMPOTENT_RETRY_01=COMPLETE
PR96_SIDE_EFFECTING_GET_UPDATE_CONTENT_TRUE=RETRY_FALSE
PR96_POST_PUT_MUTATIONS=RETRY_FALSE_BY_DEFAULT
PR96_RAW_POST_PUT_PATCH_DELETE=RETRY_FALSE_BY_DEFAULT
PR96_EXPLICIT_RETRY_OPT_IN=PRESERVED
PR96_SAFE_GET_RETRIES=PRESERVED
PR96_FOCUSED_API_TESTS=20_OF_20_PASS
PR96_FULL_NODE=513_PASS_2_SKIPPED
PR96_LINT_PRETTIER_BUILD_DIFF_CHECK=PASS
PR96_LIVE_MINIFLUX_WRITES=0

UPSTREAM_LAST_REVIEWED_SHA=3b2b08fb6036ef94f92a757ac6f3df889be8515c
LAST_INTEGRATED_UPSTREAM_SHA=3b2b08fb6036ef94f92a757ac6f3df889be8515c
LAST_UPSTREAM_SYNC_PR=85
LAST_UPSTREAM_SYNC_MERGE_SHA=d7c0fc8e4ab7b5f0d959bea96cc04b086deb36fc
UPSTREAM_CYCLE=CLOSED

PWA01A_AUDIT=COMPLETE
PWA01A_IMPLEMENTATION=HOLD_PM_DECISIONS_D1_MANIFEST_ID_AND_D3_MASKABLE_ICON
PWA01A_PHYSICAL_INSTALL_AND_DEEP_LINK_GATES=NOT_RUN
PWA01B_AUDIT=COMPLETE
PWA01B_IMPLEMENTATION=HOLD_PM_DECISION_D2_MANIFEST_THEME_AND_BACKGROUND_POLICY
PWA01B_RUNTIME_THEME_META=ALREADY_UPDATES_DURING_THEME_CHANGE
STATS01_READINESS=HOLD_PRODUCT_DEFINITION_REQUIRED
STATS01_IMPLEMENTED=NO
STATS01_NEW_PERSISTENCE=NO

STORY00R2B_STATUS=COMPLETE_REJECT
STORY00R2B_MODEL=MoritzLaurer/mDeBERTa-v3-base-xnli-multilingual-nli-2mil7_FULL_ONNX_FP32
STORY00R2B_PRIMARY_POOLED_S1_AUC=0.647_FAIL_BELOW_0.70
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
HOME_CURSOR_HARNESS=10_OF_10_PASS
HOME_TIE_RECOVERY=23_OF_23_INCLUDING_PREVIOUSLY_OMITTED_ID
HOME_DUP_ROOT_CAUSE_01=SEPARATE_INITIAL_DUPLICATE_ID_FINDING_CLOSED_BY_PR77
HOME_IMPLEMENTATION_CHANGED_IN_THIS_QUEUE=NO

PR97_STATUS=OPEN_DRAFT_DOCUMENTATION_RECONCILIATION
CURRENT_DOCS_PR=97

PWA_FOUNDATION=IMPLEMENTED_RUNTIME_AND_OPEN_INSTALLABILITY_DECISIONS
NETNEWSWIRE_UX_REFERENCE=ACCEPTED_AS_DESIGN_INPUT
PWA_PARTIALLY_EXISTS_IN_MAIN=YES
NNW_IMPLEMENTATION_AUTHORIZED=NO
SOURCE_IDENTITY_DEFINITION=CONFIRMED_PUBLISHER_FEED_SOURCE_LEVEL_VISUAL_IDENTITY
STORY_IDENTITY_IN_NNW01=NO

CURRENT_PHASE=POST_PR96_DOCUMENTATION_RECONCILIATION
CURRENT_PRIMARY_TRACK=PR97_DOCUMENTATION_RECONCILIATION
LAST_COMPLETED_FUNCTIONAL=API_NONIDEMPOTENT_RETRY_01 / PR #96
MERGE_AUTHORIZED=NO
DEPLOY_AUTHORIZED=NO
PRODUCTION_MUTATIONS=NO

PWA_DOCUMENTATION_DECISIONS_OPEN=D1_MANIFEST_ID;D2_MANIFEST_COLORS;D3_MASKABLE_ICON_ART
STATS01_BLOCKER=METRIC_DEFINITION_AND_PRESENTATION_SEMANTICS
DOCUMENTATION_ACTION=UPDATE_IN_SCOPE
DOCUMENTATION_TARGETS=NEWSFLUX_PROJECT_STATE.md;NEWSFLUX_ROADMAP.md;PWA_ARCHITECTURE.md
PROJECT_STATE_RECONCILED=YES_PENDING_DRAFT_REVIEW
```

The prior post-PR #95 block and all earlier dated snapshots remain historical evidence. Their PR #96 open-state, head, STORY-00R2B and production-parity values describe those snapshots only; they are superseded by this current block. PR #96 is merged, while PR #97 is this documentation-only Draft.

The historical `PWA_FOUNDATION=PLANNED` and current `NETNEWSWIRE_UX_REFERENCE=ACCEPTED_AS_DESIGN_INPUT` values describe planning/design scope only; neither authorizes implementation, merge or deployment. Remaining PWA decisions are D1 (manifest ID), D2 (manifest theme/background policy), D3 (maskable icon art), D5 (`ID-DEPLOY-01` or waiver), D6 (update policy) and D9 (offline reading); D4 production topology is partially resolved as noted below. AUTH_APIKEY_01's architecture is approved while implementation remains on hold, preserving its consent and verification lifecycle. NNW-01 D7 is resolved: no third-party favicon lookup, with provider icon → local deterministic monogram → local default icon. The sections below that carry 2026-10-21 and 2026-10-22 values are retained as historical records and are superseded by this section.

### Production topology (D4 — partially resolved, `PM_REPORTED`)

Operational evidence supplied by the PM; **not** verified from the repository. PWA-00 (2026-10-22) could not reach the public origin from its environment (egress policy), so this block stays `PM_REPORTED`; the runbook that closes it is `PWA_00_BASELINE.md` §4.4. Details and consequences: `PWA_ARCHITECTURE.md` §3.4.

- Public NewsFlux origin: `https://reader.example.com/`.
- TLS / reverse proxy: Nginx Proxy Manager; Docker network `npm-proxyyml_default`; internal NewsFlux service `http://newsflux:2000`.
- Production image contract: the exact `newsflux-local:<shortcommit>` SHA, never an implicit `latest` or a moving branch.
- The Miniflux API origin remains user-configurable and is treated as potentially cross-origin. **NewsFlux and Miniflux are not assumed to share an origin** unless PWA-00 measures it.

## Historical state (2026-10-21 snapshot; superseded by the section above)

The GitHub, product and production values in the original 2026-10-21 pre-reconciliation snapshot below remain an immutable historical record. At that snapshot, GitHub `main` was `313991e80c2b54a99819c2e267ef90a35a959752`; product and production were at PR #81 merge SHA `dc72a6ed0069b539877f5b2b1f1327d66ad7d0a8`; runtime, HTTP and exact image/revision checks passed; no restart count was included in the receipt; and GitHub had no open PRs before that reconciliation began. The live candidate state checked on 2026-10-22 is recorded separately below.

```text
DOCS_DATE=2026-10-21
DOCUMENTATION_SNAPSHOT_BASE_SHA=313991e80c2b54a99819c2e267ef90a35a959752
GITHUB_MAIN_AT_RECONCILIATION=313991e80c2b54a99819c2e267ef90a35a959752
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
CURRENT_PR_AT_SNAPSHOT=NONE_BEFORE_THIS_RECONCILIATION

PR70_STATUS=MERGED
PR70_MERGE_SHA=2a858ede20e02c2c6532fa32bae4468cb64c30ea
PR75_STATUS=MERGED
PR75_SCOPE=DOCS_LINT_01_FORMATTING_ONLY
PR75_MERGE_SHA=8807469296db5815b9fc6e961d4f12275234574b
PR79_STATUS=MERGED
PR79_SCOPE=docs/research/**_ONLY
PR79_HEAD=4e25d25ba945666adbe741b98483ef54cd64682f
PR79_MERGE_SHA=313991e80c2b54a99819c2e267ef90a35a959752
PR79_PURPOSE=DURABLE_RESEARCH_ARCHIVE_AND_POST_PR81_RECONCILIATION
PR80_STATUS=CLOSED_WITHOUT_MERGE
PR80_HEAD=5dda6c6abb47bf829dafc646e33fa6c6713ad9c1
PR80_PURPOSE=RESEARCH_ONLY_DISCOVERY_BENCHMARK_V1_HARNESS
PR80_PRODUCT_AUTHORITY=NO
PR80_CORPUS_SUFFICIENCY=PASS_FOR_CONTINUED_RESEARCH
PR80_G1_CANDIDATE_GENERATION=VIABLE_RESEARCH_SIGNAL
PR80_G1_RECALL_AT_5=0.075
PR80_G1_RECALL_AT_10=0.125
PR80_G1_MRR=0.057
PR80_G2=NO_USEFUL_SIGNAL
PRODUCT_RANKING_ADOPTION=NO
BROAD_SOURCE_DISCOVERY=HOLD
PR80_RAW_PRIVATE_BENCHMARK_ARTIFACTS_COMMITTED=NO
PR81_STATUS=MERGED_DEPLOYED_VALIDATED
PR81_FEATURE=ADD-FEED-DISCOVER-01
PR81_MERGE_SHA=dc72a6ed0069b539877f5b2b1f1327d66ad7d0a8
PR81_WEBSITE_URL_DISCOVERY=SHIPPED
PR81_EXPLICIT_CONFIRMATION_OR_SELECTION=YES
PR81_SUBSCRIBE_ONLY_AFTER_CONFIRMATION=YES
PR81_DIRECT_FEED_URL_PATH_PRESERVED=YES
PR81_CATEGORY_AND_CRAWLER_PRESERVED=YES
PR81_AUTOMATED_SAFARI_FOCUS_AND_CANARY_GATES=PASS
PR81_CANARY_CLEANUP=ABSENT_BY_ID_AND_URL_COUNT_RESTORED
PR81_DELETE_STATUS_FINDING=HTTP_404_NEEDS_REPRO_NON_BLOCKING
CURRENT_OPEN_FINDINGS=ADD_FEED_DISCOVERY_DUPLICATE_URL_01;MINIFLUX_DELETE_STATUS_01;MOBILE_SCROLL_FLICKER_01;HOME_PAGINATION_CURSOR_STALL_01;HOME_DUP_ROOT_CAUSE_01;FOOTERPANEL_CLIPPING;NAV_HARNESS_DESKTOP_MODEL;REACT19_ARCO_ELEMENT_REF;RESIZEOBSERVER;SOURCE_IDENTITY;STORY_IDENTITY;PREFERENCE_STORAGE
ADD_FEED_DISCOVERY_DUPLICATE_URL_01=LOW_NON_BLOCKING_VISUAL_POLISH
MINIFLUX_DELETE_STATUS_01=NEEDS_REPRO_NON_BLOCKING
BROAD_SOURCE_DISCOVERY=HOLD
PERSONALIZED_RANKING=DO_NOT_BROADEN_WITHOUT_EXPLICIT_AUTHORIZATION
PREFERENCE_STORAGE=ARCHITECTURE_SOURCE_OF_TRUTH_PRIVACY_DECISION_REQUIRED

MINIFLUX_FETCH_SECURITY_MIGRATION=PASS
GLOBAL_PRIVATE_NETWORK_FETCH_ALLOWANCE=DISABLED
RSS_BRIDGE_PRIVATE_ACCESS=DEDICATED_PROXY_ALLOWING_ONLY_rss-bridge:80

UPSTREAM_LAST_REVIEWED_SHA=3b2b08fb6036ef94f92a757ac6f3df889be8515c
LAST_UPSTREAM_SYNC_SET=PR11_AA68CB53_6963069B_B587A964_0887F714
UPSTREAM_MAIN=3b2b08fb6036ef94f92a757ac6f3df889be8515c
LAST_INTEGRATED_UPSTREAM_SHA=0887f714c36cc6c999f8b4559fa14c7948598629
LAST_UPSTREAM_SYNC_PR=11
LAST_UPSTREAM_SYNC_MERGE_SHA=cef9d8faf543d297e3393b1de314c57b01d99af9
PR11_AA68CB53=INTEGRATED_FILTERED_EMPTY_COUNTS
PR11_6963069B=INTEGRATED_MARK_ALL_FILTER_SESSION_HARDENING
PR11_B587A964=INTEGRATED_MUTATION_TOTAL_REFRESH
PR11_0887F714=RETAINED_IN_UPSTREAM_ANCESTRY
PR11_SEARCH_AUTOFOCUS_TREE_CHANGE=SKIPPED_EQUIVALENT_BEHAVIOR_ALREADY_EXISTED
NEXT_UPSTREAM_ITEM=ADAPT_3b2b08fb_EMPTY_CAPTION_ELEMENT_RENDERING
NEXT_UPSTREAM_ITEM_INTEGRATED=NO
3b2b08fb_NOT_INTEGRATED=YES
UPSTREAM_INTEGRATION_STATUS=QUEUED_FOR_DEDICATED_SYNC_NOT_INTEGRATED
ARTICLE_LIST_MUTATION_HARDENING=NO_NEW_CHANGE_IN_LATEST_RANGE
MARK_ALL_READ_REGRESSION_GATES=UNAFFECTED_BY_LATEST_RANGE

CURRENT_PHASE=PROJECT_STATE_RECONCILIATION
CURRENT_PRIMARY_TRACK=DOCUMENTATION_MAINTENANCE
CURRENT_PR=NONE_AT_PRE_RECONCILIATION_SNAPSHOT
LAST_COMPLETED_FUNCTIONAL=ADD-FEED-DISCOVER-01 / PR #81
LAST_COMPLETED_DOCUMENTATION=RESEARCH_ARCHIVE / PR #79
NEXT_FUNCTIONAL_TRACK=DEDICATED_UPSTREAM_SYNC
DOCS_LINT_01_STATUS=COMPLETED_BY_PR75
MERGE_AUTHORIZED=NO
DEPLOY_AUTHORIZED=NO
```

## Historical: active parallel candidates (checked 2026-10-22 morning; superseded)

PR #82 remains the open Draft documentation reconciliation. Two isolated, PM-reviewed Draft candidates are active behind it: PR #84 for backend delete-contract hardening and PR #83 for duplicate-URL discovery presentation polish after the backend refresh. Neither candidate is merged or deployed.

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

Main may advance through documentation-only merges without changing the product/runtime baseline or requiring deployment. The 2026-10-21 snapshot remains historical. As of the live 2026-10-22 check, PR #83 and PR #84 are active, isolated Draft candidates and neither is merged or deployed. The current integration order is PR #82 documentation, PR #84 backend, PR #83 design after refresh, then the dedicated upstream sync for `3b2b08fb`. That upstream item remains queued, not integrated, and is sequenced after the active candidates rather than cancelled or permanently deprioritized.

**Superseded:** PR #82, PR #83, PR #84 and the dedicated upstream item (PR #85) are all merged; see the current state above.

## Historical snapshot: PR #73 reconciliation (2026-10-20)

The following block preserves the previous snapshot and the material reconciled at that time. Its current-state values have been superseded by the 2026-10-21 snapshot above; headings and sequencing inside this block are historical and are not current directives.

At the PR #73 reconciliation snapshot on 2026-10-20, GitHub `main` was `32244fa07b57c8bb3f5682f27b4d94917384ce63`, while the product and production baseline was `d01e34fc2eb76da39467d1de9799b12194faec9c`. PR #72 and PR #73 are documentation-only; such merges may advance GitHub `main` without changing the product/runtime baseline or requiring deployment. Product/production parity remains intact. PR #73 completes the post-PR72 reconciliation. PR #70 remains the open draft functional candidate, sequenced after the separate DOCS-LINT-01 PR.

```text
DOCS_DATE=2026-10-20
DOCUMENTATION_SNAPSHOT_BASE_SHA=32244fa07b57c8bb3f5682f27b4d94917384ce63
GITHUB_MAIN_AT_RECONCILIATION=32244fa07b57c8bb3f5682f27b4d94917384ce63
CURRENT_PRODUCT_BASELINE=d01e34fc2eb76da39467d1de9799b12194faec9c
PRODUCTION_SHA=d01e34fc2eb76da39467d1de9799b12194faec9c
PRODUCT_PRODUCTION_PARITY=PASS
MAIN_MAY_ADVANCE_WITH_DOCS_ONLY_COMMITS=YES
DEPLOY_REQUIRED_FOR_DOCS_ONLY_COMMITS=NO
PR72_STATUS=COMPLETED
PR72_MERGE_SHA=32244fa07b57c8bb3f5682f27b4d94917384ce63
PR72_SCOPE=DOCUMENTATION_ONLY
PR73_SCOPE=DOCUMENTATION_ONLY
POST_PR72_MAIN_PRODUCT_BASELINE_RECONCILIATION=COMPLETED_BY_PR73

PR62_STATUS=COMPLETED
PR62_HEAD_SHA=f6d25046ec455eb2b9be664394e14d7e83a36d73
PR62_BASE_SHA=405e9d7b1a3097dacef50c7908abf83d480d64dd
PR62_BRANCH=docs/post-input01a-nav-visual-contract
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
PR63_FEATURE_HEAD=9a64e9b45c6c76e6765fdaf82ee02c30f3bc57c8
PR63_MERGE_SHA=723bdbb96e4445d267b443422a0be7a83e5b4f8a
PR63_PERMANENT_PROMOTION=PASS
ABOUT-RUNTIME-REVISION-01_STATUS=COMPLETED / RESOLVED
PR64_STATUS=COMPLETED
PR64_FEATURE_HEAD=ee412912ad43d4902459b12151bad81c570d58cf
PR64_MERGE_SHA=23474d3f83c01c4355c892f46c77d2f66b046af0
PR64_PERMANENT_PROMOTION=PASS
INPUT_PARITY_ESCAPE_FOCUS_STATUS=COMPLETED
PR65_STATUS=COMPLETED
PR65_FEATURE_HEAD=8a4d1cf358d39524e95027b13e10c0205b9aea27
PR65_MERGE_SHA=405e9d7b1a3097dacef50c7908abf83d480d64dd
PR65_PERMANENT_PROMOTION=PASS
ABOUT-ACCESSIBLE-BRAND-01_STATUS=COMPLETED / RESOLVED
PR66_STATUS=COMPLETED
PR66_FEATURE_HEAD=1b6449597179ab3c832d0c658048d46f8bddda93
PR66_MERGE_SHA=0553119de95ab5b9c2e131bbb4b2ef1d0ef58456
PR67_STATUS=COMPLETED
PR67_FEATURE_HEAD=ec15233215043d6a054cb6fb5eb43eebe8b1442e
PR67_MERGE_SHA=7b6e474fcd50bb891e429a632849da371e126590
INPUT_PARITY_TOUCH_TARGET_01_STATUS=COMPLETED
PR68_STATUS=COMPLETED
PR68_FEATURE_HEAD=104671b51f99d0ad7c33d3514f8d4b2ad3558aee
PR68_MERGE_SHA=b6b814c77160c2e61dedc7c10958f0712f59d728
PR69_STATUS=COMPLETED
PR69_FEATURE_HEAD=b550634066ed129e4bb0e9b3ca18842469cb493e
PR69_MERGE_SHA=cf37807a4d3b9da39d3c438861fac358d936fdaa
NAV_VISUAL_PR0_STATUS=COMPLETED
PR70_STATUS=OPEN_DRAFT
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
NAV_VISUAL_PR1_STATUS=COMPLETED

PRODUCTION_SHA=d01e34fc2eb76da39467d1de9799b12194faec9c
PRODUCTION_IMAGE=newsflux-local:d01e34fc2eb7
PRODUCTION_IMAGE_ID=sha256:d52df4be8afa1f39b79cd53f2e84466482fec3d3962fd8102d71e77e54427c
PRODUCTION_REVISION_LABEL=d01e34fc2eb76da39467d1de9799b12194faec9c
PRODUCTION_SOURCE_LABEL=https://github.com/jfsdias/NewsFlux
PRODUCTION_STATUS=running
PRODUCTION_RESTART_COUNT=0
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
INPUT_01A_STATUS=COMPLETED
INPUT_PARITY_ESCAPE_FOCUS_STATUS=COMPLETED
INPUT_PARITY_TOUCH_TARGET_01_STATUS=COMPLETED
KEYBOARD_TOUCH_PARITY_STATUS=COMPLETED
NEXT_FUNCTIONAL_CANDIDATE=READER-MEDIA-01A / PR #70
NEXT_FUNCTIONAL_CANDIDATE_STATUS=OPEN_DRAFT_REQUIRES_REFRESH
PR70_BASE_REFRESH_REQUIRED=YES
MARK_ALL_UNDO_JUMP_01_STATUS=INVESTIGATED_NO_REPRODUCTION_ON_CURRENT_BASE
MARK_ALL_UNDO_JUMP_01_DISPOSITION=HOLD_FOR_REAL_REPRO_EVIDENCE
LAST_COMPLETED_FUNCTIONAL=INPUT-PARITY-TOUCH-TARGET-01 / PR #67
LAST_COMPLETED_NAVIGATION=COMPACT_NAVIGATION / NAV-VISUAL PR1 / PR #71
LAST_PRODUCTION_PROMOTION=NAV-VISUAL PR1 / PR #71 / d01e34fc2eb76da39467d1de9799b12194faec9c

NAV_VISUAL_01_STATUS=IN_PROGRESS
NAV_VISUAL_01_IMPLEMENTATION=PARTIALLY_IMPLEMENTED
NAV_VISUAL_01_IMPLEMENTATION_AUTHORIZED=NO_FOR_REMAINING_SLICES
NAV_VISUAL_PR0=COMPLETED / PR #69 / cf37807a4d3b9da39d3c438861fac358d936fdaa
NAV_VISUAL_PR1=COMPLETED / PR #71 / d01e34fc2eb76da39467d1de9799b12194faec9c
NAV_VISUAL_NEXT_SLICE=MEDIUM_RAIL / PR4 / AFTER_PR70
NAV_CONTRACT_DRIFT_01=RESOLVED_ACCEPTED_CURRENT_BASELINE_EXCEPTION
NAV-PR1-HARNESS-DESKTOP-MODEL-01=OPEN_P3
NAV-PR1-ROUTE-FOCUS-01=OPEN_P3
MOBILE_SCROLL_FLICKER_01=OPEN
MOBILE_SCROLL_FLICKER_01_SCOPE=SEPARATE_FUTURE_GLASS_GATE
TABLET_HEADER_WIDTH_01=CONFIRMED / TARGET_MEDIUM_RAIL

RUNTIME_IDENTITY_02_STATUS=CLOSED_NON_PRODUCT
RUNTIME_IDENTITY_02_CLASSIFICATION=OLD_DOCUMENT_SESSION
RUNTIME_IDENTITY_02_PRODUCT_DEFECT=NO
DOCS_LINT_01_STATUS=OPEN_BASELINE_DEBT

DOCUMENTATION_SCOPE=DOCUMENTATION_ONLY
NAV_CONTRACT_DRIFT_01_DISPOSITION=RESOLVED_ACCEPTED_CURRENT_BASELINE_EXCEPTION
HISTORICAL_APPROVED_COMPACT_NAV_V1=SOLID
CURRENT_PR71_COMPACT_BASELINE=GLASS_TOKENS_AND_BACKDROP_FILTER
HISTORICAL_CONTRACT_PRESERVED=YES
CURRENT_PR71_BASELINE_ACCEPTED=YES
FUTURE_GLASS_GATES_WAIVED=NO
NEXT_RECOMMENDED_ACTION=DOCS_LINT_01_FORMATTING_ONLY_PR
PR70_SEQUENCE=AFTER_DOCS_LINT_01
MEDIUM_RAIL_SEQUENCE=AFTER_PR70_CLOSE
MERGE_AUTHORIZED=NO
PERMANENT_PROMOTION_AUTHORIZED=NO
```

PR #73 records the post-PR72 snapshot distinction: documentation-only merges can advance GitHub `main` without changing the product/runtime baseline, so they do not require deployment. The reconciliation preserves the accepted NAV contract disposition without reopening the design decision. It does not authorize future product implementation, merge, or promotion. DOCS-LINT-01 is the next recommended action; PR #70 remains sequenced after that separate formatting-only step.

## Recently completed

- **PR #20 / BULK-01:** Footer Mark All Read Undo with acknowledged-ID batching, one-shot memory-only Undo and generation-scoped notification IDs.
- **PR #21 / ID-01R:** repository/document provenance reconciliation.
- **PR #22:** canonical roadmap red-team R2 reconciliation.
- **PR #23 / A11Y-RT-01:** reduced-transparency dark/OLED specificity fix.
- **PR #24 / LIST-VISUAL-01 monogram subset:** deterministic fallback monograms for missing favicons.
- **PR #25 / CHROME-01A DatePicker subset:** NewsFlux token styling for DatePicker.
- **PR #26 / upstream sync:** adapted upstream article code-block experience; integrated upstream baseline through `3045a5f8f69ffd7f571f73540031efa8b4ff6e6d`.
- **PR #27 / BULK-01F:** deterministic footer Mark All Read focus restoration.
- **PR #28 / LIST-VISUAL-01A:** read-state and metadata/source hierarchy cohesion across Column/Card/List.
- **PR #29 / documentation:** roadmap and project-state reconciliation after LIST-VISUAL-01A production promotion.
- **PR #30 / BULK-01B:** Sidebar Feed/Category Mark All confirmation + safe shared Undo, including one shared Mark-All/Undo operation coordinator and source-scoped reconciliation. Merged as `b94c10926ae787382da4918e394c0821785f9c10` and deployed exactly as `newsflux-local:b94c10926ae7` with internal HTTP `200`. This was the previous production baseline before PR #32.
- **PR #32 / ID-RUNTIME-01:** runtime identity and NewsFlux-safe update/About/issues links; approved head `1237f77ff2566015ef50939e268c4ec19f66fe88`, merged and deployed as `099bdcb0483ef516f6c325e67eefb41b618a4713`. Post-merge browser smoke and exact merge-SHA deployment passed. The initial candidate readiness attempt was `DEPLOY_HARNESS_STARTUP_RACE_CONFIRMED`; bounded retry passed, with no product regression.
- **PR #34 / A11Y-01:** main landmark, heading hierarchy, named navigation and skip navigation; approved head `c62ce9160c928eedcdb09d25a1271253c8baf91c`, merged as `7b0a7e04d1e1052c33ccb23559467f1ed2dc9ac0`, tree parity PASS, exact merge-SHA production promotion PASS and authenticated post-merge browser smoke PASS.
- **PR #36 / HARNESS-UNDO-ID-01:** test-only repair; head `ef90eb733dbc6a26c0b85bcf33a9a866569a92b7`, merge `b65f6f88b0c27f049723714a5338527ffc92fa1a`; all 29 focused list regression gates passed.
- **PR #37 / FILTER-01A:** active-source-scoped search; source changes clear search, while same-scope reader return/refresh/pagination preserve it; no global search or new persistence. Merged as `73f793f51ba3f81e04c2fbaaf3093fc6c5983078`.
- **PR #38 / RUNTIME-BASE-01:** Dockerfile-only Node 24.22.0 Alpine 3.24 and Caddy 2.11.7 digest pins; head `07237ba7e8c773e9de88e9c533296b9700dde287`, merge `1af58a53c6fd85bcca95ec44a56e23c7c02b6145`. Isolated build/runtime gates passed; production was not switched.
- **PR #39 / FILTER-01B:** source/date/search transition behavior; merged as `cfef27e50fae9a153151cfc91bd0bf92c1270a37`.
- **PR #40 / FEED-HEALTH-01A:** Miniflux-reported feed update error indicator; merged as `2947169a68e5193f4cd9273d0bb7ed0faef00623`.
- **PR #41 / READER-VISUAL-02A1:** editorial typography foundation; merged as `3f72d554177c10c9eee16649ea7297495b4f6977`.
- **PR #42:** NAV-02 Mark All harness maintenance; merged as `a21726365ce80b3f7883907228e27d9c5f693a87`.
- **PR #43 / BULK-03A:** mark articles above/below as read; merged as `978d7b009755ae6750ce84b1e172792703e98e4f`.
- **PR #44 / READER-MEASURE-01:** bounded responsive prose measure; merged and promoted at `118ecb2c63f7df3583d0f2524b5cc8c62bd518c1`. Automated Reader Measure, RV01, 02A1 and protected-surface gates passed; exact-SHA promotion, provenance, Node/Caddy base parity and default-width-75 visual parity passed. The CPL sandbox reached exactly 74 characters.
- **PR #45 / documentation:** prior post-Reader Measure reconciliation, merged as `c062a4ee9f7967ef254fde2cb2ed1ca2207735e9`; superseded by this post-BULK-03B reconciliation.
- **PR #46 / READER-KEY-01:** layered Escape complete; feature head `bbcbc3f51e66793e617d7286d4785a5eb5611091`, merge `3e21cbb197efbca0b577e06c705a1ef9997cb597`.
- **PR #47 / STATE-ERR-01:** unavailable-entry 404 behavior complete; feature head `379fa241d8fa1a4d6d9e216c374b6409322a573d`, merge `e59295501cc51a6df2b64a435c0c32eb5431aed5`.
- **PR #48 / CONTENT-01:** deterministic untitled fallback complete; feature head `1032b5409298629382685a85935b85fdc2292f85`, merge `9f521edfd5f031e8e833a4854d896acc42a22fae`.
- **PR #49 / READER-VISUAL-02A2:** quiet editorial header aligned to the production prose column; feature head `cafe47e1ae19b6a203e8aef35339931015614c7c`, merge `e4752d290bdfb4961d379dd05548ef3da5da42ba`.
- **PR #50 / BULK-03B:** 1/7/30-day age presets, full discovery before writes, strict `published_at` cutoff, scope preservation, acknowledged-only Undo, shared Today time snapshot and focus restoration; feature head `dd9e68650f3f40080199b90107c2b35722166697`, merge `a8dbe15497f7d526298f223188955b82589a84a4`. No production promotion.
- **PR #51 / documentation:** reconciled project state and roadmap after BULK-03B; merged as `0d3b1e9648d59018cdd1f9f17948c7d34b19924b`.
- **PR #52 / FEED-HEALTH-01B:** provider-reported error detail, provider-owned `checked_at`/`parsing_error_count`, accessible details and Retry, stale-session fencing, and one final metadata reconciliation after bulk refresh; feature head `1b03865311993f7e72df0632ea662bbe94e926e9`, merged as `051e461d1d1eb4408e15a0ebcd4e1331b546de7a`. No production promotion.
- **PR #53 / selective upstream maintenance:** integrated pnpm build-script hardening and adapted setup-node pins; feature head `f4db01106ca28fca3b7340be45cb87fa4059845d`, merged as `046cd647c65583cdfdc7ab282701be79d4b34294`. No production promotion.
- **PR #55 / FILTER-RULES-01:** provider-backed per-feed raw Miniflux `blocklist_rules` / `keeplist_rules` editor; feature head `5b6abe28ae5e6b52f02461c4e3601165056900b1`, merge `1021cd5746eba2b3b90b1a863bada9043f126be1`; no NewsFlux rule persistence.
- **PR #57 / BULK-02:** session multi-select completed; merge `85b9590bbc9f4d3488fd30694b0b45553fefda5b`.
- **PR #58 / MARK-ALL-REFRESH-01:** suppresses the transient empty state during the next-unread jump; merge `df4bea4dde5cca86a4b822d2e82f01156bb96f1a`. The separate Undo-after-jump concern was investigated on the current baseline and is now held for real reproduction evidence rather than treated as the next functional unit.
- **PR #59 / HOME-01:** refresh, focus, reconnect and session continuity completed; merge `114eed13c5f66cd57a4448ece935de6cb5f4a11e`.
- **PR #60 / NAV01:** canonical reader previous/next and next-unread continuity completed; merge `31c95ff835da3e716acfd6eb115db5c3b68dd71c`.
- **PR #61 / INPUT-01a:** shared reader-command ownership completed; head `e2cbab710f00eb84c77b3df4ddc9701839a677d9`, merge `194a1db007902411abe91459b45a19b10c76e701`.
- **PR #63 / ABOUT-RUNTIME-REVISION-01:** deterministic build revision identity; feature head `9a64e9b45c6c76e6765fdaf82ee02c30f3bc57c8`, merge `723bdbb96e4445d267b443422a0be7a83e5b4f8a`; exact `SOURCE_COMMIT` is embedded in frontend metadata and the OCI revision label. Live About validation and permanent promotion passed.
- **PR #64 / INPUT-PARITY-ESCAPE-FOCUS:** FooterPanel “Mark older articles as read” Escape now closes the menu and restores focus to the trigger; feature head `ee412912ad43d4902459b12151bad81c570d58cf`, merge `23474d3f83c01c4355c892f46c77d2f66b046af0`; live canary passed at 390×844, 884×1104 and 1280×800 and exact merge-SHA promotion passed.
- **PR #65 / ABOUT-ACCESSIBLE-BRAND-01:** the NewsFlux GitHub link accessible name now names NewsFlux in all six shipped locales; feature head `8a4d1cf358d39524e95027b13e10c0205b9aea27`, merge `405e9d7b1a3097dacef50c7908abf83d480d64dd`; runtime-identity gates and exact merge-SHA production promotion passed.
- **PR #66 / Mark All cold-loaded All:** current-list identity and filtered unread total reconciliation; feature head `1b6449597179ab3c832d0c658048d46f8bddda93`, merge `0553119de95ab5b9c2e131bbb4b2ef1d0ef58456`.
- **PR #67 / INPUT-PARITY-TOUCH-TARGET-01:** compact interaction targets corrected while preserving inert gaps; feature head `ec15233215043d6a054cb6fb5eb43eebe8b1442e`, merge `7b6e474fcd50bb891e429a632849da371e126590`.
- **PR #68 / harness maintenance:** stale provider and button assumptions corrected in browser harnesses; feature head `104671b51f99d0ad7c33d3514f8d4b2ad3558aee`, merge `b6b814c77160c2e61dedc7c10958f0712f59d728`.
- **PR #69 / NAV-VISUAL PR0:** window-class foundation; feature head `b550634066ed129e4bb0e9b3ca18842469cb493e`, merge `cf37807a4d3b9da39d3c438861fac358d936fdaa`.
- **PR #70 / READER-MEDIA-01A:** merged (`PR70_STATUS=MERGED`, `2a858ede…`; see the reconciliation note further below). Recorded here as an open draft at the time of this list.
- **PR #71 / NAV-VISUAL PR1:** compact navigation renderer plus Reader/Drawer focus and resize hardening; feature head `4712b3e49c94f560c0e83ce7c8519eb6bda9cba0`, merge and exact product/production promotion `d01e34fc2eb76da39467d1de9799b12194faec9c`.
- **PR #72 / documentation:** post-PR71 canonical reconciliation; docs-only merge `32244fa07b57c8bb3f5682f27b4d94917384ce63`; no production deployment was required.
- **PR #74 / NAV-PR1-ROUTE-FOCUS-01:** restores meaningful focus after drawer navigation; merge `b6b7246642aa5ff15f3f8e7015d2efbd83a47be5`.
- **PR #75 / DOCS-LINT-01:** formatting-only reconciliation of three existing superpowers docs; merge `8807469296db5815b9fc6e961d4f12275234574b`.
- **PR #76 / TABLET-HEADER-WIDTH-01:** expands tablet list header to content width (`Content.jsx`); closes `TABLET-HEADER-WIDTH-01`; merge `831ff514c3a572a41cd857dd51ffd4f5c87663c1`.
- **PR #77 / HOME-DUP-ROOT-CAUSE-01:** deduplicates initial Home entries by ID; closes initial canonical Home duplicate-ID root cause; merge `e1c1285e717e626fc759b0bb52431cd9321df334`.
- **PR #79 / Research archive:** durable research archive and post-PR81 reconciliation; docs-only merge `313991e80c2b54a99819c2e267ef90a35a959752`.
- **PR #81 / ADD-FEED-DISCOVER-01:** website discovery with explicit confirmation/selection before subscription; merge and production promotion `dc72a6ed0069b539877f5b2b1f1327d66ad7d0a8`.
- **PR #82 / documentation:** post-PR81 state reconciliation; docs-only merge `68c1ef3c5d86bb1495c98da19f036215ac0c722d`.
- **PR #83 / ADD-FEED-DISCOVERY-UX-01:** duplicate-URL discovery presentation polish; merge `16311d0d6c3e2611fa09380ded33e63795ba0270`.
- **PR #84 / MINIFLUX-DELETE-CONTRACT-01:** feed-deletion contract hardening; merge `9b6f98cee745c2fed8dbe73cee2b1f2e4ad29ac7`.
- **PR #85 / Upstream sync:** adapted upstream `3b2b08fb` empty `figcaption` rendering; merge `d7c0fc8e4ab7b5f0d959bea96cc04b086deb36fc`.
- **PR #86 / PWA Foundation planning:** PWA-00 and design references planning documentation; merge `326f9be1dbc1c41d75cc3f76e149cc6bfa7db6c1`.
- **PR #87 / HOME_CURSOR_TIE_DRAIN_V1:** Home timestamp boundary recovery; merge `68b39798fa6d823b2e5b1286aa42d4309c21c2ca`.
- **PR #88 / PWA-00:** PWA baseline runtime measurement; merge `3a1b2db07d9df08b8dde9f3148a02e6eb703ec7c`.
- **PR #89 / ARTICLE_LIST_TEMPORAL_TIE_DRAIN_V1:** non-Home timestamp boundary tie recovery; merge `7da97c04d296ef2cdff225ec37833df362ca1139`.
- **PR #90 / PWA-03A1:** user-controlled service worker update prompt; merge `5ea21363676dd93dde97fd5ff8548e89864495ec`.
- **PR #91 / PWA-03A2A:** runtime asset cache integrity; merge `de8b4645df1b8ce17b4b02c2d54adb694af25109`.
- **PR #92 / documentation:** post-PR91 state reconciliation; merge `f630fe8843a16a9ff810662632a7b6f253285151`.
- **PR #93 / PWA-03A2C:** runtime asset cache chunk recovery; merge `950ae61b71433a6fd9c11fed9ed266a17fee3185`.
- **PR #94 / PWA-03A2C1:** chunk recovery error guard; merge `6a8068e9809cafdecce0c695c78dcb151d95d4a4`.
- **PR #95 / PWA-03A2B:** update activation canary; merge `96bd1fe563571bfa322b2fd79f6fc12f49107a76`.
- **PR #96 / API-NONIDEMPOTENT-RETRY-01:** non-idempotent retry safety; safe GET retries preserved; merge `fa27a4cec1cae1e887041ee3999622c5b8f76681`.
- **PR #97 / documentation:** post-PR96 state reconciliation; merge `a02dd5e7f3aa30253e228c40180f1c8b9e2972b1`.
- **PR #98 / chore(ci):** upstream Dependabot governance; merge `231809c7a74b833718a87e0cb78091f89dd00570`.
- **PR #99 / fix(source-identity):** remove third-party favicon fallback (NNW01-P privacy); merge `cb0b200eb5cfd4d8b7e8af3b97a4fa57008b814f`.
- **PR #100 / feat(source-identity):** SourceMark primitive (NNW01-A); merge `1430674d4322a1703e946bd5fc69c8c3f5bc2fee`.
- **PR #101 / feat(source-identity):** SourceMark in Sidebar and article lists (NNW01-B); merge `c7dd7835f90f433323d2c0360c2d34528f95ab61`.
- **PR #102 / feat(source-identity):** SourceMark in Reader and Settings (NNW01-C); merge `6316f0993c4e45cc84459d84d46a955f2a021dae`.
- **PR #103 / feat(source-identity):** SourceMark in Feed header (NNW01-D); merge `36a78492fec4a673394a7b2b03f4b0a48cde987e`.
- **PR #104 / docs(nav):** navigation density baseline audit (NNW-02A); merge `b3dcb3c29ad1bb2352381cf79065a8f07167346c`.
- **PR #105 / feat(nav):** medium navigation rail (NAV-VISUAL PR4); merge `06e76dcef0f29ed4a104bfe5a3a935719ec46575`.
- **PR #107 / fix:** 48px coarse-pointer navigation targets; merge `e50a6b9c494e9fd5c47baa24791249c3f30f5906`.
- **PR #108 / feat(a11y):** native sidebar navigation semantics (NNW-02C); merge `bc9f175a3447a67b06d7deee12c6e19374bb7664`.
- **PR #109 / documentation:** post-PR108 canonical state reconciliation; merge `701895fd690fd3833d0f4a5b1d5a09e22e9731a2`.
- **PR #106 / feat(story):** Story Candidate Ranking dormant integration; zero runtime cost when disabled; merge `4cb99e196f88b01602a7fa53575430dd74ec5f94`.
- **PR #111 / security:** Caddy response-header baseline: X-Content-Type-Options: nosniff and Referrer-Policy: strict-origin-when-cross-origin; merge `3c1eeb03501dd0993d201c588632fa3c59b0ff7e`.
- **PR #110 / docs(design):** wide-desktop multi-pane reference study (NNW-05); research document only; merge `fac87b621a63393da6987cf89f6b85c12cede994`.
- **PR #115 / test(home):** Home Recent state-recovery test harness stabilization in `scripts/tests/phase2c-editorial-home.jsx` (HARNESS_ONLY, PRODUCT_CODE_CHANGED=NO); merge `a62f53982dd7e0cff4fa2ee90a15574dc490a5d3`.
- **PR #116 / feat(nav):** NAV-02F count semantics; plural-aware accessible count labels across locales; merge `7c429766e24fd3fbb8a07e126f816d665d19b130`.
- **PR #117 / feat(chrome):** Contextual-chrome accessibility/touch-target hardening: FooterPanel radiogroup semantics, History visibility semantics, >=44x44 Home/SearchModal controls, and 12-surface control inventory; structural consolidation remains HOLD_PRODUCT_DECISION; merge `f79a4369677c45122faa8190269ff71eeec0ec76`.
- **PR #113 / chore(story):** Linux CPU runtime reproducibility contract; CPU-only `torch==2.14.1+cpu` wheel; Policy E approved as contract; ranker disabled; merge `dd2e9e6ec429d2a8c01a9736b3090b4d20f2c4eb`.
- **PR #112 / feat(auth):** session migration to dedicated Miniflux API keys; persistent fail-closed auth transaction journal; manual auth preserved; merge `3859e18d4744c7cbbdd97bdee9de3d6fe77ad99b`.
- **PR #114 / feat(pwa):** cross-platform installability hardening; D1/D2/D3 approved; real-device D3 gate PASS on Fold; non-blocking residuals recorded; deployed to production at `bf1f911f0e2d`; merge `bf1f911f0e2d405dbf84a04414a04cc0bc6530c9`.

## FILTER-RULES-01 closure

- Miniflux remains the source of truth. The per-feed editor round-trips raw `blocklist_rules` and `keeplist_rules`; explicit empty strings clear a rule, while absent fields preserve provider values. Advanced entry-filter fields remain untouched, and provider responses are authoritative; stale-session fencing and bounded ambiguous-failure reconciliation protect edits.
- Miniflux 2.3.3 clears its recorded feed error when a feed is updated. NewsFlux accepts that provider behavior and discloses it when filter rules are dirty; a successful rule save does not mean the feed is healthy. `FEED_ERROR_RESET_DECISION=ACCEPT_PROVIDER_BEHAVIOR_WITH_EXPLICIT_DISCLOSURE`.
- Validation: API tests 5/5; FILTER-RULES-01 browser harness 21/21; full Node 276/276; Feed Health unit regression 4/4. FEED-HEALTH-01A base/head parity: 16/16 each at 1280×720, 390×844 and 884×1104. FEED-HEALTH-01B base/head results matched: desktop 42/42; mobile/tablet 41/41 plus a native-input-only focus gate. `PR55_REGRESSION_EVIDENCE=NO`.
- Live Miniflux writes were 0; a live non-empty rule round-trip canary was not executed. `FILTER_RULES_NATIVE_MOBILE_FOCUS_RETURN=NOT_PHYSICALLY_VALIDATED`; no physical gate is claimed. `MUTATION_OBSERVER_INITIAL_FAILURE=NOT_REPRODUCED`. `REACT_19_ELEMENT_REF_WARNING=PREEXISTING_NON_BLOCKING`.
- **Closed by PR #55 — `FEED_EDIT_ERROR_RESET_DISCLOSURE`:** ordinary feed edits now disclose that the provider clears its recorded error ([`EditFeedModal.jsx`](../src/components/ui/EditFeedModal.jsx) and the locales); FILTER-RULES-01 keeps disclosing it on its own surface. Not a FILTER-RULES-01 defect and does not reopen FEED-HEALTH-01.

## A11Y-01 closure

Status: **COMPLETED** in PR #34.

- Candidate and merge trees matched at `124a4e5c62649a3ffd9229ec03c490e94f6874c5`.
- Exact merge-SHA image `newsflux-local:7b0a7e04d1e1` was built and promoted; image ID: `sha256:c5d64a7a9686aec005490882e24cabb03c664afd60cc5ea82e51e6bb730be5c4`.
- Compose image identity, running-container identity, internal HTTP, served NewsFlux identity, runtime provenance and post-deploy stability gates passed. The container remained running with restart count `0`.
- PR gates passed: focused tests `9/9`, aggregate Node tests `29/29`, ESLint (three pre-existing warnings in unchanged files), Prettier, build and diff check. The browser matrix passed at `390`, `884×1104` and `1280` in light/dark themes, plus forced-colors Chromium emulation and Reader/Sidebar layout regression. A physical-device gate was not required.
- Authenticated post-merge browser smoke passed at Home and an already-read article. At `884×1104`, the page had one main landmark and one h1; the skip link received keyboard focus and activated the main landmark. At `1280×800`, the named desktop navigation was present. No horizontal overflow or candidate-specific console errors were found. No unread item was opened or mutated.
- Source-heading normalization passed structurally, but a live feed with a dedicated source-heading fixture was not exercised. This remains a validation limitation, not a confirmed defect.
- The PR browser matrix observed one unattributed HTTP 404 Image response among 82 responses, with zero failed image loads or visibly broken images; it was non-blocking. Three pre-existing React hydration warnings were not attributed to candidate behavior. A Today count changed by one during the browser session without an explicit read action; it was not attributed to this PR.
- An initial production-promotion attempt stopped before service replacement because its wrapper treated an expected diff result as a failed assertion; the candidate runtime was restored and rechecked, then exact merge-SHA promotion passed. No production swap occurred during the aborted attempt.

## BULK-01B closure

Status: **COMPLETED**.

Delivered:

- Sidebar Feed and Category Mark All now use the existing confirmation preference contract;
- source scope remains Feed-wide or Category-wide and does not inherit list search/date/status filters;
- hidden-feed category visibility semantics are preserved;
- acknowledged-ID batching provides exact one-shot Undo;
- Footer and Sidebar share one Mark-All/Undo concurrency coordinator;
- Sidebar Mark All does not jump to another source;
- partial failure, stale-session protection and counts/list reconciliation are covered by automated/browser gates;
- the PM-discovered Undo-during-active-Mark-All race was fixed before merge.

Validation closure:

- focused tests: `19/19` PASS;
- full applicable Node tests: `132/132` PASS;
- ESLint, Prettier, build and `git diff --check`: PASS;
- dedicated BULK-01B browser harness: PASS;
- legacy aggregate harness: baseline `20/29`, candidate `20/29`, same nine known `HARNESS-UNDO-ID-01` failures;
- authenticated critical viewport `884×1104`: layout, Feed context menu, confirmation, cancel/no-mutation, Mark All count reconciliation, route stability and scroll stability validated;
- physical-device touch gate: `WAIVED_BY_OWNER`; a physical touch PASS is **not** claimed. Residual risk is limited to physical long-press ergonomics, gesture-scroll feel and Fold-specific hardware/browser behavior on this exact head.

The temporary canary entry used during viewport validation was restored through normal product UI before closure; residual test-data risk is `NO`.

## Completed visual package status

### LIST-VISUAL-01

Status: **COMPLETED**.

Delivered:

- deterministic favicon monogram fallback;
- redundant read/unread presentation;
- source kicker hierarchy;
- metadata cohesion across Column/Card/List;
- long source truncation in article Column presentation.

Rehomed rather than silently completed:

- human-readable unread-count labels -> `NAV-02F`;
- untitled-entry semantics -> `CONTENT-01`.

Not authorized by package completion:

- new trailing-thumbnail/card redesign.

## Historical open-work snapshot (2026-10-22; current queue above)

### P1

- None currently recorded.

### Track recorded in the 2026-10-22 snapshot

- **Keyboard/touch parity — COMPLETED.** PR #64 completed Escape/focus return and PR #67 completed the bounded `INPUT-PARITY-TOUCH-TARGET-01` interaction-target correction.

### Next functional candidate

- **INPUT-PARITY-TOUCH-TARGET-01 — COMPLETED / PR #67.** Effective interaction-target corrections are merged; visual icon dimensions remain independent from target size.
- **MARK-ALL-UNDO-JUMP-01 — HOLD.** Current-base reproduction passed at 1280, 390 and 884; no current defect was proven. Reopen only with real reproduction evidence including runtime SHA, viewport/device, originating scope, setting, sequence, expected and actual behavior.

## Historical planned functional tracks (2026-10-22; superseded by current queue above)

> Record of 2026-10-22. Today: PR #70 / READER-MEDIA-01A is merged (`PR70_STATUS=MERGED`, `2a858ede…`); see the current sections above.

- BULK-01C — scoped Undo copy.
- INPUT-PARITY-TOUCH-TARGET-01 — completed in PR #67.
- READER-MEDIA-01A / PR #70 — active open draft functional candidate; refresh onto current main after documentation and DOCS-LINT-01.
- MARK-ALL-UNDO-JUMP-01 — HOLD for real reproduction evidence; not the next functional unit.
- NAV-02F — navigation follow-ups including human-readable unread-count labels.
- READER-MEDIA-01 — architecture gate after input parity; real-device gate remains required when implementation is later authorized.
- CHROME-01 remaining subsets — confirmation, snackbar and raw-Arco work stay decomposed.

## Visual / presentation backlog

- **CHROME-01 — PLANNED:** DatePicker subset is complete; remaining confirmation/snackbar/raw-Arco work stays decomposed.
- **READER-VISUAL-02A — COMPLETED:** 02A1 in PR #41, Measure in PR #44 and 02A2 / Quiet Column in PR #49.
- **READER-VISUAL-02B — PLANNED:** auto-hide + Next only after interaction/NAV dependencies.
- **HOME-VISUAL-02 — PARTIAL.** Category sections (#186), Home composition (#394), deterministic briefing (#464), Latest prominence (#484) and Panorama (#511, #519) are merged; edition-header refresh recency and refresh button remain open.
- **NAV-VISUAL-01 — IN PROGRESS.** PR0 / #69, PR1 / #71, Medium Rail / PR4 (#105) and `TABLET-HEADER-WIDTH-01` (#76) are complete; PR6 optional glass underlay remains EVIDENCE_GAP and PR7 remains HOLD_PRODUCT. Each future slice retains its own authorization and real-device gates.
- **READER-COVER-01 — COMPLETED (PR #427, PR #485).**
- **READER-FONT-01 — COMPLETED (PR #380, PR #485, PR #523).**
- **HOME-SKEL-01 — BACKLOG.**
- **READER-MEASURE-01 — COMPLETED:** PR #44 merged and promoted at `118ecb2c63f7df3583d0f2524b5cc8c62bd518c1`.
- **HARNESS-VIS-01 — BACKLOG (test debt).**
- **TEST-ENV-01 — BACKLOG (verification required).**
- **MOTION-01 — BACKLOG.**

Nine incomplete design packages remain recorded above; no unrelated product or architecture decision is implied or closed.

## PWA Foundation and NetNewsWire UX planning snapshot (2026-10-22; current execution status is above and in `PWA_ARCHITECTURE.md` §16)

Documented in [`PWA_ARCHITECTURE.md`](./PWA_ARCHITECTURE.md) and [`DESIGN_REFERENCES.md`](./DESIGN_REFERENCES.md); roadmap detail is in `NEWSFLUX_ROADMAP.md` Section 3.13. **Planning only — nothing here authorizes implementation.**

- **Key finding:** a partial PWA already exists in `main` (generated manifest, Workbox service worker with `skipWaiting` + `clientsClaim` + auto-update, iOS head metadata, a standalone viewport workaround). The plan therefore starts with a measurement phase, `PWA-00`, and treats `PWA-01` as hardening, not greenfield. `THEME-CHROME-01` is absorbed by `PWA-01B`; `APP-BADGE-01` becomes `PWA-04A`.
- **Principles:** `CORRECT_FRESH_RUNTIME > AGGRESSIVE_OFFLINE_CACHING`; `PWA installability != offline data architecture`; Miniflux remains the source of truth; no authenticated-response caching; no new persistent NewsFlux state without an architecture decision; no essential feature depends on one ecosystem's API.
- **Phases:** `PWA-00` baseline audit; `PWA-01A/B/C` manifest and icons, theme and display-mode, serving contract (01C gated by `ID-DEPLOY-01`); `PWA-VAL-01` device validation; `PWA-02A/B` Android and Apple adaptation (defect-driven); `PWA-03A/B/C/D` update safety, offline/error states, kill switch, controlled cache (03D held); `PWA-04A–E` optional capabilities (04E held).
- **NetNewsWire UX tracks:** `NNW-01` source identity, `NNW-02` navigation density, `NNW-03` contextual toolbar, `NNW-04` reader source header, `NNW-05` multi-pane reference (research only). Each separates `REFERENCE_PATTERN` from `NEWSFLUX_PRODUCT_DECISION`; the single-pane, opaque-content, glass-as-chrome and `884×1104` contracts are unchanged.
- **Pending PM inputs:** `D1`–`D9` in `PWA_ARCHITECTURE.md` §12. `D4` (production topology) is **partially resolved** (`PM_REPORTED`; see the topology subsection above); the Miniflux origin is not assumed same-origin. Still open: `D1` manifest `id`, `D2` theme/background color policy, `D3` maskable icon art, `D5` `ID-DEPLOY-01` or waiver, `D6` update policy, `D7` third-party icon fallback, `D8` token-only auth guidance, `D9` offline reading. `SOURCE_IDENTITY` is **confirmed** as publisher/feed/source-level visual identity; `STORY_IDENTITY` stays out of `NNW-01`.
- **Authorization state (PM review of PR #86):** `PWA-00` is the next authorized planning/validation candidate (evidence-only, no product code); **`PWA-01A` is not yet authorized**; no implementation PR is currently authorized. **Priority rule:** if `PWA-00` confirms a mid-reading reload or update disruption, `PWA-03A` outranks icon/manifest polish — correctness before cosmetic installability hardening.
- **PWA-00 result (2026-10-22; [`PWA_00_BASELINE.md`](./PWA_00_BASELINE.md)):** measured against `main` `68b39798fa6d823b2e5b1286aa42d4309c21c2ca` (PR #87 merged; production is `PM_REPORTED`; the post-#85 `CURRENT_MAIN` values above are not updated by PWA-00). A service worker update **reloads the reading page automatically**, losing scroll, in-memory state and an open dialog with typed text (`LOCAL_EXPERIMENT` on metadata-verified builds and on builds without a commit date; production frequency `NOT_MEASURED`), so `MID_READING_UPDATE_DISRUPTION=CONFIRMED` and `PWA_03A_PRIORITY_RECOMMENDATION=YES` — a recommendation only: `PWA-01A` remains **not authorized** and no implementation PR is authorized. New finding `I1`: the runtime cache stores HTML under `.js` URLs after a missing-asset fallback. `UPDATE_CHECK_BUILD_METADATA_01` (`PM_REPORTED`, `NEEDS_DIAGNOSTIC`): a missing commit date does **not** disable the in-app update check or the service worker update; the build warning has been stale since commit `07989972`. The public origin, NPM headers and the real Miniflux origin are `NOT_MEASURED` (egress denied); iOS and Android gates are `NOT_RUN`.

## Personalization / saved-state architecture

- Phase 2D V1 is complete and Home-only.
- All/Unread remain chronological and predictable.
- Phase 2D V2 remains deterministic-only until architecture is proven.
- Story clustering, learned relevance and ML remain architecture-gated.
- Miniflux remains source of truth for feeds, categories, read/unread and starred.
- First-party Later/Bookmarks/Boards/Tags/Saved/Smart folders/per-feed synced layout require explicit storage/sync/privacy/source-of-truth decisions.
- Provider-backed external save, feed rules, range mark-as-read and feed health may advance without creating a second persistent NewsFlux database when their semantics are explicit.

## Upstream state

```text
UPSTREAM_REPOSITORY=electh/ReactFlux
UPSTREAM_INTEGRATION_MODE=SELECTIVE_NON_LINEAR
UPSTREAM_LAST_REVIEWED_SHA=3b2b08fb6036ef94f92a757ac6f3df889be8515c
UPSTREAM_CURRENT_MAIN_OBSERVED=f4dfd1c9999d1d72a1164d7fbbe08da972e4ab1b
UPSTREAM_COMMITS_SINCE_REVIEW=13
UPSTREAM_AUDIT_STATUS=PENDING_RECOMMENDED_NEXT
LAST_INTEGRATED_UPSTREAM_SHA=3b2b08fb6036ef94f92a757ac6f3df889be8515c
LAST_UPSTREAM_SYNC_PR=85
LAST_UPSTREAM_SYNC_MERGE_SHA=d7c0fc8e4ab7b5f0d959bea96cc04b086deb36fc
UPSTREAM_CYCLE=CLOSED
PR85_3B2B08FB=INTEGRATED_ADAPT_EMPTY_CAPTION_RENDERING
PREVIOUS_INTEGRATED_UPSTREAM_SHA=0887f714c36cc6c999f8b4559fa14c7948598629
PREVIOUS_UPSTREAM_SYNC_PR=11
PREVIOUS_UPSTREAM_SYNC_MERGE_SHA=cef9d8faf543d297e3393b1de314c57b01d99af9
PREVIOUS_UPSTREAM_SYNC_SET=PR11_AA68CB53_6963069B_B587A964_0887F714
PR11_AA68CB53=INTEGRATED_FILTERED_EMPTY_COUNTS
PR11_6963069B=INTEGRATED_MARK_ALL_FILTER_SESSION_HARDENING
PR11_B587A964=INTEGRATED_MUTATION_TOTAL_REFRESH
PR11_0887F714=RETAINED_IN_UPSTREAM_ANCESTRY
PR11_SEARCH_AUTOFOCUS_TREE_CHANGE=SKIPPED_EQUIVALENT_BEHAVIOR_ALREADY_EXISTED
NEXT_UPSTREAM_AUDIT_FROM=3b2b08fb6036ef94f92a757ac6f3df889be8515c
SELECTIVELY_INTEGRATED=e46d92ab64adcbd0bb8ac2caf6048fa37f527939
SELECTIVELY_ADAPTED=0c28762de6987c980306b8553753e549e753b4e0
HOLD_VITE=4a2d4ce540cc0e3dd88bfd8d386e4c6645c47abe (8.3.1 to 8.3.4; lockfile/Rolldown churn, harness sensitivity, dedicated regression gate)
HOLD_FRAMER_MOTION=ed0be6db9a8126d8bfdfc5afe41d2e058b7e5036 (14.0.0 to 14.2.0; production motion dependency, dedicated visual/motion regression gate)
```

PR #53 completed selective maintenance: `e46d92ab64adcbd0bb8ac2caf6048fa37f527939` was integrated as `allowBuilds.plyr=false` in `pnpm-workspace.yaml`; `0c28762de6987c980306b8553753e549e753b4e0` was adapted by updating only `actions/setup-node` from 7.0.0 to 7.1.0 in five equivalent workflows, preserving NewsFlux customizations. The reviewed frontier is not a linear integration claim. Holds remain unapproved for implementation.

PR #85 adapted `3b2b08fb` (`fix(article): render empty caption elements without children`) with the guard inserted in `processFigcaptionContent`; the upstream cycle is closed and the next cycle begins from a live check of the upstream head. The upstream repository is tracked only through this document and the roadmap (`docs/UPSTREAM_TRACKING.md` does not exist).

The specialized upstream monitor must live-check the current upstream head before auditing. New commits are classified `INTEGRATE / ADAPT / SKIP / HOLD`; never blindly Sync fork or merge upstream/main. Note (2026-10-24 post-PR #114): upstream tracking is stale since PR #85 (`3b2b08fb6036ef94f92a757ac6f3df889be8515c`); a read-only check observed current upstream main at `f4dfd1c9999d1d72a1164d7fbbe08da972e4ab1b` (13 commits ahead of reviewed baseline). A fresh selective upstream audit is the recommended next maintenance track (`UPSTREAM_AUDIT_02`). Do not perform or claim a new upstream audit in this docs reconciliation PR.

## Historical findings register (2026-10-22 snapshot; current dispositions are above)

- **Workflow repository guard finding:** the `github.repository` guards on the upstream repository's name were an open, non-blocking finding at that snapshot; the nine never-run gated workflows and the root compose file was removed on 2027-01-02. Track any remaining publishing decision separately; do not change it as part of upstream reconciliation.
- `HARNESS-UNDO-ID-01` was resolved by PR #36; the nine stale fixed-ID assertions were repaired and the focused list gate passed 29/29.
- `HARNESS-CODEBLOCK-SSR-01` is not open on the current runtime baseline; PR #38 reports `CODEBLOCK_SSR_GATE=PASS` in the full Node suite on both main and candidate.
- **Historical `ARTICLE_CODE_BLOCK_CONTROLS` diagnostic (baseline `d7c0fc8e…`; not revalidated on current main):** the focused `scripts/article-code-block-controls.test.js` passed 3/3 and `node --test scripts/*.test.js` passed 48/48 in the latest backend diagnostic on that baseline. A prior cloud-container run (Node v22.22.0, pnpm 11.21.0) failed on pristine `16311d0d…` and `d7c0fc8e…` with a Vite SSR error resolving the named export `Select` from `@arco-design/web-react` inside `CodeBlock.jsx`. The 46-vs-48 counts differ because a file that fails to load counts as one failure instead of its three tests (45 + 3 = 48). Environment/toolchain sensitivity remains possible; the cause is not established.
- The React 19 `element.ref` warning remains an incidental harness warning and non-blocking backlog. No fix is claimed here.

## Historical open findings / residual risks (2026-10-22; reconcile current disposition with the snapshot above)

> Record of 2026-10-22. Today: PR #70 / READER-MEDIA-01A is merged (`PR70_STATUS=MERGED`); opening Search focuses the input directly ([`ListSearch.jsx`](../src/components/Article/ListSearch.jsx), `handleAfterOpen`); `TABLET-HEADER-WIDTH-01`, `DOCS-LINT-01` and `HOME-HARNESS-STABILITY-01` are closed (#76, #75, and the 2026-12-24 page retirement).

- **READER-MEASURE-01 real-device gate:** not executed; nonblocking. A physical `884×1104` Fold/tablet and a phone remain recommended for long-form comfort and OLED review.
- **Reader header/body alignment:** completed by READER-VISUAL-02A2 / PR #49 using the real `.article-header-column` production element; edge alignment passed within 0.02 px across 390×844, 768×1024, 884×1104, 1024×768, 1280×800 and 1440×900 in both themes.
- **Search focus observation:** during production smoke, Search initially focused “Search syntax help” rather than the input. Search functionality worked; this was not investigated and is not a confirmed regression. Keep as an open finding for a dedicated reproduction.
- PR #28 physical validation accepted the normal-source/Card/Grid comparison, but no real long-source entry was available to exercise the exact ellipsis case on physical hardware. Automated visual coverage included the long-source geometry and critical `884×1104` viewport. This remains an accepted validation limitation rather than an open blocker.
- PR #30 completed with `REAL_DEVICE_GATE=WAIVED_BY_OWNER`; physical touch PASS is not claimed for the exact PR #30 head. Full automated/browser coverage and authenticated `884×1104` evidence passed where tooling was deterministic. This is an accepted residual validation limitation, not an open product defect.
- Global formatting historically reported four out-of-scope documentation files; do not conflate pre-existing formatting debt with product regressions. Re-check when documentation tooling is next touched.
- Repository Prettier hooks normalized Markdown table alignment in this PR; PM accepted the formatting. This creates a residual auditability limitation when comparing prior table edits; no formatter bypass or manual reversal was used.
- **MOBILE-SCROLL-FLICKER-01 — CLOSED on 2026-12-23 (see the roadmap).** As recorded on 2026-10-22: reproduction is currently blocked by the harness precondition `MISSING_GENERATED_VERSION_INFO`; a physical iPhone gate was not run and root cause remains unknown. This continues to block future optional NAV-VISUAL PR6 glass expansion.
- **TABLET-HEADER-WIDTH-01 — CLOSED by PR #76** (PM review of PR #86; in current production ancestry, `PM_REPORTED`). Historical record preserved: at 768×1024, 884×1104, 900×1100 and 992×1104 the header was approximately 370 px wide with unused space and no overflow; the earlier plan was fix-later in NAV-VISUAL-01 / PR4 MEDIUM-RAIL, superseded by the PR #76 change to `Content.jsx`.
- **DOCS-LINT-01 — OPEN:** preserve the existing documentation/superpowers formatting debt; do not expand this reconciliation to unrelated files.
- **HOME-HARNESS-STABILITY-01 — CLOSED on 2026-12-24 (page retired, see the roadmap); as recorded then:** keep deterministic baseline failures separate from intermittent stability failures. Deterministic 10/10 failures: `LIST_SEARCH_DATE_SORT_PRESERVED`, `READER_MEASURE_01_CPL`. Intermittent 6/10 failures: `READER_VISUAL_01_WIDE_IMAGE`, `READER_MEASURE_01_DEFAULT_75_PARITY`, `READER_MEASURE_01_MEDIA_PROTECTION`. Root cause remains unknown; no product fix is claimed here.
- **READER-MEDIA-01A — OPEN / DRAFT PR #70:** next active functional candidate; its base is stale and must be refreshed onto current main before candidate and authenticated Reader/media gates.
- **ABOUT-ACCESSIBLE-BRAND-01 — COMPLETED:** resolved by PR #65; it is no longer an open finding.
- **RUNTIME-IDENTITY-02 — CLOSED / NON-PRODUCT:** classified as `OLD_DOCUMENT_SESSION`; fresh-document validation showed the prior tab retained old JavaScript while new requests served the R5 asset. Server, asset, Service Worker and Cache Storage were not the cause; no product or deployment defect was found.
- **CHROME_ANDROID_3_BUTTON_NAV_BAR — NON-BLOCKING RESIDUAL:** observed platform/browser residual in Chrome-installed PWA on Android (white 3-button navigation bar); Samsung Internet installed PWA renders navigation bar dark correctly; treat as platform/browser residual rather than a NewsFlux code defect; do not expand scope.
- **OLED_SYSTEM_BAR_CANVAS_SEAM — NON-BLOCKING RESIDUAL:** intentional current design difference between NewsFlux canvas (`#0B0D10`) and Android system bar (`#000000`); verified acceptable in real-device D3 gate; do not recalibrate OLED palette in this PR.

- **PWA findings F2–F9 (classified, not fixed; details in `PWA_ARCHITECTURE.md` §4):** manifest/runtime theme-color mismatch; no maskable icon; update-aggressive service worker with an in-page reload path (runtime effect unmeasured); SPA fallback masks missing assets as HTML and no explicit `Cache-Control` for `sw.js`/manifest (header behavior unmeasured); navigation route without a denylist (NewsFlux has its own HTTPS origin per the `PM_REPORTED` topology; sharing with another app is unmeasured); plaintext `password` in `localStorage` (pre-existing); third-party icon fallback discloses followed hostnames and `getSecondHostname` mishandles multi-part public suffixes (`www.bbc.co.uk` → `co.uk`); per-profile `localStorage` means an installed iOS app does not share Safari's state.

## Documentation drift register (reconciled 2026-10-22)

Facts verified from git history. The closures below were confirmed by the PM review of PR #86 (`PM_REPORTED`). Stale historical text was **not** rewritten wholesale to avoid unsolicited edits; it is retained as history and labelled.

| Item                                                                                         | Evidence                                                                 | Handling                                                                                                                                                                                                                            |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PRs #74, #76, #77 merged in git but absent from earlier snapshots                            | Merge commits `b6b72466`, `831ff514`, `e1c1285e`                         | Recorded as completed in the current state and roadmap Section 3.2 (PM review of PR #86).                                                                                                                                           |
| `TABLET-HEADER-WIDTH-01` still listed "CONFIRMED / fix now NO / target PR4" in Open findings | PR #76 `fix: expand tablet list header to content width` (`Content.jsx`) | **Closed by PR #76** (PM review of PR #86); the historical bullet is retained and relabelled.                                                                                                                                       |
| `NAV-PR1-ROUTE-FOCUS-01` listed as an open P3 finding                                        | PR #74 `fix(nav): restore meaningful focus after drawer navigation`      | PR #74 recorded as completed historical NAV route-focus work (PM review of PR #86). `NEWSFLUX_NAV_VISUAL_01.md` keeps its 2026-10-20 "OPEN_P3" and "TABLET-HEADER-WIDTH-01 CONFIRMED" text as history and is not edited in this PR. |
| `HOME_DUP_ROOT_CAUSE_01` listed as backlog                                                   | PR #77 `fix: deduplicate initial Home entries by id`                     | **Closed for the initial canonical Home duplicate-ID root cause** (PM review of PR #86). Unrelated pagination/cursor findings (`HOME_PAGINATION_CURSOR_STALL_01`) are **not** closed.                                               |
| `READER-MEDIA-01A / PR #70` described as an open draft in several sections                   | The same document records `PR70_STATUS=MERGED` (`2a858ede…`)             | Stale text retained as history; the header block and roadmap Section 3.2 are authoritative.                                                                                                                                         |
| `DOCS-LINT-01 — OPEN` bullet in Open findings                                                | The same document records `DOCS_LINT_01_STATUS=COMPLETED_BY_PR75`        | Roadmap Section 9 already marks it completed; PM may schedule a cleanup of this bullet.                                                                                                                                             |
| "Next recommended action" referenced DOCS-LINT-01 and PR #70                                 | See above                                                                | Replaced in this reconciliation.                                                                                                                                                                                                    |
| `docs/UPSTREAM_TRACKING.md` does not exist                                                   | Absent from the repository                                               | No file created; upstream state lives in this document and the roadmap.                                                                                                                                                             |

## Product decisions and accepted baseline exceptions

- HOME-VISUAL-02 composition.
- SAVE-EXT-01 wording and placement.
- NAV-02F grouping, mode persistence and count presentation.
- CHROME-01 contextual control consolidation.
- ID-DEPLOY-01 local-build versus registry/deployer architecture.
- NAV-VISUAL-01 has an approved design contract. PR0 and PR1 are complete; PR #71 establishes the current compact-navigation product baseline. Medium Rail (#105) is complete; the remaining slices are deferred and retain their real-device gates.
- `NAV_CONTRACT_DRIFT_01` is resolved as an accepted current-baseline exception. The historical approved contract specifies a solid compact bar; merged PR #71 uses NewsFlux glass tokens and `backdrop-filter`, and this current baseline is accepted. Preserve both facts; future glass gates are not waived (`MOBILE-SCROLL-FLICKER-01` closed on 2026-12-23).

## Completed finding — ABOUT-RUNTIME-REVISION-01

```text
TYPE=RUNTIME_IDENTITY / DEPLOY_PROVENANCE
STATUS=COMPLETED / RESOLVED
PR=63
FEATURE_HEAD=9a64e9b45c6c76e6765fdaf82ee02c30f3bc57c8
MERGE_SHA=723bdbb96e4445d267b443422a0be7a83e5b4f8a
RESULT=PASS
RESOLUTION=NewsFlux receives the exact SOURCE_COMMIT as deterministic build identity. The same SHA is embedded in frontend build metadata and used in the OCI org.opencontainers.image.revision label.
LIVE_VALIDATION=PASS
ABOUT_COMMIT=exact promoted merge SHA, displayed in shortened form
UNKNOWN_COMMIT=RESOLVED
```

## Historical next recommended action (2026-10-22; superseded by the current queue above)

Current sequence: this planning documentation PR (`PWA_ARCHITECTURE.md`, `DESIGN_REFERENCES.md` and this reconciliation) was reviewed by the PM as PASS WITH DOCUMENTATION AMENDMENTS and remains a Draft. After it, **`PWA-00` is the next authorized planning/validation candidate** — an evidence-only baseline audit of the PWA that already exists, including whether the configured Miniflux origin is same- or cross-origin. **`PWA-01A` is not yet authorized.** If `PWA-00` confirms a mid-reading reload or update disruption, `PWA-03A` outranks manifest/icon polish. `MARK-ALL-UNDO-JUMP-01` remains held for real reproduction evidence. The earlier sequence that referenced `DOCS-LINT-01` and PR #70 is complete and superseded. This documentation does not authorize product implementation, merge or promotion.

## Historical deployment receipt and enduring deployment governance

- Deploy only an exact approved product/runtime SHA.
- Never deploy `latest` or a moving branch implicitly.
- Historical live production receipt from 2026-10-20: image `newsflux-local:d01e34fc2eb7`, image ID `sha256:d52df4be8afa1f39b79cd53f2e84466482fec3d3962fd8102d71e77e54427c`, revision label `d01e34fc2eb76da39467d1de9799b12194faec9c`, source label `https://github.com/jfsdias/NewsFlux`, status `running`, restart count `0`. It is not the current production state.
- At that historical deployment, internal HTTP returned `200`; canonical Compose referenced `newsflux-local:d01e34fc2eb7`, no candidate override was active, and the archived candidate override remained preserved.
- At that historical point, `PRODUCT_PRODUCTION_PARITY=PASS` and `CANONICAL_RUNTIME_PARITY=PASS`; PR #71 merge SHA `d01e34fc2eb76da39467d1de9799b12194faec9c` was the product and production SHA. Later PWA runtime PRs supersede that state.
- The historical promotion recorded `PERMANENT_PROMOTION=PASS`; `ROLLBACK_USED=NO`.
- The historical PR #44 promotion remains in the completion history. Current production state is recorded above.
- Docs-only work does not need a production deployment.
- Do not delete rollback images or backups incidentally.

---

## AI-UI-01 — reconciled state after PR250

Main at the reconciliation baseline: `4ea6581d1c8641e8619aa974e04b856695831e10` (PR #250 merged). This section is an updated current-state addendum. Earlier roadmap proposals remain historical, not pending implementation commitments.

**AI-UI-01A:** catalog and server-authorized model routing exist in merged code (#240 and #248). Dynamic gateway discovery is optional and disabled in the operator-reported release. Availability and pricing still depend on live gateway authorization, budget, provider terms, key scope, privacy, and pricing evidence. No inference or external article transfer is authorized.

**AI-UI-01B:** Reader model selection, primary/fallback consent and provenance exist in merged code (#241 and #249); the language selector's visual layout was corrected in #250. Mac, iPhone and Fold/Tab QA were reported by the operator. These gates do not demonstrate authorized live inference.

**AI-UI-01C:** the original plan assumed no persistent selection. In current code, `src/store/settingsState.js` uses `persistentAtom("settings", ...)` and `src/utils/settings-schema.js` includes the model and fallback consent fields. Browser-level persistence exists. This is not a new server-side or Miniflux source of truth. Account-scope, lifetime, cross-device sync, revocation and privacy require a separate architecture decision before expansion.

**AI-UI-01D:** optional extension to other editorial features remains on hold. The Reader's on-demand-only contract, backend authorizations and Miniflux source-of-truth rules are unchanged.

**Release boundary:** the operator-reported #250 exact-main deployment has inference, paid use, external transfer, fallback and discovery disabled. No merge, deploy, key changes or activation is authorized by this documentation. WallHop host 111 is a separate held architectural dependency, tracked independently.
