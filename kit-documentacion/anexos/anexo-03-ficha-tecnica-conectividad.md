# ANEXO 03 — Ficha técnica: bases de datos, interoperabilidad, IoT y escalabilidad

> **Estado del archivo:** **[Reconstrucción de trabajo / Original no recibido]**
>
> El archivo original del Anexo 03 no llegó en el paquete compartido. Esta ficha se reconstruye el 2026-12-31 con base en la inspección directa del código, la configuración de despliegue y la consulta a producción, como plantilla de trabajo para `/docs/04-componentes-estructurales.md`. Lo no verificado se marca `[Pendiente / No verificado]`.

## 1. Identificación del sistema

| Campo | Valor verificado |
|---|---|
| **Sistema** | Fundaserinco CRM |
| **Propósito** | CRM comercial y administrativo con IA, pipeline, clientes, cotizaciones, proyectos, marketing, jurídico, sala de reuniones y Academia de capacitación. |
| **Versión / commit de referencia** | `package.json` 0.1.0; producción en commit `4005d4b` (2026-12-31) tras documentación; código funcional `aadc2ea`. |
| **Arquitectura** | SPA en `index.html`; backend Rust (Axum) como motor principal; Node.js como lanzador y motor de reversa; SQLite local; archivos y medios en disco. |
| **Entorno de producción** | VPS Hetzner `89.167.99.218`, systemd `fundaserinco.service`, Nginx + HTTPS Let's Encrypt, dominio `www.fundaserincolabs.com`. |

## 2. Base de datos

| Aspecto | Detalle verificado | Estado |
|---|---|---|
| **Motor** | SQLite 3 (WAL, foreign keys, busy_timeout 5000 ms); Node `node:sqlite`, Rust `rusqlite` protegido por `Mutex<Connection>`. | Verificado |
| **Ruta** | `/var/lib/fundaserinco/crm.db` (configurable por `DB_PATH`). | Verificado en runbook/despliegue |
| **Tablas en producción (2026-12-31)** | **32 tablas**: `account_addresses`, `account_assignments`, `account_comments`, `account_contacts`, `account_interactions`, `accounts`, `activity_log`, `ai_audit`, `app_state`, `attachments`, `audit_log`, `client_pipeline`, `demo_vozia_historial`, `email_events`, `email_templates`, `emails`, `import_jobs`, `library_items`, `login_log`, `meeting_attendance`, `meetings`, `meta_leads`, `password_resets`, `projects`, `quote_items`, `quotes`, `role_permissions`, `settings`, `users`, `wa_outbox`, `wa_templates`, `webhook_events`. | Verificado por consulta a `sqlite_master` |
| **Conteos de referencia (2026-12-31)** | `users` 13 · `accounts` 13.463 · `library_items` 87 · `ai_audit` 14 · `login_log` 27 · `activity_log` 231 · `audit_log` 117 · `quotes`, `quote_items`, `meetings`, `projects`, `attachments`, `client_pipeline` en 0. | Verificado en producción |
| **Migraciones** | Node crea/ajusta tablas al iniciar (`server/db.js`); Rust ejecuta siembra de Academia (`seed_academia_library`) y mantiene las tablas existentes. Inventario de migraciones formales/versionadas: `[Pendiente / No verificado]`. | Parcial |
| **Respaldos** | Procedimiento documentado en `docs/RUNBOOK-CORTE-RUST.md` (checkpoint WAL, `.backup`, `integrity_check`, SHA-256). Script reproducible `deploy/backup-crm.sh` agregado como referencia; programación automática en el servidor `[Pendiente / No verificado]`. | Parcial |
| **Retención y purga** | No hay política verificada de retención/eliminación automática de datos. | `[Pendiente / No verificado]` / `[Revisión jurídica pendiente]` |
| **Cifrado en reposo** | Cifrado de campos sensibles y de archivos adjuntos no verificado. | `[Pendiente / No verificado]` |
| **Integridad referencial** | `PRAGMA foreign_keys = ON` en Node y Rust. | Verificado en código |

## 3. Interoperabilidad

