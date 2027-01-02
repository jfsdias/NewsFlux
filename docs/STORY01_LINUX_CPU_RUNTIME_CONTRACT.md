# STORY01 — Linux CPU Runtime Contract & Cross-Backend Parity Specification

**Status:** Canonical Runtime Hardening Contract (`STORY01_LINUX_CPU_RUNTIME_CONTRACT`)
**Scope:** `services/story_ranker/` sidecar reproducibility, offline model provenance, and cross-backend evaluation policy
**Default Activation State:** `VITE_STORY_CANDIDATE_RANKING` remains **disabled by default** (`DORMANT_OPTIONAL_CAPABILITY`). The root compose file was removed on 2027-01-02 (it ran the upstream image, not this app).

---

## 1. Dual-Environment Taxonomy

NewsFlux maintains two explicitly separated execution profiles for `STORY01` candidate ranking (`Qwen3-Embedding-0.6B Top-250 -> Qwen3-Reranker-0.6B -> ranked pairs`):

| Profile Identifier         | Execution Target                                                         | Purpose                                                                                                                |
| -------------------------- | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| `R3C_REFERENCE_MPS`        | Apple Silicon macOS (`mps` backend, FP16/BF16 Tensor cores)              | Historical R3C research holdout evaluation baseline (`P@10 = 90%`, `P@20 = 60%`, `P@50 = 30%`, commit `8f8e59cc1151`). |
| `PRODUCTION_CANONICAL_CPU` | Linux container (`cpu` backend, single-threaded deterministic execution) | Canonical sidecar runtime target for repeatable containerized inference.                                               |

### Why Apple MPS and Linux CPU Are Not Bit-Identical

1. **Floating-Point Reduction Order & Kernel Fusion:** Apple Metal Performance Shaders (`mps`) execute matrix multiplications and attention reductions using GPU-specific tiled accumulation orders and fused mixed-precision kernels, whereas PyTorch on Linux `cpu` executes oneDNN/OpenBLAS SIMD vector reductions.
2. **Quantized Logit Stepping in `Qwen3-Reranker-0.6B`:** In `Qwen3-Reranker-0.6B`, output logits cluster on discrete `1/16` (`0.0625`) / `1/32` (`0.03125`) steps. A floating-point accumulation difference of `< 1e-4` near a rounding boundary shifts an individual directional logit by `±0.0625`, yielding symmetric mean score deltas (`mean(raw_logit_A_B, raw_logit_B_A)`) in multiples of `0.03125`.

---

## 2. Empirical Parity Evidence (`R3C_REFERENCE_MPS` vs `PRODUCTION_CANONICAL_CPU`)

Evaluated on the frozen 200-entry R3C holdout snapshot (`250` cross-feed candidate pairs within the `168h` window):

| Metric                          | Measured Value                   | Notes                                                                                                                                                                                       |
| ------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TOP250_CANDIDATE_SET_OVERLAP`  | `250 / 250` (`100.0%`)           | Candidate generation via `qwen3-embedding:0.6b` (`ac6da0df...`) is 100% set-identical (`max \|Δ qwen_score\| = 0.0`).                                                                       |
| `TOP10_SET_OVERLAP`             | `10 / 10` (`100.0%`)             | Exact rank match `8 / 10`; single adjacent rank swap at `#4 ↔ #5` (`17507:17613` vs `17575:17613`, score delta `0.09375`).                                                                  |
| `TOP20_SET_OVERLAP`             | `20 / 20` (`100.0%`)             | Exact rank match `13 / 20`; all swaps are local adjacent/near-tie permutations.                                                                                                             |
| `TOP50_SET_OVERLAP`             | `49 / 50` (`98.0%`)              | Exact rank match `26 / 50`; single cutoff tie swap at rank `#50` (`17598:17660` MPS `#50` at `1.875` → CPU `#51` at `1.84375`; `17662:17841` MPS `#52` at `1.875` → CPU `#50` at `1.9375`). |
| `SPEARMAN_RHO` ($\rho$)         | `0.999747`                       | Rank-order correlation across all 250 pairs.                                                                                                                                                |
| `KENDALL_TAU` ($\tau$)          | `0.990426`                       | Pairwise concordance across all 250 pairs.                                                                                                                                                  |
| `PEARSON_R` ($r$)               | `0.999843`                       | Linear logit correlation across all 250 pairs.                                                                                                                                              |
| `MAX_ABS_RERANKER_SCORE_DELTA`  | `0.1875` (`3 / 16`)              | Bounded to 3 discrete quantization steps.                                                                                                                                                   |
| `MEAN_ABS_RERANKER_SCORE_DELTA` | `0.0505`                         | Less than one `0.0625` quantization step on average.                                                                                                                                        |
| **Variance Classification**     | `CROSS_BACKEND_NUMERIC_VARIANCE` | **Not** a `MODEL_FAILURE` or model provenance drift.                                                                                                                                        |

The within-CPU repeatability test (`test_cpu_repeated_run_determinism`) also records an exact match across five repeated deterministic-fixture runs: candidate IDs/ranks match and both maximum score deltas are `0.0`. The test uses deterministic fixture embedder/reranker implementations; it is not a full-model inference or container-rebuild benchmark.

