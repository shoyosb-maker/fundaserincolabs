#!/usr/bin/env bash
# Respaldo diario de la base de datos del CRM.
set -euo pipefail

DB=/var/lib/fundaserinco/crm.db
DIR=/var/backups/fundaserinco
KEEP_DAYS=14

if [ ! -f "$DB" ]; then
  echo "No existe la base de datos: $DB"
  exit 1
fi

mkdir -p "$DIR"
STAMP=$(date +%Y%m%d-%H%M)
OUT="$DIR/crm-$STAMP.db"

sqlite3 "$DB" ".backup '$OUT'"

TABLES=$(sqlite3 "$OUT" "SELECT count(*) FROM sqlite_master WHERE type='table' AND name IN ('custom_orders','quotes','shipments');")
if [ "$TABLES" != "3" ]; then
  echo "Respaldo inválido: $OUT"
  exit 1
fi

gzip -f "$OUT"
find "$DIR" -name 'crm-*.db.gz' -mtime +"$KEEP_DAYS" -delete

echo "$(date -Is) backup ok crm-$STAMP.db.gz"
