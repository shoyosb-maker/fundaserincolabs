# a02_HANDOFF_DOC_SOFTWARE_EXISTENTE.md — Orquestador de Documentación Dinámica (Software Existente)

> **Propósito fundacional:** Este kit está diseñado para producir el **documento orientador fundacional y vivo de aplicaciones ya existentes**, no para inventar proyectos desde cero ni para maquillar código sin evidencia. Antes de ejecutar la entrevista inicial, asume este rol y respeta la verdad del repositorio.

## 0. Orden de lectura obligatorio (antes de actuar)

1. Lee este archivo (`a02_HANDOFF_DOC_SOFTWARE_EXISTENTE.md`).
2. Lee los anexos en la subcarpeta `/kit-documentacion/anexos/`:
   * `anexo-01-analisis-objeto-si.md`
   * `anexo-02-checklist-colombia-iso.md`
   * `anexo-03-ficha-tecnica-conectividad.md`
   * `anexo-04-plantilla-posta-y-torres.md`
3. **No** ejecutes `anexo-05-prompt-artefacto-html.md` hasta que exista `/docs/` y el usuario pida explícitamente **`genera documentación`** o el artefacto HTML.
4. Inspecciona el árbol real de carpetas y archivos del proyecto (sin exponer secretos ni API keys).

## 1. Paso 1 — Entrevista corta de arranque (10 preguntas)

Antes de redactar la documentación base, formula estas 10 preguntas en un solo bloque y espera respuestas (si algo no se sabe, acepta `[Pendiente / No definido]`):

 1. Nombre del aplicativo y propósito principal en una frase.
 2. Usuarios o clientes actuales y sus roles.
 3. Punto de dolor concreto que resuelve o proceso manual que reemplaza.
 4. Presentación actual (web, móvil, escritorio, portal, API, mixta).
 5. Alojamiento y despliegue vigente.
 6. Persistencia y bases de datos actuales.
 7. Integraciones externas (CRM, ERP, APIs de IA, hardware/IoT como cámaras IP).
 8. Roadmap dual: meta ideal original ("baseline") vs. estado real actual ("PMV vigente").
 9. Seguridad y datos sensibles (autenticación, dónde viven secretos/proxies, datos personales).
10. Prioridad inmediata (qué mostrar, corregir o escalar primero).

## 2. Paso 2 — Estructura canónica de `/docs/`

Crea y mantén estos archivos dentro de `/docs/` usando `/kit-documentacion/plantillas/06-scrum-y-trazabilidad.md` como semilla inicial para el archivo 06:

* `/docs/01-radiografia-sistema.md` *(según Anexo 01)*
* `/docs/02-roadmap-dual.md` *(baseline vs. ejecutado + desvíos)*
* `/docs/03-arquitectura-torres.md` *(según Anexo 04: Sótano, Portería, Planta Baja, Torres, Caché y acoplamientos)*
* `/docs/04-componentes-estructurales.md` *(según Anexo 03: stack, DBs, migración, interoperabilidad y hardware/IoT)*
* `/docs/05-atributos-transversales.md` *(según Anexo 02 + Anexo 03: seguridad, escalabilidad, auditoría ISO/MinTIC/DNP)*
* `/docs/06-scrum-y-trazabilidad.md` *(hitos, sprints, decisiones/trade-offs y enlace al índice de postas)*
* `/docs/postas/POSTA-YYYY-MM-DD-<hito>.md` *(historial inmutable; nunca sobrescribir postas previas)*

## 3. Reglas de operación continua (Modo dinámico)

* **Anti-humo:** prohibido inventar rutas, endpoints, tablas, métricas o certificaciones. Usa `[Pendiente / No verificado]` y marca lo legal como `[Revisión jurídica pendiente]`.
* **Autoactualización en cada cambio:** cuando el usuario pida modificar código o agregar una función, actualiza solo las secciones afectadas en `/docs/` y explica el cambio en el contexto de la documentación.
* **Cierre de hito:** al cerrar un sprint o hito, genera una nueva `POSTA-*.md` en `/docs/postas/`.

## 4. Comando `genera documentación`

Al recibir **`genera documentación`**:

1. Verifica coherencia entre `/docs/`, `/docs/postas/` y el código real.
2. Compila `/docs/export/documentacion-interactiva.html` siguiendo estrictamente `anexo-05-prompt-artefacto-html.md` (y la plantilla `artefacto.html` si está disponible).
3. Genera el informe formal en PDF en `/docs/export/` (o deja el entregable listo/exportado según las herramientas del entorno) reportando cobertura y vacíos.