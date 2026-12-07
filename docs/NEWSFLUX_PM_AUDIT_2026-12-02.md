# NewsFlux PM continuity audit — 2026-12-02

- **Shared event ID:** `2026-12-02/NEWSFLUX/PM-CONTINUITY-AUDIT`
- **Status:** read-only project and governance audit; documentation-only Draft PR.
- **Authorization:** task-scoped documentation branch and Draft PR only. No merge or production action.

## Confirmed repository and PR state

Home Server project mapping: project `apps/news`; technical source `jfsdias/NewsFlux`; upstream `electh/ReactFlux`. The project instructions in the ChatGPT mirror refer to ReactFlux as the repository, which conflicts with the canonical Home Server mapping; current work uses NewsFlux as the fork and ReactFlux as upstream.

GitHub API readback confirms:

| PR  | Scope                                  | State  | Merge commit                               |
| --- | -------------------------------------- | ------ | ------------------------------------------ |
| #9  | Phase 2B.2B R2                         | merged | `17ec87d2128ed5a246c7a3ca15efd4f4d14a4d5d` |
| #10 | Phase 2B.2B R3 article scroll underlay | merged | `80b9de558de8c8f8de04f973e248dae553e15478` |
| #11 | dedicated upstream sync                | merged | `cef9d8faf543d297e3393b1de314c57b01d99af9` |
| #12 | Phase 2B.2C-01 rounded editorial cards | merged | `47e44158e0adad8c2d85c907569b620473685d62` |

Commit `fc3d110b1363552255d134a89e94d134d7791959` exists and merges PR #343. The coordinating PM reports this as current HEAD and reports zero open PRs during an ongoing audit; independently verify the current ref and open-PR list before treating them as confirmed.

## Production and roadmap status

Production parity is **UNVERIFIED**. The Home Server ledger's latest NewsFlux production entry available to this audit is operator-reported Reader deployment on 2026-11-27 at `68a936d2479b0fa4f4d17e31376c00b83028025a`, image `sha256:6260fea7…026d`; device/owner confirmation was pending. Current production SHA and service health remain unverified.

The confirmed merge sequence is #9 → #10 → #11 → #12 (2B.2C-01). This audit does not establish 2B.2C-02/03, Phase 2C, or Phase 2D completion. Preserve separate design, upstream-sync, and functional PRs; retain mark-all-read regression gates.

## Gates and recording

- No production, Miniflux, container, Compose, or persistent product change is claimed.
- No PR merge is authorized.
- PR #9's original description recorded real-device validation/screenshots as pending; merged status does not prove subsequent completion.
- Shared ledger record: `2026-12-02/NEWSFLUX/PM-CONTINUITY-AUDIT` in `private-ledger-repository/ledger/changes/2026-12-02-newsflux-pm-continuity-audit.md`.
- `NEXT_GATE`: reconcile current main/open-PR state, remaining 2B.2C scope, and production identity/health evidence.
- `DUAL_SYNC=PENDING` until both records are merged/committed and independently read back.

## Addendum — live read-only and REA evidence

**Shared event ID:** `2026-12-02/NEWSFLUX/PM-CONTINUITY-AUDIT`

The coordinating PM reports these observations from the subsequent live audit session; this record does not independently reproduce the host session:

- SSH authentication to the server succeeded. A Docker permission check was denied for that account; this establishes neither Docker access nor elevated permissions.
- Read-only HTTP requests returned 200 at the root, `/all`, and the manifest endpoint; a requested nonexistent resource returned 404.
- The authenticated Home view showed an update-ready notice. Opening About showed a session/version incompatibility with the version served; cause is unknown.
- The audit performed reads only and no intentional write actions. Whether automatic telemetry or other background writes occurred is unknown.
- Production SHA and service health were not verified. HTTP/UI observations do not establish deployed source SHA, container identity, or health.
- REA produced partial static evidence for the FreshRSS web artifact; no runtime observation was collected. Static evidence does not establish live behavior or production identity.
- No private titles or user data are included. No production or persistent application mutation is claimed. Keep production parity and health `UNVERIFIED`.

Additional session observations reported by the coordinating PM: the original tab reappeared in Home without a warning; cause is unknown and the auditor did not reload it. A private window remained loading for more than 10 seconds without completing. `sw.js` returned HTTP 200; no `Cache-Control` value was observed. These observations do not establish a fix, persistence, or cause.

### REA static review details (partial)

