#!/bin/sh
set -e

echo "⏳ Running database setup..."
tsx scripts/setup-db.ts

echo "🚀 Starting UStack dev server..."
exec npm run dev
