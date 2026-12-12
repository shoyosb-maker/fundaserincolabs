#!/usr/bin/env bash
set -euo pipefail

# Se ejecuta en el servidor (timer o SSH). Solo reinicia si cambió el commit.
cd /opt/fundaserinco
before="$(git rev-parse HEAD)"
git fetch --prune origin
git reset --hard origin/main
after="$(git rev-parse HEAD)"

if [ "$before" != "$after" ]; then
  echo "Commit actualizado: $before -> $after"
  sudo /usr/bin/systemctl restart fundaserinco
else
  echo "Sin cambios: $after"
fi
