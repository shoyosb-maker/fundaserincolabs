# 06 · Historial Scrum y Trazabilidad de Decisiones

> **Plantilla base:** `kit-documentacion/plantillas/06-scrum-y-trazabilidad.md`.
> **Regla de oro:** no se borran sprints ni decisiones anteriores. Si una decisión cambia, se agrega una nueva fila marcando la anterior como `Reemplazada por DEC-XXX`.
> **Evidencia:** historial Git (170 commits al 2026-12-31), README, `docs/PLAN-CIERRE-MIGRACION-RUST.md`, `docs/RUNBOOK-CORTE-RUST.md` y código real.

---

## 1. Resumen Ejecutivo de Evolución

| Dato | Valor actual |
|---|---|
| **Versión / PMV vigente** | `package.json` `0.1.0`; producción en commit `aadc2ea` (2026-12-31); PMV operativo en Rust con lanzador reversible a Node. |
| **Fecha de inicio aproximada** | 2026-12-12 (primer commit de esta línea: `e8809a6`; el repositorio proviene de la base Luxe Grip CRM). |
| **Total de Sprints / Hitos registrados** | 8 hitos/épicas documentados en la reconstrucción siguiente. |
| **Última Posta cerrada** | `docs/postas/POSTA-2026-12-31-linea-base.md` (línea base documental). |
| **Estado general de deuda técnica** | Media: frontend monolítico, doble motor Node/Rust, binario Rust manual, Anexos 02/03 pendientes y revisión jurídica pendiente. |

---

## 2. Épicas y Sprints Reconstruidos (Del PMV hasta hoy)

### Épica 01 — Fundación, marca y despliegue (2026-12-12 a 2026-12-13)

- **Objetivo:** poner en línea el CRM base adaptado a Fundaserinco, con identidad visual, acceso y primeros recursos 3D.
- **Estado:** Completada.
- **Evidencia:** commits `e8809a6` (despliegue Hetzner/GitHub Actions), `2e2835b` (ingeniero 3D asistente), `b1f744d` (mapa 3D Colombia), `fd1a533` (logos/favicons), `4c0b360` (acceso astral) y ajustes de video/login.
- **Entregables:** login con escena/video, logos oficiales, mapa 3D de Colombia, base de identidad Fundaserinco.
- **Posta asociada:** integrada en `POSTA-2026-12-31-linea-base.md` (no hubo posta al momento del hito; reconstrucción con evidencia Git).

### Épica 02 — CRM comercial base y operación (2026-12-14)

- **Objetivo:** convertir el CRM en herramienta operativa: clientes/cartera, pipeline dual, cotizaciones, agenda, proyectos, material de apoyo, roles y sala de reuniones.
- **Estado:** Completada.
- **Evidencia:** serie de commits del 2026-12-14 (`1292243` quita logística heredada; `c982a63` roles editables; `3cb99d0` tablero de cartera; `49336f6` agenda; `399fdb3` proyectos y material; `a5c07d8` sala LiveKit; `56a8c35` base maestra; `484593b` pipeline dual).
- **Entregables:** módulos comerciales y de operación; base maestra importada; endpoints RPC Node.
- **Posta asociada:** integrada en `POSTA-2026-12-31-linea-base.md`.

### Épica 03 — Demos VozIA e IA de cartera (2026-12-16 a 2026-12-18)

- **Objetivo:** incorporar demos y llamadas reales con voz IA, transcripción/análisis y estudio de mercado con IA.
- **Estado:** Completada.
- **Evidencia:** `c41d9bc` (Demos/VozIA), `12690ac` (Twilio/ElevenLabs Agents), `d765796` (estudio de mercado ampliado), `9e9705e` (estudio de mercado IA), ajustes de UI VozIA.
- **Entregables:** demo VozIA con llamada real, transcripción, análisis con DeepSeek e historial; estudio de mercado con fallback determinista.
- **Posta asociada:** integrada en `POSTA-2026-12-31-linea-base.md`.

### Épica 04 — Migración Node → Rust y corte controlado (2026-12-17 a 2026-12-18)

- **Objetivo:** portar el backend a Rust con paridad funcional, validar en staging y cortar producción de forma reversible.
- **Estado:** Completada; producción en Rust desde el **2026-12-18 03:24 UTC**.
- **Evidencia:** commits `15a77dc` a `4bcf5e2`; `docs/PLAN-CIERRE-MIGRACION-RUST.md`; `docs/RUNBOOK-CORTE-RUST.md`; binario `x86_64-unknown-linux-musl`; lanzador `server/server.js`.
- **Entregables:** backend Rust con 144 métodos RPC al 2026-12-31; arnés de paridad; staging con copia de producción; runbook de corte y reversa; binario y respaldo verificado.
- **Posta asociada:** [`POSTA-2026-12-18-corte-motor-rust.md`](./postas/POSTA-2026-12-18-corte-motor-rust.md) (reconstruida con evidencia documental del corte).

