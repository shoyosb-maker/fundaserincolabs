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
- [POSTA 2026-12-31 — Cierre de brechas documentales](./postas/POSTA-2026-12-31-cierre-brechas-documentales.md)

## Exportación

El artefacto interactivo y el PDF están generados en `docs/export/`:

- `docs/export/documentacion-interactiva.html` — HTML5 + CSS3 + Vanilla JS, un solo archivo, sin dependencias; navegación lateral sticky de 270 px, vistas conmutadas, fichas por Torre, `ARCHIVOS` y `ESTRUCTURA` reales, figuras con fallback y modal ampliable, bloque de cobertura y vacíos.
- `docs/export/documentacion-sistema-2026-12-31.pdf` — informe formal imprimible generado desde el HTML.

Regeneración:

```bash
node tools/docs/construir-artefacto.js          # reconstruye el HTML
node tools/docs/construir-artefacto.js --check  # valida fuentes sin escribir
node tools/docs/verificar-enlaces.js            # valida enlaces y artefactos
```

El PDF se imprime desde el HTML con Chromium/Playwright (`page.pdf`). En CI, `.github/workflows/docs-check.yml` valida enlaces, regeneración y auditoría de Academia.

> Nota: el comando **`genera documentación`** sigue siendo la instrucción para regenerar/actualizar el HTML y el PDF cuando se solicite tras nuevos cambios.

## Reglas de mantenimiento

1. Leer primero la última posta en `docs/postas/` al iniciar una sesión de trabajo.
2. Cada cambio de código o documentación relevante actualiza los archivos afectados de `/docs/` en el mismo turno.
3. Cerrar cada respuesta con `Docs actualizados: [lista de .md modificados]`.
4. Al cerrar un hito o sprint, crear una nueva posta en `docs/postas/` sin borrar ni sobrescribir las anteriores.
5. No inventar rutas, endpoints, tablas, métricas ni certificaciones: usar `[Pendiente / No verificado]` o `[Revisión jurídica pendiente]`.
6. Los Anexos 02 y 03 del kit son **reconstrucciones de trabajo** mientras no lleguen los originales; no declarar cumplimiento oficial con base en ellos.

## Nota sobre archivos históricos

Los archivos `ESTADO-PROYECTO.txt`, `HALLAZGOS-VS-PROPUESTA.txt`, `INSTALAR.txt`, `PLAN-CIERRE-MIGRACION-RUST.md`, `preview.html`, `ROADMAP-MIGRACION-RUST.txt`, `RUNBOOK-CORTE-RUST.md`, `viabilidad-crm-appscript.txt`, `VISOR-MAPA-USA.txt` y `manual-usuario/` son documentación histórica/referencia del proyecto original y de la migración. No reemplazan la documentación canónica de esta carpeta.
