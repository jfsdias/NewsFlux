# NewsFlux execution checklist — 2026-11-21 (focused status reconciliation 2026-12-20; unrelated lanes retain earlier snapshots)

**Focused reconciliation (2026-12-06):** GitHub `main` is `4966dcf7513bbf862ef9aed3224f359f779ad456` (PR #357 merged). This pass rechecked only NF-0005 mobile QA, NF-0402/0403, NF-0904/0905 and PRs #358/#359; unrelated lanes retain the 2026-11-29 snapshot and are not freshly audited. PR #330 delivered NF-0904 transparency; the 14-day owner-validation gate precedes NF-0905 ranking. PRs #358/#359 remain OPEN/Draft with exact-head automated CI passed; physical QA remains pending. This is a status record, not implementation, ranking, corpus, merge or release authorization. Each bullet remains a focused candidate task. S = small, M = medium scope. Verify focused tests/build per [plan](../archive/tasks/plan.md); checkpoints are decisions, not arbitrary review rounds.

## Sprint 0 — NF-E00 Foundation closeout (P0)

- [x] **NF-0001 (S) — Summary review / existing #288.** `COMPLETED`: code-level consent, cost and cache criteria verified on `main` by read-only review. Automatic summaries require both the auto-on-open preference and the separate auto-consent; consent is re-checked before POST; revocation aborts pending work; one automatic attempt per cache key. Python summary suite 432 tests OK, 4 skipped. Live authorized-model smoke remains gated: `EVIDENCE_GAP`. Files: existing #288 scope. Draft #294 (cost-authority evidence restore) was closed on 2026-11-29 with its branch kept; the owner decision of 2026-11-21 stands. Depends: none.
- [ ] **NF-0002 (S) — Governance / existing #260.** `HOLD_ARCHITECTURE`: #260 (local-only consent) is parked; the flag baseline is OFF. #260 was closed as a stalled draft on 2026-11-29 and its branch is kept; reopen the branch when the hold is lifted, after the read-only key and egress audit and a rebase; verify fail-closed route binding and fallback, no new key or writes at that time. Depends: none.
- [x] **NF-0003 (S) — QA maintenance / existing #289.** `COMPLETED`: retained essential gates (#289) verified in `.github/workflows/quality.yaml`. #293 is `SUPERSEDED` by #297 (its six files are byte-identical on `main`). No production permissions changed. Depends: none.
- [x] **NF-0004 (S) — Reconcile source vs runtime.** `COMPLETED` for source identity: the exact source state (`664e404`, post-PR #321) is recorded in the roadmap and project state, with open PR states verified on GitHub on 2026-11-26. Runtime parity remains `OPERATOR_REPORTED`; live parity is `NOT_VERIFIED` and needs authorized runtime evidence under its own gate. Depends: 0001–0003 dispositions.
- [x] **NF-0005 (M) — Reader journey smoke.** `COMPLETED` for simulated S0 smoke only: the device-matrix harness (`tests/aux/device-matrix/`) ran on baseline `664e404` and candidate in Dark and Light (see `docs/qa/S0_SIMULATED_SMOKE_2026-11-26.md`). Physical iPhone Safari, installed-PWA and Galaxy Z Fold closed/open QA remain `EVIDENCE_GAP`. Owner direction is one consolidated physical round after the authorized mobile roadmap wave. #358 (NF-0904 mobile/privacy tests) and #359 (loaded-article sheet to Reader focus) are OPEN/Draft with exact-head CI reported PASS. Update 2026-12-20: #358 (3b6b6f51) and #359 (25032baf) are merged on main; the open/draft wording above is the 2026-12-06 record. For #359, clean-origin WebKit was reported 2/2 at 390×844 and 884×1104: touch sheet → Reader focus → Home → reopen/close and trigger focus, with SW blocked and zero page errors or mutations. This is browser automation, not physical-device evidence. The round does not waive per-change code/CI/QA gates or authorize merge/deploy. Depends: 0004.
- [x] **Checkpoint S0:** `COMPLETED`. Closed with simulated smoke by owner instruction on 2026-11-26; physical-device smoke recorded as an evidence gap.

## Sprint 1 — NF-E01 Dedup integrity (P0)

- [x] **NF-0101 (S) — Separate display from read-state mutation.** `COMPLETED`: delivered by #299 and validated in the `qd/integration` candidate. The implicit mark-read path in the display filter is removed; `markDuplicatesAsRead` was removed as an unused mutation path. Covered by the NF-E01 E2E scenarios and store tests. Depends: S0.
- [x] **NF-0102 (M) — Reversible duplicate UI.** `COMPLETED`: group count, expansion and individual sources are covered by `NF-E01-DUP-1..13` and `NF-E01-HOME-1` (14 E2E scenarios, canonical contract v23). Depends: 0101.
- [x] **NF-0103 (S) — Dedup regression.** `COMPLETED`: no unrequested canonical writes in the E2E scenarios and 3 store tests; description and documentation updated. Depends: 0102.
- [x] **Checkpoint S1:** `COMPLETED`. Zero unrequested canonical writes from the duplicate path; duplicate behavior visible, reversible and covered by evidence.

## Sprint 2 — NF-E02 Smart Views MVP (P1)

- [ ] **NF-0201 (S) — Storage/query decision (HOLD until owner GO).** `IN_PROGRESS`: a storage design document exists in `docs/SMART_VIEWS_STORAGE.md`; the owner GO is not re-verified here. Reuse existing search/filter/query representation; assess account isolation, local storage lifecycle, export/reset and no cross-device sync initially. Document supported predicates and unsupported provider search semantics. Verify architecture readback. Depends: S1.
- [x] **NF-0202 (M) — Save/open explicit query.** `COMPLETED` (MVP delivered by #302). Named query re-runs against Miniflux with existing filters/sort; no cached article replica. Verify same results as manual query, empty/offline/error states and account isolation. Files: search controls, query model, selected view route. Depends: 0201.
- [x] **NF-0203 (M) — Manage saved views.** `COMPLETED` (MVP delivered by #302). Rename/delete/reorder explicitly, sensible empty state; never mutate article status. Verify persistence, settings reset, keyboard/touch and isolation. Depends: 0202.
- [x] **Checkpoint S2:** `COMPLETED`. Create → open → edit/delete usable view, no Miniflux state duplication.

## Sprint 3 — NF-E02 polish / NF-E03 continuity / NF-E04 conditional locale (P1)

- [x] **NF-0301 (S) — Smart View shortcuts/polish.** `COMPLETED` (PR #324, merge f38302f9; branch feat/nf-0301-smart-views-polish; verified E2E contract v24, 115/115 PASSED on head 131cfd11; NF-0301-1..4 repeated 3x green; pnpm test, lint 0 errors, knip:check and build green; no schema change, no new store; no hotkey added, see docs/SMART_VIEWS_STORAGE.md). Explicit selected scope, readable names, filter chips, navigation, no surprise jump after mark-read. Verify regressions. Depends: S2.
- [x] **NF-0302 (M) — Resume Reader.** `COMPLETED` (account-scoped continuity delivered by #303; device verification pending under the NF-0005 physical-device backlog). Approve scoped local position lifecycle; anchor position by identity/version, clamp or fall back on changed content; no read/star mutation, clear reset. Verify article close/reopen, changed content, account switch and recovery. Depends: S2 + storage gate.
- [x] **NF-0303 (M) — Resume article lists.** `COMPLETED` (delivered by #303; PWA update and scope-switch verification pending). Restore item anchor for same scope/query only, with fallback when removed; preserve new sorting/filter and next-unread semantics. Verify page refresh, PWA update, new entries and scope switch. Depends: 0302.
- [ ] **NF-0304 (S/M) — pt-BR UI.** `IN_PROGRESS` (reopened 2026-12-20 by owner request). Branch feat/i18n-ptbr, not on main. Original scope: reconfirm owner English-only #287 vs later roadmap endorsement; if approved, introduce locale in separate PR, validate coverage, settings migration, accessibility and summary-language independence. No broad revival of other translations.
- [x] **Checkpoint S3:** `COMPLETED` (NF-0301..0303 delivered; NF-0304 reopened 2026-12-20, pending merge; physical-device verification of resume remains in the NF-0005 backlog). Low-friction resume and Smart View navigation; pt-BR UI reopened 2026-12-20; it stays outside S3 closure until merged.

## Sprint 4 — NF-E05 Story Groups (P1)

- [ ] **NF-0401 (S) — Reuse-first Story research inventory.** `IN_PROGRESS`: #301 partially delivered conservative story grouping; the simplest-matching selection is not re-verified. Examine merged disabled Story code and #190 evaluation; pick simplest deterministic matching and bounded same-event timeframe. Verify known divergent stories and exact source duplicates in fixtures; no provider calls. Depends: S1. Update 2026-12-20: #456 Feed Triage delivered dedupe of repeated stories and clickbait flags in large feeds (heuristics, embedding near-duplicates, local-only LLM review) as reusable input; it does not complete this item.
- [ ] **NF-0402 (M) — Home visual related coverage.** `IN_PROGRESS`: partially delivered by #301. Acceptance remains open: conservative grouping, source count and expanded individual articles; preserve non-grouped items and original status. Drafts #350/#351 provide synthetic characterization only, not independent labels or real-corpus validation; `HOME_HARD_NEGATIVE_GATE=FAIL_FOR_PROMOTION` remains. Verify representative fixtures, deterministic order and no canonical writes. Depends: 0401. Update 2026-12-20: #456 Feed Triage is reusable near-duplicate input for this item (operator-deployed 2026-12-20, outside the PR); it does not complete the Home visual related coverage acceptance above. Update 2026-12-20: delivered by #465 (merged; deployed 2026-12-20 at `0f44e78d`) — honest source/article counts, provenance disclosure and session-only "Show separately" with Undo; `HOME_HARD_NEGATIVE_GATE=FAIL_FOR_PROMOTION` and real-corpus validation remain open, so this item stays IN_PROGRESS.
- [x] **NF-0403 (S) — Group UX quality.** `DONE`. Detail group provenance, keyboard/touch accessibility and false-match controls; verify baseline diversity and performance in Home. Draft #355 is an offline audit of current Home only and does not implement group UX. Depends: 0402. Update 2026-12-20: delivered by #465 (merged; deployed 2026-12-20 at `0f44e78d`) — honest "N sources · M articles" counts, full member list and session-only "Show separately" with Undo.
- [ ] **Checkpoint S4:** `IN_PROGRESS`. Deterministic, explainable, reversible visual grouping; no experimental ranker automatically enabled.

## Sprint 5 — NF-E05 Focus (P1)

- [ ] **NF-0501 (S) — Preference/storage decision (HOLD until owner GO).** `IN_PROGRESS`: reversible category preferences were added with #301; the storage decision is not re-verified. Define more/less source/topic signals, reset/expiration, account boundaries, compare V1 starred-affinity. Verify contract and privacy. Depends: S4.
- [ ] **NF-0502 (M) — Explicit source/topic preference.** `IN_PROGRESS`: partially delivered by #301. Add small visible controls, clear rationale and undo; apply only in Home/explicit Focus view. Verify control and stable chronological All/Unread. Depends: 0501.
- [x] **NF-0503 (M) — Quiet-source diversity.** `DONE`. Bound repetition, boost infrequent eligible sources deterministically; compare representative synthetic feeds against V1. Verify no hidden read mutations and no silent opaque ranking. Depends: 0502. Update 2026-12-20: delivered by #462 (merged; deployed 2026-12-20 at `0f44e78d`) — opt-in, default-off "Balance sources" caps repetition at 2 per source in the top 5, with "Why?" and Undo.
- [ ] **Checkpoint S5:** `IN_PROGRESS`. Preference control transparent and reversible; no ML requirement.

## Sprint 6 — NF-E05 Briefing (P1)

- [x] **NF-0601 (M) — Deterministic Essential of Today.** `DONE`: #301 diversified the briefing; #464 delivers the Essential-of-Today acceptance (verified by e2e NF-0601-*; physical-device QA pending). Home-only explicit briefing with bounded recency, categories, diverse sources and grouped coverage; clear original links, no generated claims. Verify works with model unavailable. Depends: S4–S5. Update 2026-12-20: delivered by #464 (merged; deployed 2026-12-20 at `0f44e78d`) — read-only "View briefing" sheet over the Essentials selection, no setting, model calls or writes.
- [ ] **NF-0602 (M) — Optional on-demand intelligence.** `PLANNED`: gated. Reuse Summary/LiteLLM, consent and existing budget/provider gates; optional summary with clear provenance, no automatic digest inference or external transfer. Verify disabled/error pathways and authorized synthetic cases. Depends: 0601 + S0 operational qualification + separate GO.
- [ ] **Checkpoint S6:** `PLANNED`. Briefing useful without IA; optional IA independently gated and failure nonblocking.

## Sprint 7 — NF-E06 Feed quality (P2)

- [x] **NF-0701 (M) — Feed health review.** `COMPLETED` (feed health dashboard delivered by #305). Reuse existing health/discovery APIs; surface errors, stale/inactive feeds, update frequency when actually available; label unavailable. Verify provider data and no side effects. Depends: S6.
- [ ] **NF-0702 (M, conditional) — Feed relevance review.** `PLANNED`: the telemetry-gated relevance review is not started. Note: #306 delivered a loaded-sample source review under the NF-0702 label; the scopes differ. Compare repeated coverage and usage only with approved metrics/storage; recommend review, not automatic removal. Verify no private data export or unrequested mutations. Depends: 0701 and telemetry gate. Update 2026-12-20: #456 Feed Triage (operator-deployed 2026-12-20, outside the PR) delivered in-feed duplicate grouping and SEO clickbait flags for Sprint 7 feed quality; it does not complete this telemetry-gated relevance review.
- [ ] **Checkpoint S7:** `IN_PROGRESS`. Actionable quality review; no silent subscription changes.

## Sprint 8+ — NF-E07 Advanced workflows (P2/P3; HOLD_ARCHITECTURE)

Each item requires its own evidence-driven decision, then separate vertical slices and PRs; no default new service.

- [ ] **NF-0801:** `HOLD_ARCHITECTURE`. Offline read-only article cache, privacy/eviction/logout; offline mutations/sync separate HOLD. Verify no cross-account content and fresh runtime.
- [ ] **NF-0802:** `HOLD_ARCHITECTURE`. Reversible scoped rules/automation, preview + explicit action, Miniflux-backed where possible. Verify no silent Mark Read or delete.
- [ ] **NF-0803:** `HOLD_ARCHITECTURE`. Explicit productivity handoff/export using existing systems; no outbound automation without approval. Verify selection and privacy.
- [ ] **NF-0804:** `HOLD_ARCHITECTURE`. Newsletter/non-RSS inputs; assess existing components/reuse, lawful access, no new ingestion unless justified. Verify source health/consent.
- [ ] **NF-0805:** `HOLD_ARCHITECTURE`. Notes/highlights and annotations; define authority/export/ownership before persistence.
- [ ] **NF-0806:** `HOLD_ARCHITECTURE`. TTS; use native capabilities where appropriate, no external content transfer or cost by default.
- [ ] **Checkpoint S8+:** `HOLD_ARCHITECTURE`. Prioritize one at a time after actual usage; discard or park low-value items.

## Sprint 9 — NF-E08 Learned source affinity (P2)

Plan: [NF-E08](../docs/NF-E08_LEARNED_SOURCE_AFFINITY.md). Decision: [ADR 0002](../docs/adr/0002-reading-signals-service.md). NF-0702 relevance review can use NF-0904 output once it exists.

- [x] **NF-0901 (S) — Epic and ADR 0002.** `COMPLETED` (docs only). The owner accepted ADR 0002 on 2026-11-27.
- [x] **NF-0902 (M) — `reading_signals` service.** `COMPLETED` (PR #326, merged f04e84e1; deployed later with NF-0903, see below). Aggregate-only SQLite store, Miniflux-key auth reuse, signals/affinity/export/reset API, release entry disabled by default. Verify entry-level fields are rejected.
- [x] **NF-0903 (M) — Client instrumentation.** `COMPLETED`: client merged in #327 (`193b3ae1`) and production wiring merged in #328 (`2bcdd3bc`: Caddy route for `/api/reading-signals`, sidecar networks, owner-run deploy script `ops/deploy/reading-signals/deploy.sh`); service in #326 (NF-0902). OPERATOR_REPORTED 2026-11-28/29: Reader release `193b3ae1` deployed with all release checks PASS, sidecar deployed from `2bcdd3bc` and healthy, and `/api/reading-signals/healthz` answers `{"status":"ok"}` through the public TLS edge. Opt-in, off by default; learning stays off until the owner turns on the setting. Impressions, opens, read to end; local daily aggregation and batched flush. Verify no requests when off, no Miniflux mutations, All/Unread order unchanged, foldable viewports.
- [x] **NF-0904 (S) — "Your reading" transparency page.** `COMPLETED` by merged PR #330 (`dec2017314a3492e4b1ca9584a509cbf36abbcf1`). The 14-day owner-validation requirement gates affinity influencing NF-0905 ranking, not delivery of this transparency page. This reconciliation did not inspect real signals or claim owner validation.
- [ ] **NF-0905 (M) — Home "For you" weighting.** `PLANNED` and gated: require owner validation after at least 14 days of reading-signal data and a separately approved ranking scope before affinity influences Home. Keep weighting bounded, explained and switchable; off restores V1 exactly. Synthetic tests do not satisfy this gate.
- [ ] **NF-0906 (M) — Home panorama band.** `PLANNED` (blocked on NF-E05 Story Groups). Depends on NF-E05 Story Groups; no affinity weight.
- [ ] **NF-0907 (S) — Source suggestions and health hints.** `PLANNED`. Suggest-only; no silent unsubscribe or pause.
- [ ] **Checkpoint S9:** `PLANNED`. Learned weight is explainable, reversible and Home-only.

## Independent standing lanes — not sprint scope creep

- Selective upstream audit/isolated sync with mark-all and source-state gates.
- Defensive hardening and operational risks as separately scoped review; no exploit testing.
- WallHop A/B: Path A explicit external open merged; Path B `HOLD_PRODUCT`. No activation; preserve NPM111/PR188 and source/provider admission contract. Track requalification only upon explicit GO.
- Minor visual refinements/design backlog and test debt: no incidental changes in feature PRs.
- Physical-device smoke on iPhone Safari/installed PWA and Galaxy Z Fold 8 closed/open remains `EVIDENCE_GAP`. Owner direction is one consolidated round after the authorized mobile roadmap wave, not a waiver of per-PR gates. Reuse `docs/qa/QA_CHARTER.md`, `docs/qa/QA_REPORT_TEMPLATE.md` and `tests/aux/device-matrix/README.md`; record device/OS/browser, exact SHA, viewport/DPR, steps, outcomes, errors and mutations. Do not infer physical-device results from emulation. Merge and deployment remain separate authorization gates; attach evidence to the ledger when performed.