| Aspecto | Detalle verificado | Estado |
|---|---|---|
| **API interna** | RPC JSON vía `POST /api/rpc/{método}`; Node con `METHOD_RULES`, Rust con `allowed()` y 144 métodos en `IMPLEMENTED`. | Verificado |
| **Autenticación de API** | Cookie de sesión `lg_session` firmada (HMAC); rutas públicas limitadas (`/api/health`, `/api/session`, `/api/login`, `/api/logout`, recuperación de contraseña y páginas legales). | Verificado en código |
| **Contrato / versión** | No se encontró OpenAPI/Swagger ni versión de contrato RPC. | `[Pendiente / No verificado]` |
| **Estáticos y medios** | `/api/files/*`, `/api/media/*`, `/api/avatars/*`; `server/media` y `FILES_DIR`. | Verificado en rutas |
| **Webhooks** | `/api/webhooks/meta` para Meta/WhatsApp; verificación de firma en código (`meta`/`webhooks`). | Verificado en código; activación real `[Pendiente / No verificado]` |
| **Proveedores de IA** | DeepSeek, OpenAI, Anthropic, Kimi/Moonshot y Qwen configurables; agente con herramientas; `academiaChat` y `aiAgent`; auditoría `ai_audit`. | Implementado; proveedor/claves activas `[Pendiente / No verificado]` |
| **Correo** | SMTP (`server/email.js`, `rust-backend/src/email.rs`, `smtp.rs`); plantillas y eventos. | Configurable; activación real `[Pendiente / No verificado]` |
| **Sala de reuniones** | LiveKit; token firmado por persona y reunión; variables `LIVEKIT_*`; rol `invitado` con `acceso_hasta`. | Implementado; configuración real `[Pendiente / No verificado]` |
| **VozIA** | ElevenLabs Agents / Twilio / DeepSeek; endpoints `/api/demos/vozia/*`; historial `demo_vozia_historial`. | Implementado; activación real `[Pendiente / No verificado]` |
| **Paridad Node/Rust** | Arnés `tools/parity_node_rust.py` y resultados históricos en `docs/PLAN-CIERRE-MIGRACION-RUST.md`. | Parcial documentado; ejecución actual `[Pendiente / No verificado]` |

## 4. IoT / hardware de campo

| Aspecto | Detalle | Estado |
|---|---|---|
| **Integración directa con dispositivos IoT/CCTV/PLC/sensores desde el CRM** | No se encontró código de integración en este repositorio. | `[Pendiente / No verificado]` — si existe otro sistema, documentarlo aparte |
| **Protocolos de campo (Modbus, OPC-UA, MQTT, BACnet, ONVIF)** | No implementados en este código; corresponden a la oferta de servicios de ingeniería/HMI que la fundación vende, no al CRM. | No aplica al CRM |
| **Mapas y 3D** | `mapa-colombia.glb`, modelos GLB de ingenieros y escenas de Academia; activos visuales en el navegador con Three.js. | Verificado |
| **Hardware de usuario** | Navegador moderno con WebGL opcional; cámara/micrófono para sala de reuniones y VozIA según permisos del navegador. | Verificado en README/código |

## 5. Escalabilidad, desempeño y operación

| Aspecto | Detalle | Estado |
|---|---|---|
| **Topología** | Un VPS; un proceso Node lanzador; un proceso Rust; una base SQLite; Nginx delante. | Verificado |
| **Concurrencia** | Rust serializa acceso a SQLite con `Mutex<Connection>`; SQLite con WAL y busy_timeout. | Verificado en código |
| **Datos de referencia** | Producción 2026-12-31: 13.463 cuentas, 13 usuarios, 87 materiales de biblioteca. Histórico staging 2026-12-18: 40 lecturas concurrentes con 8 hilos sin errores vía túnel, RSS ~299 MB; tiempos locales `accountsList` 0.59 s, `reportsData` 0.34 s, `projectsData` 0.33 s, `analyticsData` 0.56 s, `pipelineData` < 1 ms. | Verificado en producción/plan de migración; no es benchmark continuo |
| **Cuellos de botella observables** | `index.html` monolítico ~1,57 MB; medios pesados (videos/GLB); tareas de IA síncronas o asíncronas según flujo; SQLite de escritor único. | Verificado/documentado |
| **Alta disponibilidad / réplicas** | No verificada; un solo VPS. | `[Pendiente / No verificado]` |
| **Respaldo y recuperación (RTO/RPO)** | Sin RTO/RPO definidos ni backup automático verificado. | `[Pendiente / No verificado]` |
| **Observabilidad** | `/api/health`, logs de consola/journalctl, tablas de auditoría; sin métricas/alertas externas verificadas. | Parcial |
| **Monitoreo de seguridad** | Registro de accesos y actividad; sin SIEM/alertas automatizadas verificadas. | Parcial |

## 6. Vacíos de la ficha

- Original del Anexo 03 no recibido; esta ficha es de trabajo.
- Inventario de licencias de dependencias/activos: `[Pendiente / No verificado]`.
- Estado de credenciales e integraciones activas: no se consultaron secretos; `[Pendiente / No verificado]`.
- Pruebas formales de carga/estrés actuales: `[Pendiente / No verificado]`.

