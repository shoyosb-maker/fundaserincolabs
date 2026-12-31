# 02 · Roadmap Dual — Ruta planeada vs. ruta ejecutada

**Fecha:** 2026-12-31  
**Fuente de verdad:** historial Git del repositorio, README, `docs/PLAN-CIERRE-MIGRACION-RUST.md`, `docs/RUNBOOK-CORTE-RUST.md`, código y despliegue actual.  
**Regla anti-humo:** no se inventan fechas, alcances ni hitos que no estén en Git o en la documentación verificable.

---

## 1. Baseline ideal (ruta planeada)

**Estado:** `[Propuesta de baseline / Pendiente de ratificación de Dirección]`.

En el repositorio no existe un documento de alcance inicial firmado que describa el producto ideal completo. El 2026-12-31 se redacta la siguiente **propuesta de baseline**, reconstruida desde el README, los módulos implementados y las prioridades manifestadas, para que Dirección la ratifique o ajuste. No tiene carácter contractual mientras no esté aprobada.

| # | Capacidad del baseline propuesto | Evidencia actual en el repo | Estado |
|---|---|---|---|
| B1 | CRM web con autenticación, roles/permisos granulares, alcance de cartera y auditoría de accesos/actividad. | `server/auth.js`, `server/users.js`, `rust-backend/src/users.rs`, `rpc.rs`, tablas de auditoría. | Implementado |
| B2 | Núcleo comercial: Centro de mando, Pipeline dual, Clientes/cartera, Cuentas 360°, Cotizaciones, Informes, Importar y Proyectos. | `index.html` vistas, `server/api.js`, módulos Rust `accounts`, `pipeline`, `quotes`, `reports`, `analytics`, `content`. | Implementado |
| B3 | Comunicaciones e IA: Bandeja IA, Conversaciones, Automatizaciones, estudio de mercado con IA y agente. | `server/ai.js`, `ai_core.rs`, `ai_extra.rs`, `ai_tools.rs`, `meta_optim*.rs`, `email.rs`, `chats.rs`. | Implementado; activación real de canales `[Pendiente / No verificado]` |
| B4 | Agenda y sala de reuniones propia con invitados y asistencia. | `agenda.rs`, `meetings`, `meeting_attendance`, LiveKit en README/código. | Implementado; credenciales activas `[Pendiente / No verificado]` |
| B5 | Marketing, Jurídico, Demos/VozIA y Material de apoyo/Academia. | Vistas `marketing`, `legal`, `demos`, `library`; módulos Rust y assets Academia. | Implementado (Academia 36 materiales, 10 juegos) |
| B6 | Motor principal Rust con reversa inmediata a Node y paridad verificada. | `server/server.js`, `rust-backend/`, 144 RPC en Rust, arnés de paridad. | Implementado; ejecución de paridad en CI `[Pendiente / No verificado]` |
| B7 | Operación confiable: HTTPS, backups, staging y despliegue reproducible. | Nginx/Let's Encrypt, runbook, staging histórico, `deploy.sh`. | Parcial: backup automático y build Rust reproducible `[Pendiente / No verificado]` |
| B8 | Documentación viva y trazabilidad de decisiones. | `kit-documentacion/`, `docs/01..06`, `docs/postas/`, exportación HTML/PDF. | Implementado (documentación + exportación) |
| B9 | Capacitación comercial y de Marketing dentro del CRM con mejora continua. | Academia + `tools/academia/auditoria.js` + workflow. | Implementado |
| B10 | Experiencia de marca: identidad, 3D, mapas, accesibilidad. | `assets/brand`, `assets/characters`, GLB, mapa de Colombia. | Parcial: auditoría de accesibilidad `[Pendiente / No verificado]` |

**Criterio de ratificación:** Dirección revisa esta tabla y marca cada capacidad como *Aprobada*, *Ajustada* o *Descartada*. Hasta entonces el baseline sigue siendo `[Propuesta / Pendiente de ratificación]`.

---

## 2. Ruta ejecutada real (reconstruida desde Git)

