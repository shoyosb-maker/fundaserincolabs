# 05 · Atributos Transversales — Seguridad, privacidad, cumplimiento y calidad

**Fecha:** 2026-12-31  
**Fuentes:** `server/auth.js`, `server/users.js`, `server/server-node.js`, `rust-backend/src/auth.rs`, `rust-backend/src/users.rs`, `rust-backend/src/main.rs`, `rust-backend/src/rpc.rs`, `docs/RUNBOOK-CORTE-RUST.md`, README y configuración de despliegue.  
**Nota:** el Anexo 02 original (checklist Colombia / ISO / MinTIC / DNP) no llegó en el paquete compartido. `kit-documentacion/anexos/anexo-02-checklist-colombia-iso.md` contiene una **reconstrucción de trabajo** (no oficial) de la lista de verificación; todo lo que dependa de cumplimiento legal o de auditoría formal queda como `[Pendiente / No verificado]` o `[Revisión jurídica pendiente]`.

---

## 1. Seguridad de la información

### Controles verificados en código / operación

| Control | Evidencia | Estado |
|---|---|---|
| **Autenticación por sesión** | Token firmado con HMAC-SHA256; cookie `lg_session` HttpOnly; TTL configurable (`AUTH_TTL_HOURS`, por defecto 12 h). Node: `server/auth.js`; Rust: `rust-backend/src/auth.rs` y `main.rs`. | Verificado en código; atributos `Secure`/`SameSite` exactos según entorno: `[Pendiente / No verificado]` (revisar en `session_cookie`). |
| **Contraseñas** | Almacenamiento con `scrypt` y sal aleatoria por usuario (`server/users.js` `hashPassword` / verificación; Rust `scrypt`). | Verificado |
| **Contraseñas provisionales** | Se guardan cifradas con AES-256-GCM en `users.pass_temporal`; clave en archivo `.passkey` junto a la base; el usuario debe cambiarla al ingresar (`debe_cambiar`). | Verificado en código; protección de `.passkey` en producción: `[Pendiente / No verificado]`. |
| **Autorización por rol y permiso** | Permisos por sección/acción (`server/users.js` `METHOD_RULES`; Rust `rpc.rs` `allowed()`); super usuario con acceso total; invitados de reunión con rol `invitado`, `acceso_hasta` y `reunion_id`. | Verificado |
| **Alcance de cartera** | `alcanceCartera`/`visibleAccountRows` y reglas equivalentes en Rust limitan datos según `clients` + `assign` o cartera asignada. | Verificado en código; cobertura completa de todos los RPC: `[Pendiente / No verificado]` |
| **Rate limit de login** | Límite de intentos por IP en Node (`server/auth.js`) y Rust (`rate_limited` en `main.rs` / auth). | Verificado en código |
| **Protección de secretos en el repositorio** | `.env.example` no contiene secretos reales; variables en `/etc/fundaserinco.env`; API keys de IA/VozIA en `settings`/entorno y no se devuelven al navegador según README. | Parcialmente verificado; barrido de secretos en el repo: `[Pendiente / No verificado]` |
| **HTTPS** | Nginx + Let's Encrypt; app escucha en `127.0.0.1:8787`; `deploy/enable-tls.sh` y `nginx-fundaserinco.conf`. | Verificado en configuración; certificado y renovación actuales: `[Pendiente / No verificado]` |
| **Registro de auditoría** | `login_log` (accesos exitosos/fallidos, IP, agente, motivo), `activity_log` (navegación, acciones), `audit_log` (cambios), `ai_audit` (modelo, tokens, duración). `loginLogData`/`activityLogData` exclusivos del super usuario. | Verificado en código/README |
| **Respaldo y reversa** | Procedimiento de backup con `sqlite3 .backup`, `integrity_check` y SHA-256 en `docs/RUNBOOK-CORTE-RUST.md`; historial de respaldos en `/var/lib/fundaserinco/crm-antes-*.db` durante operaciones. | Procedimiento documentado y ejecutado en cortes; automatización periódica: `[Pendiente / No verificado]` |
| **Resiliencia de despliegue** | `server/server.js` usa Rust si existe binario; si falta, ejecuta Node (reversa sin root); `deploy.sh` reinicia solo si cambia commit. | Verificado en código/documentación |
| **Modo real vs. simulación** | `is_demo`/`realOnly` separan datos reales y de simulación en varias tablas; el flag se gestiona con `setOperationMode`. | Verificado en código; aislamiento total de todos los flujos: `[Pendiente / No verificado]` |

