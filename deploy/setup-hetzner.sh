#!/usr/bin/env bash
set -euo pipefail

# Prepara un servidor Hetzner (Ubuntu/Debian) para el CRM de Fundaserinco.
#
# Uso, como root:
#   DEPLOY_PUBKEY="ssh-ed25519 AAAA... fundaserinco-deploy" bash deploy/setup-hetzner.sh
# o:
#   bash deploy/setup-hetzner.sh "ssh-ed25519 AAAA... fundaserinco-deploy"
#
# El repositorio debe existir en GitHub y tener ya el primer push.

DOMAIN="fundaserincolabs.com"
SERVER_IP="89.167.99.218"
APP_DIR="/opt/fundaserinco"
DATA_DIR="/var/lib/fundaserinco"
SERVICE_USER="fundaserinco"
REPO_URL="https://github.com/shoyosb-maker/fundaserincolabs.git"
PUBKEY="${DEPLOY_PUBKEY:-${1:-}}"

if [ "$(id -u)" -ne 0 ]; then
  echo "Ejecuta este script como root." >&2
  exit 1
fi

if [ -z "$PUBKEY" ]; then
  echo "Falta la clave pública. Usa DEPLOY_PUBKEY=... o pásala como primer argumento." >&2
  exit 1
fi

export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y ca-certificates curl git nginx ufw sudo openssl sqlite3 xz-utils

# Node 24 (node:sqlite lo necesita estable). Se usa el binario oficial para
# no depender de que NodeSource soporte la versión exacta de Ubuntu.
NODE_VERSION="${NODE_VERSION:-24.15.0}"
if ! command -v node >/dev/null 2>&1 || [ "$(node -p 'Number(process.versions.node.split(".")[0])')" -lt 24 ]; then
  case "$(uname -m)" in
    aarch64|arm64) NODE_ARCH="arm64" ;;
    *) NODE_ARCH="x64" ;;
  esac
  NODE_DIR="/usr/local/lib/nodejs/node-v${NODE_VERSION}-linux-${NODE_ARCH}"
  curl -fsSL "https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-linux-${NODE_ARCH}.tar.xz" -o /tmp/node.tar.xz
  mkdir -p /usr/local/lib/nodejs
  tar -xJf /tmp/node.tar.xz -C /usr/local/lib/nodejs
  ln -sf "${NODE_DIR}/bin/node" /usr/local/bin/node
  ln -sf "${NODE_DIR}/bin/npm" /usr/local/bin/npm
  ln -sf "${NODE_DIR}/bin/npx" /usr/local/bin/npx
  rm -f /tmp/node.tar.xz
fi
node --version

# Usuario de despliegue y ejecución
if ! id -u "$SERVICE_USER" >/dev/null 2>&1; then
  useradd --create-home --shell /bin/bash "$SERVICE_USER"
fi

install -d -m 700 -o "$SERVICE_USER" -g "$SERVICE_USER" "/home/$SERVICE_USER/.ssh"
touch "/home/$SERVICE_USER/.ssh/authorized_keys"
if ! grep -qxF "$PUBKEY" "/home/$SERVICE_USER/.ssh/authorized_keys"; then
  echo "$PUBKEY" >> "/home/$SERVICE_USER/.ssh/authorized_keys"
fi
chown "$SERVICE_USER:$SERVICE_USER" "/home/$SERVICE_USER/.ssh/authorized_keys"
chmod 600 "/home/$SERVICE_USER/.ssh/authorized_keys"

install -d -m 755 -o "$SERVICE_USER" -g "$SERVICE_USER" "$APP_DIR"
install -d -m 750 -o "$SERVICE_USER" -g "$SERVICE_USER" "$DATA_DIR"

# Repositorio
if [ ! -d "$APP_DIR/.git" ]; then
  sudo -u "$SERVICE_USER" git clone "$REPO_URL" "$APP_DIR" || true
fi
if [ ! -f "$APP_DIR/deploy/fundaserinco.service" ]; then
  echo "No encontré deploy/fundaserinco.service. Haz el primer push a GitHub y vuelve a ejecutar." >&2
  exit 1
fi

# Variables de entorno y contraseña inicial del super usuario
if [ ! -f /etc/fundaserinco.env ]; then
  AUTH_SECRET="$(openssl rand -hex 32)"
  ADMIN_PASSWORD="$(openssl rand -base64 24 | tr -d '/+=' | cut -c1-20)"
  cat > /etc/fundaserinco.env <<EOF
HOST=127.0.0.1
PORT=8787
SERVE_STATIC=1
AUTH_SECRET=$AUTH_SECRET
ADMIN_USER=admin
ADMIN_PASSWORD=$ADMIN_PASSWORD
DB_PATH=$DATA_DIR/crm.db
NODE_ENV=production
TZ=America/Bogota
USPS_MONITOR=0
EOF
  chmod 600 /etc/fundaserinco.env
  printf 'admin / %s\n' "$ADMIN_PASSWORD" > /root/fundaserinco-admin.txt
  chmod 600 /root/fundaserinco-admin.txt
  echo "Contraseña inicial del admin guardada en /root/fundaserinco-admin.txt"
fi

# El usuario de despliegue puede reiniciar el servicio sin contraseña
cat > /etc/sudoers.d/fundaserinco <<EOF
$SERVICE_USER ALL=(root) NOPASSWD: /usr/bin/systemctl restart fundaserinco, /usr/bin/systemctl status fundaserinco
EOF
chmod 440 /etc/sudoers.d/fundaserinco
visudo -cf /etc/sudoers.d/fundaserinco >/dev/null

# Servicio systemd y actualización automática desde GitHub
install -m 644 "$APP_DIR/deploy/fundaserinco.service" /etc/systemd/system/fundaserinco.service
install -m 644 "$APP_DIR/deploy/fundaserinco-deploy.service" /etc/systemd/system/fundaserinco-deploy.service
install -m 644 "$APP_DIR/deploy/fundaserinco-deploy.timer" /etc/systemd/system/fundaserinco-deploy.timer
systemctl daemon-reload
systemctl enable --now fundaserinco
systemctl enable --now fundaserinco-deploy.timer

# Nginx
install -m 644 "$APP_DIR/deploy/nginx-fundaserinco.conf" /etc/nginx/sites-available/fundaserinco
ln -sf /etc/nginx/sites-available/fundaserinco /etc/nginx/sites-enabled/fundaserinco
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl enable --now nginx
systemctl reload nginx

# Firewall
ufw allow 22/tcp >/dev/null || true
ufw allow 'Nginx Full' >/dev/null || true
ufw --force enable >/dev/null || true

# Certbot queda listo para cuando el DNS apunte al servidor
apt-get install -y certbot python3-certbot-nginx

echo
echo "Listo. App: http://$SERVER_IP/  (y http://$DOMAIN/ cuando el DNS apunte aquí)"
echo "Estado: systemctl status fundaserinco"
echo "Logs:   journalctl -u fundaserinco -f"
echo "Admin:  cat /root/fundaserinco-admin.txt"
echo "TLS:    bash $APP_DIR/deploy/enable-tls.sh"
