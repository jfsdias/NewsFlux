FROM python:3.12-slim@sha256:a0f57064cbdcd6285fa45f51237ab0b35ea8ebaed06a1f5973e89e19dfb86704

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1

WORKDIR /app
COPY services/web_push/requirements.txt .
RUN pip install --no-cache-dir --only-binary=:all: --require-hashes -r requirements.txt
COPY services/web_push /app/services/web_push
COPY services/__init__.py /app/services/__init__.py
COPY services/article_intel_auth /app/services/article_intel_auth
# article_intel_auth uses the pinned HTTP client from content_fallback; nothing else from it runs here.
COPY services/content_fallback /app/services/content_fallback
COPY services/reading_signals /app/services/reading_signals

RUN rm -rf /app/services/*/tests && \
    chmod -R a+rX,go-w /app/services && \
    mkdir -p /data && chown 10001:10001 /data && chmod 700 /data
VOLUME ["/data"]

USER 10001:10001
EXPOSE 8790

CMD ["python", "-m", "services.web_push.server"]