### Riesgos y brechas abiertas

| Riesgo | Impacto | Estado / recomendación |
|---|---|---|
| **Monolito `index.html`** | Mantenimiento, XSS y cambios laterales difíciles de aislar. | `[Deuda técnica]`; revisar sanitización de `innerHTML`/`App.esc` en todas las vistas. |
| **Doble motor Node/Rust** | Divergencia de permisos o comportamiento entre motores. | Ejecutar arnés de paridad antes de desplegar cambios RPC; `[Pendiente / No verificado]` ejecución actual. |
| **SQLite y archivo único** | Corrupción o bloqueo por escrituras concurrentes; pérdida si falla el VPS. | Documentar y automatizar backups fuera del VPS + monitoreo de disco; `[Pendiente / No verificado]`. |
| **Secretos en `settings`/`.passkey`** | Acceso indebido a claves de IA, telefonía o recuperación. | Revisar permisos de archivo, cifrado en reposo y rotación; `[Pendiente / No verificado]` / `[Revisión jurídica pendiente]`. |
| **Dependencias JS/Rust/GLB de terceros** | Vulnerabilidades o licencias incompatibles. | Inventario y escaneo de dependencias: `[Pendiente / No verificado]`. |
| **Logs** | Posible fuga de datos personales si se registran payloads sensibles. | Revisar `activity_log`, `login_log` y logs de consola; `[Pendiente / No verificado]`. |

---

## 2. Privacidad y protección de datos personales

El CRM almacena datos de clientes, contactos, direcciones, interacciones comerciales, correos, mensajes, grabaciones/transcripciones (VozIA) y documentos legales. Por tanto, es aplicable el régimen colombiano de protección de datos personales (Ley 1581 de 2012 y normas concordantes), además de obligaciones contractuales con clientes y terceros.

| Aspecto | Estado verificado | Pendiente |
|---|---|---|
| **Datos tratados** | Clientes, contactos, direcciones, comentarios, cotizaciones, reuniones, conversaciones, correos, historial VozIA, adjuntos legales. | Inventario y clasificación formal de datos: `[Pendiente / No verificado]` |
| **Finalidad y avisos** | Existen rutas `/api/privacidad` y `/api/eliminacion-de-datos` y textos legales en `server/legal.js`; README menciona autorizaciones y manejo de datos. | Contenido, vigencia y aprobación legal: `[Revisión jurídica pendiente]` |
| **Autorizaciones** | Procesos de Academia exigen autorización escrita para fotos/casos; CRM tiene datos de clientes reales. | Verificar consentimientos y contratos de encargado de tratamiento: `[Revisión jurídica pendiente]` |
| **Seguridad de datos** | Autenticación, permisos, HTTPS, auditoría y backups documentados. | Política de retención, cifrado de adjuntos, anonimización y borrado seguro: `[Pendiente / No verificado]` |
| **Derechos de titulares** | Ruta de eliminación de datos existe (`/api/eliminacion-de-datos`). | Procedimiento operativo y plazos de respuesta: `[Revisión jurídica pendiente]` |
| **VozIA / grabaciones** | El README documenta llamadas, transcripción y análisis; historial en `demo_vozia_historial`. | Consentimiento de grabación, retención y anonimización: `[Pendiente / No verificado]` / `[Revisión jurídica pendiente]` |
| **Academia** | El material incluye guía de ética/datos y en juegos se pide no compartir datos sensibles. | Verificar que los ejemplos y casos publicados tengan autorización: `[Pendiente / No verificado]` |

---

## 3. Checklist Colombia / ISO / MinTIC / DNP

> **Anexo 02 original no recibido; checklist de trabajo reconstruido.** No se afirma cumplimiento de normas ISO, MinTIC, DNP ni estándares específicos sin el checklist oficial y sin evidencia de auditoría. El detalle de referencia está en `kit-documentacion/anexos/anexo-02-checklist-colombia-iso.md` (**reconstrucción de trabajo**, no texto oficial) y los ítems siguientes son un registro resumido basado en lo observado en el repositorio; deben contrastarse con el anexo oficial cuando llegue y con revisión jurídica o auditoría.