The coordinating PM reports partial static analysis of the FreshRSS artifact identifying saved-search configuration scoped per user, boolean composition of search criteria, mutating rule behavior guarded by gates, and extension points through hooks. These are static findings only; coverage is partial, and no runtime behavior or production configuration was observed. No implementation or modification was performed.

### Subsequent authorized reload

The coordinating PM reports that an explicitly authorized reload of the authenticated tab opened Home normally, without a warning or error. The cause of the earlier session/version incompatibility remains unknown; the reload does not establish its cause or whether it will recur.

## Addendum — user device-priority update

**Shared event ID:** `2026-12-02/NEWSFLUX/PM-CONTINUITY-AUDIT`

The coordinating PM reports the user's current design/QA priority as mobile foldable devices designated “Z Fold 8,” “iPhone Duo,” and “iPhone Air.” These are user-reported device designations; model specifications and device identities have not been independently verified. No viewport dimensions, pixel density, browser/device rendering behavior, or device-specific test results are established by this priority update. Keep viewport details unknown until measured. Recommendations and QA outcomes are pending the coordinating PM's forthcoming results. No implementation or merge is authorized by this addendum.

## Addendum — device models, QA states, and viewport evidence

**Shared event ID:** `2026-12-02/NEWSFLUX/PM-CONTINUITY-AUDIT`

