#!/usr/bin/env bash
set -euo pipefail

export PORT="${PORT:-7860}"

exec node /app/server/dist/index.js

