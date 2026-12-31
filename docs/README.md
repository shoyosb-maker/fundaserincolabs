# Documentación canónica — Fundaserinco CRM

Esta carpeta contiene la documentación viva del sistema según el kit de documentación de software existente (`kit-documentacion/a02_HANDOFF_DOC_SOFTWARE_EXISTENTE.md`).

## Documentos base

- [01 · Radiografía del sistema](./01-radiografia-sistema.md)
- [02 · Roadmap dual](./02-roadmap-dual.md)
- [03 · Arquitectura de Torres](./03-arquitectura-torres.md)
- [04 · Componentes estructurales](./04-componentes-estructurales.md)
- [05 · Atributos transversales](./05-atributos-transversales.md)
- [06 · Scrum y trazabilidad](./06-scrum-y-trazabilidad.md)

## Postas (historial inmutable)

- [POSTA 2026-12-18 — Corte motor Rust](./postas/POSTA-2026-12-18-corte-motor-rust.md)
- [POSTA 2026-12-30 — Academia Comercial y Marketing](./postas/POSTA-2026-12-30-academia-comercial-marketing.md)
- [POSTA 2026-12-31 — Línea base documental](./postas/POSTA-2026-12-31-linea-base.md)

## Exportación

El artefacto `docs/export/documentacion-interactiva.html` y el PDF se generan cuando el usuario solicita **`genera documentación`**, siguiendo `kit-documentacion/anexos/anexo-05-prompt-artefacto-html.md`. Mientras no se solicite, esta carpeta permanece como fuente de verdad en Markdown.

## Reglas de mantenimiento

1. Leer primero la última posta en `docs/postas/` al iniciar una sesión de trabajo.
2. Cada cambio de código o documentación relevante actualiza los archivos afectados de `/docs/` en el mismo turno.
3. Cerrar cada respuesta con `Docs actualizados: [lista de .md modificados]`.
4. Al cerrar un hito o sprint, crear una nueva posta en `docs/postas/` sin borrar ni sobrescribir las anteriores.
5. No inventar rutas, endpoints, tablas, métricas ni certificaciones: usar `[Pendiente / No verificado]` o `[Revisión jurídica pendiente]`.

## Nota sobre archivos históricos

Los archivos `ESTADO-PROYECTO.txt`, `HALLAZGOS-VS-PROPUESTA.txt`, `INSTALAR.txt`, `PLAN-CIERRE-MIGRACION-RUST.md`, `preview.html`, `ROADMAP-MIGRACION-RUST.txt`, `RUNBOOK-CORTE-RUST.md`, `viabilidad-crm-appscript.txt`, `VISOR-MAPA-USA.txt` y `manual-usuario/` son documentación histórica/referencia del proyecto original y de la migración. No reemplazan la documentación canónica de esta carpeta.
