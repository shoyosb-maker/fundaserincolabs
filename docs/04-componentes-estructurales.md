# 04 · Componentes Estructurales — Stack, bases de datos, interoperabilidad e IoT

**Fecha:** 2026-12-31  
**Fuente:** inspección de `package.json`, `server/*.js`, `rust-backend/Cargo.toml`, `rust-backend/src/*.rs`, README, `docs/PLAN-CIERRE-MIGRACION-RUST.md`, `docs/RUNBOOK-CORTE-RUST.md` y configuración de despliegue.  
**Nota:** el Anexo 03 original del kit no llegó en el paquete compartido; `kit-documentacion/anexos/anexo-03-ficha-tecnica-conectividad.md` contiene una **reconstrucción de trabajo** basada en el código y en la consulta a producción. Lo que no se pudo verificar se marca `[Pendiente / No verificado]`.

---

## 1. Stack por capa

| Capa | Tecnología verificada | Versión / configuración | Observación |
|---|---|---|---|
| **Frontend** | HTML5, CSS3, JavaScript vanilla; Three.js en módulos 3D; SPA en `index.html`. | Sin compilador ni framework en `package.json`; el navegador carga `index.html` + `assets/*`. | `index.html` ~1,57 MB; assets externos de Academia, Characters y Brand. |
| **Lanzador** | Node.js | `>=22` en `package.json`; `server/server.js` usa `fs`, `path`, `child_process`. | Elige Rust si existe `rust-bin/fundaserinco-rust`; si no, ejecuta `server/server-node.js`. |
| **Backend principal (producción)** | Rust 2024 + Axum 0.8 + Tokio + Serde + Reqwest + Rusqlite (bundled) + Scrypt + AES-GCM + HMAC/SHA2 + Tower HTTP (compresión gzip). | `rust-backend/Cargo.toml`; binario `x86_64-unknown-linux-musl` compilado con `cargo-zigbuild`; 144 métodos RPC en `rpc.rs`. | Motor activo verificado en producción (`fundaserinco-rust`). |
| **Backend de respaldo** | Node.js con `node:sqlite` (DatabaseSync), módulos propios, sin dependencias npm externas declaradas. | `server/server-node.js`, `server/api.js`, `server/db.js`, etc. | Reversa inmediata quitando/renombrando el binario Rust y reiniciando el servicio. |
| **Base de datos** | SQLite 3 con WAL, `foreign_keys=ON`, `busy_timeout=5000`. | `DB_PATH` (`/var/lib/fundaserinco/crm.db` en producción), `FILES_DIR` (`/var/lib/fundaserinco/files`). | Producción verificada el 2026-12-31: **32 tablas**; Rust usa las mismas tablas. |
| **Archivos y medios** | Sistema de archivos del VPS; rutas `/api/files/*`, `/api/media/*`, `/api/avatars/*`. | `server/media` (JSON de Academia, GLB, videos, imágenes), `server/data`, `FILES_DIR`. | Adjuntos legales y generales en `attachments`; autorización por permiso en rutas legales según README. |
| **Servidor web / proxy** | Nginx + HTTPS Let's Encrypt; app escucha `127.0.0.1:8787`. | `deploy/nginx-fundaserinco.conf`, `deploy/enable-tls.sh`. | Nginx publica `/api/` y estáticos. |
| **Servicio / despliegue** | systemd `fundaserinco.service`; timer `fundaserinco-deploy.timer`; workflow GitHub Actions opcional. | `deploy/fundaserinco.service`, `deploy/fundaserinco-deploy.*`, `.github/workflows/deploy.yml`. | `deploy.sh` hace `git reset --hard origin/main` y reinicia si cambió commit. El binario Rust se sube por separado. |
| **Observabilidad disponible** | `/api/health` (ok, versión, build, counts), logs de consola, tablas `audit_log`, `activity_log`, `login_log`, `ai_audit`; journalctl en el VPS. | `server/api.js` / `rust-backend/src/api.rs`; `docs/` históricos. | Monitoreo externo, alertas y retención de logs: `[Pendiente / No verificado]`. |

---

## 2. Bases de datos

### SQLite principal

- **Ruta de producción:** `/var/lib/fundaserinco/crm.db` (configurable por `DB_PATH`).
- **Modo:** WAL, claves foráneas activas, `busy_timeout` 5 s; acceso Node con `node:sqlite` y Rust con `rusqlite` protegido por `Mutex<Connection>`.
- **Respaldo:** procedimiento documentado en `docs/RUNBOOK-CORTE-RUST.md` (checkpoint WAL, `.backup`, `integrity_check`, SHA-256); se han creado respaldos con prefijo `/var/lib/fundaserinco/crm-antes-*.db` en operaciones puntuales verificadas.
- **Tablas verificadas en producción el 2026-12-31 (32, consulta directa a `sqlite_master`):**

