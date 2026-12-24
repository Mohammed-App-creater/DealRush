# syntax=docker/dockerfile:1.7
FROM python:3.13-slim AS base
ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    PATH=/opt/venv/bin:$PATH
WORKDIR /app
RUN useradd --system --uid 10001 --home-dir /app --shell /usr/sbin/nologin app

# Dependencies change rarely: they are resolved from requirements*.txt only.
FROM base AS deps
RUN python -m venv /opt/venv
COPY requirements*.txt ./
RUN --mount=type=cache,target=/root/.cache/pip pip install -r requirements.txt

# Used by docker-compose.test.yml, which mounts backend/ over /app.
FROM deps AS test
RUN --mount=type=cache,target=/root/.cache/pip \
    if [ -f requirements-dev.txt ]; then pip install -r requirements-dev.txt; \
    else pip install pytest pytest-asyncio httpx; fi
USER app
CMD ["pytest"]

FROM base AS runtime
COPY --from=deps /opt/venv /opt/venv
COPY . .
USER app
EXPOSE 8000
# The container is reachable only from the internal networks, and Nginx overwrites
# X-Forwarded-For with a single address, so the header can be trusted here.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--ws-max-size", "16384", "--proxy-headers", "--forwarded-allow-ips", "*", "--no-server-header", "--timeout-graceful-shutdown", "10"]
