from redis.asyncio import Redis, from_url

from app.core.config import get_settings

redis_client: Redis = from_url(get_settings().redis_url, decode_responses=True, socket_connect_timeout=3, health_check_interval=30)


async def get_redis() -> Redis:
    return redis_client
