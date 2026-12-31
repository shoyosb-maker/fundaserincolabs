# POSTA: Academia Comercial y de Marketing integrada al CRM

## Fecha
2026-12-30 (hito principal; ampliación y cierre documental el 2026-12-31)

## Destino alcanzado (Roadmap Dual)
- **Ruta planeada (baseline):** capacitar al equipo comercial con material de apoyo, ruta de inducción y juegos; ampliar posteriormente a Marketing. `[Baseline formal no definido con dirección]`
- **Ruta ejecutada (real):** Academia integrada en **Material de apoyo** con 36 materiales, ruta comercial (7 cartillas) y ruta de Marketing (5 cartillas), 10 juegos, chat con cliente IA, escenas 3D propias, categoría Marketing y auditoría de mejora continua.

## Estado del complejo al finalizar este sprint
- **Torres activas:** Material de apoyo (`library`) con pestañas Biblioteca (lista del CRM), Ruta de inducción, Sala de juegos y Mi progreso; extensión de Marketing en biblioteca y ruta propia.
- **Sótano / Motor y DB:** sin cambios de motor; nuevos métodos/archivos de datos: `academiaChat` en Node (`server/api.js`) y Rust (`rust-backend/src/ai_extra.rs`), catálogo `Marketing` en `server/api.js`, `rust-backend/src/content.rs` y `index.html`; datos en `server/media/academia-data.json`, `academia-library.json`, `academia-auditoria.json`.
- **Portería / Seguridad:** `academiaChat` protegido por permiso `library` (no exige `ia`); la auditoría no requiere permisos especiales (archivo estático de solo lectura).
- **Integraciones activas:** el chat de cliente usa el proveedor de IA configurado en el CRM; si falla o no hay clave, el juego cae a guion local. Proveedor real activo: `[Pendiente / No verificado]`.
- **Deuda técnica aceptada:** el progreso de Academia sigue en `localStorage` por usuario; el contenido se sirve desde JSON generado y se siembra en `library_items` con `INSERT OR IGNORE` (no pisa ediciones); la auditoría es heurística y requiere revisión humana.

## Cambios respecto a la posta anterior
- Torres agregadas / modificadas / eliminadas:
  - Se creó la Academia en `assets/academia/` (`academia.js`, `academia-juegos.js`, `academia3d.js`, CSS) y se amplió `index.html`.
  - Se agregaron 20 materiales nuevos (17–36) y se enlazaron los 36 con “Materiales relacionados”.
  - Se agregó la ruta de Marketing `tools/academia/ruta-marketing-content.js` y el selector de ruta en la UI.
  - Se creó `tools/academia/auditoria.js` y `.github/workflows/academia-audit.yml`.
- Cambios en base de datos o contratos de API:
  - 36 materiales reales y 36 de simulación en `library_items`; categoría `Marketing` aceptada en Node/Rust/UI.
  - Nueva RPC `academiaChat` (permiso `library`) además de los 144 métodos Rust.
  - `academia-data.json` incorpora `rutaMarketing`; `academia-library.json` pasa a 36 elementos.
- Cambios en seguridad o configuración:
  - Permiso `library` habilitado a usuarios de Marketing cuando corresponda (ej. Laura Hoyos en producción verificado el 2026-12-31); no se abrió el permiso `ia` general.
  - Se actualizó caché de assets (`academia.js?v=3`, `academia.css?v=3`, `academia-juegos.css?v=2`) y URL de datos (`?v=20261231b`).

## Decisiones clave y trade-offs
- **Decisión:** integrar la Academia dentro de Material de apoyo reutilizando el permiso `library` y datos JSON estáticos.
  - **Motivo / Trade-off:** evita nueva sección/permisos y reutiliza el despliegue; el contenido requiere `npm run academia:build` y no se edita solo desde la base (`DEC-005`).
- **Decisión:** guardar progreso de Academia en `localStorage` por usuario.
  - **Motivo / Trade-off:** cero cambios de esquema y entrega rápida; el avance no viaja entre dispositivos (`DEC-006`).
- **Decisión:** separar la ruta de Marketing de la comercial.
  - **Motivo / Trade-off:** claridad y no alterar el certificado comercial; más contenido por mantener (`DEC-007`).
- **Decisión:** incorporar un modo de mejora continua con auditor automático + watch + workflow.
  - **Motivo / Trade-off:** convierte la revisión en proceso repetible; la heurística de puntaje puede requerir ajuste con el tiempo (`DEC-008`).

## Próximo destino planificado
- Aplicar el kit de documentación de software existente y abrir la línea base documental (épica 07).
- Criterio: `/docs/01..06` y postas base versionadas y verificadas contra el código.

## Artefactos y archivos modificados
- `tools/academia/materiales/17-...md` a `36-...md` (20 nuevos) y secciones de relacionados en 01–16
- `tools/academia/ruta-marketing-content.js`, `tools/academia/auditoria.js`, `tools/academia/build-data.js`, `tools/academia/build-library.js`
- `assets/academia/academia.js`, `assets/academia/academia-juegos.js`, `assets/academia/academia-juegos.css`, `assets/academia/academia3d.js`, `assets/academia/academia.css`
- `index.html`, `server/api.js`, `server/users.js`, `rust-backend/src/ai_extra.rs`, `rust-backend/src/rpc.rs`, `rust-backend/src/content.rs`
- `server/media/academia-data.json`, `server/media/academia-library.json`, `server/media/academia-auditoria.json`
- `.github/workflows/academia-audit.yml`, `package.json`, `README.md`
- Commits: `27e7c78`, `ca2b47e`, `aadc2ea`
