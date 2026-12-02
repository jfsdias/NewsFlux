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

**Next:** Await operator usage feedback/bug report and physical-device QA evidence; preserve exact-SHA deployment discipline for any future release. `DUAL_SYNC=PENDING` until this entry is merged and independently read back in both repositories.
