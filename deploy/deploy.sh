#!/usr/bin/env bash
set -euo pipefail

# Se ejecuta en el servidor (por SSH o desde GitHub Actions).
cd /opt/fundaserinco
git fetch --prune origin
git reset --hard origin/main
sudo /usr/bin/systemctl restart fundaserinco
sudo /usr/bin/systemctl --no-pager --lines=8 status fundaserinco || true
