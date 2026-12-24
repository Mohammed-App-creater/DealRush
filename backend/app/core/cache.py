import json
from collections.abc import Awaitable, Callable
from typing import Any

from redis.asyncio import Redis

# Namespaces and TTLs (seconds). Keys look like cache:{namespace}:v{version}:{suffix}
TTL = {"projects": 60, "project": 120, "freelancer": 300, "stats": 60, "skills": 3600}


async def _version(redis: Redis, namespace: str) -> str:
    return await redis.get(f"cachever:{namespace}") or "0"


async def cached(redis: Redis, namespace: str, suffix: str, load: Callable[[], Awaitable[Any]]) -> Any:
    """Return JSON-able public data. Never cache viewer-specific fields here."""
    key = f"cache:{namespace}:v{await _version(redis, namespace)}:{suffix}"
    hit = await redis.get(key)
    if hit is not None:
        return json.loads(hit)
    value = await load()
    await redis.set(key, json.dumps(value, default=str), ex=TTL[namespace])
    return value


async def invalidate(redis: Redis, *namespaces: str) -> None:
    """Bump the namespace version so old keys are never read again. Call after commit."""
    for namespace in namespaces:
        await redis.incr(f"cachever:{namespace}")
