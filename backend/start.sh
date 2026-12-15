#!/usr/bin/env sh
set -eu

echo "[MISAINA Backend] Booting Express API on port ${PORT:-3000}..."
mkdir -p /app/.data
exec npx tsx src/server.ts
