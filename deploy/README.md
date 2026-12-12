# Despliegue en Hetzner

Servidor: `89.167.99.218`  
Dominio: `fundaserincolabs.com` (DNS en Hostinger)  
Repositorio: `https://github.com/shoyosb-maker/fundaserincolabs`

## 1. DNS en Hostinger

En **hPanel → Dominios → fundaserincolabs.com → DNS / Nameservers → DNS Zone**:

| Tipo | Nombre | Valor | TTL |
| --- | --- | --- | --- |
| A | `@` | `89.167.99.218` | 300 |
| CNAME | `www` | `fundaserincolabs.com` | 300 |

Borra el registro A de parking que Hostinger pone por defecto (`2.57.91.91`) si sigue ahí. El dominio usa los nameservers `pixel.dns-parking.com` y `byte.dns-parking.com`, que son de Hostinger; no hay que cambiarlos.

Comprobar desde el PC:

```powershell
Resolve-DnsName fundaserincolabs.com -Type A
Resolve-DnsName www.fundaserincolabs.com -Type A
```

Debe devolver `89.167.99.218`.

## 2. Primer push a GitHub

El repositorio debe tener la rama `main` con este proyecto. La clave pública de despliegue es:

```
ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOKQwZXBkcfakdXTffz75pt7rhGUnw7Gt1Pc82ZZD+bq fundaserinco-deploy
```

Añádela en GitHub → Settings → SSH and GPG keys → New SSH key. Después:

```powershell
git push -u origin main
```

## 3. Preparar el servidor (una vez)

Entra como root por SSH o por la consola de Hetzner y ejecuta:

```bash
apt-get update && apt-get install -y git
git clone https://github.com/shoyosb-maker/fundaserincolabs.git /tmp/fundaserinco
sudo bash /tmp/fundaserinco/deploy/setup-hetzner.sh "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOKQwZXBkcfakdXTffz75pt7rhGUnw7Gt1Pc82ZZD+bq fundaserinco-deploy"
```

El script:

- Instala Node 24, Nginx, UFW y Certbot.
- Crea el usuario `fundaserinco` y le autoriza la clave.
- Clona el repositorio en `/opt/fundaserinco`.
- Genera `/etc/fundaserinco.env` con `AUTH_SECRET` y una contraseña inicial de admin.
- Instala el servicio `fundaserinco` y el proxy de Nginx.
- Abre el puerto 22 y Nginx en UFW.

La contraseña inicial queda en `/root/fundaserinco-admin.txt`. Cámbiala al entrar al CRM.

## 4. Despliegue automático

El setup instala `fundaserinco-deploy.timer`, que cada 2 minutos hace `git fetch` del repositorio público, actualiza `/opt/fundaserinco` y reinicia el servicio solo si cambió el commit. Con esto, un `git push` a `main` llega al servidor sin configurar nada más.

Para despliegue inmediato por GitHub Actions (opcional), añade en GitHub → Settings → Secrets and variables → Actions:

| Secret | Valor |
| --- | --- |
| `HETZNER_HOST` | `89.167.99.218` |
| `HETZNER_USER` | `fundaserinco` |
| `HETZNER_SSH_KEY` | contenido completo de `C:\Users\User1\.ssh\fundaserinco_deploy` |
| `HETZNER_HOST_KEY` | salida de `ssh-keyscan -H 89.167.99.218` |

El workflow `.github/workflows/deploy.yml` se ejecuta en cada push a `main`. Si los secrets no existen, se omite y deja trabajar al timer.

## 5. HTTPS

Cuando `fundaserincolabs.com` ya resuelva a `89.167.99.218`:

```bash
sudo bash /opt/fundaserinco/deploy/enable-tls.sh
```

Certbot pide el certificado para `fundaserincolabs.com` y `www.fundaserincolabs.com`, añade el redirect a HTTPS y renueva automáticamente.

## Comandos útiles

```bash
systemctl status fundaserinco
journalctl -u fundaserinco -f
systemctl restart fundaserinco
curl -I http://89.167.99.218/
```

Base de datos: `/var/lib/fundaserinco/crm.db`. El script de respaldo está en `server/ops/fundaserinco-crm-backup.sh` y guarda en `/var/backups/fundaserinco`:

```bash
sudo /opt/fundaserinco/server/ops/fundaserinco-crm-backup.sh
```

Para programarlo a diario:

```bash
sudo crontab -e
# 15 3 * * * /opt/fundaserinco/server/ops/fundaserinco-crm-backup.sh >/var/log/fundaserinco-backup.log 2>&1
```

## Notas

- El servidor no expone el puerto 8787; solo Nginx escucha en 80/443 y hace proxy a `127.0.0.1:8787`.
- `USPS_MONITOR=0` desactiva el monitor de USPS en producción. Si se configura USPS, se puede volver a `1`.
- El repositorio es público: no subas `.env`, bases de datos ni claves. `.gitignore` ya excluye `.env`, `server/data`, `.work` y `*.blend1`.
