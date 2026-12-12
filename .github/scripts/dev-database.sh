#!/usr/bin/env bash
# Runs only on main using the preview SQL identity, never the migration identity.
set -euo pipefail
cd "$(dirname "$0")/../../api"
firewall=../.github/scripts/sql-firewall.sh
trap '"$firewall" close stamm-phoenix-previews' EXIT
"$firewall" open stamm-phoenix-previews
"$firewall" retry bun scripts/db-dev.ts provision
