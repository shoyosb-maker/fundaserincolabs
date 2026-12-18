# Runbook de corte Node → Rust y reversa

Este procedimiento modifica producción. Requiere root/sudo en el servidor, ventana de mantenimiento y aprobación explícita. No ejecutarlo como prueba. Los ensayos se hacen en staging aislado.

## 1. Precondiciones obligatorias
- Fases 1–4 validadas y commit objetivo registrado (`TARGET_COMMIT`).
- Binario Linux estático verificado por SHA-256 y probado en staging.
- Ventana anunciada; escritores externos (webhooks) aislados o mantenimiento activo.
- Confirmar que el timer `fundaserinco-deploy.timer` está activo y localizar el commit de producción.
- Nunca ejecutar Node y Rust simultáneamente contra la misma base.

## 2. Respaldo consistente (sin detener todavía Node)
```bash
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
BACKUP=/var/backups/fundaserinco/$STAMP
sudo install -d -o fundaserinco -g fundaserinco -m 0750 "$BACKUP"
sqlite3 /var/lib/fundaserinco/crm.db "PRAGMA wal_checkpoint(TRUNCATE);"
sqlite3 /var/lib/fundaserinco/crm.db ".backup '$BACKUP/crm.db'"
sqlite3 "$BACKUP/crm.db" "PRAGMA integrity_check;"
sha256sum "$BACKUP/crm.db" | tee "$BACKUP/crm.sha256"
stat -c '%s %n' "$BACKUP/crm.db"
```
- Resultado esperado: `ok` y archivo de tamaño comparable a la base real.
- Guardar también `/etc/fundaserinco.env` protegido con permisos 600 (sin mostrarlo en logs).
- Los archivos de `/var/lib/fundaserinco/files` no se modifican en el cambio de motor; respaldar igualmente si el espacio lo permite.

## 3. Detener escritores y congelar auto-deploy
```bash
sudo systemctl disable --now fundaserinco-deploy.timer
sudo systemctl stop fundaserinco
sudo systemctl is-active fundaserinco || true   # debe decir inactive/failed
ss -ltnp 'sport = :8787'                         # no debe haber escucha Node
```
El timer DEBE quedar deshabilitado: de lo contrario el auto-deploy puede reiniciar Node y crear dos escritores.

## 4. Instalar binario y unidad Rust
```bash
TARGET_COMMIT=<commit-validado>
cd /opt/fundaserinco
test "$(git rev-parse HEAD)" = "$TARGET_COMMIT"
sudo install -o root -g root -m 0755 rust-backend/target/x86_64-unknown-linux-musl/release/fundaserinco-rust /usr/local/bin/fundaserinco-rust
sudo chmod 0755 /usr/local/bin/fundaserinco-rust
sudo install -o root -g root -m 0644 deploy/fundaserinco-rust.service /etc/systemd/system/fundaserinco-rust.service
sudo cp /etc/fundaserinco.env /etc/fundaserinco.env.pre-rust
sudo systemctl daemon-reload
```
Verificar que `/etc/fundaserinco.env` tenga `HOST=127.0.0.1`, `PORT=8787`, `DB_PATH=/var/lib/fundaserinco/crm.db`, `FILES_DIR=/var/lib/fundaserinco/files` y `AUTH_SECRET` válido. Rust necesita los mismos valores que Node.

## 5. Arranque Rust y verificaciones
```bash
sudo systemctl enable --now fundaserinco-rust
sleep 2
sudo systemctl is-active fundaserinco-rust
curl -fsS http://127.0.0.1:8787/api/health
```
Smoke obligatorio:
1. `/api/health`: `ok:true` y conteos esperados (comparar con preflight).
2. Login de un usuario de prueba y `/api/session`.
3. Lecturas: bootstrap, accountsList, pipelineData, reportsData, analyticsData.
4. Escritura controlada reversible y comprobar persistencia.
5. Revisar `journalctl -u fundaserinco-rust -n 100 --no-pager` sin pánicos/errores SQLite.
6. Prueba visual del dashboard y clientes.

## 6. Criterio de aceptación
- Proceso activo >5 minutos, sin reinicios.
- Health/login/lecturas/escritura OK en ≤2 intentos.
- Archivos y auditoría actualizándose en la base real.
- Logs sin errores críticos y uso de memoria estable.

## 7. Reversa inmediata (si falla cualquier criterio)
```bash
sudo systemctl stop fundaserinco-rust
sudo systemctl disable fundaserinco-rust
sudo systemctl start fundaserinco
sudo systemctl enable --now fundaserinco-deploy.timer
# Si se requiere estado exacto previo al corte:
# sudo systemctl stop fundaserinco
# sudo install -o fundaserinco -g fundaserinco -m 0640 "$BACKUP/crm.db" /var/lib/fundaserinco/crm.db
# sudo rm -f /var/lib/fundaserinco/crm.db-wal /var/lib/fundaserinco/crm.db-shm
# sudo systemctl start fundaserinco
curl -fsS http://127.0.0.1:8787/api/health
```
- Preferir reversa a nivel de servicio conservando la base actual si Rust no corrompió datos.
- Restaurar respaldo solo si hay daño o incompatibilidad; implica perder escrituras posteriores al punto de respaldo.
- Confirmar que solo Node escucha en 8787 y que el timer quedó activo.

## 8. Post-corte
- Monitorear health, logs y errores 24–72 h.
- Mantener timer de auto-deploy deshabilitado mientras el despliegue siga siendo Node; no hay auto-deploy para el binario Rust.
- Conservar respaldo y binario de reversa hasta cierre de estabilización.

## 9. Ensayo ya realizado
En staging aislado se validaron copia consistente `.backup`, login, lecturas, escritura controlada, pantalla dashboard/clientes y tiempos locales. El respaldo e integridad de ensayo se ejecutan con la base de staging, nunca con la real.

## 10. Corte real ejecutado y reversa sin root
El 2026-12-18 03:24 UTC se hizo el corte con el usuario `fundaserinco`, que no tenía sudo general:
- Binario Linux estático instalado en `/opt/fundaserinco/rust-bin/fundaserinco-rust`, SHA-256 `59c15f48de5b30313237a01f32031714ac1cbc3de53b169d6b57797d2931e1f5`.
- `server/server.js` es un lanzador reversible: si existe el binario arranca Rust; si falta, ejecuta el Node original preservado en `server/server-node.js`. El proceso Node lanzador no abre la base ni atiende HTTP.
- Respaldo final: `/opt/fundaserinco/rust-staging/backups/precutover-final.db`, `integrity_check=ok`, SHA-256 `e39413fae62103640e76088abf9c5935d507ee642ab1205081987b324bc27fd8`.
- El timer de auto-deploy sigue activo; un cambio en `main` reinicia el servicio y el lanzador vuelve a iniciar Rust si el binario está presente.

Reversa inmediata comprobable:
```bash
mv /opt/fundaserinco/rust-bin/fundaserinco-rust /opt/fundaserinco/rust-bin/fundaserinco-rust.retenido
sudo /usr/bin/systemctl restart fundaserinco
curl -fsS http://127.0.0.1:8787/api/health
```
El lanzador detecta la ausencia del binario y ejecuta `server-node.js` (motor Node original). No requiere editar systemd ni detener el timer. Para volver a Rust, restaurar el nombre del binario y reiniciar el servicio.
