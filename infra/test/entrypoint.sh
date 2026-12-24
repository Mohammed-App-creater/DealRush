#!/bin/sh
# Creates the database named in TEST_DB_NAME when it does not exist, then runs the command.
set -eu
python - <<'PY'
import asyncio, os, re
import asyncpg

name = os.environ["TEST_DB_NAME"]
if not re.fullmatch(r"[a-z_][a-z0-9_]*", name):
    raise SystemExit("TEST_DB_NAME must be lower-case letters, digits and underscores")

async def main():
    conn = await asyncpg.connect("postgresql://dealrush:test@postgres:5432/postgres")
    try:
        await conn.execute(f'CREATE DATABASE "{name}"')
    except asyncpg.DuplicateDatabaseError:
        pass
    finally:
        await conn.close()

asyncio.run(main())
PY
exec "$@"