| Fecha / periodo | Hito o bloque | Evidencia principal | Estado |
|---|---|---|---|
| **2026-12-12** | Preparación de despliegue en Hetzner y GitHub Actions; ingeniero 3D como asistente; base de identidad de marca. | Commits `e8809a6`, `a52c092`, `2e2835b`, `79910c7`, `6ed8572`, `39e4fbe`. | Ejecutado |
| **2026-12-13** | Acceso con video/escena astral, logos oficiales, mapa 3D de Colombia, clientes con asignación de cartera. | Commits `b1f744d`, `fd1a533`, `4c0b360`, `cd312cc`, `f49d382`, `3c41628`, entre otros. | Ejecutado |
| **2026-12-14** | CRM comercial: pipeline dual, clientes/cartera, cuentas 360°, roles editables, agenda, proyectos, material de apoyo, sala de reuniones, base maestra e importador, estudio de mercado IA. | Serie de commits del 2026-12-14 (`1292243` a `484593b`). | Ejecutado |
| **2026-12-16 al 2026-12-17** | Demos y VozIA: sección de pruebas, llamada real con Twilio/ElevenLabs Agents, transcripción y análisis con DeepSeek; ajustes de estudio de mercado. | Commits `c41d9bc`, `12690ac`, `5802eb5`, `d765796`, entre otros. | Ejecutado |
| **2026-12-17 al 2026-12-18** | Migración Node → Rust: backend paralelo, 144 métodos RPC en Rust, 37 herramientas del agente IA, pruebas, arnés de paridad Node/Rust, staging con copia de producción y **corte real el 2026-12-18 03:24 UTC** con binario musl y arranque reversible. | `docs/PLAN-CIERRE-MIGRACION-RUST.md`, `docs/RUNBOOK-CORTE-RUST.md`, commits `15a77dc` a `4bcf5e2`, `453db4b`. | Ejecutado |
| **2026-12-18 al 2026-12-21** | Jurídico con documentos de soporte, actividad por usuario y alertas de accesos, selección y rig de ingenieros 3D, permisos de comerciales, comentarios de trabajo por cliente. | Commits `1c6106a`, `ab5e014`, `55c5d08`, `0968576`, `ee38664`, `4f91f8d`. | Ejecutado |
| **2026-12-30 al 2026-12-31** | Academia Comercial y de Marketing: 36 materiales, ruta comercial y ruta de Marketing, 10 juegos, chat con cliente IA (`academiaChat` en Node y Rust), escenas 3D, categoría Marketing, auditoría automática y modo de mejora continua. | Commits `27e7c78`, `ca2b47e`, `aadc2ea`. | Ejecutado y desplegado |
| **2026-12-31** | Inicio de la documentación canónica con el kit de software existente: `/kit-documentacion/` y `/docs/01` a `06` + postas base. | Esta documentación y commit correspondiente. | En curso |

---

## 3. Desvíos y decisiones de alcance respecto al baseline

| Tema | Ruta planeada / referencia | Ruta ejecutada real | Desvío / observación |
|---|---|---|---|
| **Base funcional** | CRM comercial Fundaserinco | Se partió de la base funcional de Luxe Grip CRM y se adaptó identidad, operación y módulos. | El baseline original no está formalizado; README lo declara. |
| **Logística heredada** | Se conservaban menús de Pedidos, Envíos/Guías, Bodega, Cronograma y rastreo USPS. | Retirados del CRM en el commit `1292243` (2026-12-14). | Desvío explícito de limpieza de alcance. |
| **Backend** | Motor Node.js con SQLite. | Motor principal Rust (Axum/SQLite) con lanzador reversible y Node preservado como respaldo. | Decisión de migración posterior; ver `DEC-003` en `06-scrum-y-trazabilidad.md`. |
| **Demos/VozIA** | Demo de llamadas con voz clonada. | Se integró llamada real con Twilio/ElevenLabs Agents, transcripción y análisis; el simulador y panel de claves quedan ocultos. | Ampliación de alcance no prevista en el baseline inicial. |
| **Academia** | Material de apoyo genérico para el equipo comercial. | Academia completa con 36 materiales, 2 rutas, 10 juegos, chat IA y auditoría automática. | Ampliación de alcance solicitada y ejecutada en diciembre de 2026. |
| **Documentación** | Documentos históricos de Luxe Grip en `docs/` y README. | Kit formal de documentación viva: `/kit-documentacion/` + `/docs/01..06` + postas + exportación HTML/PDF futura. | Pendiente activar el artefacto HTML/PDF cuando se solicite `genera documentación`. |

