#!/bin/bash
set -euo pipefail
pnpm install --frozen-lockfile
# UStack retains its existing SQL migrations. The shared Drizzle schema is
# currently empty; pushing it here could propose removing existing tables.
# Database changes must use the app's explicit migration process.
