# POSTA: Corte controlado del motor Node → Rust

## Fecha
2026-12-18

> **Nota de trazabilidad:** esta posta es una reconstrucción documental realizada el 2026-12-31 a partir de `docs/PLAN-CIERRE-MIGRACION-RUST.md`, `docs/RUNBOOK-CORTE-RUST.md`, historial Git y el código de despliegue. No se inventan fechas distintas a las registradas en esas fuentes.

## Destino alcanzado (Roadmap Dual)
- **Ruta planeada (baseline):** migrar el backend Node a Rust con paridad funcional y operativa, validar en staging y hacer un corte reversible. `[Baseline formal no definido con dirección]`
- **Ruta ejecutada (real):** backend Rust (Axum + SQLite) en producción desde el **2026-12-18 03:24 UTC**, con lanzador `server/server.js` que conserva Node como reversa inmediata.

## Estado del complejo al finalizar este sprint
- **Torres activas:** todas las vistas del CRM se sirven desde la SPA; el backend activo es Rust. Módulos Rust por dominio en `rust-backend/src/` (`accounts`, `portfolio`, `pipeline`, `quotes`, `agenda`, `content`, `reports`, `analytics`, `ai_core`, `ai_extra`, `ai_tools`, `chats`, `demos`, `email`, `meta_ops`, `webhooks`, `legal`, `user_admin`, etc.).
- **Sótano / Motor y DB:** Rust con Axum/Tokio/SQLite; binario Linux `x86_64-unknown-linux-musl`; base `/var/lib/fundaserinco/crm.db`.
- **Portería / Seguridad:** autenticación con token/cookie `lg_session`, permisos por método en `rpc.rs`, rate limit de login; `server/auth.js` y `server/server-node.js` preservados para el motor Node de reversa.
- **Integraciones activas:** las documentadas en el README y el plan de migración (IA, Meta/WhatsApp, SMTP, LiveKit, VozIA); estado real de credenciales al corte: `[Pendiente / No verificado]` en esta reconstrucción.
- **Deuda técnica aceptada:** doble implementación Node/Rust; binario Rust compilado y desplegado aparte; unidad systemd única sobre el lanzador; ejecución del arnés de paridad en CI `[Pendiente / No verificado]`.

## Cambios respecto a la posta anterior
- Torres agregadas / modificadas / eliminadas: sin cambios de UI en el corte; el cambio es de motor (Sótano/Portería).
- Cambios en base de datos o contratos de API: se mantiene el contrato RPC y el esquema SQLite; Rust implementa los métodos portados y la paridad se valida con `tools/parity_node_rust.py`.
- Cambios en seguridad o configuración: mismas variables de entorno (`AUTH_SECRET`, `DB_PATH`, `FILES_DIR`, `HOST`, `PORT`, `SERVE_STATIC`); arranque reversible mediante existencia de `rust-bin/fundaserinco-rust`.

## Decisiones clave y trade-offs
- **Decisión:** usar `server/server.js` como lanzador que arranca Rust si el binario existe y Node si no.
  - **Motivo / Trade-off:** reversa inmediata sin tocar systemd ni pedir root; se acepta una capa de arranque adicional y que el binario se gestione por separado (`DEC-003`, `DEC-004`).
- **Decisión:** mantener el corte con staging previo, copia consistente de producción, backup con `integrity_check` y SHA-256.
  - **Motivo / Trade-off:** reducir riesgo de pérdida de datos; el procedimiento es más largo y requiere ventana operativa.

## Próximo destino planificado
- Mantener paridad Node/Rust y monitorear producción; documentar hitos posteriores (Jurídico, actividad, personajes 3D y Academia) en postas siguientes.
- Criterio: health/login/lecturas críticas OK y sin regresiones funcionales.

## Artefactos y archivos modificados
- `server/server.js`
- `rust-backend/src/*` (implementación portada)
- `docs/PLAN-CIERRE-MIGRACION-RUST.md`
- `docs/RUNBOOK-CORTE-RUST.md`
- `deploy/fundaserinco-rust.service` (referencia de runbook)
- `/opt/fundaserinco/rust-bin/fundaserinco-rust` y respaldos de producción en el VPS (fuera del repositorio)