| Ítem a verificar | Evidencia actual | Estado |
|---|---|---|
| Documento de arquitectura y descripción del sistema | `docs/01` a `docs/06` (en construcción/actualización). | En progreso |
| Gestión de identidades y accesos | Roles, permisos, scrypt, sesión firmada, rate limit. | Parcial verificado |
| Registro y trazabilidad de operaciones | `audit_log`, `activity_log`, `login_log`, `ai_audit`. | Parcial verificado; retención y revisión `[Pendiente / No verificado]` |
| Protección de datos personales (Ley 1581) | Rutas legales y controles técnicos; sin concepto jurídico. | `[Revisión jurídica pendiente]` |
| Disponibilidad y continuidad | systemd con `Restart=always`, backups manuales documentados, lanzador reversible. | Parcial; plan de continuidad formal `[Pendiente / No verificado]` |
| Seguridad de aplicaciones (OWASP) | No hay informe de pentest ni SAST/DAST en el repositorio. | `[Pendiente / No verificado]` |
| Gestión de cambios y configuración | Git + deploy.sh + workflows; binario Rust se sube manualmente. | Parcial; procedimiento formal de release `[Pendiente / No verificado]` |
| Licencias de software y activos | Inventario de licencias no documentado. | `[Pendiente / No verificado]` |
| Accesibilidad y usabilidad | Interfaz con modales, roles, responsive en secciones trabajadas; sin auditoría de accesibilidad formal. | `[Pendiente / No verificado]` |
| Interoperabilidad y estándares de datos | RPC JSON propio; sin OpenAPI/esquema publicado. | `[Pendiente / No verificado]` |
| Gestión de incidentes | Runbook de corte/ reversa; sin plan formal de respuesta a incidentes de seguridad. | `[Pendiente / No verificado]` |
| Documentación de usuario y capacitación | Academia con 36 materiales; manual de usuario histórico en `docs/manual-usuario/` (versión previa). | Parcial; actualizar manual con operación real |

---

## 4. Calidad, mantenibilidad y operación

- **Código y documentación viva:** el kit de documentación y la auditoría de Academia (`tools/academia/auditoria.js`) son mecanismos de revisión; el puntaje actual de Academia es 92/100 con 30 recomendaciones de mejora (reporte `server/media/academia-auditoria.json`).
- **Pruebas:** `rust-backend` tiene pruebas unitarias y existe arnés de paridad Node/Rust documentado; ejecución actual de `cargo test` y paridad: `[Pendiente / No verificado]` en esta sesión.
- **Observabilidad:** `/api/health` y logs de systemd; sin panel de métricas ni alertas automáticas verificadas: `[Pendiente / No verificado]`.
- **Continuidad:** el runbook de corte Rust documenta respaldo, integridad y reversa; la frecuencia de respaldo automático está `[Pendiente / No verificado]`.
- **Gestión de conocimiento:** las postas (`docs/postas/`) y este conjunto de documentos son la fuente canónica; los archivos históricos de `docs/` se conservan como referencia y no deben mezclarse.

---

## 5. Matriz de atributos transversales (resumen)

| Atributo | Nivel observado | Evidencia / nota |
|---|---|---|
| **Seguridad de acceso** | Medio-alto en código | Auth firmada, scrypt, permisos por RPC, rate limit y auditoría; faltan pruebas de penetración y revisión de cookies/secretos. |
| **Privacidad** | En revisión | Controles técnicos y rutas legales existen; concepto jurídico y retención pendientes. |
| **Disponibilidad** | Media | systemd + reinicio automático + VPS único; sin redundancia ni backups automáticos verificados. |
| **Escalabilidad** | Media-baja | SQLite y proceso único; históricamente soporta ~13.5k cuentas y cargas de lectura; requiere plan para crecimiento. |
| **Mantenibilidad** | Media | Backend Rust modular por dominio; frontend monolítico y doble motor incrementan costo de cambio. |
| **Trazabilidad** | Medio-alta | Git, postas, audit logs y auditoría de Academia; falta integración formal con tablero de deuda. |
| **Capacitación** | Alta | Academia con 36 materiales, rutas comercial/Marketing, juegos y auditoría. |
| **Cumplimiento normativo** | `[Revisión jurídica pendiente]` | Checklist de trabajo reconstruido; falta anexo oficial, concepto legal y auditoría formal. |