| Grupo | Tablas |
|---|---|
| **Núcleo y usuarios** | `settings`, `users`, `role_permissions`, `password_resets`, `login_log`, `activity_log`, `audit_log` |
| **Clientes y cartera** | `accounts`, `account_assignments`, `account_addresses`, `account_contacts`, `account_interactions`, `account_comments`, `client_pipeline`, `import_jobs` |
| **Cotizaciones** | `quotes`, `quote_items` |
| **Agenda y sala** | `meetings`, `meeting_attendance` |
| **Contenido y proyectos** | `projects`, `library_items` |
| **Comunicaciones** | `emails`, `email_templates`, `email_events`, `webhook_events`, `meta_leads`, `wa_templates`, `wa_outbox` |
| **IA y demos** | `ai_audit`, `demo_vozia_historial` |
| **Adjuntos y estado** | `attachments`, `app_state` |

- **Conteos de referencia en producción (2026-12-31):** `users` 13 · `accounts` 13.463 · `library_items` 87 · `ai_audit` 14 · `login_log` 27 · `activity_log` 231 · `audit_log` 117 · `quotes`, `quote_items`, `meetings`, `projects`, `attachments` y `client_pipeline` en 0. Son datos de ese corte y cambian con la operación.
- **Nota de esquema:** `server/db.js` no declara la tabla `chats`; las conversaciones se persisten en otros almacenes/estado según el módulo. El inventario anterior es el de producción, no solo el del esquema declarativo.

### Almacenes complementarios

- **Archivos adjuntos:** binarios referenciados desde `attachments`; ruta `FILES_DIR` (en producción `/var/lib/fundaserinco/files` según runbook).
- **Medios estáticos:** `server/media/*` (JSON de Academia, GLB, video, imágenes, fuentes de datos de mapas).
- **Navegador:** `localStorage` por usuario para progreso de Academia, pestaña de pipeline, selección de personaje y preferencia de fondo/tema; no contiene secretos.

---

## 3. Interoperabilidad y contratos

### Rutas HTTP principales

| Ruta | Método / uso | Capa |
|---|---|---|
| `/api/health` | GET · estado y conteos | Público |
| `/api/session` | GET · sesión actual | Público |
| `/api/login`, `/api/logout` | POST · autenticación y cierre | Público |
| `/api/rpc/{método}` | POST · API RPC principal | Autenticado + permiso por método |
| `/api/rpc/requestPasswordReset`, `/api/rpc/resetPassword` | POST · recuperación pública | Público controlado |
| `/api/webhooks/meta` | GET/POST · webhook Meta | Firma/verificación según implementación |
| `/api/privacidad`, `/api/eliminacion-de-datos`, `/api/guia-publicacion` | GET/POST · páginas legales y guía | Público |
| `/api/demos`, `/api/demos/*` | GET/POST · demos VozIA y llamadas | Autenticado / según demo |
| `/api/files/*`, `/api/media/*`, `/api/avatars/*` | GET · adjuntos, medios y avatares | Controlado por ruta/permiso |

### Contrato RPC

- **Rust:** `IMPLEMENTED` en `rust-backend/src/rpc.rs` contiene **144** métodos (verificado el 2026-12-31), incluidos `bootstrap`, clientes, cartera, pipeline, cotizaciones, agenda, sala, proyectos, biblioteca, demos, usuarios, ajustes, auditoría, IA, Meta, webhooks, `aiAgent`, `academiaChat` y `transcribeBuffer`.
- **Node:** `server/api.js` exporta los métodos usados por `server-node.js`; `server/users.js` `METHOD_RULES` define permisos por método.
- **Forma de respuesta:** los RPC devuelven JSON dentro de `{ result: ... }` en Node; el frontend `App.api(name, payload)` resuelve el resultado o rechaza con error. En Rust las rutas devuelven JSON directo con envoltura equivalente al contrato del cliente.
- **Idempotencia / versionado:** `[Pendiente / No verificado]`; no se encontró versión de contrato RPC ni esquema OpenAPI/Swagger en el repositorio.
- **Paridad Node/Rust:** el plan de migración reporta arnés `tools/parity_node_rust.py` con suites smoke/core/write/permissions/webhooks/IA; los resultados históricos están en `docs/PLAN-CIERRE-MIGRACION-RUST.md`. Ejecución actual del arnés: `[Pendiente / No verificado]` en este entorno.

### Integraciones externas