---

## 3. Hardened Linux CPU Reproducibility Contract

To eliminate container-rebuild drift and within-CPU non-determinism, `services/story_ranker/` enforces the following 6 invariants:

1. **Digest-Pinned Base Image (`Dockerfile`):**
   - `FROM python:3.12-slim@sha256:a0f57064cbdcd6285fa45f51237ab0b35ea8ebaed06a1f5973e89e19dfb86704`
2. **Explicit CPU-Only PyTorch Artifact & Exact Dependency Pinning (`Dockerfile` + `requirements.txt` + `requirements.lock`):**
   - Generic `torch==2.14.1` resolution on Linux `x86_64` pulls the ~554.6 MB CUDA-linked wheel and transitive NVIDIA/CUDA packages (`nvidia-*`, `triton`), which violates `PRODUCTION_CANONICAL_CPU`.
   - `services/story_ranker/requirements.lock` hash-locks the complete dependency set for Python 3.12 on linux x86_64 (wheels only), including the CPU-only `torch==2.14.1+cpu` wheel served by the scoped PyTorch CPU index. `services/story_ranker/Dockerfile` installs it in a single step:
     - `pip install --no-cache-dir --only-binary=:all: --require-hashes --extra-index-url https://download.pytorch.org/whl/cpu -r /tmp/story-ranker-requirements.lock`
     - With `--require-hashes`, the CUDA-linked PyPI wheels cannot be selected even with the extra index enabled: only files whose SHA-256 is listed in the lock install.
   - `services/story_ranker/requirements.txt` keeps the direct `==` pins (the input the lock is compiled from, command at the top of the lock):
     - `torch==2.14.1+cpu`
     - `sentence-transformers==5.6.0`
     - `transformers==5.25.0`
     - `tokenizers==0.23.3`
     - `huggingface-hub==2.4.0`
     - `safetensors==0.8.0`
     - `numpy==2.5.4`
     - `scipy==1.18.1`
     - `scikit-learn==1.9.1`
   - `verify_cpu_only_torch_runtime()` enforces at build time and offline startup:
     - `torch.__version__ == "2.14.1+cpu"`
     - `torch.version.cuda is None`
     - `torch.cuda.is_available() is False`
     - `device == "cpu"`
3. **Deterministic CPU Thread & Kernel Configuration (`configure_deterministic_cpu_runtime`):**
   - Pins `PYTHONHASHSEED=0`, `OMP_NUM_THREADS=1`, `MKL_NUM_THREADS=1`, `OPENBLAS_NUM_THREADS=1`, `VECLIB_MAXIMUM_THREADS=1`, `NUMEXPR_NUM_THREADS=1`, `TOKENIZERS_PARALLELISM=false`.
   - Calls `torch.manual_seed(0)`, `torch.set_num_threads(1)`, and `torch.use_deterministic_algorithms(True, warn_only=True)`.
   - Amended on 2026-12-24: `STORY_RANKER_RERANKER_THREADS` replaces the `1` of `OMP_NUM_THREADS`, `MKL_NUM_THREADS` and `set_num_threads`, and the reranker loads in float32 instead of the checkpoint's bfloat16 (`STORY_RANKER_RERANKER_DTYPE`). In float32 the 1/16 and 1/32 logit steps of section 1 do not apply. The receipt reports both as `reranker_threads` and `reranker_dtype`. Measurements: `services/story_ranker/README.md`, "Local reranking and request lifetime".
4. **Offline Model Snapshot & Revision Verification (`verify_offline_reranker_snapshot`):**
   - At Docker build time, `write_reranker_snapshot_manifest` computes SHA-256 digests over every file in the downloaded `Qwen/Qwen3-Reranker-0.6B` snapshot (`e61197ed45024b0ed8a2d74b80b4d909f1255473`) and writes `.reranker_snapshot_manifest.json`.
   - At runtime (with `HF_HUB_OFFLINE=1`, `TRANSFORMERS_OFFLINE=1`, `STORY_RANKER_OFFLINE=1`), `QwenReranker` verifies the snapshot directory, `refs/main` revision, required weight/tokenizer files, and SHA-256 file hashes before loading `CrossEncoder`.
5. **Embedding Digest Verification (`OllamaEmbedder.verify_model`):**
   - Verifies that `qwen3-embedding:0.6b` reported by `/api/tags` matches digest `ac6da0dfba84a81fdbfbaf330198c33cd77c4cdfc53e8bc50eb581914a15621d` and records verification state in `verification_receipt()`.
6. **Structured Runtime Provenance Receipt (`build_runtime_provenance_receipt`):**
   - Returned inside `model.runtime_provenance` on both `GET /healthz` and `POST /v1/rank`, exposing `profile`, `reference_profile`, `cross_backend_variance_classification`, model/revision/snapshot SHA-256 verification status, deterministic CPU environment settings, Python/platform metadata, and installed package versions.

---

## 4. Evaluation of Acceptance Policies (A–E)

### Authority and Decision Status

