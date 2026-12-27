#!/usr/bin/env bash
set -euo pipefail

docker run --detach --name api-sql -p 127.0.0.1:1433:1433 \
  -e ACCEPT_EULA=Y -e MSSQL_SA_PASSWORD="$TEST_SQL_PASSWORD" \
  mcr.microsoft.com/mssql/server:2022-latest &
sql_pid=$!
bun install --frozen-lockfile --ignore-scripts
node --test scripts/ci/test-shard.test.mjs
bun run build
wait "$sql_pid"

for _ in {1..60}; do
  if timeout 5s docker exec api-sql /opt/mssql-tools18/bin/sqlcmd -C -S localhost \
    -U sa -P "$TEST_SQL_PASSWORD" -l 2 -Q 'SELECT 1' -b; then
    exit 0
  fi
  sleep 2
done
docker logs api-sql
exit 1
