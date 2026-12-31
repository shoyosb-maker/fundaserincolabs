#!/usr/bin/env bash
# Copia los respaldos locales del CRM a un destino externo con rclone.
# Configuración en /etc/fundaserinco/offsite.env:
#   RCLONE_REMOTE=b2:fundaserinco-crm-backups
#   RCLONE_FLAGS=--bwlimit 8M
set -euo pipefail

CONF="${OFFSITE_CONF:-/etc/fundaserinco/offsite.env}"
LOCAL_DIR="${BACKUP_DIR:-/var/lib/fundaserinco/backups}"
KEEP_DAYS=30

if [ -f "$CONF" ]; then
  # shellcheck disable=SC1090
  . "$CONF"
fi

if ! command -v rclone >/dev/null 2>&1; then
  echo "rclone no está instalado; respaldo externo omitido."
  exit 0
fi

if [ -z "${RCLONE_REMOTE:-}" ]; then
  echo "RCLONE_REMOTE no está definido en $CONF; respaldo externo omitido."
  exit 0
fi

if [ ! -d "$LOCAL_DIR" ]; then
  echo "No existe $LOCAL_DIR; ejecuta fundaserinco-crm-backup primero."
  exit 1
fi

# Si no hay respaldo del día, créalo antes de copiar.
if ! find "$LOCAL_DIR" -name 'crm-*.db.gz' -mtime -1 | grep -q .; then
  if [ -x /opt/fundaserinco/server/ops/fundaserinco-crm-backup.sh ]; then
    /opt/fundaserinco/server/ops/fundaserinco-crm-backup.sh
  fi
fi

# shellcheck disable=SC2086
rclone copy "$LOCAL_DIR" "$RCLONE_REMOTE" \
  --include 'crm-*.db.gz' \
  --max-age "${KEEP_DAYS}d" \
  ${RCLONE_FLAGS:-}

# shellcheck disable=SC2086
rclone delete "$RCLONE_REMOTE" --include 'crm-*.db.gz' --min-age "${KEEP_DAYS}d" ${RCLONE_FLAGS:-}

COUNT=$(rclone lsf "$RCLONE_REMOTE" --include 'crm-*.db.gz' | wc -l | tr -d ' ')
echo "$(date -Is) offsite ok: $COUNT archivo(s) en $RCLONE_REMOTE"