**MEASURED_EVIDENCE** is the empirical MPS-vs-CPU result recorded in Section 2, including the frozen-snapshot overlap, Spearman correlation, score deltas, and `CROSS_BACKEND_NUMERIC_VARIANCE` classification. These observations are evidence and remain distinct from the release-policy decision.

**ADOPTED_ACCEPTANCE_POLICY:** The NewsFlux PM has approved Dual-Gate Policy E as the acceptance policy for any future activation of the Story Candidate Ranking runtime. Policy E combines strict within-CPU determinism with a bounded cross-backend parity envelope. Approval of the policy does **not** itself activate Story Ranking and does **not** waive the remaining pre-activation evidence gates, including independent container rebuild reproducibility.

```ini
CPU_ACCEPTANCE_POLICY=DUAL_GATE_POLICY_E
ENGINEERING_RECOMMENDATION=YES
PM_ACCEPTANCE=GRANTED
PRODUCT_ACCEPTANCE=NOT_YET_GRANTED
STORY_ACTIVATION=NOT_AUTHORIZED
```

### Verification & Evidence Gate Classification

To avoid conflating static contract checks or synthetic stub tests with full containerized model benchmarks, verification gates are classified explicitly:

| Gate Identifier                          | Scope & Method                                                                                                                                                                                                                                                                                                                                                                                                         | Status       |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| `STATIC_RUNTIME_CONTRACT_GATE`           | Static verification of `services/story_ranker/Dockerfile` (digest-pinned base image, single `--require-hashes` install of the hash-locked `requirements.lock` that pins `torch==2.14.1+cpu` from `https://download.pytorch.org/whl/cpu`, deterministic thread/offline env vars, build-time CPU-only torch and snapshot manifest verification) and exact `==` version pins in `services/story_ranker/requirements.txt`. | `PASS`       |
| `SYNTHETIC_DETERMINISM_GATE`             | Repeated 5-run unit test (`test_cpu_repeated_run_determinism`) verifying `configure_deterministic_cpu_runtime()` and `rank_story_candidates()` repeatability using deterministic synthetic embedder/reranker stubs.                                                                                                                                                                                                    | `PASS`       |
| `REAL_MODEL_CPU_REPEATABILITY`           | Multi-run repeated inference benchmark of the full `Qwen/Qwen3-Reranker-0.6B` model inside the target Linux CPU container. (Note: Section 2 records a single-pass cross-backend MPS-vs-CPU comparison on the 200-entry R3C snapshot, not a multi-run Linux container repeatability benchmark.)                                                                                                                         | `NOT_PROVEN` |
| `REAL_CONTAINER_REBUILD_REPRODUCIBILITY` | End-to-end multi-rebuild `docker build` + container execution comparison across independent Linux container image builds.                                                                                                                                                                                                                                                                                              | `NOT_PROVEN` |

| Policy Option                                                                                                             | Description                                                                                                                                                                       | Engineering Evaluation                                                                                                                                                     | Verdict                                      |
| ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| **Policy A:** Exact bit-for-bit & rank-for-rank match against Apple MPS across all 250 pairs                              | Requires Linux CPU float reductions to match Apple Metal GPU shaders identically.                                                                                                 | Physically impossible across distinct hardware/SIMD backends without emulating Metal shaders in software. Rejects valid CPU builds over `0.03125` tie swaps at rank `#50`. | **Rejected**                                 |
| **Policy B:** Canonicalize Linux CPU (`PRODUCTION_CANONICAL_CPU`) as sole source of truth and discard `R3C_REFERENCE_MPS` | Replaces the R3C reference artifact entirely with Linux CPU output.                                                                                                               | Loses the historical trace to the human-labeled R3C precision holdout (`P@10 = 90%`, `P@20 = 60%`, `P@50 = 30%`) measured on MPS.                                          | **Rejected as sole gate**                    |
| **Policy C:** Bounded Cross-Backend Parity Envelope against `R3C_REFERENCE_MPS`                                           | Requires `TOP250 = 100%`, `TOP10 = 100%`, `TOP20 = 100%`, `TOP50 >= 98%` (`>= 49/50`), `Spearman >= 0.999`, `max \|Δ score\| <= 0.25`.                                            | Accurately bounds hardware floating-point variance while guaranteeing that Top-10 and Top-20 high-precision candidates remain 100% preserved.                              | **Adopted component of Policy E**            |
| **Policy D:** Strict 100% Within-Backend CPU Determinism Gate                                                             | Requires `0` rank swaps and `0.0` score delta across repeated runs and image rebuilds on `PRODUCTION_CANONICAL_CPU`.                                                              | Essential for production auditability and regression testing once the container image and dependencies are pinned.                                                         | **Adopted component of Policy E**            |
| **Policy E:** Dual-Gate Contract (**Policy C + Policy D**)                                                                | Combines **Policy D** (100% bit-identical repeatability within `PRODUCTION_CANONICAL_CPU`) with **Policy C** (bounded cross-backend parity envelope against `R3C_REFERENCE_MPS`). | Preserves the R3C research anchor while enforcing strict deterministic reproducibility on Linux CPU.                                                                       | **PM-approved; activation evidence pending** |
