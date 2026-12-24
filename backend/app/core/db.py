from collections.abc import AsyncIterator

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings

# hide_parameters keeps personal data out of logged database errors.
engine = create_async_engine(
    get_settings().database_url, pool_pre_ping=True, pool_size=10, max_overflow=20, hide_parameters=True,
    connect_args={"timeout": 5, "command_timeout": 30},
)
SessionLocal = async_sessionmaker(engine, expire_on_commit=False)


async def get_db() -> AsyncIterator[AsyncSession]:
    """One session per request. Services own the commit; anything uncommitted rolls back."""
    async with SessionLocal() as session:
        yield session
