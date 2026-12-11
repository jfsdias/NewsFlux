FROM python:3.12-slim@sha256:a0f57064cbdcd6285fa45f51237ab0b35ea8ebaed06a1f5973e89e19dfb86704

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PYTHONHASHSEED=0 \
    HOME=/tmp

WORKDIR /app

# Python standard library only. Copy only what the service imports: auth (with its pinned HTTP client) and the
# sidecar itself. No other service, tests or ops code.
COPY services/__init__.py /app/services/__init__.py
COPY services/article_intel_auth /app/services/article_intel_auth
COPY services/content_fallback /app/services/content_fallback
COPY services/discover_headlines /app/services/discover_headlines

RUN rm -rf /app/services/*/tests && \
    chmod -R a+rX,go-w /app/services

USER 10001:10001
EXPOSE 8796
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 CMD ["python", "-c", "import json, urllib.request; response = urllib.request.urlopen('http://127.0.0.1:8796/healthz', timeout=2); assert response.status == 200 and json.load(response).get('status') == 'ok'"]

CMD ["python", "-m", "services.discover_headlines.server"]