This addendum supersedes the earlier statement that the device specifications were unverified: official manufacturer pages were checked and confirm the named product models/designations Galaxy Z Fold8, iPhone Duo, and iPhone Air. Sources: [Samsung Galaxy Z Fold8 official announcement](https://news.samsung.com/global/samsung-galaxy-z-fold8-ultra-fold8-and-flip8foldables-perfected-for-every-way-of-living), [Apple iPhone Duo technical specifications](https://www.apple.com/iphone-duo/specs/), and [Apple iPhone Air technical specifications](https://www.apple.com/iphone-air/specs/).

The user explicitly prioritizes mobile QA, with the Z Fold8 and iPhone Duo tested in both open and closed states; iPhone Air is also a priority device. This is a test-priority statement, not evidence that physical devices were available or tested. Manufacturer panel dimensions/resolutions are physical hardware specifications and must not be treated as CSS viewport sizes. No CSS viewport measurements are established in this record.

Recommended QA evidence for the forthcoming device pass:

- Capture actual browser CSS viewport width/height for every tested state, and record device pixel ratio separately. Do not derive CSS viewport from physical panel pixels or diagonal size.
- Test folded/closed and unfolded/open modes separately on each foldable, including navigation, reading/list scrolling, overlays, controls, orientation changes, keyboard interaction, and transitions between states.
- Test iPhone Air as the narrow mobile baseline, with portrait and landscape behavior captured from the running browser.
- Record device/OS/browser, viewport CSS pixels, DPR, state/orientation, route/scenario, screenshot, observed result, and any failure. Do not claim device QA PASS until the corresponding physical-device evidence exists.

No viewport value, physical-device QA result, implementation, or merge is claimed by this addendum.

## Addendum — image-loading research and QA proposal

**Shared event ID:** `2026-12-02/NEWSFLUX/PM-CONTINUITY-AUDIT`

The coordinating PM reports a comparative static research finding: NetNewsWire selects image behavior according to its display mode and tries candidate images. In NewsFlux, article imagery uses lazy loading and aspect-ratio handling. Upstream coverage of NewsFlux fallback behavior has not been established; do not assume that a candidate-image fallback or equivalent retry exists.

Proposed QA scenario for the prioritized mobile devices and fold states:

1. Exercise an article with a valid lead image, an absent lead image, a broken/unavailable candidate followed by another candidate, and a text-only item.
2. Observe loading, fallback, crop/aspect ratio, layout stability, and scroll behavior in NewsFlux; compare expected behavior by display mode against the reported NetNewsWire model.
3. Repeat on physical devices when available, using actual browser CSS viewport measurements and recording DPR separately; for foldables test open and closed states and transition between them.
4. Capture the exact result and screenshots per case. Treat missing candidates/fallback logic as an open question until behavior is directly observed or source coverage is complete.

The coordinating PM reports that an offline harness attempt failed without producing a usable result. This is `NO_RESULT`, not PASS or FAIL evidence for product behavior. No viewport QA PASS, physical-device PASS, or upstream fallback coverage is claimed. No implementation or merge is authorized by this addendum.

## Addendum — user-reported Docker metadata

**Shared event ID:** `2026-12-02/NEWSFLUX/PM-CONTINUITY-AUDIT`

The user supplied the following `docker inspect` output for `/newsflux`; it is recorded as `REPORTED`, not independently collected or verified by this PM:

- Container state: `running`.
- Image ID: `sha256:3b19f56d66e0ecc6aad569a399cc12df41fd8544ec6d964fb57e4ee4b588ce7f`.
- Started at: `2026-12-01T00:25:10.819605018Z`.
- Image label revision: `45963b0d041a66750a0060bbbb372344c38a533c`.
- Health metadata: `not-configured` (no configured Docker healthcheck was reported). This is not a health PASS and does not establish application health.

The label is image metadata only; it is not independent proof that the deployed image was built from or matches the source commit. Runtime source parity and service health remain unverified. No additional Docker action or production change was performed by this PM.

## Addendum — GitHub source comparison for reported image revision

**Shared event ID:** `2026-12-02/NEWSFLUX/PM-CONTINUITY-AUDIT`

GitHub comparison of reported image-label revision `45963b0d041a66750a0060bbbb372344c38a533c` to NewsFlux `main` at `fc3d110b1363552255d134a89e94d134d7791959` was independently read through the GitHub API: `main` is ahead by 2 commits, with 0 commits behind. The only changed paths in the comparison are `ops/deploy/reading-signals/deploy.sh` and `services/reading_signals/tests/test_deploy_script.py`; no frontend paths changed. This is a source history comparison, not proof that the reported image was built from the label revision or that production currently runs that image.

The two-commit difference includes PR #343's deploy-script safeguard: reapplying an already-running reading-signals image keeps the recorded rollback target for a future release. It does not retroactively restore or repair a rollback target overwritten by an earlier application. The image label remains user-reported metadata, and Docker health metadata remains `not-configured`; neither establishes complete application health. A single HTTP 200 response is only a point observation and is not a full health validation.

## Addendum — static article-image fallback finding

**Shared event ID:** `2026-12-02/NEWSFLUX/PM-CONTINUITY-AUDIT`

The coordinating PM reports a confirmed static code finding: `ArticleCard` hides its cover image after the first candidate fails, while `ArticleGridCard` tries subsequent candidates. An existing grid fixture exercises the latter behavior. This finding describes source behavior and fixture coverage only; it has not been reproduced in a browser and does not establish how often the issue occurs in real use.

The mobile harness build was interrupted and yielded no result. There is no mobile/browser QA PASS from this attempt. A narrowly isolated implementation is under investigation; no implementation change or merge is claimed here.

## Addendum — PR #345 list-card cover fallback

**Shared event ID:** `2026-12-02/NEWSFLUX/PM-CONTINUITY-AUDIT`

GitHub readback confirms NewsFlux PR [#345](https://github.com/jfsdias/NewsFlux/pull/345) is OPEN and Draft, based on `fc3d110b1363552255d134a89e94d134d7791959`, currently headed at `f510e3e0477133400909322ecb3b3dfbde7ca86e`. The head may change; recheck it before any later gate. The PR scope is list-card cover fallback. Its description reports a local synthetic reproduction and Chromium harness at 884×1104 covering fallback to the next candidate, exhaustion hiding the image, and state reset for the next entry. It also reports the test suite, targeted lint, and production build passing. These validation results are reported in the PR description; CI was still in progress at this audit.

The real-device gate remains PENDING; no physical-device verification is reported. The synthetic viewport is a harness setting and does not establish a device CSS viewport or physical-device QA PASS. No merge or deployment occurred or is authorized by this record. Recheck current head, CI, and device evidence before any merge-readiness decision.

## Addendum — PR #345 integrated browser harness update

**Shared event ID:** `2026-12-02/NEWSFLUX/PM-CONTINUITY-AUDIT`

This update supersedes the earlier PR #345 head and harness description. GitHub readback confirms the current Draft PR #345 head is `e59725052106c11f13abced0447d1909239cd73c` on base `fc3d110b1363552255d134a89e94d134d7791959`; the head remains subject to change. The scope remains list-card cover fallback. The PR description reports that the isolated browser test is now integrated with Playwright and Vite and is invoked by the E2E workflow.

The reported Chromium harness at 884×1104 covers fallback from a broken first image to a valid next candidate, candidate exhaustion (image removed), reset when switching entries or candidates, and retry after remount. The PR description reports the integrated test fails on the base and passes with the fix; `pnpm run test`, targeted ESLint, and production build are also reported passing. These are PR-reported engineering/harness results. CI remains in progress, and the real-device gate remains PENDING. The 884×1104 value is a synthetic harness viewport, not a physical-device CSS viewport measurement.

No merge or deployment occurred or is authorized by this record. Recheck the PR head, CI, and physical-device evidence before any later readiness decision.

## Addendum — live GitHub E2E job progress for PR #345

**Shared event ID:** `2026-12-02/NEWSFLUX/PM-CONTINUITY-AUDIT`

GitHub Actions readback for PR #345 head `e59725052106c11f13abced0447d1909239cd73c` (run `46961630193`) confirms the workflow is still `in_progress`. Within the Playwright scenarios job, the step **Test list cover fallback** completed successfully; the following **Run the e2e scenarios** step is still in progress. This verifies the dedicated fallback step on this head only; it is not a completed E2E workflow or a physical-device gate. Do not report the overall CI suite as complete or PASS yet.

## Addendum — authorized merge policy and PR #345 code merge

**Shared event ID:** `2026-12-02/NEWSFLUX/PM-CONTINUITY-AUDIT`

The user explicitly authorized merging the approved NewsFlux code change after accepting CI and synthetic-browser qualification as sufficient for merge. The user also made physical-device testing a required gate before any deployment and will perform deployment; no deployment or runtime operation is authorized to this PM by that instruction.

GitHub confirms PR [#345](https://github.com/jfsdias/NewsFlux/pull/345) merged at `2026-12-02T21:45:57Z`, merge commit `5d3584e786a1096e37922972a9b561435d03d67c`, from head `e59725052106c11f13abced0447d1909239cd73c`. The merge commit is current NewsFlux `main` in this readback. GitHub Actions for that exact head reported the integrated Playwright cover-fallback workflow, tests, builds, lint/static checks, and simulation/pilot gates passing; selected workflow jobs were skipped. This validates the synthetic Chromium scenario only; physical-device QA remains pending before deployment.

**Historical snapshot, superseded by the final reconciliation addendum below:** At an earlier read, Private ledger repository PR #37 and NewsFlux PR #344 were still Draft, and PR #344's Static checks and lint had failed because its audit Markdown was not Prettier-formatted. Other listed test/build/browser jobs passed at that time. The source record and central ledger were subsequently corrected and merged as recorded below.

## Addendum — docs PR base synchronization and check rerun

**Shared event ID:** `2026-12-02/NEWSFLUX/PM-CONTINUITY-AUDIT`

After PR #345 merged to NewsFlux `main` at `5d3584e786a1096e37922972a9b561435d03d67c`, the first #344 Exact-source Docker Compose pilot gate failed at its source-identity preflight: the PR still recorded base `fc3d110b1363552255d134a89e94d134d7791959`, while live `main` had advanced to `5d3584e786a1096e37922972a9b561435d03d67c`. The gate stopped before building or starting the isolated pilot; subsequent pilot steps were skipped. This was a stale-base identity failure, not evidence of a runtime or product defect.

The NewsFlux docs task branch was then updated from current `main` with GitHub's non-force branch update; no change was made to `main`. The branch now includes #345's merge commit as its base, and GitHub restarted checks for the synchronized branch. Read the exact current PR head from GitHub before any merge. Keep #344 and #37 unmerged until the current source branch is reconciled and relevant checks show no failure. #345's physical-device gate remains required before deployment; no deploy was performed by this PM.

## Addendum — final documentation merge readback

**Shared event ID:** `2026-12-02/NEWSFLUX/PM-CONTINUITY-AUDIT`

The subsequent check and merge readback supersedes earlier open-Draft status: NewsFlux PR [#344](https://github.com/jfsdias/NewsFlux/pull/344) merged at `2026-12-02T21:58:28Z`, squash commit `45dcfb8cf4224659a367d8a35d174701b223c3c4`, from head `79978fe4e7958c124a68cd3b8ae38aa9e06e4920`, based on `5d3584e786a1096e37922972a9b561435d03d67c`. Its only changed file was this audit document. Static checks, lint, and Exact-source Docker Compose pilot gate including source identity passed. The docs PR's Playwright scenarios check remained pending at merge; it was not treated as a required docs gate because code PR #345 had already passed the accepted CI and synthetic-browser gates. No failure was ignored.

Private ledger repository PR PR #37 in the private ledger repository then merged at `2026-12-02T21:59:57Z`, squash commit `aee666d952e462e8a2fb9f40ffeed1f7ed986cbc`, from head `7c43c70e8e1cabfdc1152c400c8fc7172d7f7ecb`. Both records use the shared event ID above. Their main-branch readbacks confirm the source and central entries are present; `DUAL_SYNC=COMPLETE` for this audit record. This describes documentation synchronization only. Physical-device QA is still required before deployment, and no production deployment or runtime change was performed by this PM.