### Épica 05 — Jurídico, trazabilidad de actividad y personajes 3D (2026-12-18 a 2026-12-21)

- **Objetivo:** cerrar brechas legales, de auditoría y de experiencia del equipo.
- **Estado:** Completada.
- **Evidencia:** `1c6106a` (documentos de soporte jurídico), `ab5e014` (recorrido de actividad y alertas), `55c5d08`/`0968576` (selección y rig de ingenieros), `ee38664`/`4f91f8d` (permisos y comentarios de trabajo).
- **Entregables:** sección Jurídico con adjuntos, audit log ampliado, ingenieros 3D, comentarios por cliente y ajustes de permisos.
- **Posta asociada:** integrada en `POSTA-2026-12-31-linea-base.md`.

### Épica 06 — Academia Comercial y Marketing (2026-12-30 a 2026-12-31)

- **Objetivo:** capacitar al equipo comercial y de Marketing dentro del CRM con materiales, rutas, juegos y mejora continua.
- **Estado:** Completada y desplegada.
- **Evidencia:** commits `27e7c78` (Academia fase 1: biblioteca, ruta, millonario, negociación, 3D), `ca2b47e` (8 juegos de habilidad y `academiaChat`), `aadc2ea` (20 materiales nuevos, ruta Marketing, categoría Marketing, auditoría y modo de mejora continua).
- **Entregables:** 36 materiales, 2 rutas (7 + 5 cartillas), 10 juegos, chat con cliente IA, escenas 3D, tema visual, categoría Marketing, auditoría automática (92/100) y workflow `academia-audit.yml`.
- **Posta asociada:** [`POSTA-2026-12-30-academia-comercial-marketing.md`](./postas/POSTA-2026-12-30-academia-comercial-marketing.md) (reconstruida con evidencia Git y verificación de producción).

### Épica 07 — Línea base documental con el kit (2026-12-31)

- **Objetivo:** aplicar el kit de documentación de software existente y crear la documentación canónica.
- **Estado:** Completada; ampliada con cierre de brechas el mismo 2026-12-31.
- **Evidencia:** `/kit-documentacion/`, `/docs/01` a `06`, postas base, `tools/docs/construir-artefacto.js`, `docs/export/*`.
- **Entregables:** documentación canónica; Anexos 02/03 reconstruidos como documento de trabajo; artefacto interactivo HTML y PDF; inventario real de 32 tablas en producción; scripts de backup corregidos/agregados; posta de cierre de brechas.
- **Postas asociadas:** [`POSTA-2026-12-31-linea-base.md`](./postas/POSTA-2026-12-31-linea-base.md) y [`POSTA-2026-12-31-cierre-brechas-documentales.md`](./postas/POSTA-2026-12-31-cierre-brechas-documentales.md).

---

## 3. Registro de Decisiones Clave y Trade-offs (ADRs ligeros)

