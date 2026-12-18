# Deployment report — operator-reported

**Shared event ID:** `2026-12-02/NEWSFLUX/DEPLOY-5d3584e786a1`
**Evidence class:** `OPERATOR_REPORTED`; this record is not independent runtime verification.
**Approved source SHA (reported):** `5d3584e786a1096e37922972a9b561435d03d67c` (PR #345 merge)

The operator reports the following deployment stages completed with PASS:

| Stage     | Reported result |
| --------- | --------------- |
| Preflight | PASS            |
| Build     | PASS            |
| Plan      | PASS            |
| Promote   | PASS            |
| Smoke     | PASS            |

Reported artifact and state:

- New image ID: `sha256:d99fbcc70a31227316d7e6a77f77cd6e8e1545acc26e71b73736bea41c1ae647`.
- Previous image ID: `sha256:3b19f56d66e0ecc6aad569a399cc12df41fd8544ec6d964fb57e4ee4b588ce7f`.
- Manifest digest: `c64c3f7b6ec0dd6932ece74c4824fface899bfe1d955d8e08a819f8b48220904`.
- Feature flags reported unchanged: `AI=1`, `WALLHOP_EXTERNAL_OPEN=true`.
- Summary was reported unchanged and healthy; Miniflux was reported protected.
- The operator will use the service and report bugs if observed. This does not establish that no bugs exist.

**Physical-device gate:** Not confirmed. The operator reports deployment happened before confirmation of this gate. The reported smoke PASS is not physical-device QA evidence and must not be represented as device acceptance.

**Scope and actions:** This document records the operator's report only. The PM performed no runtime, container, database, or deployment action and did not independently verify the new image, manifest, flags, Miniflux state, or smoke behavior. No rollback is reported here.

**Next at initial report:** Await operator usage feedback and physical-device QA evidence; preserve exact-SHA deployment discipline for any future release. The usage feedback was later received and is recorded in the addendum below. Physical-device evidence remains pending. `DUAL_SYNC=PENDING` until this entry is merged and independently read back in both repositories.

## Post-deployment use feedback

**Shared event ID:** `2026-12-02/NEWSFLUX/DEPLOY-5d3584e786a1`

`OPERATOR_REPORTED` on 2026-12-03: use after deployment worked without apparent bugs so far. The operator did not specify the device(s), browser(s), usage scope, or duration. This is an early feedback report; it does not establish absence of defects or completion of any device matrix. Physical-device QA remains unconfirmed.

### Source and roadmap readback

GitHub readback on 2026-12-03 shows NewsFlux `main` at `7be12df57c9a4802ced5b7e8abfe3cb5fda04b19`, the documentation-only merge #346. PR #347 was the only open NewsFlux PR in that readback and remained Draft. PR checks are head-specific and do not establish production runtime parity. The source code deployed by report remains the previously approved code SHA `5d3584e786a1096e37922972a9b561435d03d67c`; this source readback does not independently verify runtime parity.

The roadmap's last dated candidate list is the 2026-11-26 review. It names physical-device smoke on iPhone Duo and Galaxy Z Fold 8 with measured viewports as an `EVIDENCE_GAP`, followed by Safari/WebKit hypotheses. It is a stale planning snapshot relative to later user priorities. For the next QA gate, use the user's more recent priority for iPhone Duo, iPhone Air, and Galaxy Z Fold 8, capture actual CSS viewport measurements and open/closed fold states where applicable. Physical devices, states, and scope exercised by the 2026-12-03 usage report are unspecified; do not count that report as matrix coverage. Pixel dimensions are not CSS viewport measurements.

This is a proposed next evidence-gathering gate, not authorization for a code change or deployment. No runtime action was performed by the PM. `DUAL_SYNC=PENDING` until the updated source and central ledger entries are merged and read back.

## MOBILE-RESPONSIVE-COVER finding

**Shared event ID:** `2026-12-03/NEWSFLUX/MOBILE-RESPONSIVE-COVER`
**Evidence class:** synthetic test findings reported by the coordinating PM; real-world impact is unknown.

Synthetic cases at 390×844 reportedly select a source from a `min-width: 1200px` media candidate, and also select a candidate with an invalid MIME type. These results describe synthetic candidate selection only. They do not establish frequency or impact in real feeds, browsers, or physical devices.

A fix depended on an explicit architecture decision for the cover-source contract. At the time of this finding, that decision was pending; the later user approval below supersedes that status. No implementation or runtime change is included in this record. `DUAL_SYNC=PENDING` until both records are merged and read back.

## User-approved responsive image source contract

**Shared event ID:** `2026-12-03/NEWSFLUX/RESPONSIVE-COVER-CONTRACT-APPROVED`
**Evidence class:** `CONFIRMED_USER` — explicit user approval reported on 2026-12-03.

The user approved the responsive image candidate contract using `pictureSources` with fallback, scoped to list and grid cards. This decision introduces no persistent state. It resolves the earlier open choice between `pictureSources` and `coverSource` for this scope. No behavior beyond this approved scope is implied.

This records a product/architecture decision only; no code was changed or merged here. Implementation, synthetic retesting, and physical-device validation remain separate gates. The real-world impact of the previously reported synthetic candidate-selection cases remains unknown. `DUAL_SYNC=PENDING` until both repository records are merged and read back.

## PR #348 — initial responsive cover snapshot (superseded below)

**Shared event ID:** `2026-12-03/NEWSFLUX/PR348-RESPONSIVE-COVER-UPDATE`

GitHub readback confirms NewsFlux PR [#348](https://github.com/jfsdias/NewsFlux/pull/348) is OPEN and Draft, branch `codex/mobile-responsive-cover`, based on `7be12df57c9a4802ced5b7e8abfe3cb5fda04b19`, headed at `b497c60e41b254d0114b864b13a255de7cdbe419`. The scope is responsive picture candidates and fallback for list/grid card covers, following the approved no-persistent-state contract. No merge or deployment is recorded.

Validation is `PR_REPORTED` unless attributed to the GitHub state above:

- The PR reports `pnpm test:list-cover` passed 5/5 Chromium cases, including #345 fallback, media/type handling, 390→1200→390 resize, unsafe `srcset` filtering, and failed picture-group fallback for list and grid. It also reports the responsive case fails on the base as expected.
- The PR reports isolated component SSR works without `matchMedia`; this is not evidence that the full application supports SSR.
- Targeted ESLint, Prettier, and production build are reported PASS after final changes.
- `pnpm run test` is reported as passing during final review, but its run began before the final fallback-safety check. The full suite on the exact final head is therefore not confirmed.
- GitHub Actions readback for exact head `b497c60e41b254d0114b864b13a255de7cdbe419`: static checks, lint, Node 22/24 tests and builds, Python tests, focused Chromium scenarios, image, synthetic-reader, and exact-source pilot reported success. `knip (accepted baseline)` concluded FAILURE with one annotation at `.github:11` and generic exit code 1; the root cause is not established. The Playwright scenarios job was still in progress, so overall CI was not complete. Physical-device validation is pending; no physical devices or real feeds were used in the reported synthetic cases.

No implementation result is independently verified by this ledger entry. Do not infer real-world impact, complete CI, physical-device acceptance, merge, or deployment. `DUAL_SYNC=PENDING` until this record and the central ledger are merged and read back.

## PR #348 — pre-merge head snapshot (superseded below)

**Shared event ID:** `2026-12-03/NEWSFLUX/PR348-RESPONSIVE-COVER-UPDATE`

GitHub readback confirms PR [#348](https://github.com/jfsdias/NewsFlux/pull/348) remains OPEN and Draft at head `377ac2927f12f966a4cd90da2c6e306b9f552aef`, based on `7be12df57c9a4802ced5b7e8abfe3cb5fda04b19`. This supersedes the previous `b497c60e…` status snapshot. The scope remains the approved responsive `pictureSources` + fallback contract for list/grid card covers, without persistent state.

`PR_REPORTED` validation for the revised work:

- The focused Chromium harness passed 13/13 cases. Coverage includes source-only fallback, media/type selection, resize transitions, unsafe `srcset`, list/grid fallback, delayed responses, and operation without `matchMedia`.
- Reported source-only fallback uses an inert image when no picture source matches, then proceeds to the next card candidate. This is implementation coverage reported by the PR; no real feed was used.
- `pnpm run test` reportedly passed after the source-only code change; a later SSR test-only addition was checked separately. Exact-final-head full-suite status is not concluded here while CI is pending.
- SSR evidence applies only to the isolated picture component without `matchMedia`; the full application still requires `document` through its browser router.
- The implementation adds media-query listeners for distinct queries; no benchmark exists for large lists. Environments without `matchMedia` retry only on resize.

At the latest GitHub check read, the exact head had Node 24 production build, image, and knip passing; CI jobs including Playwright, Node 22 build, unit tests, static checks, lint, Python, focused browser tests, synthetic reader, and pilot were still pending. Physical-device validation remains pending. The prior-head knip failure recorded above is historical; the revised head's knip check passed. PR remains Draft and not final pending review. No merge or deployment is claimed.

`DUAL_SYNC=PENDING` until both repository records are merged and read back.

## PR #348 — synthetic performance audit and initial conditional merge authorization (superseded below)

**Shared event ID:** `2026-12-03/NEWSFLUX/PR348-SYNTHETIC-AUDIT-AUTHORIZATION`

`PR_REPORTED` synthetic Chromium fixture: 100 cards, 20% source-only cards, and cleanup of 20 listeners. The event counts were reported as 37 → 45 → 53 with 45 URLs. Resource Timing reported a +600 byte difference in a fixture compatible with revalidation. These results are specific to this synthetic fixture; they do not establish device performance, the number of bytes transferred on a real network, or real-user impact. Variation and a possible cost regression remain under investigation. This is not a performance PASS or optimization claim.

The user authorized merging PR #348 **conditionally, if safe**. This is not unconditional approval and does not waive physical-device QA. The operator is responsible for deployment. GitHub readback currently shows PR #348 OPEN/Draft, head `377ac2927f12f966a4cd90da2c6e306b9f552aef`, `CLEAN/MERGEABLE`; that structural status alone does not establish safety. CI remains in progress and the physical-device gate is pending. No merge or deployment occurred in this record.

Next decision: assess the completed exact-head checks, test/review evidence, synthetic cost variation, and required device evidence before deciding whether the conditional merge criterion is met. Until then, keep #348 Draft and record no merge. `DUAL_SYNC=PENDING` until both repository records are merged and read back.

## PR #348 — user merge/deployment gate at pre-merge snapshot (superseded below)

**Shared event ID:** `2026-12-03/NEWSFLUX/PR348-MERGE-GATE-DECISION`
**Evidence class:** `CONFIRMED_USER` — decision reported on 2026-12-03.

The user accepts automated tests as sufficient evidence for merging PR #348 when the automated CI gates are complete and pass. Physical-device testing remains a required gate before deployment and is not waived. The user reports the Fold device cannot connect now; this means the physical-device gate remains pending, not passed. The operator will perform deployment.

At latest check read, PR #348 was OPEN/Draft at head `447b1e688dafd6738042a505b30e57b35d073f48`. Its listed checks passed except Playwright scenarios, which remained pending. No merge or deployment was performed in this update. Do not treat the earlier conditional “if safe” language as a waiver or as evidence that merge criteria have already passed. `DUAL_SYNC=PENDING` until both documentation records are merged and read back.

## PR #348 — listener-sharing pre-merge snapshot (superseded below)

**Shared event ID:** `2026-12-03/NEWSFLUX/PR348-SYNTHETIC-AUDIT-AUTHORIZATION`

GitHub readback confirms PR #348 remains OPEN and Draft at revised head `447b1e688dafd6738042a505b30e57b35d073f48`, based on `7be12df57c9a4802ced5b7e8abfe3cb5fda04b19`. The previous `377ac292…` snapshot above is superseded by this head.

`PR_REPORTED`: a local focused test set passed 13/13, and listener sharing was tested with 100 subscribers. A risk of repeated requests remains under investigation. This is local/synthetic evidence, not a real-device result or a benchmark proving performance in production. GitHub Actions for this exact head were pending at the latest read. Physical-device validation remains pending, and the PR is still Draft pending review; do not call it final. No merge or deployment occurred.

The current merge/deploy decision is defined in the `PR #348 — updated user merge and deployment gate` section above: automated CI must finish and pass for merge; physical-device testing remains required before deployment; the operator is responsible for deployment. `DUAL_SYNC=PENDING` until both records are merged and read back.

## PR #348 merge readback at initial deploy gate (superseded below)

**Shared event ID:** `2026-12-03/NEWSFLUX/PR348-MERGED`

GitHub readback confirms NewsFlux PR [#348](https://github.com/jfsdias/NewsFlux/pull/348) merged at `2026-12-03T22:13:32Z`, merge commit `f39d5c6a24b26720af77ef7031f2b9166450a35c`, from head `447b1e688dafd6738042a505b30e57b35d073f48` on base `7be12df57c9a4802ced5b7e8abfe3cb5fda04b19`. GitHub `main` readback matches merge commit `f39d5c6a24b26720af77ef7031f2b9166450a35c`.

All applicable exact-head CI checks passed, including Playwright scenarios (23m38s), static checks, lint, Node 22/24 tests and builds, Python, focused Chromium scenarios, image, synthetic-reader, and exact-source Docker Compose pilot. Some workflow jobs were skipped. This satisfies the user's automated-test acceptance for merge; the merge does not satisfy or waive physical-device QA.

Physical-device testing remains explicitly required before deployment. No physical-device acceptance or production deployment is claimed here; the operator is responsible for deployment. The older pre-merge snapshots above are historical and superseded by this merge readback. The Home Server and NewsFlux documentation PRs remain unmerged, so `DUAL_SYNC=PENDING` until those records are merged and read back.

## User decision — deploy authorization and post-deployment physical test

**Shared event ID:** `2026-12-03/NEWSFLUX/POSTDEPLOY-PHYSICAL-QA`
**Evidence class:** `CONFIRMED_USER` — decision communicated on 2026-12-03.

The user changed the prior gate: the operator is authorized to deploy the already-merged NewsFlux PR #348 at exact SHA `f39d5c6a24b26720af77ef7031f2b9166450a35c`. Physical testing is planned after deployment, when the user uses the app before going to sleep; it is no longer a prerequisite to deploy. This supersedes the preceding pre-deploy physical-device requirement.

This record does not establish that installation or deployment has happened, and does not report a physical test result or PASS. The operator performs deployment; no PM runtime action occurred. Documentation PRs #38 and #347 remain open, so `DUAL_SYNC=PENDING` until both records are merged and independently read back.

## Operator-reported deployment of merged PR #348

**Shared event ID:** `2026-12-03/NEWSFLUX/DEPLOY-f39d5c6a`
**Evidence class:** `OPERATOR_REPORTED`; the PM did not independently inspect runtime or artifacts.

The operator reports deployment of approved NewsFlux source SHA `f39d5c6a24b26720af77ef7031f2b9166450a35c` (PR #348), with `PREPARE`, `PREFLIGHT`, `BUILD`, `PLAN`, `PROMOTE`, and `SMOKE` reported PASS.

Reported runtime details:

- New Reader image: `sha256:ac41b82e0c52426d5e429a0106885038ade867aea53573eb2f88465a1a890e24` (reported running).
- Previous Reader image: `sha256:d99fbcc70a31227316d7e6a77f77cd6e8e1545acc26e71b73736bea41c1ae647`.
- Manifest SHA-256: `beb296039523e8dbd258def3812c27ce81fddc947d74c20641942affbdd9fcdc`.
- `AI=1` and `WALLHOP_EXTERNAL_OPEN=true` reported unchanged.
- Summary reported unchanged and healthy; Miniflux and its database reported protected.

The post-deployment physical-device test remains pending. This report does not claim the physical test occurred or passed, and does not independently verify image/source parity, service health, flags, or protected-service state. No PM runtime action was performed. Documentation PRs #38 and #347 remain open; `DUAL_SYNC=PENDING` until both updated records are merged and read back.

## Addendum — NF-0401 roadmap reconciliation and Story inventory

**Shared event ID:** `2026-12-03/NEWSFLUX/NF-0401-STORY-INVENTORY`

GitHub readback confirms NewsFlux `main` is `f39d5c6a24b26720af77ef7031f2b9166450a35c` (the #348 merge). The current `tasks/todo.md` at that SHA marks NF-0301 and Sprint 3 `COMPLETED`, and Sprint 4 `IN_PROGRESS`; NF-0401, reuse-first Story research inventory, remains `IN_PROGRESS`. The 2026-11-26 snapshots in `NEWSFLUX_ROADMAP.md` and `NEWSFLUX_PROJECT_STATE.md` still say NF-0301 is planned, so those snapshots are stale for current task status. Preserve them as historical; `tasks/todo.md` on current main is the newer status evidence.

The next requested item is NF-0401, which can proceed as read-only research in parallel with the pending post-deployment physical-device QA. The operator-reported deployment of #348 at `f39d5c6a…` is recorded under event `2026-12-03/NEWSFLUX/DEPLOY-f39d5c6a`; this PM has no post-deployment device result and does not claim a physical QA PASS. Do not infer device coverage from the earlier operator report of use without apparent bugs, which did not identify devices or scope.

GitHub confirms [PR #349](https://github.com/jfsdias/NewsFlux/pull/349) is OPEN/Draft on `codex/nf-0401-story-inventory`, base `f39d5c6a24b26720af77ef7031f2b9166450a35c`, current API head `e40322049c7765e2341827e1e698cd424e51fdf7`, and structurally mergeable. Mergeability is not approval. Its PR description's HEAD field showed an earlier SHA (`6ac47ad…`) at readback and the author is correcting the description separately. The body reports local source tests `863/863`, focused inventory/related/flag/isolation tests `15/15`, targeted lint, Prettier, and knip passing; GitHub CI was pending. These results are PR-reported, not independently rerun by this PM.

Read-only source inspection found distinct paths: `HomeRecent` invokes `useHomeStoryProjection`; `HomeIntelligence` supplies a separate editorial/Essentials path. Story Identity and candidate-ranking flags are defined as opt-in in source, but live/runtime flag values were not inspected. The P3 engine uses deterministic score ordering, cross-feed/known-feed eligibility, a 24-hour temporal bound, cluster-size limit 10, multi-member support, bridge prevention, and singleton fallback. Existing unit fixtures are synthetic, including positive pairs, ambiguous transitive edges, cluster bridges, same-feed/unknown-feed rejection, and 23h/25h boundaries.

The PR's additional synthetic characterization reports that contradictory titles can be grouped and input permutations can change ordering; these are artificial fixtures, not estimates of production frequency or evidence of user impact. Do not promote these observed partitions as required product behavior. PR #190 is an offline Personalization V2 evaluation over synthetic starred-profile data and does not validate Story identity or real-world event matching. The open hard-negative research promotion gate remains separate. NF-0401 is not complete until its read-only inventory and fixture findings are reconciled; no matcher, provider, ranking, persistent state, product UI, or runtime change is authorized or claimed here.

Recommended order: (1) finish the #349 inventory/characterization review and reconcile the stale roadmap status without changing runtime; (2) collect the user's post-deploy physical QA when available, recording device/browser, open/closed state and measured CSS viewport separately from DPR; (3) only then decide on any separate Story matching implementation and its gates. No merge or deploy is performed by this PM. `DUAL_SYNC=PENDING` until both documentation records are merged and independently read back.

## Addendum — PR #349 merge readback

**Shared event ID:** `2026-12-03/NEWSFLUX/NF-0401-PR349-MERGED`

Git readback confirms NewsFlux `main` now points to merge commit `789434fbbcfb63e02143560441c2cc262ace0b65`, with parents `f39d5c6a24b26720af77ef7031f2b9166450a35c` and PR #349 head `e40322049c7765e2341827e1e698cd424e51fdf7`. Commit subject is `Merge pull request #349 from jfsdias/codex/nf-0401-story-inventory`. The merged files are `docs/research/NF-0401_STORY_RESEARCH_INVENTORY.md` and `src/utils/home-story-inventory.test.js`; no runtime matcher or product UI change is included in the merge.

The user reports that all effective CI checks passed for this merge. This is recorded as user-reported CI evidence, not independently rechecked by this PM in this update. The test suite characterizes behavior on synthetic fixtures; it does not establish Story matching accuracy, prevalence, or product quality. PR #190 remains an offline Personalization V2 evaluation and is not Story Identity validation.

The current `tasks/todo.md` at the merge commit still marks NF-0401 `IN_PROGRESS`; this record does not mark it complete. Production deployment of #349 is not reported. The earlier f39 deployment remains OPERATOR_REPORTED only, and no post-deploy device PASS is recorded. The physical QA plan remains pending; this code merge does not satisfy that gate.

Documentation PRs #38 and #347 remain OPEN/Draft. No merge of either docs PR is authorized by the PR #349 merge request. Do not merge them in this update. `DUAL_SYNC=PENDING` until the source and central ledger entries are merged and independently read back.

## NF-0402 readiness review — matching, duplicate visibility, privacy, and gates

**Shared event ID:** `2026-12-03/NEWSFLUX/NF-0402-GATES-READINESS`

Readback is based on NewsFlux main `789434fbbcfb63e02143560441c2cc262ace0b65`. In `tasks/todo.md`, NF-0402 is still marked `IN_PROGRESS` (partially delivered by #301), depends on NF-0401, and its stated scope is Home presentation: group conservative matches, show source count and expanded individual articles, preserve non-grouped entries and original state, test representative fixtures, deterministic order, and zero canonical writes. NF-0401 also remains `IN_PROGRESS` in that checklist despite #349's merge.

### Evidence and boundaries

- The merged [NF-0401 inventory](https://github.com/jfsdias/NewsFlux/blob/789434fbbcfb63e02143560441c2cc262ace0b65/docs/research/NF-0401_STORY_RESEARCH_INVENTORY.md) distinguishes Home Essentials title/date heuristics from the optional Story Identity projection in HomeRecent. Its current characterization of the Essentials related heuristic is: distinct source IDs; valid timestamps within 24 hours; at least 3 shared normalized title tokens of 4+ characters; overlap ratio at least 0.6; greedy grouping in input order with each new member matching every member; and up to 250 loaded entries. This is existing behavior and characterization, not an approved general-purpose SAME_EVENT rule.
- The same inventory says related-coverage matching excludes a pair when nonempty hashes, URLs, or titles are identical. Exact-copy presentation has separate paths, but it did not verify that every such copy remains discoverable through Essentials. Synthetic exact-title copies yielded no related group.
- The inventory's fabricated contradictory-title fixture groups the pair, and an A/B/C input permutation changes a partition. Those observations expose an unresolved semantic/ordering decision; they are not evidence that the pair is a true event, not prevalence estimates, and not acceptance behavior.
- The older research contract defines `SAME_EVENT` around a coherent developing episode and a primary editorial subject; multi-topic inheritance is rejected, same subject is not automatically same event, `RELATED_TOPIC` is a critical hard negative, and false merge cost exceeds false split cost. It rejects unrestricted union-find. The current NF-0401 decision gate still asks to resolve contradictory developments, input-order ambiguity, and exact-copy discoverability before changing matching.
- PR #190 is an offline Personalization V2 evaluation and provides no Story-identity validation. Do not reuse user stars, read state, profile scores, history, or source affinity to define event boundaries.
- Miniflux remains source of truth for feeds, entries, read and starred state. No new production persistent state is authorized; cluster-wide mark-read/read cascade is prohibited. All and Unread must remain chronological, article-level, and unclustered. The optional Story and candidate-ranking paths are distinct; live flags/provider/runtime were not inspected and must not be enabled or called under this task. The private gold corpus was not read for this review.

### Required gates before an NF-0402 implementation

1. Treat the scope as presentation over an explicitly supplied, already-approved set of matches. Do not change the matcher, timeframe, threshold, scorer, provider, ranker, or persistence as incidental NF-0402 work. If the implementation needs new match semantics, stop for NF-0401/product decision.
2. Preserve each article as individually reachable and retain its own read/star state; expanding a group must reveal every included source. Exact copies excluded from related groups must remain reachable through the existing explicit article/list paths; verify rather than assume Essentials includes them.
3. Preserve ungrouped items and their state, deterministic display order for a fixed input, chronological unclustered All/Unread, and zero Miniflux writes or hidden read cascades. Do not select a representative based on personalized or read-state signals.
4. Characterize the relevant positives, contradictory and same-topic hard negatives, exact copies, temporal boundaries, and input permutations. Report false-positive/false-negative counts for the defined fixtures; synthetic results are not real-world accuracy evidence. Keep the 250-entry Essentials scope explicit if reusing that path.
5. Keep UI/device validation separate from this offline gate: keyboard/touch accessibility, group provenance and reversibility belong to NF-0403; physical device checks need measured CSS viewport/DPR and open/closed fold state where applicable. The post-deployment physical QA remains pending.

This review is evidence and gate guidance only. No implementation, runtime flag change, provider call, Miniflux read/write, deployment, or merge was performed. The Home Server and source records share this event ID; `DUAL_SYNC=PENDING` until both docs drafts are merged and independently read back.

## Addendum — PR #350 Draft: NF-0402 criteria research

**Shared event ID:** `2026-12-03/NEWSFLUX/NF-0402-PR350-DRAFT`

GitHub confirms [PR #350](https://github.com/jfsdias/NewsFlux/pull/350) is OPEN/Draft, base `789434fbbcfb63e02143560441c2cc262ace0b65`, head `adb3321e96d2a8f31e8ea40ca498e7a759deac02`. Scope: proposal of same-event/uncertain/exact-copy/order/time criteria and comparison of existing behavior in seven fabricated cases. Changed files: `docs/research/NF-0402_STORY_CRITERIA_PROPOSAL.md`, `research/story-identity-v1/nf0402-characterization.mjs`, and its test. The PR states no matcher, ranking, provider, persistence, or UI behavior changes.

`PR_REPORTED`: `pnpm test:research` 59/59, focused ESLint/Prettier, and `pnpm knip:check` pass; GitHub CI is pending. The seven-case comparator is synthetic and read-only: one related-topic case was linked and two of three same-event cases were missed in this tiny fixture set; uncertain and exact-copy cases remain separate. These are finite examples, not accuracy estimates or evidence of real-world prevalence. No real/private corpus, production data, network, provider, or Miniflux was used according to the PR description.

The proposal remains non-binding; the existing Story Identity research contract remains authoritative, including its conservative loss policy and hard-negative promotion gate. Contradictory reporting, copy discoverability, partition ordering, and temporal boundaries remain decision risks before any future matcher change. No code/runtime/provider/persistent-state behavior changed in this draft. All/Unread remain chronological and untouched. Future user-facing work still needs its independent product, accessibility, and device gates.

No merge or deployment is authorized or claimed. The earlier f39 deployment remains only operator-reported; this PR is not reported deployed and has no physical-device result. Documentation PRs #38/#347 remain open drafts. `DUAL_SYNC=PENDING` until both records are merged and independently read back.

## CI/readback addendum — PR #350 head 288a92b

**Shared event ID:** `2026-12-03/NEWSFLUX/NF-0402-PR350-DRAFT`

Current GitHub readback confirms PR #350 remains OPEN/Draft, structurally mergeable, base `789434fbbcfb63e02143560441c2cc262ace0b65`, head `288a92b4a18b59dca29af217caa48d3f016839be`. This supersedes the preceding statement that exact-head CI was pending.

GitHub Actions for this exact head now show the applicable workflows completed successfully: Linter, Article Intelligence pilot image, Quality, and E2E. Dependabot auto-merge completed as `skipped` and is not an applicable product validation gate. Combined commit status has no separate statuses. No failing or pending applicable workflow was observed in this readback. PR-reported local research tests remain 60/60.

The fixture correction remains in force: `EXACT_TITLE` proves title equality only; copy identity is unknown. Same-event labels depend on explicit synthetic premises. Fixture counts do not establish real-world matching accuracy. This CI result does not make the proposal binding, clear the research hard-negative promotion gate, authorize a matcher/runtime change, or imply merge or deployment.

## Addendum — PR #351 Draft: NF-0402 synthetic matrix and evaluation protocol

**Shared event ID:** `2026-12-04/NEWSFLUX/NF-0402-PR351-DRAFT`

GitHub confirms [PR #351](https://github.com/jfsdias/NewsFlux/pull/351) is OPEN/Draft, mergeable, base `789434fbbcfb63e02143560441c2cc262ace0b65`, head `34a3908d5e7c65b28ef93d221de60f25bd8438c1`. Scope: 22 explicitly premised synthetic pairs, a six-permutation structural probe, an offline comparator, integrity tests, and a proposed independent evaluation protocol. Changed files: `docs/research/NF-0402_SYNTHETIC_MATRIX_PROTOCOL.md`, `research/story-identity-v1/nf0402-matrix.mjs`, and `research/story-identity-v1/nf0402-matrix.test.js`. The PR states no product matcher, ranking, provider, persistence, or UI behavior changed.

`PR_REPORTED`: research tests 60/60 and focused ESLint, Prettier, and knip pass; CI for this head is pending. In the synthetic matrix, 14 eligible labeled fixtures yielded 3/7 same-event premises missed, 4/4 related-topic premises linked, and 2/3 different-event premises linked; uncertain, identical-title, and ineligible cases remain separate. These are counts within a deliberately adversarial, single-author synthetic matrix, not population metrics, an accuracy claim, or an independently reviewed gold set. No human evaluation is reported complete.

The proposed future protocol calls for blinded independent reviewers, episode/article-disjoint splits, frozen criteria, and separate reporting of false merges and missed groups. It is a proposal, not completed evaluation or authorization to change matching. The existing hard-negative promotion gate remains failed. No production data, private corpus, provider, Miniflux, network, or runtime was used according to the PR report.

PR #350 remains OPEN/Draft despite its applicable exact-head CI passing; its CI success does not validate #351 or authorize merge. Neither PR is deployed; no production, physical-device, or human-evaluation PASS is claimed here. No merge or deployment is authorized. `DUAL_SYNC=PENDING` until both documentation records are merged and independently read back.

## Revision addendum — PR #350 head 288a92b

**Shared event ID:** `2026-12-03/NEWSFLUX/NF-0402-PR350-DRAFT`

This supersedes the prior PR #350 head and fixture interpretation above. GitHub readback confirms PR #350 remains OPEN/Draft and mergeable, base `789434fbbcfb63e02143560441c2cc262ace0b65`, current head `288a92b4a18b59dca29af217caa48d3f016839be`.

`PR_REPORTED`: research tests now pass 60/60, with focused ESLint, Prettier, and knip passing; CI for this head is pending. The seven comparison cases remain fabricated. Same-event labels rely on explicit constructed premises (including that paraphrases refer to the same vote and bill); they do not independently establish semantic truth. The `EXACT_TITLE` fixture establishes identical title text only; copy identity is unknown, so it must not be described as an exact-copy proof. The PR reports one related-topic fixture linked and two of three same-event fixtures not linked; these tiny counts are examples, not general accuracy metrics. Uncertain and identical-title/copy-identity-unknown cases remain separate.

No matcher, ranking, provider, persistence, or UI behavior change is claimed. The existing research contract and hard-negative promotion gate remain authoritative. No merge/deploy or physical-device result is claimed. `DUAL_SYNC=PENDING` until both docs PRs are merged and read back.

## Revision addendum — PR #351 head 720270c (supersedes earlier matrix counts)

**Shared event ID:** `2026-12-04/NEWSFLUX/NF-0402-PR351-DRAFT`

GitHub confirms PR #351 remains OPEN/Draft and structurally mergeable, base `789434fbbcfb63e02143560441c2cc262ace0b65`, current head `720270cee52792b05166a8be1a81685d04e0be0e`. The prior head `34a3908d5e7c65b28ef93d221de60f25bd8438c1` and its reported 14-eligible-fixture counts are superseded after review corrected fixture dates and the denominator.

`PR_REPORTED`: `pnpm test:research` passes 61/61. In the revised artificial fixture set, 11 pairs are eligible: 2/6 constructed SAME_EVENT cases are omitted, 2/2 RELATED_TOPIC cases are linked, and 2/3 DIFFERENT_EVENT cases are linked. These are counts over explicitly constructed synthetic premises only, not population metrics, real-world accuracy, or human-adjudicated labels. No human evaluation is complete.

GitHub Actions exact-head readback: Article Intelligence pilot image, E2E, Quality, and Linter are `in_progress`; Dependabot auto-merge is `skipped`. Therefore applicable CI remains pending. The research protocol remains proposed; no algorithm, provider, ranking, production, or persistence change is claimed, and no merge/deploy is authorized.

## User decision — conservative Home Story Groups policy and exact-head CI

**Shared event ID:** `2026-12-04/NEWSFLUX/STORY-GROUPS-CONSERVATIVE-POLICY`
**Evidence class:** `CONFIRMED_USER` — explicit policy approval reported on 2026-12-04.

The user approved the conservative Home Story Groups policy: group articles only when there is sufficient evidence they report the same real-world event; keep uncertain cases separate; preserve individual access to every source/article; grouping must not change read or starred state; identical titles alone do not prove that two entries are copies. This is a product decision about Home grouping criteria, not a claim that an implementation or human evaluation is complete. All and Unread remain chronological and ungrouped; Miniflux remains the source of truth. The decision does not authorize experimental ranker/provider activation, new persistent state, merge, or deployment.

GitHub readback confirms #350 remains OPEN/Draft at `288a92b4a18b59dca29af217caa48d3f016839be` and #351 remains OPEN/Draft at `720270cee52792b05166a8be1a81685d04e0be0e`, both based on `789434fbbcfb63e02143560441c2cc262ace0b65`.

Exact-head Actions readback: for both #350 and #351, Linter, Article Intelligence pilot image, Quality, and E2E completed successfully; Dependabot auto-merge completed as `skipped`. No applicable failing or pending workflow was present at this read. #351's earlier CI-pending note is superseded. These gates verify the drafts' reported offline research/test changes; they do not establish matching accuracy, human evaluation, or production readiness.

## Addendum — PR #352 Draft: conservative Home fallback and access gate

**Shared event ID:** `2026-12-04/NEWSFLUX/NF-0402-PR352-DRAFT`

GitHub confirms [PR #352](https://github.com/jfsdias/NewsFlux/pull/352) is OPEN/Draft, base `789434fbbcfb63e02143560441c2cc262ace0b65`, head `b0a7a45a08c6bf1d53d8bafdee00681a125f2cfc`. Scope: leave Home related coverage ungrouped until there is a separately verified event-identity source; stop suppressing distinct-source briefing candidates solely by equal title, URL or hash; report related-source review as unavailable instead of an unsupported zero. The PR states no scorer promotion, All/Unread ranking, provider, persistence, or read/star behavior change. Existing source-diversity and five-item briefing limits remain; briefing composition can change.

`PR_REPORTED` local validation: `pnpm test` passed with src 868, scripts 259, ops 2, research 58; focused ESLint, Prettier, Knip, and production build passed. Five synthetic Home Chromium scenarios reportedly passed at 390px/884px with mock data, covering unavailable source-review text and zero mock mutations. The initial focused invocation with the full-inventory reporter exited 1 because no inventory output path was supplied; rerun with line reporter passed 5/5. This is not a complete E2E gate. CI, full E2E, and real-device QA remain pending.

The PR's comparison against the revised #351 synthetic matrix reports that the fallback leaves all 6/6 constructed SAME_EVENT cases separate and links none of the RELATED_TOPIC or DIFFERENT_EVENT negatives. These are deliberately adversarial fabricated inputs, not population estimates or real accuracy evidence.

**ACCESS_ALL_GATE=PENDING.** Essentials still has a five-item cap, one item per source, and compact three-item initial view. Some test pairs with matching title or URL/hash appear together when they fit, but the tests do not establish that every loaded article/source remains individually accessible from Essentials. This gate is required by the user's approved policy that each source/article remain accessible. Therefore #352 is not NF-0402 completion or merge-ready. The fallback's reduced grouping may also change briefing composition; no impact evaluation is reported.

The user-approved conservative Story Groups criteria recorded under `2026-12-04/NEWSFLUX/STORY-GROUPS-CONSERVATIVE-POLICY` are product criteria only; they do not authorize merging #350/#351 or #352. PRs #350 and #351 remain OPEN/Draft despite their exact-head CI passes. No merge or deployment is claimed or authorized here. `DUAL_SYNC=PENDING` until both documentation records are merged and independently read back.

The synthetic matrix/protocol in #351 remains an evaluation proposal; no human evaluation is complete. No merge/deploy is claimed. The decision and CI result are recorded in both repository drafts under this shared event; `DUAL_SYNC=PENDING` until both documents are merged and independently read back.

## Revision addendum — PR #352 head a84817b

**Shared event ID:** `2026-12-04/NEWSFLUX/NF-0402-PR352-DRAFT`

GitHub readback confirms PR #352 remains OPEN/Draft, base `789434fbbcfb63e02143560441c2cc262ace0b65`, current head `a84817bdef240f295ced85d9a38a885ce70629ef`. This supersedes the previous `b0a7a45` head. The reported copy/help and count wording now refers to “articles.”

`PR_REPORTED`: the Home UI test count is 16 emulated tests; the existing suite reports src/scripts/ops/research `868/259/2/58`. These reports do not establish HomeRecent behavior: HomeRecent remains unvalidated. No real-device result is reported. GitHub exact-head Linter, Quality, NewsFlux AI settings isolated gates, E2E, and Article Intelligence pilot image are all `in_progress`; Dependabot auto-merge is `skipped`. CI and device validation therefore remain pending.

**ACCESS_ALL_GATE=PENDING.** The five-article cap still prevents this evidence from proving individual access to every relevant article/source; do not infer the gate passed. PR #352 remains a draft and is not NF-0402 completion or merge-ready. No merge or deployment is claimed. `DUAL_SYNC=PENDING` until both documentation drafts are merged and independently read back.

## User decision — Essentials summary with on-demand article access

**Shared event ID:** `2026-12-04/NEWSFLUX/ESSENTIALS-SUMMARY-ON-DEMAND`

`CONFIRMED_USER`: Essentials should remain a summary, with a button available on demand to view the articles that were loaded. The user approved execution of PR #352. This records the product direction and execution authorization only; detailed interaction criteria and implementation are not specified or verified here. It does not establish that every article is currently accessible, clear `ACCESS_ALL_GATE`, or authorize merge or deployment. CI/device status and other #352 gates remain as previously recorded. `DUAL_SYNC=PENDING` until both documentation drafts are merged and independently read back.

## Revision addendum — PR #352 head f0b914a

**Shared event ID:** `2026-12-04/NEWSFLUX/NF-0402-PR352-DRAFT`

PR #352 current head is reported as `f0b914a65e830c228935ef3a187ec498b5aa9c2b`; this supersedes the previously recorded head. The user-approved product direction remains Essentials as a summary with an on-demand article list. `PR_REPORTED`: emulated/mock coverage described as 260 links at widths 390 and 884; suite total 1187 and 18 focused tests. A subsequent independent review (reported) found SourceChip may request icons when its cache is empty. The earlier mock's absence of observed requests was limited to that fixture and does not establish universal no-network behavior. This correction does not retract the reported 260-link coverage. These are reported automated results, not device observations or proof of performance/accessibility. Performance and physical-device gates remain pending. CI is pending. A local E2E result has no provenance and was not run/verified for this record; do not count it as a pass. `ACCESS_ALL_GATE` remains pending unless separately demonstrated for all loaded articles. No merge or deployment is claimed. `DUAL_SYNC=PENDING` until both documentation drafts are merged and independently read back.

## Revision addendum — PR #352 head 824e87c

**Shared event ID:** `2026-12-04/NEWSFLUX/NF-0402-PR352-DRAFT`

The current PR #352 head is reported as `824e87c604eba006610311c6edbf727cc7147d29`, superseding `f0b914a65e830c228935ef3a187ec498b5aa9c2b`. The reported change makes list SourceChip show text to avoid fetching icons in that list path. `PR_REPORTED`: a synthetic check with 210 uncached icons observed no requests, and 18/18 focused checks reportedly passed. These are synthetic/report-only results and do not establish a general network or performance gate PASS. A React 185 error was observed in a 260-icon fixture and remains under investigation; its cause is not established. Do not claim an origin or a passing result for that fixture. CI and device/performance gates remain pending unless separately confirmed. No merge or deployment is claimed; `DUAL_SYNC=PENDING`.

## Exact-head CI addendum — PR #352 head 824e87c

**Shared event ID:** `2026-12-04/NEWSFLUX/NF-0402-PR352-DRAFT`

The exact-head Playwright CI result is reported as 1 failure in 3 repetitions of scenario `NF-0402-LOADED-390`, with React error #185; the other 2 repetitions passed. Investigation is active. This is a failing/flaky CI result, not a passing gate; no cause or origin is inferred. Retain the existing report that React 185 also appeared in the synthetic 260-icon fixture, but do not assert those observations share a cause. PR #352 is not CI-cleared. No merge/deployment claim. `DUAL_SYNC=PENDING`.

## Addendum — separate PR #353 Draft: Home reader projection publication deduplication

**Shared event ID:** `2026-12-04/NEWSFLUX/NF-0402-PR353-DRAFT`

GitHub readback confirms [PR #353](https://github.com/jfsdias/NewsFlux/pull/353) is OPEN/Draft and mergeable, base `789434fbbcfb63e02143560441c2cc262ace0b65`, exact head `98efa1cd36c57cac29d4c2869c18bd349827ebd0` (supersedes the abbreviated `98efa1c`). Scope is to avoid republishing an unchanged Home reader projection; no grouping, ranking, persistence, or provider change is claimed. The PR body lists `HomeEditorial.jsx` and the reader-projection equality helper/test as changed files.

The draft reports 35 focused projection/session tests and targeted ESLint passing. Its description also reports five sequential synthetic Chromium development runs on the final committed code passing, while the requested final stress/CI and real-device gates remain pending. In the corresponding synthetic base fixture, maximum-update-depth warnings reportedly occurred in 2/5 runs; varying icon IDs were assigned to entries that shared source IDs. A development stack reportedly traced publication through HomeEditorial to Content. This establishes a synthetic fragility in that fixture only; it does not establish real-world frequency or explain the separate PR #352 CI failure (`NF-0402-LOADED-390`, React #185). The exact fatal CI stack/cause remains unconfirmed.

PR #352 remains a separate failing/investigation track; its CI result is not cleared by #353. No merge or deployment is claimed or authorized. `DUAL_SYNC=PENDING` until both documentation drafts are merged and independently read back.

## Revision addendum — PR #353 head 14c472c

**Shared event ID:** `2026-12-04/NEWSFLUX/NF-0402-PR353-DRAFT`

GitHub confirms PR #353 remains OPEN/Draft, base `789434fbbcfb63e02143560441c2cc262ace0b65`, exact head `14c472cca09d044fa513d25bc24bb7a3c4b30ecb`; this supersedes `98efa1cd36c57cac29d4c2869c18bd349827ebd0`. The updated behavioral React test covers initial callback publication, callback changes, null transitions, and callback replacement, and is incorporated as an isolated step in the E2E workflow. PR-reported focused unit tests: 35 passing. PR-reported synthetic Chromium stress: 3/3 sequential runs passed after hook extraction. An earlier overlapping Vite test timed out once while waiting for network idle; cause unproven. These results do not establish completed CI or combined/full E2E success; CI remains pending.

The synthetic base-fixture reproduction remains limited to that fixture. Neither the new behavioral test nor the 3/3 stress runs prove that PR #353 caused or fixes PR #352's independent Playwright React #185 failure, or that tests have run in a combined integration setup. The exact #352 fatal cause remains unconfirmed. No merge or deployment is claimed. `DUAL_SYNC=PENDING`.

## Revision addendum — PR #353 head f571572

**Shared event ID:** `2026-12-04/NEWSFLUX/NF-0402-PR353-DRAFT`

GitHub confirms PR #353 remains OPEN/Draft, base `789434fbbcfb63e02143560441c2cc262ace0b65`, exact head `f571572f112888c4a7f0cdbd1d387038c71bbbfe`; this supersedes `14c472cca09d044fa513d25bc24bb7a3c4b30ecb`. The PR body reports that 14c failed a static Prettier check on an HTML fixture; f571572 formats it, and CI for this new head is pending.

`PR_REPORTED`: a local composition identified as `74814a`, with reported parents #352 head `824e87c604eba006610311c6edbf727cc7147d29` and #353 head `14c472cca09d044fa513d25bc24bb7a3c4b30ecb`, passed a synthetic 260-entry fixture 10/10, Home checks 36/36, and hook checks 3/3. This is a locally reported composition, not the current PR head or final GitHub CI result; exact composition metadata is not independently established here. It does not prove causality for PR #352's React #185 failure or establish final combined CI.

PR #352 remains separately failing: exact-head Playwright scenario `NF-0402-LOADED-390` reported React #185 in 1/3 repetitions and passed in 2/3; investigation continues without confirmed cause. No merge or deployment is claimed. `DUAL_SYNC=PENDING`.

## Addendum — frozen composition stability rounds

**Shared event ID:** `2026-12-04/NEWSFLUX/NF-0402-COMPOSED-STABILITY`

`OPERATOR_REPORTED`: local composition SHA `f79b74ff22d7f34a7aabcc2ba6b0a36afaa7ea39`, with parents PR #352 head `824e87c604eba006610311c6edbf727cc7147d29` and PR #353 head `f571572f112888c4a7f0cdbd1d387038c71bbbfe`; the test lock is reported frozen. These are synthetic stability rounds: round 1 passed 169/169; round 2 passed 168/169 and timed out after 60 seconds on `NF0903-5`, where modal reset was absent after a click. Cause is unknown. Round 3 is still in progress. Do not call the stability gate PASS or infer a regression from these observations.

PR #352's previous exact-head CI failure remains recorded: `NF-0402-LOADED-390` had React #185 in 1/3 repetitions, 2/3 passed; investigation is active and cause remains unconfirmed. No merge or deployment is claimed. `DUAL_SYNC=PENDING`.

## Stability gate outcome and exact-head CI readback

**Shared event ID:** `2026-12-04/NEWSFLUX/NF-0402-COMPOSED-STABILITY`

`OPERATOR_REPORTED`: frozen local composition `f79b74ff22d7f34a7aabcc2ba6b0a36afaa7ea39` ended with stability gate FAIL. Three synthetic rounds: 169/169; 168/169 with `NF0903-5` modal reset absent after click and a 60s timeout (cause unknown); 169/169. Provenance checks passed 3/3. Environment reported: Node 26, pnpm 11, Chromium 153, macOS. Focal base/candidate comparison remains in progress. Do not infer regression or cause from these results.

GitHub Actions readback for PR #352 head `824e87c604eba006610311c6edbf727cc7147d29`: E2E failed; Linter, Quality, NewsFlux AI settings isolated gates, and Article Intelligence pilot image succeeded; Dependabot was skipped. The reported Playwright scenario failure remains `NF-0402-LOADED-390`, React #185 in 1/3 repetitions (2/3 passed), investigation ongoing.

GitHub Actions readback for PR #353 head `f571572f112888c4a7f0cdbd1d387038c71bbbfe`: E2E, Linter, Quality, and Article Intelligence pilot image succeeded; Dependabot was skipped. These PR-level workflow results do not turn the separate local composed stability gate into PASS and do not prove #353 causes or fixes #352's React #185 failure. No merge or deployment is claimed. `DUAL_SYNC=PENDING`.

## Focal comparison addendum — NF0903-5

**Shared event ID:** `2026-12-04/NEWSFLUX/NF-0402-COMPOSED-STABILITY`

`OPERATOR_REPORTED`: on Node 26/macOS/Chromium, the frozen composition `f79b74ff22d7f34a7aabcc2ba6b0a36afaa7ea39` passed NF0903-5 in 9/10 runs; the one failure had no modal. The base `789434fbbcfb63e02143560441c2cc262ace0b65` passed 10/10. No retries were performed and the test was not altered. This is a small sample and does not prove a regression or exclusivity to either build; cause remains under investigation. The composed stability gate remains FAIL given the observed miss.

GitHub Actions exact-head readback: PR #353 `f571572f112888c4a7f0cdbd1d387038c71bbbfe` E2E, Linter, Quality, and Article Intelligence pilot image PASS; Dependabot skipped. PR #352 `824e87c604eba006610311c6edbf727cc7147d29` E2E FAIL, with Linter, Quality, isolated AI gates, and pilot image PASS; Dependabot skipped. The #352 CI failure remains separate and its cause is not attributed to this comparison. No merge or deployment is claimed. `DUAL_SYNC=PENDING`.

## Diagnostic addendum — NF0903-5 gate remains FAIL

**Shared event ID:** `2026-12-04/NEWSFLUX/NF-0402-COMPOSED-STABILITY`

`OPERATOR_REPORTED`: prior focal counts remain composition `f79b74ff22d7f34a7aabcc2ba6b0a36afaa7ea39` 9/10 (one no-modal result) and base `789434fbbcfb63e02143560441c2cc262ace0b65` 10/10. The sample is small and does not prove regression. A trace showed a position change near the click; any causal interpretation remains a hypothesis. Separate instrumentation passed 8/8; pointer coordinates landed on the button and `scroll-behavior: auto` was observed. Cause remains open; the combined gate remains FAIL.

GitHub exact-head readback: PR #353 at `f571572f112888c4a7f0cdbd1d387038c71bbbfe` has applicable CI workflows PASS; independent review reported no demonstrated defect in that PR. This does not clear the composed gate or prove it solves the observed behavior. PR #352 at `824e87c604eba006610311c6edbf727cc7147d29` remains CI FAIL on React #185 in `NF-0402-LOADED-390`. No causal relationship is established. No merge or deployment is claimed. `DUAL_SYNC=PENDING`.

## Milestone — PR #353 merged, not deployed

**Shared event ID:** `2026-12-04/NEWSFLUX/PR353-MERGED`

GitHub readback confirms PR #353 merged to main as `c5a660883673baee622750e7d7f79b0659ed2529`, from head `f571572f112888c4a7f0cdbd1d387038c71bbbfe`, base `789434fbbcfb63e02143560441c2cc262ace0b65`. User explicitly authorized the code merge while physical QA remains pending. Exact-head applicable CI had passed before merge. No deployment has occurred or is claimed; physical-device QA remains pending.

PR #352 remains a separate failure/investigation track. Its prior exact-head CI at `824e87c604eba006610311c6edbf727cc7147d29` had E2E FAIL with React #185 in `NF-0402-LOADED-390`; its branch is expected to be updated from current main. No causal link is established between #353 and that failure. The local composed stability gate remains recorded as FAIL pending further evidence. Documentation PRs #347/#38 remain unmerged. `DUAL_SYNC=PENDING`.

## PR #352 branch update — head c1bd799

**Shared event ID:** `2026-12-04/NEWSFLUX/NF-0402-PR352-DRAFT`

GitHub readback confirms PR #352 remains OPEN and unmerged, base `c5a660883673baee622750e7d7f79b0659ed2529`, current head `c1bd7997066e46d09b2ca0bc73494661a85eae21`. The reported tree SHA is `d59a38d84b0eb00cc3b708c884189149da62ea93`, stated to be identical to frozen composition `f79b74ff22d7f34a7aabcc2ba6b0a36afaa7ea39`; this tree identity is recorded as reported. Exact-head GitHub Actions readback: Linter, E2E, NewsFlux AI settings isolated gates, Quality, and Article Intelligence pilot image are `in_progress`; Dependabot is `skipped`. Physical-device gate remains pending. This update does not clear the previously recorded composed stability gate FAIL or imply merge/deployment. `DUAL_SYNC=PENDING`.

## Exact-head CI result — PR #352 head c1bd799

**Shared event ID:** `2026-12-04/NEWSFLUX/NF-0402-PR352-DRAFT`

GitHub Actions readback confirms the applicable workflows for head `c1bd7997066e46d09b2ca0bc73494661a85eae21` passed: E2E (Playwright; reported duration 23m26), Linter, Quality, NewsFlux AI settings isolated gates, and Article Intelligence pilot image. Dependabot auto-merge was skipped. The real-device QA gate remains pending; this CI result does not imply physical-device validation or authorize merge/deployment.

The earlier local composed stability gate result for `NF0903-5` remains recorded as a historical FAIL: composition f79 had one no-modal run in 10 and the base passed 10/10. It is a separate, small synthetic sample and does not establish the cause of prior #352 CI behavior or override this head's CI result. No merge or deployment is claimed. `DUAL_SYNC=PENDING`.

## Milestone — PR #352 merged, not deployed

**Shared event ID:** `2026-12-04/NEWSFLUX/PR352-MERGED`

GitHub readback confirms PR #352 merged as `f2619bbb520312d818e729c32a84d9ca5971991f`, from head `c1bd7997066e46d09b2ca0bc73494661a85eae21`, base `c5a660883673baee622750e7d7f79b0659ed2529`. The user explicitly authorized merge with physical QA pending and the local timeout unresolved. GitHub exact-head applicable workflows passed; E2E is reported as 169/169 across three runs on the synthetic tree reported identical to the local composition.

Keep the local NF0903-5 timeout/failure as unresolved historical evidence; the CI E2E success does not retroactively clear or explain it. Physical-device QA remains pending. No deployment has occurred or is claimed. Documentation PRs #347/#38 remain unmerged. `DUAL_SYNC=PENDING`.

## Post-merge QA residual — loaded-articles dialog focus

**Shared event ID:** `2026-12-05/NEWSFLUX/PR352-POSTMERGE-FOCUS`

`OPERATOR_REPORTED`: synthetic Chromium QA on main `f2619bbb520312d818e729c32a84d9ca5971991f`, at 390 CSS px with 260 simulated entries, found a focus-return inconsistency. After the first open-and-Escape cycle, focus returned as expected. On the second and third cycles, focus returned to “Home tools” instead of “View loaded articles.” The same run reportedly found no mutations and no overflow. This is a synthetic browser observation; behavior is under investigation, cause unknown, and physical-device QA has not been performed.

The user requested a deploy command when appropriate. That request is not deployment authorization and does not establish that the pending physical gate is satisfied. No deploy command was run and no deployment is claimed. `DUAL_SYNC=PENDING`.

## Addendum — PR #354 Draft: loaded-articles focus restoration

**Shared event ID:** `2026-12-05/NEWSFLUX/NF-0402-PR354-FOCUS`

GitHub confirms [PR #354](https://github.com/jfsdias/NewsFlux/pull/354) is OPEN/Draft and structurally mergeable, base `f2619bbb520312d818e729c32a84d9ca5971991f`, head `30947a9136219af32b3f61b9b472f1e5e47abe15`. Scope: restore focus to the loaded-articles button after closing that sheet, with the existing fallback; other dialogs unchanged. The PR says no added requests or article/read mutations.

`PR_REPORTED`: the focus regression reproduced before the fix at emulated 390×844 and 884×1104 and passed after the fix; focused scenario/results 2/2 and the two affected Chromium suites 18/18 are reported. The existing scenario uses 260 synthetic articles. Node suite 1188 passed; focused lint, Prettier, and production build passed. CI remains pending on this head; full verified E2E and physical-device QA are pending. These results do not establish physical behavior or clear the wider NF-0402 identity/access gates.

For the question of deploying merged PR #352, current recommendation is to wait for #354 review/CI and the required physical-device QA, given the reported post-merge focus issue. This is a recommendation only, not deployment authorization; no deploy command was issued and no deployment occurred. No merge of #354 is claimed. `DUAL_SYNC=PENDING`.

## Exact-head CI update — PR #354

**Shared event ID:** `2026-12-05/NEWSFLUX/NF-0402-PR354-FOCUS`

GitHub readback confirms PR #354 remains OPEN/Draft, head `30947a9136219af32b3f61b9b472f1e5e47abe15`. Applicable exact-head workflows passed: E2E (24m37 reported), Quality, Article Intelligence pilot image, and Linter; Dependabot auto-merge was skipped. This does not replace physical-device QA, which remains pending. The merged #352 remains undeployed. No merge or deployment is claimed or performed. `DUAL_SYNC=PENDING`.

## Milestone — PR #354 merged; deployment not confirmed

**Shared event ID:** `2026-12-05/NEWSFLUX/PR354-MERGED`

GitHub confirms PR #354 merged to main as `73a217b6b1a2f40cd24db6255f5f8eca557de5b3`, from head `30947a9136219af32b3f61b9b472f1e5e47abe15`, base `f2619bbb520312d818e729c32a84d9ca5971991f`, at 2026-12-05 16:52:57Z (GitHub commit timestamp). Exact-head applicable workflows passed: E2E, Quality, Article Intelligence pilot image, and Linter; Dependabot was skipped. Tree identity with the head is reported.

The operator was given a command to deploy the merged #352/#354 state at the appropriate time. Providing that command does not confirm execution or production state. No deployment is confirmed in this record. Physical-device QA remains pending. The focus regression was reproduced in synthetic Chromium before the fix and reported passing after it; no physical-device result follows from CI.

The roadmap's next candidate remains NF-0403 (group provenance, keyboard/touch accessibility, false-match controls, Home diversity/performance) after NF-0402 validation/closeout, including the pending device gate and deployment decision. The main checklist still marks NF-0401/0402 IN_PROGRESS and NF-0403 PLANNED; current main roadmap/project-state snapshots remain stale. No NF-0403 implementation started. Documentation PRs #347/#38 remain drafts; `DUAL_SYNC=PENDING`.

## Addendum — PR #355 Draft: NF-0403 offline Home UX audit

**Shared event ID:** `2026-12-05/NEWSFLUX/NF0403-PR355-DRAFT`

GitHub confirms PR #355 is OPEN/Draft and structurally mergeable, base `73a217b6b1a2f40cd24db6255f5f8eca557de5b3`, head `a494bcd47997b79e610bbc24057bf92138ce43f7`. Docs-only scope: offline audit of current Home Essentials/loaded-articles access before attempting group-specific NF-0403 UX. The PR states no grouping, ranking, persistence, or product behavior change. It notes same-event groups, provenance explanations, and false-match controls are unavailable in this path.

`PR_REPORTED`: synthetic Chromium touch simulation at 390/884 passed 2/2 on a mock backend, with 260 entries. Exploratory desktop timings were 144–164 ms for 260 entries and 460–535 ms for 1,000 entries; these are uncalibrated observations, not a benchmark, performance threshold, or device result. The audit also reports one full verified 169/169 run on the exact #354 head. GitHub Actions for this docs-only head currently show E2E, Linter, Quality and Article Intelligence pilot image `in_progress`; Dependabot is `skipped`. Physical-device and WebKit validation remain pending.

NF-0402 event-identity validation and NF-0403 group-specific UX remain open. This draft does not close either item or authorize merge/deployment. The merged #352/#354 code remains without a confirmed deployment; no deploy is performed here. `DUAL_SYNC=PENDING`.

## Incident addendum — reader revision mismatch during preflight

**Shared event ID:** `2026-12-05/NEWSFLUX/READER-REVISION-MISMATCH-PREFLIGHT`

`OPERATOR_REPORTED`: a read-only preflight shell emitted `READER_REVISION_MISMATCH` and stopped before invoking the reader wrapper. Static inspection of `ops/deploy/release-governance/ai-functional-release.sh` confirms the `reader` command runs `prepare`, then `preflight_reader`, then `build_reader`; it stops on the first failed gate. The preflight path reads and reports the live reader image/revision and does not promote an image. The reported guard exit occurred before the wrapper, so the effective revision from that attempt is `UNKNOWN`; no PASS is inferred. The exact emitted string is not present in this checked-in script, so its origin is not independently established by this inspection.

`OPERATOR_REPORTED`: a subsequent read-only runtime inspection found `/newsflux` running image `sha256:39c56ee8cceb15619f109014daa7776be4078f0800027fbba54848fdfa216ecd`, started at `2026-12-05T03:54:17Z`, with image revision label `f2619bbb520312d818e729c32a84d9ca5971991f`. Read-only Git fetch/readback confirms this label resolves to the #352 merge commit in NewsFlux history. This is operator-provided runtime evidence, not an independent server query here. It updates the earlier production snapshot reported at `f39d5c6a…`; it does not establish who changed the runtime or when beyond the container start timestamp, and does not explain the earlier mismatch. No evidence of a runtime change was produced by the failed preflight itself. No runtime action, merge, or deploy was performed in this task. `DUAL_SYNC=PENDING`.

## Milestone addendum — operator-reported reader deployment at #354 merge SHA

**Shared event ID:** `2026-12-05/NEWSFLUX/READER-DEPLOY-73a217b6`

`OPERATOR_REPORTED`: the operator reports deploying exact merged SHA `73a217b6b1a2f40cd24db6255f5f8eca557de5b3` with `PREPARE`, `PREFLIGHT`, `BUILD`, `PLAN`, `PROMOTE`, and `SMOKE` all PASS. Reported running Reader image: `sha256:9b0ca2490bd39bb354b907fb2685b5b17838a9ca7168145859a8bba389401b4b`; preceding image: `sha256:39c56ee8cceb15619f109014daa7776be4078f0800027fbba54848fdfa216ecd`. `AI=1` and `WALLHOP_EXTERNAL_OPEN=true` reportedly remained unchanged; Summary was healthy and unchanged; Miniflux and its database were protected. Reported manifest SHA-256: `aef1d3819d08da8698deb31ac9dd80429a3734099a442dad945a4827f505af12`.

This is an operator report, not an independent runtime inspection in this task. It records the reported deployment of #354's merge SHA after the earlier mismatch/readback; it does not imply additional deployments or establish who performed any earlier change. Physical-device QA remains pending; no physical PASS is claimed. No runtime action or merge was performed here. `DUAL_SYNC=PENDING`.

`GET_CONFIRMED` (separate read-only check reported by the auditor): `/`, `/manifest.webmanifest`, and `/api/reading-signals/healthz` each returned HTTP 200. Response bodies were not read. These point-in-time responses do not establish the deployed SHA, database health, or complete service health, and do not replace physical-device QA.

## Addendum — PR #347 base-identity failure diagnosis and #356 new head

**Shared event ID:** `2026-12-05/NEWSFLUX/PR347-BASE-IDENTITY-UPDATE-PR356-A21`

GitHub Actions log for #347 head `634b5225ab5a4dda025d52ec0384835d604f96da` shows the candidate tree and synthetic merge tree identity assertions passed. The failed assertion compared live `main` (`73a217b6b1a2f40cd24db6255f5f8eca557de5b3`) with event `PR_BASE_SHA` (`7be12df57c9a4802ced5b7e8abfe3cb5fda04b19`); they differed. Git comparison showed the PR branch 20 commits behind and 51 ahead of `main`. `gh pr update-branch` (default merge commit; no rebase or force) updated the branch from `main`. Immediate readback after that update showed base `73a217b6b1a2f40cd24db6255f5f8eca557de5b3`, head `53087f4d15b14a71bbe0b32ad308be19c4b0629b`, 0 behind/52 ahead; the changed-file diff remained only the documentation report. `git diff --check` and standalone Prettier 3.9.9 check passed. CI for that post-update snapshot was in progress at observation time; no PASS was claimed.

`CONFIRMED_GITHUB`: #356 changed from head `0702a46d64b03f04002170061bb04a0121512287` to `a21bbe195f60560fc30c450697e254de7dc1bcee`, base remains `73a217b6b1a2f40cd24db6255f5f8eca557de5b3`. The prior head's checks passed, but do not apply to this new head. The new PR-reported local run covers 260-entry Tab traversal and reports 2/2; script tests 259/259 are reported. For head `a21bbe1`, GitHub reports Playwright scenarios and the Exact-source Docker Compose pilot gate in progress; other applicable checks shown so far passed. The PR remains `UNSTABLE`. Physical-device, WebKit, and screen-reader checks remain pending; no merge or product behavior change is claimed.

## Current CI and ledger readback

**Shared event ID:** `2026-12-05/NEWSFLUX/CI-AND-LEDGER-CURRENT-READBACK`

GitHub now reports #347 at base `73a217b6b1a2f40cd24db6255f5f8eca557de5b3`, head `ac14fd9c5cfe29de8a0c48f74b2fcab306982cad`: Exact-source Docker Compose gate PASS; all observed Quality, lint and reader checks PASS; Playwright E2E remains `IN_PROGRESS`, so PR is `UNSTABLE`. This resolves the earlier exact-source failure on the stale-base head; no overall CI PASS is claimed yet. #356 remains head `a21bbe195f60560fc30c450697e254de7dc1bcee`: Exact-source and all observed checks PASS except Playwright E2E `IN_PROGRESS`; PR remains `UNSTABLE`. New-head local Tab results remain PR-reported (2/2, 260 entries; scripts 259/259). Device, WebKit, and screen-reader gates remain pending. Both PRs are OPEN/Draft and test/docs scoped; no merge.

`LOCAL_WEBKIT_REPORTED` for #356 head `a21bbe1`: a focused local WebKit run at 390/884 failed 2/2 on Tab focus movement from the first to second link. A possible browser/keyboard-navigation configuration issue on macOS is only a hypothesis; cause is unknown, and this is not evidence of a product defect. This local test is distinct from physical Safari/device QA, which remains pending, as does screen-reader validation. Chromium CI is still in progress.

Follow-up local keyboard/WebKit report: Option+Tab traversed 260 links, but the run failed its `errors[]` assertion after CORS/locale errors during reload were reported. This is not a WebKit PASS; the cause remains unconfirmed and no product defect is inferred. Base comparison remains in progress.

## Final CI and WebKit diagnostic readback — 2026-12-05

**Shared event ID:** `2026-12-05/NEWSFLUX/CI-WEBKIT-POSTDEPLOY-READBACK`

`CONFIRMED_GITHUB` at readback: #347 head `fe596d1e97b94422baa46de2a0722f530ed0ff32` (base `73a217b6b1a2f40cd24db6255f5f8eca557de5b3`) is `CLEAN`; applicable CI passed, including Exact-source Docker Compose (`2026-12-05T18:56:02Z`) and Playwright E2E (`2026-12-05T19:12:20Z`). #356 head `a21bbe195f60560fc30c450697e254de7dc1bcee` is `CLEAN`; applicable checks passed, including Exact-source and Playwright E2E (`2026-12-05T18:56:34Z`). These are Chromium/CI results and do not validate the separate local WebKit or physical Safari/device behavior.

`LOCAL_WEBKIT_REPORTED`: on macOS WebKit, the Tab-navigation behavior was reproduced in a plain HTML fixture as well as the app. Option+Tab reached all 260 links, but a reload assertion failed after CORS/locale errors were observed in both base and candidate; this does not establish cause or a product regression and is not a WebKit PASS. `networkidle` completed at 884 CSS px; at 390 CSS px a late Workbox request was observed. Base comparison is still in progress. Physical Safari/device and screen-reader checks remain pending.

Homeserver #38 at readback was `CLEAN`, base `6bb1394aa7bc96434ae873935e0db4e338335391`, head `4760c5f83aa803cc6b5cbc9e45abadd2d36705b2`, with no checks. It remained 186 commits behind and 53 ahead of current Homeserver `main` `a6ed6ff63de12fd439441ff01efc466c0b50dc8c`; no branch update or merge was done. This audit does not infer merge authorization or physical QA PASS. `DUAL_SYNC=PENDING`.

## Controlled local WebKit diagnostic — 2026-12-05

**Shared event ID:** `2026-12-05/NEWSFLUX/WEBKIT-CONTROLLED-DIAGNOSTIC`

`LOCAL_WEBKIT_REPORTED`: one modified macOS WebKit diagnostic ran on baseline `73a217b6b1a2f40cd24db6255f5f8eca557de5b3` and PR #356 head `a21bbe195f60560fc30c450697e254de7dc1bcee`; both reportedly passed 2/2 at 390/884 CSS px using Option+Tab, fixed 5-second waits before and after reload, and `networkidle`. The diagnostic blocked service-worker behavior by default, left CORS configuration unchanged, and used 260 mock links; no requests or mutations were reported. This was one modified diagnostic round. It does not explain the earlier failure, establish the cause, or prove physical Safari/device or screen-reader behavior; do not treat it as broad WebKit validation or a release gate PASS.

At this GitHub readback, #356 head `a21bbe1` was `CLEAN` with all applicable checks passing, including Chromium Playwright at `2026-12-05T18:56:34Z`. #347 head `c0729927` was `UNSTABLE`; Exact-source and Playwright were still in progress after the docs update. Homeserver #38 head `8bc3184f` was `UNKNOWN`, no checks, base `6bb1394…`. No merge or deploy was performed. `DUAL_SYNC=PENDING`.

Homeserver #38 is OPEN/Draft with merge state `CLEAN`, base `6bb1394aa7bc96434ae873935e0db4e338335391`, head `6d02b7523c574a7bb9c4d3590df062cdbfd06882`, and no checks reported. Current Homeserver `main` is `a6ed6ff63de12fd439441ff01efc466c0b50dc8c`; the PR branch is 186 commits behind and 51 ahead, with three documentation files in its PR diff. Clean merge state is not a current-base confirmation; do not merge until the old base is reconciled under authorization. No branch update or merge was done here. `DUAL_SYNC=PENDING`.

## Roadmap reconciliation — next step after the reported #354 deployment

**Shared event ID:** `2026-12-05/NEWSFLUX/POSTDEPLOY-NEXT-STEP-AUDIT`

`CONFIRMED_GITHUB`: NewsFlux `main` is `73a217b6b1a2f40cd24db6255f5f8eca557de5b3` (#354 merge). `tasks/todo.md` still records NF-0401 and NF-0402 as `IN_PROGRESS` and NF-0403 as `PLANNED`; its header says status was last reconciled 2026-11-29. `docs/NEWSFLUX_ROADMAP.md` and `docs/NEWSFLUX_PROJECT_STATE.md` are older snapshots from 2026-11-26. Treat these as roadmap/checklist evidence with stale reconciliation dates, not as evidence that later work or the deployment did not happen.

GitHub readback: #355 is OPEN/Draft, base `73a217b6b1a2f40cd24db6255f5f8eca557de5b3`, head `a494bcd47997b79e610bbc24057bf92138ce43f7`, merge state `CLEAN`. Its scope is the docs-only Home coverage UX audit; all applicable exact-head checks passed (E2E, Quality, Linter, pilot image; Dependabot skipped). Its touch/access evidence is synthetic and does not satisfy physical-device QA. #350 and #351 remain OPEN/Draft on base `789434fbbcfb63e02143560441c2cc262ace0b65`, with heads `288a92b4a18b59dca29af217caa48d3f016839be` and `720270cee52792b05166a8be1a81685d04e0be0e`; applicable exact-head checks pass, but the evidence is synthetic characterization. #350 says the hard-negative promotion gate remains failed and lists unresolved criteria. #351 labels are single-author premises, not an independently adjudicated gold set; its PR body still says CI pending although current GitHub checks pass.

GitHub also confirms #356 OPEN/Draft, base `73a217b6b1a2f40cd24db6255f5f8eca557de5b3`, head `0702a46d64b03f04002170061bb04a0121512287`, scope limited to E2E keyboard traversal/accessibility assertions (`e2e/mobile-home-essentials.spec.js`), with no product code change. PR-reported 390×844/884×1104 synthetic Chromium scenarios passed 2/2; script suite 259/259 and focused lint/Prettier passed. Exact-head CI is still pending; physical-device, WebKit, and screen-reader checks remain pending. `mergeStateStatus=UNSTABLE` during this check. #356 extends access testing but does not complete NF-0403 or NF-0402.

At audit time, documentation PR #347 is Draft, base `7be12df57c9a4802ced5b7e8abfe3cb5fda04b19`, head `27f54aabb9aca62e3805d18553a24d6f9ef8c1c1`, merge state `UNSTABLE`; its exact-source Docker Compose pilot gate is FAIL. Failure cause was not established in this read-only review. Homeserver #38 is Draft, head `e7dcd067440921a121370fa25c70b766ed6402be`, with merge state `UNKNOWN` and no checks reported. This documentation update advances both heads; no document merge is performed or authorized by this audit.

**Next recommended sequence (plan only):** (1) retain post-deploy physical-device QA as pending until the operator reports an actual device run; CI and HTTP 200 responses do not substitute for it; (2) in parallel, close the NF-0402 identity/acceptance evidence gap by reviewing #350/#351 criteria and designing the independent evaluation required for false merges and missed groups, keeping single-author synthetic counts out of population claims; (3) track #356's exact-head CI, then preserve physical-device/WebKit/screen-reader checks as pending; this is test-only and does not close the physical gate; (4) only after NF-0402 has an agreed evidence gate, scope NF-0403 group provenance, keyboard/touch access, false-match controls, and Home diversity/performance using #355 as the read-only UX audit and #356 as one test proposal. No product implementation, merge, or further deployment is authorized by this plan. `DUAL_SYNC=PENDING`.

## Milestone — PR #356 merged; no deployment reported

**Shared event ID:** `2026-12-05/NEWSFLUX/PR356-MERGED-TESTS-ONLY`

`CONFIRMED_GITHUB`: PR #356 merged at `2026-12-05T22:39:31Z` as `e904a61814c8fd6fb7e54df0dc5adedff48f6cc8`, from head `a21bbe195f60560fc30c450697e254de7dc1bcee`. Its only changed file was `e2e/mobile-home-essentials.spec.js`; this adds keyboard-traversal/accessibility tests and changes no product behavior. Applicable exact-head CI passed, including Playwright. This is CI evidence, not physical-device QA. The previous controlled local WebKit run is a single modified diagnostic round; physical Safari and screen-reader validation remain pending. No deployment is reported.

Current GitHub readback at this event: NewsFlux `main` is `e904a61814c8fd6fb7e54df0dc5adedff48f6cc8`. #347 remains OPEN/Draft, base `73a217b6b1a2f40cd24db6255f5f8eca557de5b3` (one commit behind `main`), head `d38d49573d36f93486cc47f585653f7b05d6534e`; Exact-source and Playwright are in progress, merge state `UNKNOWN`. No base update or merge was performed. Homeserver #38 was OPEN/Draft, `UNKNOWN`, base `6bb1394aa7bc96434ae873935e0db4e338335391`, head `38c34b2f6eaa393fbba85d28e58f08afa2571e09`, no checks; 186 commits behind and 55 ahead of current Homeserver `main` `a6ed6ff63de12fd439441ff01efc466c0b50dc8c`. Neither docs PR was merged; no deploy. `DUAL_SYNC=PENDING`.

## Roadmap, mobile priority, and current gates — 2026-12-05

**Shared event ID:** `2026-12-05/NEWSFLUX/MOBILE-PRIORITY-ROADMAP-STATE`

`CONFIRMED_USER`: product priority is nearly entirely mobile; keyboard shortcuts are useful but secondary. This is a prioritization statement, not a request to remove keyboard accessibility. Mobile QA should cover the explicitly prioritized foldable open/closed states and phones (Z Fold 8, iPhone Duo, iPhone Air as reserve, per prior user direction); physical panel pixels are not CSS viewport dimensions. No device result is claimed here.

`CONFIRMED_GITHUB`: NewsFlux `main` is `e904a61814c8fd6fb7e54df0dc5adedff48f6cc8`. Comparing deployed/reported SHA `73a217b6b1a2f40cd24db6255f5f8eca557de5b3` to this `main` shows a single-file delta: 23 added lines in `e2e/mobile-home-essentials.spec.js`, merged as test-only PR #356. No production code changed in that delta, so it does not itself require a runtime deploy. PR #356 exact-head CI passed; its WebKit diagnostics remain synthetic/local, not physical Safari or screen-reader validation. The operator-reported deployment remains the 73a SHA and the latest reported image/manifest in the preceding deployment event; no later deployment is confirmed.

Roadmap source check: `tasks/todo.md` still marks NF-0401 and NF-0402 `IN_PROGRESS`, NF-0403 `PLANNED`; its header says last reconciled 2026-11-29. `docs/NEWSFLUX_ROADMAP.md` and `docs/NEWSFLUX_PROJECT_STATE.md` are older snapshots, dated 2026-11-26. These are stale reconciliation dates, not evidence against later PRs. Recommended next sequence: prioritize physical mobile validation of deployed 73a behavior and the mobile Home access path (including open/closed foldable states); in parallel, close NF-0402's independent event-identity/acceptance evidence gap before scoping NF-0403. #356 improves automated keyboard traversal coverage but does not outrank mobile device validation or establish shortcuts as a primary feature.

Current documentation PR readback: NewsFlux #347 is OPEN/Draft, base `73a217b6b1a2f40cd24db6255f5f8eca557de5b3`, head `5b85dada62315c9d6936b9f48aee18d3ad9c928e`, 3 commits behind `main`; its only changed file is this report. Static checks, lint, builds, focused Chromium, and other listed checks passed at observation; Exact-source Docker Compose pilot gate failed, and Playwright was still in progress. The failure log could not be read in this environment, so its cause remains unverified. Merge state `UNSTABLE`. Homeserver #38 is OPEN/Draft, base `6bb1394aa7bc96434ae873935e0db4e338335391`, head `a70c12d0b3bdff38929ecd518a5fb4bc0f87a9c5`, 186 commits behind/56 ahead of current `main` `a6ed6ff63de12fd439441ff01efc466c0b50dc8c`; GitHub reports `CLEAN`/mergeable but no checks, which does not prove current-base integration. No document merge or deployment was performed. `DUAL_SYNC=PENDING`.


## PR #357 — fallback de nome de fonte na lista carregada

**Shared event ID:** `2026-12-05/NEWSFLUX/PR357-SOURCE-NAME-FALLBACK`

`CONFIRMED_GITHUB`: PR [#357](https://github.com/jfsdias/NewsFlux/pull/357) está OPEN/Draft, base `e904a61814c8fd6fb7e54df0dc5adedff48f6cc8`, head `7d9fa6d9c37209208d075579519e93b882026108`, dois arquivos alterados (`src/components/Home/HomeEssentials.jsx`, `e2e/mobile-home-essentials.spec.js`). Escopo: nomes de fonte na lista Home Essentials de artigos já carregados; sem estado persistente. A prioridade é nome utilizável do catálogo, fallback para `entry.feed` somente quando seu ID corresponde ao artigo, depois ID; nomes derivados de URL continuam limitados a HTTP(S).

`PR_REPORTED`: diagnóstico sintético pré-fix falhou em 390 e 884 CSS px. ESLint focado e build de produção passaram. Chromium sintético em 390/884 reportou 2 testes passantes por execução, cobrindo precedência do catálogo, IDs iguais/diferentes, URLs seguras/inseguras, nome acessível, navegação por teclado, 260 links e ausência de pedidos/mutações extras; ambas as execuções terminaram com código diferente de zero porque o repórter de inventário exige suíte completa e identificador de execução. Portanto, isto não é PASS do harness completo. CI/harness completo, WebKit, leitor de tela e dispositivo físico continuam pendentes.

Estado `PARTIAL` durante implementação; riscos residuais: dados e viewports sintéticos não demonstram acessibilidade em dispositivo real. Nenhuma merge ou implantação está autorizada ou registrada. [PR #357](https://github.com/jfsdias/NewsFlux/pull/357). Registro sincronizado com o ledger central em `DUAL_SYNC=PENDING` até merge/readback dos PRs documentais #347/#38.


### PR #357 updated head — `96ccd52b8604f4de04f545dc9b144839aeb76919`

`CONFIRMED_GITHUB`: this is the reported new head of open Draft #357; its CI is pending. `PR_REPORTED`: the focused loaded-list checks now report 4/4 passing at 390 and 884 CSS px. The update also covers the source-name summary chip and its accessible presentation. No claim is made that the chip is universally network-free. Physical-device, WebKit and screen-reader gates remain pending. This head update supersedes the earlier #357 head snapshot; no merge/deployment is recorded. `2026-12-05/NEWSFLUX/PR357-SOURCE-NAME-FALLBACK` remains `PARTIAL`.


### PR #357 head update — `1d74c440778124814f52ae30fdead6b1e9820192`

`PR_REPORTED`: the earlier Node 22/24 CI run failed when an additional scenario was not inventoried. The added summary-chip checks are now integrated into existing scenarios without changing the frozen scenario baseline; local inventory verification reports 20/20 and focused Chromium reports 2/2. The PR reports exit 0 for the focused run with the line reporter. These are local/synthetic results, not full CI. `CONFIRMED_GITHUB`: on this exact head, Linter, E2E, Quality and pilot-image workflow runs are currently `in_progress`; Dependabot is skipped. This supersedes the 96ccd52 head snapshot. The chip is covered for text and accessibility; no universal no-network claim is made. Physical-device, WebKit and screen-reader gates remain pending. No merge/deployment; `2026-12-05/NEWSFLUX/PR357-SOURCE-NAME-FALLBACK` remains `PARTIAL`.


### PR #357 — exact-head CI PASS

`CONFIRMED_GITHUB`: head `1d74c440778124814f52ae30fdead6b1e9820192` has successful Linter, Quality, E2E and Article Intelligence pilot-image workflows; Dependabot auto-merge was skipped. The E2E duration was reported as 21m35s. This exact-head CI PASS supersedes the earlier Node 22/24 failure in the previous run, which remains part of the history and was attributed to an extra scenario absent from the frozen inventory. The scenario was subsequently integrated into existing cases without changing that baseline. Physical-device, WebKit and screen-reader checks remain pending. PR #357 remains OPEN/Draft; no merge or deployment. `2026-12-05/NEWSFLUX/PR357-SOURCE-NAME-FALLBACK` remains `PARTIAL` pending the remaining gates.


## 2026-12-06 — PR #357 merged; deploy and physical QA pending

**Shared event ID:** `2026-12-06/NEWSFLUX/PR357-MERGED`

`CONFIRMED_GITHUB`: NewsFlux PR #357 was merged at 2026-12-06T15:13:17Z as merge commit `4966dcf7513bbf862ef9aed3224f359f779ad456`, from head `1d74c440778124814f52ae30fdead6b1e9820192` (base `e904a61814c8fd6fb7e54df0dc5adedff48f6cc8`). On the exact head, Linter, Quality, E2E and Article Intelligence pilot-image workflows succeeded; Dependabot auto-merge was skipped. The 21m35s E2E duration is PR-reported. This supersedes earlier open/Draft and pending-CI snapshots; the previous Node 22/24 failure remains historical.

The product code is merged. Deployment is not confirmed by this event and remains pending; physical-device QA remains pending. WebKit and screen-reader validation also remain pending. No deployment, QA pass, or runtime change is claimed here.

Documentation readback: NewsFlux #347 remains OPEN/Draft at base `73a217b6b1a2f40cd24db6255f5f8eca557de5b3`, head `ef8ded6e7c2cd3bbfad7b2afff5d0d45e4946068`; Home Server #38 remains OPEN/Draft at base `6bb1394aa7bc96434ae873935e0db4e338335391`, head `aa7d3e4898334785dae05346924272f3b7c86823`. These records are still unmerged and no documentary merge was performed. `DUAL_SYNC=PENDING` until both draft records are reviewed, merged with authorization, and read back. Local NF-0402 research artifacts remain unpublished and unchanged.


## 2026-12-06 — operator-reported deployment after PR #357

**Shared event ID:** `2026-12-06/NEWSFLUX/PR357-OPERATOR-DEPLOY`

`OPERATOR_REPORTED` (not independently verified by this record): deployed application SHA `4966dcf7513bbf862ef9aed3224f359f779ad456`; new image `sha256:061902eb41865915498df823c7a1f70665867d3be30525aa42ef7d5a47d2865e`; final manifest SHA `0e3d5d87cfc6b0b26923b7c6527152eef66e37e487da50c11d86160f9a7f6af8`. The operator reports `PROMOTE_READER=PASS` and `SMOKE_READER=PASS`; flags unchanged; Summary unchanged and healthy; Miniflux protected. Physical-device QA remains pending.

This is an operator report, not independent runtime/container verification by PM. No physical-device QA result is claimed. Local NF-0402 research artifacts remain unpublished and unchanged. The records remain in Draft PRs #347 and #38; no documentation merge was performed and `DUAL_SYNC=PENDING`.



## 2026-12-06 — NF-0402 UTF-8 and duplicate-JSON guard

**Shared event ID:** `2026-12-06/NEWSFLUX/NF0402-UTF8-DUPLICATE-JSON-GUARD`

`CONFIRMED_LOCAL`: isolated checkout `/private/tmp/nf0402-independent-eval`, local HEAD `3eb6ca4768281d91e9081cb8c26e2bfb5b17e0e6`. The frozen-input loader now decodes bytes explicitly as UTF-8 after checking the caller-supplied digest, rejecting UTF-16 JSON even when its supplied hash matches. Duplicate JSON members are rejected in nested manifest/evidence objects, and the split-preflight CLI fails closed on a nested duplicate member. The current `blind_packets.py` SHA-256 was independently recomputed as `da1c564c6886526054df5a85a5a3031fe005ed633a5514944cffdef7575034ee`.

`LOCAL_TESTS`: PM reran `python3 -B -m unittest -v test_blind_packets.py` — 9/9 passed; and `node --test adjudication.test.js rehearsal.test.js` — 10/10 passed. Checks used synthetic fixtures only. `BLIND_PACKETS.md` now records the current generator hash, relevant behavior, commands and counts.

This is structural input-integrity evidence only; it does not authenticate freeze authority, establish custody or reviewer independence, validate semantic labels, or permit scoring/promotion. No real data, human review, Miniflux, production access, or product/runtime change. NF-0402 code remains local and unpublished; pre-existing untracked files were preserved. The hard-negative promotion gate stays failed. These three records are in Draft PRs; no documentation merge was performed. `DUAL_SYNC=PENDING`.



## 2026-12-06 — mobile QA diagnostics reported by Terra

**Shared event ID:** `2026-12-06/NEWSFLUX/MOBILE-QA-TERRA-REPORT`

`REPORTED_BY_TERRA`: local QA targeted app SHA prefix `4966dcf` (the merged app SHA is `4966dcf7513bbf862ef9aed3224f359f779ad456`). Synthetic Chromium touch checks at 390 and 884 CSS px: 4/4 reported passing. A separate isolated 260-article observation reported 2/2 passing for source-name, item-count, touch assertions and zero mutations; page errors were recorded. This is narrow synthetic evidence and does not establish general network, accessibility, or physical-device behavior.

WebKit strict checks reported 0/4, with CORS errors reported separately for `/v1/version` and the locale import request; these are separate requests, not a combined `/v1/version/import` endpoint. The cause is undetermined. A separate official sequential-Tab run reported 0/2, also without a determined cause. A strict same-origin WebKit re-execution at 390/884 CSS px reported 0/2 with the same symptoms. One trace shows GET `/v1/version` returned HTTP 200 with `Sec-Fetch-Site: same-origin`; this did not explain the failure. In an isolated run, touch, source-name and zero-mutation interactions were observed before failure, not as a full-pass result. Do not infer a product defect from these diagnostics, but do not mark WebKit as passing. No physical-device QA PASS is reported; device QA remains pending. PM has not independently rerun these Terra-reported diagnostics.

No product or runtime change is made by this record. Current source and central ledger records remain in Draft PRs #347 and #38; no merge was performed. `DUAL_SYNC=PENDING`.



## 2026-12-06 — local WebKit A/B diagnostic reported by Terra

**Shared event ID:** `2026-12-06/NEWSFLUX/WEBKIT-LOCAL-AB-TERRA`

`REPORTED_BY_TERRA`: controlled local WebKit same-origin A/B reported 4/4 for the candidate app SHA `4966dcf7513bbf862ef9aed3224f359f779ad456` and 4/4 for baseline `73a217b6b1a2f40cd24db6255f5f8eca557de5b3`, using fresh contexts at 390 and 884 CSS px. In the reported service-worker modes, `block` had zero uncontrolled registrations and `allow` had one service-worker-controlled case. Touch interaction reported no page errors, failed requests, or mutations.

This diagnostic uses different interception/reload scenarios from the prior failed WebKit runs; it does not resolve their cause. It is local WebKit evidence, not physical Safari validation and not a keyboard-traversal PASS. Physical-device QA remains pending. PM has not independently rerun this diagnostic.

`CONFIRMED_GITHUB`: NewsFlux `main` is `4966dcf7513bbf862ef9aed3224f359f779ad456`, matching the application SHA previously reported by the operator as deployed. This readback does not establish a new deployment; none is claimed here. The source and central ledger entries remain in Draft PRs #347 and #38. No merge or `STATUS.md` change was made. `DUAL_SYNC=PENDING`.



## 2026-12-06 — NF-0904 PR #358: mobile-first regression coverage

**Shared event ID:** `2026-12-06/NEWSFLUX/NF0904-PR358-MOBILE-TESTS`

`CONFIRMED_GITHUB`: NewsFlux PR [#358](https://github.com/jfsdias/NewsFlux/pull/358) is OPEN/Draft, base `4966dcf7513bbf862ef9aed3224f359f779ad456`, head `8825745812491279da0c6130893c2602480879f4`. The change is test-only in `e2e/nf-0904-your-reading.spec.js`; it changes no product behavior, ranking, storage, runtime, or flags.

`PR_REPORTED`: four existing focused Chromium scenarios pass at 390×844 and 884×1104, covering learning-off and empty states, no horizontal overflow, no synthetic Miniflux mutations, and requests observed from initial load. Learning-off makes no reading-signals calls; enabled/opened views use only GETs to the synthetic reading-signals service. The PR reports inventory 20/20, focused ESLint/Prettier, and production build passing. No real user data was used.

`CONFIRMED_GITHUB`: exact-head CI currently has Quality, Linter, E2E and Article Intelligence pilot-image workflows `in_progress`; Dependabot auto-merge is skipped. WebKit and physical mobile/foldable validation remain pending. The synthetic results establish neither a physical-device PASS nor 14-day owner validation.

### Roadmap reconciliation

PR #330 already merged the NF-0904 “Your reading” transparency page; its per-source display ordering is a transparency-table presentation, not the Home “For you” story ranking. The public roadmap task list still labels NF-0904 `IN_PROGRESS` despite #330 being merged; that snapshot was last reconciled 2026-11-29. NF-0905 (Home “For you” weighting) remains `PLANNED`. The 14-day owner-validation wording gates any ranking/influence of affinity, not delivery of the NF-0904 transparency page. No real signals or runtime data were inspected in this reconciliation, so no owner validation is claimed.

The approved signal contract remains opt-in and aggregate-only: per-source daily impressions, opens, read-to-end, and stars; no titles, URLs, article text, or per-entry server history; Miniflux remains source of truth and is not written by learning. Unseen bulk-read is not a preference signal. This PR changes only synthetic test coverage. These source and central-ledger entries remain in Draft PRs #347 and #38; no merge was performed. `DUAL_SYNC=PENDING`.



## 2026-12-06 — owner direction: one consolidated physical mobile round after the mobile roadmap wave

**Shared event ID:** `2026-12-06/NEWSFLUX/OWNER-MOBILE-QA-ONE-ROUND`

`OWNER_DECISION` (recorded by the PM): proceed with the authorized mobile-relevant roadmap work, then run one consolidated physical QA round across the completed wave. This is a sequencing decision, not a blanket waiver: each change still needs its own scope, code/CI/harness gates and independent review; merge, deployment and upstream synchronization require their separate authorization. No ranking activation or real-corpus use is authorized by this plan.

### Roadmap reconciliation and dependencies

- The main `tasks/todo.md` snapshot is last reconciled 2026-11-29. It still marks NF-0904 `IN_PROGRESS`, although PR #330 merged the “Your reading” transparency page on 2026-11-29. PR #358 is a separate test-only draft. NF-0005's simulated S0 smoke is complete; physical iPhone/PWA/Fold verification remains an `EVIDENCE_GAP`.
- NF-0401/0402 Story identity and related-coverage work precede NF-0403 group UX. Drafts #350/#351 remain synthetic research; their premises are not independent labels and the hard-negative promotion gate remains failed. Do not include Story ranking or corpus evaluation in this round.
- NF-0904 transparency precedes planned NF-0905 Home “For you” weighting. The 14-day owner-validation requirement gates ranking/influence of affinity, not delivery of the transparency page. NF-0906 depends on NF-E05 Story Groups. No ranking, real signals, or corpus is part of this physical QA plan.
- Mobile UI/PWA checks reuse the existing [QA Charter](https://github.com/jfsdias/NewsFlux/blob/main/docs/qa/QA_CHARTER.md), [QA report template](https://github.com/jfsdias/NewsFlux/blob/main/docs/qa/QA_REPORT_TEMPLATE.md), [device-matrix method](https://github.com/jfsdias/NewsFlux/blob/main/tests/aux/device-matrix/README.md), and [S0 simulated-smoke record](https://github.com/jfsdias/NewsFlux/blob/main/docs/qa/S0_SIMULATED_SMOKE_2026-11-26.md). The existing viewport profiles are derived/emulated; measure hardware rather than treating those dimensions as physical evidence.

### Consolidated physical run

Use an owner-approved, isolated build and synthetic fixture/service only. The exact candidate SHA and test environment must be selected at run time; no deployment or live account is presumed.

| Profile | Required journeys |
| --- | --- |
| iPhone, Safari | Cold launch/reload; Home and Essentials; loaded-articles sheet; open/close Reader; Settings/Sources; “Your reading” learning-off and empty states; VoiceOver and text-size/zoom smoke. |
| Same iPhone, installed PWA | Install/open, cold launch, resume after backgrounding, navigation and Reader; service-worker update/offline checks when the candidate changes PWA behavior. |
| Fold, closed | Home/Essentials first screen and scroll; loaded-articles sheet; Reader open/close; touch targets, reachability and no overflow. |
| Same Fold, open | Repeat core Home/Reader journeys; verify layout and single-pane behavior; close/open transition without lost context, clipping or accidental actions. |

Across profiles, check visible source labels, scroll and tap behavior, empty/error recovery, accessibility names, orientation/layout stability, and the tested color modes. When the approved candidate includes learning UI, learning-off must make no reading-signals requests; any enabled-state check must use only a synthetic service, GET-only reads, and zero Miniflux writes. Do not enable real-data ranking or inspect real feeds.

Record actual device/model, OS and browser/PWA versions, exact app/build SHA, date, test fixture, display mode, orientation, measured CSS `innerWidth/innerHeight`, DPR, color scheme, text scaling, scenario, expected/observed result, and sanitized screenshot/video/log artifact paths with hashes. Capture page/console errors, failed requests, request methods and mutation counts. An independent reviewer who did not implement the tested changes must attempt to falsify the result.

- **PASS:** every declared scenario passes on its named device/profile and exact SHA; no unexpected overflow, inaccessible or unreachable controls, crashes, unexplained errors, unintended requests or mutations.
- **FAIL:** any required expectation fails or an unintended write/activation occurs. Keep the failure scoped to its device, flow and SHA; fix and rerun the affected gate.
- **BLOCKED / insufficient evidence:** no exact candidate SHA, approved synthetic environment, device, or required reviewer; never count this as a pass.
- Report only the hardware, OS, browser, mode and flows actually tested. The existing WebKit diagnostics remain distinct historical evidence with unresolved causes; neither emulation nor a prior local pass substitutes for this round.

No physical round has been run by this record. Physical-device validation remains pending; the roadmap decision does not assert `QA_PASSED` or authorize merge, deployment, upstream work, ranking, or access to real data. Source and central records remain in Draft PRs #347 and #38; `DUAL_SYNC=PENDING`.



## 2026-12-06 — PR #359 fixes loaded-article sheet over Reader

**Shared event ID:** `2026-12-06/NEWSFLUX/PR359-SHEET-READER-CLOSURE`

`CONFIRMED_GITHUB`: NewsFlux PR [#359](https://github.com/jfsdias/NewsFlux/pull/359) is OPEN/Draft, base `4966dcf7513bbf862ef9aed3224f359f779ad456`, head `d608e798e9ca16a5a6105102cab1e1416717c217`. Scope is the loaded-article sheet and Reader navigation in `HomeEssentials.jsx`, `HomeSheet.jsx`, `AccessibleModal.jsx` and the existing mobile Home E2E spec. It closes the sheet for internal article navigation, returns focus to Reader after the close transition, and retains trigger-focus restoration on ordinary dismissal; modified and external links retain their behavior. No ranking, storage, flags or runtime deployment change.

`PR_REPORTED`: before the fix, synthetic touch reproduction failed at 390 and 884 CSS px because the sheet remained above the Reader and intercepted controls. Afterward, focused Chromium reports 2/2 at those widths, covering touch-to-Reader/back, Reader focus, reopening and ordinary dismissal, modified/external link behavior, external network blocked and zero synthetic Miniflux mutations. Production build, focused ESLint/Prettier and 23 inventory/modal tests are also reported passing.

`TERRA_REPORTED`: exact-head local WebKit diagnostic reports 2/2 at 390×844 and 884×1104 in clean same-origin contexts with service workers blocked. The flow covers touch from sheet to focused Reader, return Home, reopen and close the sheet, and focus restoration to its trigger; it reports zero page errors and zero synthetic Miniflux mutations. No physical device was used. This local WebKit result does not certify physical iPhone Safari or close the final device gate.

`CONFIRMED_GITHUB`: exact-head CI on #359 completed successfully for Linter, Quality, Article Intelligence pilot-image and E2E; Dependabot auto-merge was skipped. Exact-head CI on test-only PR #358 (`8825745812491279da0c6130893c2602480879f4`) also completed successfully for those same four workflows; Dependabot was skipped. Both PRs remain OPEN/Draft. These results are automated evidence only.

The owner-directed consolidated physical mobile round remains pending until the authorized mobile roadmap wave is ready and an exact candidate/build is selected. WebKit/physical iPhone Safari, installed-PWA and Fold results are not implied by CI or Chromium. The round does not authorize merge, deployment or upstream synchronization. No physical QA PASS or new deployment is claimed. `DUAL_SYNC=PENDING`.

## 2026-12-06 follow-up — roadmap reconciliation and foldable card continuity

**Shared event ID:** `2026-12-06/NEWSFLUX/ROADMAP-MOBILE-360-361`

`CONFIRMED_GITHUB`: PR #360 is OPEN/Draft, base `4966dcf7513bbf862ef9aed3224f359f779ad456`, head `b2c9df41b967be10ea25fa98c0c23cc2c291d77a`, one changed file (`tasks/todo.md`). It records #330 as delivered NF-0904, retains the 14-day owner-validation gate before NF-0905 affinity ranking, leaves NF-0402/0403 acceptance open, and keeps the final physical round pending. `CONFIRMED_GITHUB` exact-head CI readback: Linter, Quality, Article Intelligence pilot-image and E2E succeeded; Dependabot auto-merge was skipped. No merge or deploy.

`CONFIRMED_GITHUB`: PR #361 is OPEN/Draft, base `4966dcf7513bbf862ef9aed3224f359f779ad456`, head `cd0adbf40eae9d21d360839d1a2a1e19224b8e31`; scope is `ArticleList.jsx` card-row initial virtualizer estimate plus `list-continuity.spec.js`. At this exact-head readback, Linter, Quality and Article Intelligence pilot-image succeeded; Linter, Quality, Article Intelligence pilot-image and E2E all succeeded; Dependabot auto-merge was skipped.

`TERRA_REPORTED` (local synthetic validation for #361): the original phone↔fold reproduction passed 5/5 after setting a 250 px initial estimate for card rows; deep text-only/image-card transitions passed 4/4 in both directions; other list/column layouts passed 2/2; persistent regression passed 3/3; frozen inventory 20/20; focused lint, formatting and build passed. No simulated read mutations were reported.

`TERRA_REPORTED` (same-origin WebKit A/B): the 8-case matrix reported anchor preservation in 8/8 on base `4966dcf7513bbf862ef9aed3224f359f779ad456` and 8/8 on #361 head `cd0adbf40eae9d21d360839d1a2a1e19224b8e31`; zero Miniflux mutations were reported on both. In a separate strict run, all 8/8 cases failed on both revisions. The traces showed ResizeObserver activity and programmatic scrolls during failures; neither the cause nor a regression attributable to #361 is established. These are browser observations, not physical-device QA or a strict WebKit PASS.

`TERRA_REPORTED` diagnostic: the complete diagnostic set ran 4/4 on each revision: base `4966dcf7513bbf862ef9aed3224f359f779ad456` and #361 head `cd0adbf40eae9d21d360839d1a2a1e19224b8e31`. In the list case, the warning was observed while opening on both revisions. In the card case, the warning was also observed on both; on the head it appeared before resize. The column case had zero warnings in this round. Separately, a minimal standalone fixture reproduced the WebKit warning text; that fixture result is distinct from the complete per-revision diagnostics. The warning's origin in the product remains unknown. These observations establish neither the cause of the position jump nor a fix.

`TERRA_REPORTED` instrumentation: same-origin WebKit card/list diagnostics ran 4/4 on each revision (base `4966dcf7513bbf862ef9aed3224f359f779ad456` and #361 head `cd0adbf40eae9d21d360839d1a2a1e19224b8e31`) with zero mutations reported. Arco and Virtua callbacks were observed near the warning, without attribution; timing may vary. This does not establish product behavior or cause.

`TERRA_REPORTED` selective head experiment on #361: 6/6 cases preserved the anchor with zero mutations. Deferring Arco preserved the warnings; deferring callbacks associated with Virtua removed the warnings but changed card offset. These interventions are not equivalent; the result is an indication only and establishes neither definitive cause nor a fix.

The root cause of the intermittent position jump is not conclusively established. The 250 px estimate does not prove preservation for all card heights or devices. Exact-head CI for #358–#361 is confirmed PASS for Linter, Quality, Article Intelligence pilot-image and E2E (Dependabot auto-merge skipped); strict WebKit did not pass as noted above. Physical foldable, visual/performance and long-list diversity checks remain pending. The owner-directed single consolidated physical round remains a separate gate after the authorized mobile roadmap wave. No merge, deployment or upstream sync is authorized. `DUAL_SYNC=PENDING`.

## Candidate-preparation checkpoint — 2026-12-06 (not approval)

`CONFIRMED_GITHUB`: PRs #358–#361 remain OPEN/Draft at exact heads `8825745812491279da0c6130893c2602480879f4`, `d608e798e9ca16a5a6105102cab1e1416717c217`, `b2c9df41b967be10ea25fa98c0c23cc2c291d77a`, and `cd0adbf40eae9d21d360839d1a2a1e19224b8e31`, all based on deployed/source baseline `4966dcf7513bbf862ef9aed3224f359f779ad456`. Current exact-head workflow readback: Linter, Quality, Article Intelligence pilot-image and E2E succeeded on all four; Dependabot auto-merge was skipped. Automated checks do not satisfy the physical-device gate.

`CONFIRMED_GITHUB`: governed release wrapper `ops/deploy/release-governance/ai-functional-release.sh` has Git blob `be64f59fc7c414e19b9a308087ac2e1aaebacefd` at baseline and all four heads; SHA-256 of its baseline content is `97d3538b32589397fd71ad93f4b4e980e9c9ad5a24b21b1a6713d1dc51faa528`. Release engine `ops/deploy/release-governance/release.py` has Git blob `d48e3818ddc330b44ec47411157aa38c302c2ae2` across those same refs; baseline content SHA-256 is `2ad2da0fd4a480511925bfce2083f342a197a4897358793167803ad2a2e8a3a4`. This confirms source-file identity across the inspected refs only; it is not evidence of a live preflight, promotion, or runtime state.

`TERRA_REPORTED`: local integration candidate tree `84f86391a462a9fd921e9db81a59376b36dc1d4b`; 8/8 audited blobs reportedly match the corresponding heads, 7/7 Chromium scenarios, inventory/modal 23/23, and local build/lint/format passed. This remains a reported local candidate; integrated Terra validation is still pending, so candidate approval is not claimed.

The owner-directed consolidated physical round remains pending. The recorded strict WebKit run failed 8/8 on both base and head; the separate A/B matrix result does not replace that strict result or physical device QA. No merge, release, deployment or upstream sync is authorized here. `RELEASE_APPROVAL=PENDING_INTEGRATED_TERRA_VALIDATION_AND_PHYSICAL_QA`; `DUAL_SYNC=PENDING`.

## 2026-12-06 — mobile roadmap merges and Reader-only command preparation

**Shared event ID:** `2026-12-06/NEWSFLUX/MOBILE-ROADMAP-MERGES-READER-PREP`

`COORDINATOR_REPORTED_OWNER_AUTHORIZATION`: the coordinating PM reports owner authorization for the four scoped mobile roadmap PR merges recorded below. This is distinct from deployment authorization or confirmation; this PM did not run any production command.

`CONFIRMED_GITHUB`: PR #358 merged as `3b6b6f5157a493435de0103c4acbea447afc47c4`; #359 as `25032bafdad25a5c8f33a7b45726110e1d27e2f5`; #360 as `f31384e499a08d86241e119ccf715a06b3c6dd60`; and #361 as `023ed2862f85b8dc7f30acbf49fa626bb59c2a3f`. GitHub readback confirms current NewsFlux `main` is `023ed2862f85b8dc7f30acbf49fa626bb59c2a3f`, whose tree is `84f86391a462a9fd921e9db81a59376b36dc1d4b`, equal to the previously reported integrated local candidate tree. This confirms tree identity, not independent rerunning of its local tests or physical-device acceptance.

The prior candidate-preparation note said integrated Terra validation was pending. This GitHub tree readback supersedes that integration-status statement: the merged `main` tree now matches the reported integrated tree. The earlier evidence remains `TERRA_REPORTED`: 8/8 audited blobs, Chromium 7/7, inventory/modal 23/23, and local build/lint/format PASS.

`OPERATOR_REPORTED`: an exact-SHA Reader-only command is prepared for `023ed2862f85b8dc7f30acbf49fa626bb59c2a3f`, with preflight for image identity, source revision and wrapper identity. The operator will perform the deployment. This record does not say the command was run, the preflight passed, or that deployment occurred.

The owner-directed consolidated physical QA round remains pending; no device PASS is claimed. The draft documentation PRs #347 and #38 remain OPEN/Draft and unmerged. No `STATUS.md` edit was made. `DUAL_SYNC=PENDING`.

## 2026-12-06 — operator-reported Reader deployment at main #361

**Shared event ID:** `2026-12-06/NEWSFLUX/DEPLOY-023ed2862f85`

**Evidence class:** `OPERATOR_REPORTED`; this record is not independent runtime verification.

The operator reports deploying Reader source SHA `023ed2862f85b8dc7f30acbf49fa626bb59c2a3f`. Reported preflight, build, promotion and smoke: PASS. Reported new image: `sha256:8c8931ced3d66dc7a94d564f70868bf3800104ff369ef9fd0c7295d627aba33e`; previous image: `sha256:061902eb41865915498df823c7a1f70665867d3be30525aa42ef7d5a47d2865e`; final manifest: `2568da90aa0dade357db2c1f107e58834e336406b188520cfce9154968095546`. The operator reports feature flags unchanged, Summary healthy and unchanged, and Miniflux protected.

The owner-directed consolidated physical QA round remains pending; this deployment report does not include physical-device evidence or a device PASS. No independent live runtime inspection or production command by PM is claimed. The source and ledger records remain in Draft PRs #347 and #38. No `STATUS.md` change or documentation merge was made. `DUAL_SYNC=PENDING`.
