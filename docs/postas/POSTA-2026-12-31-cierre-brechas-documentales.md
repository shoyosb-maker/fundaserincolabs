# POSTA: Cierre de brechas documentales y operativas

## Fecha
2026-12-31

## Destino alcanzado (Roadmap Dual)
- **Ruta planeada (baseline):** `[Propuesta de baseline / Pendiente de ratificación de Dirección]` (ver `docs/02-roadmap-dual.md`).
- **Ruta ejecutada (real):** cierre de las brechas identificadas tras la línea base: Anexos 02/03 reconstruidos como documentos de trabajo, artefacto HTML interactivo + PDF, inventario real de producción, respaldo local corregido/ejecutado y CI documental.

## Estado del complejo al finalizar este sprint
- **Torres activas:** sin cambios funcionales en el CRM; se documenta y se refuerza operación/respaldo.
- **Sótano / Motor y DB:** sin cambios de motor; inventario real de producción verificado: **32 tablas** en `/var/lib/fundaserinco/crm.db`; conteos de referencia: 13 usuarios, 13.463 cuentas, 87 `library_items`, `quotes/quote_items/meetings/projects/attachments/client_pipeline` en 0.
- **Portería / Seguridad:** sin cambios; revisión jurídica sigue `[Revisión jurídica pendiente]`.
- **Integraciones activas:** estado real de credenciales sigue `[Pendiente / No verificado]` (no se consultaron secretos).
- **Deuda técnica aceptada:** baseline sin ratificar; Anexos 02/03 originales faltantes; respaldo automático pendiente de instalar timers con root; revisión legal, pentest/licencias y CI de paridad Node/Rust pendientes.

## Cambios respecto a la posta anterior
- Torres agregadas / modificadas / eliminadas: sin cambios en Torres del CRM; nueva documentación y automatizaciones de soporte.
- Cambios en base de datos o contratos de API: ninguno.
- Cambios en infraestructura/operación:
  - `server/ops/fundaserinco-crm-backup.sh` corregido: valida `PRAGMA integrity_check`, tablas esenciales actuales (`accounts`, `users`, `quotes`), comprime con gzip, genera SHA-256 y retiene 14 días en `/var/lib/fundaserinco/backups`.
  - `server/ops/fundaserinco-crm-backup-offsite.sh` alineado con el nuevo directorio local.
  - Unidades de referencia `server/ops/fundaserinco-crm-backup.service` y `.timer` agregadas (instalación con root pendiente).
  - `deploy/build-rust-musl.sh` agregado para compilación reproducible y verificación SHA-256.
- Documentación:
  - `kit-documentacion/anexos/anexo-02-checklist-colombia-iso.md` y `anexo-03-ficha-tecnica-conectividad.md` reconstruidos como **documento de trabajo no oficial**.
  - `tools/docs/construir-artefacto.js` genera `docs/export/documentacion-interactiva.html` (HTML5/CSS3/JS vanilla, 11 vistas, `ARCHIVOS`/`ESTRUCTURA` reales, figuras SVG con fallback y modal).
  - `docs/export/documentacion-sistema-2026-12-31.pdf` generado desde el HTML.
  - `tools/docs/verificar-enlaces.js` y workflow `.github/workflows/docs-check.yml`.
  - `docs/02`, `docs/04`, `docs/05`, `docs/06`, `docs/README.md` y `README.md` actualizados.

## Decisiones clave y trade-offs
- **Decisión (DEC-010):** reconstruir Anexos 02 y 03 como documentos de trabajo etiquetados como no oficiales.
  - **Motivo / Trade-off:** avanzar con lo disponible sin declarar cumplimiento; deben reemplazarse o contrastarse con los originales cuando lleguen.
- **Decisión (DEC-011):** artefacto interactivo generado con script reproducible y datos embebidos reales.
  - **Motivo / Trade-off:** autocontenido y sin dependencias; requiere regenerar manualmente tras cambios.
- **Decisión (DEC-012):** corregir el script de respaldo existente en lugar de crear uno paralelo.
  - **Motivo / Trade-off:** evita duplicidad y corrige un script que validaba tablas de logística ya eliminadas; los timers requieren root y quedan pendientes de instalación.

## Próximo destino planificado
- Instalar timers de respaldo local/offsite con root y ensayar restauración (BCK-03).
- Recibir Anexos 02/03 originales y reemplazar reconstrucciones (BCK-01).
- Revisión jurídica (BCK-02); ratificación del baseline; paridad Node/Rust en CI (BCK-05); reducción de deuda del frontend (BCK-04); licencias (BCK-10).
- Criterio: documentación revisada, respaldos programados y verificados, y baseline ratificado.

## Artefactos y archivos modificados
- `kit-documentacion/anexos/anexo-02-checklist-colombia-iso.md`
- `kit-documentacion/anexos/anexo-03-ficha-tecnica-conectividad.md`
- `tools/docs/construir-artefacto.js`, `tools/docs/verificar-enlaces.js`
- `docs/export/documentacion-interactiva.html`, `docs/export/documentacion-sistema-2026-12-31.pdf`, `docs/export/imagenes/arquitectura-torres.svg`, `docs/export/imagenes/flujo-rpc.svg`
- `server/ops/fundaserinco-crm-backup.sh`, `server/ops/fundaserinco-crm-backup-offsite.sh`, `server/ops/fundaserinco-crm-backup.service`, `server/ops/fundaserinco-crm-backup.timer`
- `deploy/build-rust-musl.sh`
- `.github/workflows/docs-check.yml`
- `docs/02-roadmap-dual.md`, `docs/04-componentes-estructurales.md`, `docs/05-atributos-transversales.md`, `docs/06-scrum-y-trazabilidad.md`, `docs/README.md`, `README.md`

## Resultado del respaldo local ejecutado
- **Ejecutado en producción:** `bash /opt/fundaserinco/server/ops/fundaserinco-crm-backup.sh` el **2026-12-31 19:11 UTC**.
- **Archivo local:** `/var/lib/fundaserinco/backups/crm-20261231-1911.db.gz` (2.687.511 bytes comprimidos).
- **SHA-256 del respaldo sin comprimir:** `946d85fb9851af4a969ba67f6aec59b61e481bf60c71a71e4fe86f1eb76dcfc9` (coincide con `crm-20261231-1911.db.sha256` y con `sha256sum` tras descomprimir).
- **Verificación:** `gzip -t` OK; `PRAGMA integrity_check` = `ok`; 32 tablas; 13.463 cuentas; 13 usuarios.
- **Pendiente:** instalar `fundaserinco-crm-backup.timer` y `fundaserinco-crm-backup-offsite.timer` con root, configurar rclone y ensayar restauración (BCK-03 sigue parcial).
