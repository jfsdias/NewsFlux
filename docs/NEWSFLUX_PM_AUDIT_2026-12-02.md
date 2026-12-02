# NewsFlux PM continuity audit — 2026-12-02

- **Shared event ID:** `2026-12-02/NEWSFLUX/PM-CONTINUITY-AUDIT`
- **Status:** read-only project and governance audit; documentation-only Draft PR.
- **Authorization:** task-scoped documentation branch and Draft PR only. No merge or production action.

## Confirmed repository and PR state

Home Server project mapping: project `apps/news`; technical source `jfsdias/NewsFlux`; upstream `electh/ReactFlux`. The project instructions in the ChatGPT mirror refer to ReactFlux as the repository, which conflicts with the canonical Home Server mapping; current work uses NewsFlux as the fork and ReactFlux as upstream.

GitHub API readback confirms:

| PR | Scope | State | Merge commit |
|---|---|---|---|
| #9 | Phase 2B.2B R2 | merged | `17ec87d2128ed5a246c7a3ca15efd4f4d14a4d5d` |
| #10 | Phase 2B.2B R3 article scroll underlay | merged | `80b9de558de8c8f8de04f973e248dae553e15478` |
| #11 | dedicated upstream sync | merged | `cef9d8faf543d297e3393b1de314c57b01d99af9` |
| #12 | Phase 2B.2C-01 rounded editorial cards | merged | `47e44158e0adad8c2d85c907569b620473685d62` |

Commit `fc3d110b1363552255d134a89e94d134d7791959` exists and merges PR #343. The coordinating PM reports this as current HEAD and reports zero open PRs during an ongoing audit; the current branch ref and zero-open-PR snapshot should be independently verified before treating them as confirmed.

## Production and roadmap status

Production parity is **UNVERIFIED**. The Home Server ledger's latest NewsFlux production entry available to this audit is operator-reported Reader deployment on 2026-11-27 at `68a936d2479b0fa4f4d17e31376c00b83028025a`, image `sha256:6260fea7…026d`; live device/owner confirmation was pending. Do not infer that production has advanced to current main.

The ledger sequence was PR #9 closeout → dedicated upstream sync → Phase 2B.2C → Phase 2C → Phase 2D. The confirmed merge sequence adds PR #10 (R3) between #9 and #11, then #12 as 2B.2C-01. PR #12 is merged. This audit does not establish 2B.2C-02/03, Phase 2C, or Phase 2D completion. Consult the current roadmap before selecting the next step. Preserve separate PRs for design, upstream sync, and functionality; retain mark-all-read regression gates.

## Gates and recording

- No production, Miniflux, container, Compose, or persistent product change was performed.
- No PR merge is authorized by this record.
- Original PR #9 body recorded device perceptual validation/screenshots as pending at that time; merged status does not prove subsequent device-gate completion.
- Shared ledger record: `2026-12-02/NEWSFLUX/PM-CONTINUITY-AUDIT` in `homeserver/ledger/changes/2026-12-02-newsflux-pm-continuity-audit.md`.
- `NEXT_GATE`: independently read back both documentation PRs; verify current main, open PR list, exact remaining 2B.2C scope, and current production evidence before proposing further work.
- `DUAL_SYNC=PENDING` until both records are merged/committed and independently read back.
