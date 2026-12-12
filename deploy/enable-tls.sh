#!/usr/bin/env bash
set -euo pipefail

# Activa HTTPS con Let's Encrypt. Requiere que fundaserincolabs.com y www
# ya apunten a la IP del servidor y que el puerto 80 esté abierto.
DOMAIN="fundaserincolabs.com"
EMAIL="${LETSENCRYPT_EMAIL:-admin@fundaserincolabs.com}"

if [ "$(id -u)" -ne 0 ]; then
  echo "Ejecuta este script como root." >&2
  exit 1
fi

apt-get install -y certbot python3-certbot-nginx
certbot --nginx -d "$DOMAIN" -d "www.$DOMAIN" --non-interactive --agree-tos --redirect -m "$EMAIL"
systemctl reload nginx
echo "HTTPS listo: https://$DOMAIN/"