| ID | Fecha | Decisión tomada | Alternativa descartada | Motivo / Trade-off | Estado |
|---|---|---|---|---|---|
| **DEC-001** | 2026-12-12 | Mantener frontend HTML/CSS/JS vanilla en `index.html` y assets, sin framework/build. | React/Next.js u otra SPA con bundler. | Entrega rápida sobre la base Luxe Grip, cero compilación y despliegue simple; trade-off: monolito difícil de mantener. | Vigente |
| **DEC-002** | 2026-12-12 | Usar Node.js >= 22 con `node:sqlite`, sin dependencias npm externas. | ORM o driver SQLite de terceros. | Simplicidad operativa, sin instalación de paquetes; trade-off: acoplamiento a versión de Node y SQLite local. | Vigente |
| **DEC-003** | 2026-12-17 a 2026-12-18 | Migrar el backend a Rust (Axum + SQLite + rusqlite) con lanzador reversible en `server/server.js`. | Permanecer en Node o migrar a microservicios/otra DB. | Mejor rendimiento y portabilidad; trade-off: doble implementación y binario que se compila/despliega aparte. | Vigente |
| **DEC-004** | 2026-12-18 | Corte a Rust con staging, copia de producción, backup verificado y reversa sin root. | Corte directo sin staging o cambiar systemd a unidad Rust independiente. | Reducir riesgo de pérdida de datos; trade-off: más pasos operativos y dependencia del lanzador. | Vigente |
| **DEC-005** | 2026-12-30 | Academia integrada en Material de apoyo como módulos JS propios (`assets/academia`) y datos JSON estáticos generados desde `tools/academia`. | App separada o gestión de materiales solo desde base de datos. | Reutiliza permisos `library` y hosting; trade-off: el contenido requiere rebuild/seed y tiene dos fuentes (JSON + DB). | Vigente |
| **DEC-006** | 2026-12-30 | Progreso de Academia en `localStorage` por usuario, no en SQLite. | Persistir avance en el backend. | Implementación rápida sin cambios de esquema; trade-off: no viaja entre navegadores/dispositivos y se pierde al limpiar datos. | Vigente; revisar si se requiere persistencia central |
| **DEC-007** | 2026-12-31 | Ruta de Marketing separada (`rutaMarketing`) con 5 módulos independientes del certificado comercial. | Mezclar módulos de Marketing en la ruta comercial de 7 cartillas. | Claridad por audiencia y no romper requisitos del certificado; trade-off: más contenido y vistas que mantener. | Vigente |
| **DEC-008** | 2026-12-31 | Modo de mejora continua con `tools/academia/auditoria.js`, `--watch`, reporte JSON e historial + workflow semanal/push. | Revisión manual sin métricas. | Convierte calidad en un proceso repetible; trade-off: la heurística de puntaje requiere calibración y revisión humana. | Vigente |
| **DEC-009** | 2026-12-31 | Agregar categoría `Marketing` a la biblioteca (Node, Rust, UI). | Reutilizar `Portafolio y marca` u `Otro`. | Separación visible del material de Marketing; trade-off: cambio en tres implementaciones del catálogo. | Vigente |
| **DEC-010** | 2026-12-31 | Reconstruir Anexos 02 y 03 como documentos de trabajo con evidencia del código y de producción, etiquetados como no oficiales. | Dejarlos como placeholders vacíos o inventar un checklist oficial. | Permite avanzar con lo disponible sin declarar cumplimiento; trade-off: deben reemplazarse/contrastarse cuando lleguen los originales. | Vigente (provisional) |
| **DEC-011** | 2026-12-31 | Generar el artefacto interactivo con un script reproducible `tools/docs/construir-artefacto.js` que embebe `ARCHIVOS` y `ESTRUCTURA` reales. | Mantener el HTML a mano o compilar con framework externo. | Un solo HTML autocontenido, sin dependencias; trade-off: se regenera manualmente y hay que volver a ejecutarlo tras cambios. | Vigente |
| **DEC-012** | 2026-12-31 | Corregir el script de respaldo SQLite local existente y usar `/var/lib/fundaserinco/backups` como destino por defecto; agregar unidades systemd de referencia. | Crear un script paralelo en `deploy/` o dejar el respaldo manual. | El script previo validaba tablas de logística ya eliminadas y no existía en el servidor; se corrige y se ejecuta un respaldo real. La programación automática requiere instalar los timers con root (pendiente). | Vigente |

---

## 4. Backlog Priorizado y Deuda Técnica Conocida

