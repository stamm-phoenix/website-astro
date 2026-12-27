#!/usr/bin/env bash
set -euo pipefail

case "$BROWSER" in
  chromium) bunx playwright install --only-shell chromium & ;;
  webkit) bunx playwright install --with-deps webkit & ;;
  *) exit 1 ;;
esac
install_pid=$!
bun run build
wait "$install_pid"
