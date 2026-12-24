from redis.asyncio import Redis

from app.core.errors import RateLimited

# name -> (limit, window seconds)
LIMITS = {
    "login": (10, 300),  # per IP
    "auth_start": (30, 300),  # per IP
    "api": (240, 60),  # per user, or per IP when anonymous
    "proposal": (10, 3600),  # per freelancer
    "message": (30, 60),  # per user
    "offer": (20, 600),  # per user
    "report": (5, 3600),  # per user
}

# Atomic so a crash between INCR and EXPIRE cannot leave a counter without a TTL.
_SCRIPT = """
local n = redis.call('INCR', KEYS[1])
if n == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return {n, redis.call('TTL', KEYS[1])}
"""


async def hit(redis: Redis, name: str, subject: str) -> None:
    limit, window = LIMITS[name]
    count, ttl = await redis.eval(_SCRIPT, 1, f"rl:{name}:{subject}", window)
    if count > limit:
        error = RateLimited("Too many requests. Please slow down.", headers={"Retry-After": str(max(ttl, 1))})
        error.limit_name, error.first_block = name, count == limit + 1
        raise error
