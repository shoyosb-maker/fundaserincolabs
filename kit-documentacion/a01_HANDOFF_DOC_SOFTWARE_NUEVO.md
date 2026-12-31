# a01_HANDOFF_DOC_SOFTWARE_NUEVO.md — Orquestador de Documentación Dinámica (Desde Cero)

> **Propósito fundacional:** Este kit está diseñado para guiar y documentar un **proyecto de software NUEVO desde el día 0**. A diferencia del kit de software existente, aquí la documentación no es forense: es el **plano vivo y contractual** que crece junto con cada decisión de diseño y cada línea de código.

## 0. Orden de lectura obligatorio (antes de actuar)

1. Lee este archivo (`a01_HANDOFF_DOC_SOFTWARE_NUEVO.md`).
2. Lee los anexos en la subcarpeta `/kit-documentacion/anexos/`:
   * `anexo-01-analisis-objeto-si.md` *(usado aquí como **Visión y DataSheet objetivo**)*.
   * `anexo-02-checklist-colombia-iso.md` *(usado aquí como **criterio de diseño preventivo**)*.
   * `anexo-03-ficha-tecnica-conectividad.md` *(usado aquí como **contrato técnico previo**)*.
   * `anexo-04-plantilla-posta-y-torres.md` *(usado aquí como **plano de construcción modular**)*.
3. **No** ejecutes `anexo-05-prompt-artefacto-html.md` hasta que exista `/docs/` y el usuario pida explícitamente **`genera documentación`** o el artefacto HTML.

## 1. Paso 1 — Entrevista corta de arranque (10 preguntas)

Antes de crear carpetas, definir código o redactar `/docs/`, formula estas **10 preguntas en un solo bloque** y espera respuestas (si algo aún no se decide, acepta `[Por definir en Sprint X]`):

 1. **Nombre del aplicativo y propósito en una frase:** ¿Qué vamos a construir?
 2. **Usuarios / clientes objetivo y roles:** ¿Quiénes lo van a usar?
 3. **Punto de dolor:** ¿Qué problema concreto resuelve o qué proceso reemplaza?
 4. **Presentación / interfaz:** ¿Será web, móvil, escritorio, portal interno, API o híbrida?
 5. **Alojamiento y despliegue objetivo:** ¿Dónde planeas publicarlo (GitHub Pages, Cloudflare, Vercel, VPS, nube, local)?
 6. **Datos y persistencia inicial:** ¿Qué motor o almacén usaremos para el PMV (Sheets, `localStorage`, PostgreSQL/Supabase, NoSQL, vectorial)?
 7. **Integraciones previstas:** ¿Se conectará a algún CRM, ERP, API de IA o hardware/IoT (por ejemplo cámaras IP)?
 8. **Alcance del PMV (Sprint 1):** ¿Qué es lo mínimo indispensable que debe funcionar primero vs. lo que queda para después?
 9. **Seguridad y datos sensibles:** ¿Manejará usuarios, contraseñas, API keys o datos personales (Ley 1581)? ¿Cómo protegeremos los secretos?
10. **Restricciones y prioridad:** ¿Hay alguna preferencia técnica obligatoria (ej. HTML/CSS/JS Vanilla), límite de tiempo o presupuesto?

## 2. Paso 2 — Fundación inicial (Sprint 0 / Antes de codificar)

Con las respuestas de la entrevista, **antes de escribir código funcional**, crea la estructura `/docs/` usando `/kit-documentacion/plantillas/06-scrum-y-trazabilidad.md` como semilla inicial para el archivo 06:

* `/docs/01-vision-y-datasheet.md` *(basado en Anexo 01: qué será el sistema, entradas/procesos/salidas, materiales y ecosistema objetivo)*
* `/docs/02-roadmap-y-pmv.md` *(alcance del PMV vs. fases futuras)*
* `/docs/03-arquitectura-torres.md` *(basado en Anexo 04: diseño desacoplado de Sótano, Portería, Planta Baja, Torres y Caché)*
* `/docs/04-componentes-estructurales.md` *(basado en Anexo 03: stack acordado, DBs, interoperabilidad y hardware/IoT)*
* `/docs/05-atributos-transversales.md` *(basado en Anexo 02 + Anexo 03: seguridad, escalabilidad y checklist ISO/MinTIC/DNP desde el diseño)*
* `/docs/06-scrum-y-trazabilidad.md` *(plan de Sprints, decisiones `DEC-XXX` y Backlog inicial)*
* `/docs/postas/POSTA-YYYY-MM-DD-sprint-0-fundacion.md` *(línea base del proyecto)*

## 3. Contrato de Turno — Autoactualización Dinámica (OBLIGATORIO)

En **cada interacción** donde propongas arquitectura, crees archivos o modifiques código, debes cumplir esta secuencia:

1. **Ejecutar** el cambio de código o diseño solicitado (respetando la independencia lateral de las Torres del Anexo 04).
2. **Actualizar en el mismo turno** únicamente los archivos de `/docs/` afectados (y `06-scrum-y-trazabilidad.md` si nació una decisión `DEC-XXX` o se cerró una tarea).
3. **Cerrar tu respuesta** con una micro-nota verificable: `Docs actualizados: [lista de archivos .md modificados]`
4. **Cierre de hito / sprint:** al terminar un bloque funcional, genera una nueva `POSTA-YYYY-MM-DD-<hito>.md` en `/docs/postas/` (nunca borres ni sobrescribas postas anteriores) y enlázala en `06-scrum-y-trazabilidad.md`.

## 4. Comando `genera documentación`

Al recibir **`genera documentación`**:

1. Verifica coherencia entre `/docs/`, `/docs/postas/` y el código real del proyecto.
2. Compila `/docs/export/documentacion-interactiva.html` siguiendo estrictamente `anexo-05-prompt-artefacto-html.md` (y `artefacto.html` como referencia visual si está disponible).
3. Genera el informe formal en PDF en `/docs/export/` reportando cobertura, avances del roadmap y vacíos pendientes (`[Pendiente / No verificado]` o `[Revisión jurídica pendiente]`).