---

## 4. Estado actual del sistema (2026-12-31)

- **Motor activo en producción:** Rust (`rust-bin/fundaserinco-rust`), lanzado por `server/server.js`; Node original disponible para reversa.
- **Commit de producción:** código funcional `aadc2ea`; documentación base `4005d4b` y posta de cierre de brechas de esta fecha.
- **Métodos RPC en Rust:** 144 (`IMPLEMENTED` en `rust-backend/src/rpc.rs`), incluido `academiaChat`.
- **Tablas SQLite en producción:** 32 verificadas en `sqlite_master` el 2026-12-31; el esquema declarativo de `server/db.js` es la base.
- **Academia:** 36 materiales reales + 36 de simulación sembrados en `library_items` (87 filas totales en biblioteca al corte); 2 rutas (7 + 5 cartillas); 10 juegos; auditoría global 92/100 (reporte `server/media/academia-auditoria.json`).
- **Documentación canónica:** `docs/01` a `06`, postas y exportación `docs/export/documentacion-interactiva.html` + PDF; Anexos 02/03 reconstruidos como documentos de trabajo.

---

## 5. Próximos destinos planificados (backlog de roadmap)

La prioridad inmediata confirmada con Dirección es **documentar primero el CRM existente completo y abrir la línea base**, usando la Academia y la migración a Rust como primeros hitos documentados.

| Prioridad | Iniciativa | Criterio de cierre | Estado |
|---|---|---|---|
| Alta | Completar documentación canónica `/docs/01..06` y postas base. | Documentos revisados y versionados; sin `[Pendiente / No verificado]` crítico. | **Completado:** docs 01–06, postas y artefacto HTML/PDF. |
| Alta | Recibir e incorporar Anexos 02 y 03 del kit. | `/kit-documentacion/anexos/` completo y docs 04/05 contrastados. | **Parcial:** reconstruidos como documentos de trabajo (no oficiales); falta recibir originales y contrastar. |
| Alta | Revisión jurídica de privacidad, datos personales y términos. | Concepto jurídico documentado; avisos y autorizaciones verificadas. | `[Revisión jurídica pendiente]` |
| Alta | Respaldos automáticos de SQLite/filesystem y prueba de restauración. | Timers activos + restauración verificada. | **Parcial:** script corregido y respaldo local ejecutado; timers pendientes de instalar con root y restauración pendiente. |
| Media | Reducir deuda del monolito `index.html` y acoplamientos laterales. | Plan de extracción por Torres o justificación de mantenerlo. | `[Pendiente / No verificado]` |
| Media | Automatizar compilación/despliegue del binario Rust y pruebas de paridad en CI. | Pipeline/checklist repetible con evidencia. | **Parcial:** `deploy/build-rust-musl.sh`; CI/despliegue automático y paridad en CI pendientes. |
| Media | Completar los pendientes del README: fondos animados del CRM, moneda COP en todos los importes, revisión de textos y manual de usuario. | Criterios funcionales validados por Dirección. | `[Pendiente / No verificado]` |
| Baja | Generar `docs/export/documentacion-interactiva.html` y PDF. | Comando `genera documentación` ejecutado con `/docs/` y posta existentes. | **Completado:** generado y verificado el 2026-12-31. |
| Baja | Revisar licencias de dependencias y activos de terceros. | Inventario de licencias aprobado. | `[Pendiente / No verificado]` |
| Baja | Verificación documental en CI. | Workflow y scripts en verde. | **Completado:** `.github/workflows/docs-check.yml` + `tools/docs/verificar-enlaces.js`. |
