FROM python:3.12-slim@sha256:a0f57064cbdcd6285fa45f51237ab0b35ea8ebaed06a1f5973e89e19dfb86704

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app
COPY services/news_mcp/requirements.txt .
RUN pip install --no-cache-dir --only-binary=:all: --require-hashes -r requirements.txt

COPY services/__init__.py /app/services/__init__.py
COPY services/news_mcp /app/services/news_mcp

RUN rm -rf /app/services/*/tests && \
    chmod -R a+rX,go-w /app/services

USER 10004:10004
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 CMD ["python", "-m", "services.news_mcp.connector", "--health"]
CMD ["python", "-m", "services.news_mcp.connector"]
