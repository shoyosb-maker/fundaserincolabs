# ANEXO 05 — Prompt Especial: Compilación de Artefacto HTML Interactivo (Software Existente)

> **Propósito fundacional de este kit:** Todo este paquete (Handoff maestro + Anexos 01 a 04 + este Anexo 05) está orientado a generar el **documento orientador fundacional y vivo de aplicaciones ya existentes**, no a inventar proyectos desde cero ni a maquillar código sin evidencia. Antes de ejecutar el Paso 1 (entrevista de 10 preguntas) o de compilar este HTML, el agente debe asumir ese propósito y respetar la verdad del repositorio.

## Cuándo usar este anexo
- **No** en el arranque inicial del diagnóstico (ahí manda el Handoff maestro + Anexos 01–04).
- **Sí** cuando ya exista `/docs/` (radiografía, roadmap dual, arquitectura de torres, ficha técnica de conectividad/DBs/IoT, checklist ISO/MinTIC/DNP y al menos una posta) y el usuario pida **`genera documentación`** o el artefacto visual navegable.

## Reglas de fidelidad frente a `artefacto.html`
1. **Un solo archivo monolítico:** `documentacion-interactiva.html` (HTML5 + CSS3 + Vanilla JS, sin *build* ni dependencias obligatorias).
2. **Layout y navegación:** *grid* con barra lateral `sticky` (`270px`), colapso a 1 columna en móvil, vistas conmutadas sin recargar (`section.vista.activa`) y *badges* de color por torre/rol.
3. **Contrato de datos obligatorio para el mapa de archivos:** construir en `<script>` los objetos **`ARCHIVOS`** (clave por ruta relativa, con `torre`, `tipo`, `explica`, `conecta`) y **`ESTRUCTURA`** a partir del árbol real del repositorio, renderizando el árbol y el panel lateral `aria-live="polite"`.
4. **Resiliencia de imágenes (`imagenes/`):** cada `<figure class="fig" data-img="archivo.png">` debe cargar `imagenes/<archivo>`, ocultar `<img>` y mostrar `.falta` ante `error`, y **bloquear** la apertura del modal si tiene la clase `.sin`.
5. **Modal de ampliación:** ancho completo, cierre con botón `X`, clic fuera del contenedor y tecla `Escape`, restaurando `overflow` del `body`.
6. **Cobertura y vacíos (anti-humo):** prohibido inventar rutas, endpoints, tablas, métricas o certificaciones. Marcar explícitamente **`[Pendiente / No verificado]`** o **`[Revisión jurídica pendiente]`** y añadir una sección/bloque de cobertura (qué vino de `/docs/`, qué vino de código y qué quedó sin confirmar).

## Prompt listo para pegar en VS Code

```text
Actúa como arquitecto de software y documentador técnico. El propósito de este kit es producir la documentación orientadora fundacional y dinámica de un sistema de información YA EXISTENTE.

Lee en este orden antes de escribir código:
1. El handoff maestro del proyecto.
2. Los anexos 01 a 04 (objeto tecnológico/SI, checklist Colombia/ISO/MinTIC/DNP, ficha técnica DB/interoperabilidad/IoT/escalabilidad, Metodología de Torres + Postas).
3. Todos los archivos en /docs/ y /docs/postas/ (si existen), más el árbol real del repositorio y, si está disponible, artefacto.html como referencia estructural.

Genera un único archivo monolítico llamado `documentacion-interactiva.html` (HTML5 + CSS3 + Vanilla JS, sin frameworks externos) reproduciendo el patrón de `artefacto.html`:
- Navegación lateral sticky (270px) con las vistas base (Concepto, Fundamentos [a] HTML/CSS/JS · [b] Artefactos, Planos, Torres, Mapa de archivos, Características técnicas) más bloques integrados de Roadmap Dual / Postas y Conectividad-DB-IoT-Seguridad sin perder la metáfora de Torres.
- Fichas por Torre con propósito de negocio, archivos asociados, ciclo de vida, dependencias con Sótano/Portería/Router y deudas técnicas/acoplamientos detectados.
- Mapa de archivos impulsado por los objetos JS `ARCHIVOS` y `ESTRUCTURA` generados desde el repo real, con panel de detalle `aria-live="polite"`.
- Bloques `<details>` para stack, bases de datos, interoperabilidad (CRM/ERP/APIs), hardware/IoT (si aplica), escalabilidad, seguridad/secretos y estado del checklist Colombia/ISO (con revisión humana explícita para lo legal).
- Contenedores `<figure class="fig" data-img="...">` con fallback `.falta` (clase `.sin` en error) y modal a ancho completo (cierre por X, clic fuera y Escape) que ignore figuras con `.sin`.
- Bloque de cobertura y vacíos al final indicando qué se verificó en código, qué en /docs/ y qué queda como "[Pendiente / No verificado]".

Si algún dato no está confirmado, usa "[Pendiente / No verificado]" y nunca copies cadenas de ejemplo como "[Ej. ...]".
