FROM python:3.12-slim@sha256:a0f57064cbdcd6285fa45f51237ab0b35ea8ebaed06a1f5973e89e19dfb86704

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PYTHONHASHSEED=0 \
    OMP_NUM_THREADS=1 \
    MKL_NUM_THREADS=1 \
    OPENBLAS_NUM_THREADS=1 \
    VECLIB_MAXIMUM_THREADS=1 \
    NUMEXPR_NUM_THREADS=1 \
    TOKENIZERS_PARALLELISM=false \
    HF_HUB_OFFLINE=1 \
    TRANSFORMERS_OFFLINE=1 \
    STORY_RANKER_OFFLINE=1 \
    STORY_RANKER_DEVICE=cpu \
    HF_HOME=/opt/newsflux/hf-cache \
    HOME=/tmp

WORKDIR /app

# One hashed install: requirements.lock pins torch==2.14.1+cpu (CPU-only wheel from the PyTorch
# CPU index) and every transitive dependency for linux x86_64, so --require-hashes keeps the
# CUDA-linked wheels out even with the extra index enabled.
COPY services/story_ranker/requirements.lock /tmp/story-ranker-requirements.lock
RUN pip install --no-cache-dir --only-binary=:all: --require-hashes \
      --extra-index-url https://download.pytorch.org/whl/cpu \
      -r /tmp/story-ranker-requirements.lock

# Only what the service imports: auth (with its pinned HTTP client) and the ranker. No other service, tests or ops code.
COPY services/__init__.py /app/services/__init__.py
COPY services/article_intel_auth /app/services/article_intel_auth
COPY services/content_fallback /app/services/content_fallback
COPY services/story_ranker /app/services/story_ranker

# Freeze and verify the exact CPU-only torch runtime and R3C reranker snapshot in the image; runtime stays offline.
RUN HF_HUB_OFFLINE=0 TRANSFORMERS_OFFLINE=0 python - <<'PY'
from pathlib import Path
from huggingface_hub import snapshot_download
from services.story_ranker.adapters import (
    QWEN_RERANKER_MODEL,
    QWEN_RERANKER_REVISION,
    verify_cpu_only_torch_runtime,
    verify_offline_reranker_snapshot,
    write_reranker_snapshot_manifest,
)

verify_cpu_only_torch_runtime(device="cpu")
snapshot_path = Path(
    snapshot_download(
        repo_id=QWEN_RERANKER_MODEL,
        revision=QWEN_RERANKER_REVISION,
    )
)
write_reranker_snapshot_manifest(snapshot_path, revision=QWEN_RERANKER_REVISION)
verify_offline_reranker_snapshot(expected_revision=QWEN_RERANKER_REVISION)
PY

# The reranker snapshot is written above as root; the runtime user only reads it.
RUN rm -rf /app/services/*/tests && \
    chmod -R a+rX,go-w /app/services /opt/newsflux

USER 10001:10001
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=3s --start-period=60s --retries=3 CMD ["python", "-c", "import json, urllib.request; response = urllib.request.urlopen('http://127.0.0.1:8787/healthz', timeout=2); assert response.status == 200 and json.load(response).get('status') == 'ok'"]

CMD ["python", "-m", "services.story_ranker.server"]