| Integración | Evidencia en código / documentación | Estado de activación |
|---|---|---|
| **Proveedores de IA** | `server/ai.js` define DeepSeek, OpenAI, Anthropic, Kimi (Moonshot) y Qwen; `rust-backend/src/ai_core.rs` y `ai_extra.rs` implementan llamadas y agente. Claves en `settings` (`ai_key_<proveedor>`) o entorno. | Configurable; proveedor activo real: `[Pendiente / No verificado]` (no se consultaron secretos). |
| **Meta / WhatsApp** | `server/meta.js`, `rust-backend/src/meta_ops.rs`, `meta_ads.rs`, `webhooks.rs`; tablas `meta_leads`, `wa_templates`, `wa_outbox`, `webhook_events`; webhook `/api/webhooks/meta`. | Implementado/configurable; activación con credenciales de producción: `[Pendiente / No verificado]`. |
| **Correo SMTP** | `server/email.js`, `rust-backend/src/email.rs`, `smtp.rs`; tablas `emails`, `email_templates`, `email_events`. | Configurable; credenciales activas: `[Pendiente / No verificado]`. |
| **Sala de reuniones LiveKit** | `server/agenda`/`api.js` y `rust-backend/src/agenda.rs`; variables `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`; token firmado por persona/reunión. | Implementado; configuración activa: `[Pendiente / No verificado]`. |
| **VozIA — ElevenLabs Agents / Twilio / DeepSeek** | `server/demos.js`, `server/demos/vozia/*`, `rust-backend/src/demos.rs`; claves `vozia_*` en `settings`; número de prueba documentado en README. | Implementado; llamadas reales dependen de claves/telefonía configuradas: `[Pendiente / No verificado]`. |
| **Enlaces Meet / Teams / Zoom** | README indica que se guarda el enlace de la reunión como respaldo. | Enlace externo, no integración API. |
| **3D / GLB** | `server/media/*.glb`, `assets/academia/academia3d.js`, `assets/characters/characters3d.js`, scripts `tools/blender/`. | Activo en cliente con fallback sin WebGL. |
| **Hardware / IoT de campo (CCTV, sensores, PLC)** | No se encontraron integraciones directas en este repositorio. | `[Pendiente / No verificado]` — el CRM no opera hardware de campo; si existe otro sistema, documentarlo aparte. |

---

## 4. Escalabilidad, concurrencia y límites observados

- **Arquitectura actual:** un VPS, un proceso Node lanzador, un proceso Rust y un único archivo SQLite; SQLite serializa escrituras y Rust usa `Mutex<Connection>` para acceso local. Es adecuado para la operación actual (≈13.463 cuentas en producción al 2026-12-31 según `/api/health` del servidor), pero el crecimiento de usuarios concurrentes, adjuntos o integraciones exigirá evaluar separación de lectura, réplicas o motor cliente-servidor.
- **Evidencia histórica de migración:** `docs/PLAN-CIERRE-MIGRACION-RUST.md` reporta 13.481 cuentas en la copia de staging (2026-12-18), 40 lecturas pequeñas concurrentes con 8 hilos sin errores vía túnel, RSS ~299 MB tras carga, y tiempos directos en localhost: `accountsList` 0.59 s, `reportsData` 0.34 s, `projectsData` 0.33 s, `analyticsData` 0.56 s, `pipelineData` < 1 ms. Son mediciones de staging histórico, no un benchmark continuo actual.
- **Frontend:** un solo `index.html` (~1,57 MB) más assets; el tiempo de carga inicial depende de la red, del renderizado y de Three.js cuando se activa.
- **Medios:** videos, GLB y JSON de Academia se sirven como estáticos; el tamaño de `index.html` y de medios afecta ancho de banda del VPS.
- **Respaldos y recuperación:** runbook documentado; frecuencia automática de backup y prueba de restauración periódica: `[Pendiente / No verificado]`.
- **Observabilidad y límites:** no se encontró panel de métricas de infraestructura (Prometheus/Grafana) ni alertas automáticas; `[Pendiente / No verificado]`.
- **Cómo escalar (líneas futuras, sin afirmar que estén implementadas):** sacar el binario Rust a despliegue independiente del repositorio, agregar respaldo automático de SQLite y filesystem, separar tareas pesadas de IA a cola/async (existe `ai_async.rs` en Rust, alcance exacto `[Pendiente / No verificado]`), cifrar adjuntos sensibles y monitorear `/api/health`.

---

## 5. Vacíos de este documento

- Anexo 03 original: **no recibido**; `kit-documentacion/anexos/anexo-03-ficha-tecnica-conectividad.md` es una reconstrucción de trabajo basada en evidencia del código y de producción.
- Inventario de tablas en producción: **verificado el 2026-12-31 (32 tablas)**; las migraciones formales/versionadas siguen `[Pendiente / No verificado]`.
- Licencias de todas las dependencias y activos de terceros: `[Pendiente / No verificado]`.
- Estado real de credenciales/integraciones activas: no se consultaron secretos por política de seguridad; validar con dirección/operaciones.