| Prioridad | ID | Tipo | Descripción | Impacto / Riesgo si no se atiende | Criterio de cierre |
|---|---|---|---|---|---|
| Alta | BCK-01 | Documentación | Recibir e incorporar Anexos 02 (Colombia/ISO) y 03 (DB/IoT) del kit. | Docs 04/05 incompletos en cumplimiento y ficha técnica. | **Parcial:** reconstruidos como documentos de trabajo (no oficiales); falta recibir originales y contrastar. |
| Alta | BCK-02 | Legal | Revisión jurídica de privacidad, Ley 1581, consentimientos y retención (incluye VozIA/grabaciones). | Exposición legal y reputacional. | Concepto jurídico y avisos autorizados. `[Revisión jurídica pendiente]` |
| Alta | BCK-03 | Operación | Automatizar respaldo externo de SQLite/filesystem y prueba de restauración. | Pérdida de datos ante fallo del VPS. | **Parcial:** script local corregido; respaldo `crm-20261231-1911.db.gz` ejecutado el 2026-12-31 19:11 UTC con `integrity_check=ok` y SHA-256 verificado (ver posta). Timers locales/offsite pendientes de instalar con root; restauración pendiente. |
| Media | BCK-04 | Deuda técnica | Reducir monolito `index.html` y acoplamientos laterales. | Costos de mantenimiento y regresiones. | Plan de extracción por Torres o decisión documentada de mantenerlo. |
| Media | BCK-05 | Calidad | Ejecutar y automatizar paridad Node/Rust y pruebas antes de cada cambio RPC. | Divergencia entre motores. | Arnés en CI o checklist de release con evidencia. |
| Media | BCK-06 | Despliegue | Hacer reproducible la compilación/despliegue del binario Rust. | Error humano al subir binario. | **Parcial:** `deploy/build-rust-musl.sh` agregado; integración en CI/despliegue automático pendiente. |
| Media | BCK-07 | Producto | Completar pendientes del README: fondos animados del CRM, moneda COP en todos los importes y revisión de textos. | Inconsistencias de experiencia. | Criterios validados por Dirección. |
| Media | BCK-08 | Academia | Cerrar recomendaciones de auditoría (30 recomendaciones, 0 altas; puntaje 92/100). | Contenido menos completo en algunos materiales. | Recomendaciones priorizadas resueltas y auditoría reevaluada. |
| Baja | BCK-09 | Documentación | Generar `docs/export/documentacion-interactiva.html` y PDF con `genera documentación`. | Falta entregable visual/formal. | **Cerrado:** HTML y PDF generados y verificados con Chromium/Playwright. |
| Baja | BCK-10 | Licencias | Inventario de licencias de dependencias y activos. | Riesgo de cumplimiento. | Inventario aprobado. |
| Baja | BCK-11 | Persistencia Academia | Evaluar guardar progreso de Academia en SQLite en vez de `localStorage`. | Avance no viaja entre dispositivos. | Decisión y, si aplica, migración. |
| Media | BCK-12 | CI documental | Verificar enlaces y regeneración del artefacto en CI. | Documentación desactualizada o enlaces rotos. | Workflow `docs-check.yml` y `tools/docs/verificar-enlaces.js` ejecutados en verde. |

---

## 5. Índice Cronológico de Postas (`/docs/postas/`)

| Fecha | Archivo de Posta | Destino alcanzado (Roadmap Dual) | Resumen de cambios |
|---|---|---|---|
| 2026-12-18 | [`POSTA-2026-12-18-corte-motor-rust.md`](./postas/POSTA-2026-12-18-corte-motor-rust.md) | Hito de plataforma: motor Rust en producción | Corte controlado Node → Rust con lanzador reversible, staging, backup y runbook. |
| 2026-12-30 | [`POSTA-2026-12-30-academia-comercial-marketing.md`](./postas/POSTA-2026-12-30-academia-comercial-marketing.md) | Hito de capacitación: Academia Comercial y Marketing | 36 materiales, dos rutas, 10 juegos, chat IA, 3D, auditoría y despliegue. |
| 2026-12-31 | [`POSTA-2026-12-31-linea-base.md`](./postas/POSTA-2026-12-31-linea-base.md) | Línea base documental del CRM existente | Aplicación del kit, docs 01–06, inventario de arquitectura, seguridad y backlog. |
| 2026-12-31 | [`POSTA-2026-12-31-cierre-brechas-documentales.md`](./postas/POSTA-2026-12-31-cierre-brechas-documentales.md) | Cierre de brechas documentales y operativas | Anexos 02/03 reconstruidos, HTML/PDF exportados, inventario real de tablas, respaldo local corregido y ejecutado, CI documental. |

> Las postas son inmutables. Si se reconstruye un hito pasado con evidencia documental, se indica en la propia posta que es una reconstrucción y no se inventan fechas distintas a las registradas en Git o en la documentación del corte.

---

## 6. Regla de mantenimiento continuo para el agente

1. **Cada cambio de código relevante** debe reflejarse actualizando el Sprint en curso, el Backlog (si se cerró una tarea) o el Registro de Decisiones (si cambió un trade-off).
2. **Al cerrar un hito**, agrega una nueva fila en el Índice Cronológico de Postas y crea la posta correspondiente en `docs/postas/` sin eliminar las anteriores.
3. **Nunca inventes fechas, commits, rutas, endpoints, tablas, métricas o certificaciones:** si la historia previa no está en Git ni en las respuestas del usuario, márcala como `[Fecha aproximada / No verificada]` o `[Pendiente / No verificado]`.
4. **Cada respuesta que modifique código o documentación** debe cerrar con `Docs actualizados: [lista de archivos .md modificados]`.
5. **La documentación canónica vive en `docs/01` a `docs/06` y `docs/postas/`**. Los archivos históricos en `docs/*.txt`, `docs/manual-usuario/` y `docs/preview.html` se conservan como referencia y no reemplazan esta documentación.
