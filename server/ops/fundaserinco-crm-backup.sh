#!/usr/bin/env bash
# Respaldo diario de la base de datos del CRM.
# Valida integridad con sqlite3 y comprime el respaldo local.
set -euo pipefail

DB="${DB_PATH:-/var/lib/fundaserinco/crm.db}"
DIR="${BACKUP_DIR:-/var/lib/fundaserinco/backups}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"

if [ ! -f "$DB" ]; then
  echo "No existe la base de datos: $DB"
  exit 1
fi

mkdir -p "$DIR"
STAMP=$(date +%Y%m%d-%H%M)
OUT="$DIR/crm-$STAMP.db"

sqlite3 "$DB" ".timeout 5000" ".backup '$OUT'"

INTEGRITY=$(sqlite3 "$OUT" "PRAGMA integrity_check;")
if [ "$INTEGRITY" != "ok" ]; then
  echo "Respaldo inválido (integrity_check=$INTEGRITY): $OUT"
  exit 1
fi

TABLES=$(sqlite3 "$OUT" "SELECT count(*) FROM sqlite_master WHERE type='table' AND name IN ('accounts','users','quotes');")
if [ "$TABLES" != "3" ]; then
  echo "Respaldo inválido: faltan tablas esenciales en $OUT"
  exit 1
fi

sha256sum "$OUT" > "$OUT.sha256"
gzip -f "$OUT"
find "$DIR" -name 'crm-*.db.gz' -mtime +"$KEEP_DAYS" -delete
find "$DIR" -name 'crm-*.db.sha256' -mtime +"$KEEP_DAYS" -delete

echo "$(date -Is) backup ok crm-$STAMP.db.gz"
