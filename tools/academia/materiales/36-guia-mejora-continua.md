---
id: MAT-CAP-36
orden: 36
titulo: Modo de mejora continua: revisar, evaluar y actualizar la Academia
categoria: Procesos internos
tipo: guia
resumen: Cómo funciona el modo persistente de auditoría de la Academia, qué mide, con qué frecuencia se revisa y cómo convertir los hallazgos en mejoras concretas para comerciales y Marketing.
etiquetas: mejora continua, auditoría, calidad, contenido, evaluación, academia, procesos
fijado: true
---
# Modo de mejora continua: revisar, evaluar y actualizar la Academia

## 1. Qué es el modo de mejora continua

Es un proceso repetible que **revisa lo que existe, lo evalúa con criterios y propone mejoras**. No busca señalar culpables: busca que el material de comerciales y Marketing esté actualizado, sea claro, esté conectado y se use en la práctica.

La Academia no es un proyecto que se termina: es una biblioteca viva. Cada reunión de cliente, cada campaña y cada error repetido debe dejar una lección que actualice un material, una ruta o un juego.

## 2. El motor de auditoría

El repositorio incluye un auditor automático en `tools/academia/auditoria.js`. Se ejecuta con:

```bash
npm run academia:auditar
```

Para vigilar cambios de forma persistente mientras se edita:

```bash
npm run academia:watch
```

El modo `watch` observa el directorio `tools/academia` y vuelve a evaluar cada vez que se modifica un material, una ruta o un script. También se puede ejecutar manualmente antes de cada publicación o reunión de equipo.

## 3. Qué evalúa la auditoría

Para cada material calcula un puntaje de 0 a 100 según:

- **Metadatos completos:** ID válido, título, categoría, resumen, etiquetas y orden.
- **Estructura:** títulos internos, párrafos, listas y legibilidad.
- **Profundidad:** extensión suficiente y foco en una audiencia.
- **Aplicabilidad:** ejemplos, guiones, checklists, plantillas o pasos concretos.
- **Límites y ética:** reglas claras, qué no prometer, cuidado con datos y promesas.
- **Coherencia:** referencias a otros materiales existentes y sin enlaces rotos.
- **Cobertura:** presencia de todos los temas esperados para Comercial y Marketing.

También valida la ruta comercial y la ruta de Marketing: módulos, guías asociadas, páginas, claves, checklist y reto final. Y revisa que los juegos y el chat tengan los datos mínimos para operar.

## 4. Salida de la auditoría

El resultado se guarda en `server/media/academia-auditoria.json` con:

- **Puntaje global** y estado (`saludable`, `atención`, `crítico`).
- **Puntaje por material** y por audiencia (Comercial / Marketing).
- **Cobertura por tema** con los materiales que lo cubren.
- **Recomendaciones priorizadas**, ordenadas por impacto.
- **Historial de corridas** para comparar si mejoró o empeoró.

## 5. Cadencia de revisión

- **Cada vez que se crea o modifica un material:** ejecutar `npm run academia:auditar` y corregir un hallazgo alto antes de publicar.
- **Semanal (20 min):** revisar recomendaciones pendientes y elegir una mejora pequeña.
- **Mensual:** escuchar al menos 2 reuniones o leer 10 registros de CRM, detectar dudas repetidas y convertirlas en material o FAQ.
- **Trimestral:** revisión con Dirección y líderes de Marketing y Ventas; actualizar prioridades y retirar contenido obsoleto.

## 6. Cómo convertir un hallazgo en mejora

1. **Detectar:** las personas que venden y las que hacen marketing reportan dudas, objeciones nuevas o contenido que no entienden.
2. **Evidenciar:** anotar una situación real (frase del cliente, pregunta frecuente, error en una pieza).
3. **Decidir:** ¿es una guía nueva, un párrafo en una existente, una píldora, un juego o una plantilla?
4. **Crear o editar:** aplicar la regla de un material por tema claro y con ejemplos reales.
5. **Validar:** que un comercial y un ingeniero lo revisen; si es de Marketing, además Diseño.
6. **Publicar:** ejecutar `npm run academia:build`, auditar y desplegar.
7. **Medir uso:** preguntar en reuniones, revisar descargas/lecturas y observar si disminuyen las mismas dudas.

## 7. Roles

- **Comerciales:** reportar objeciones nuevas, preguntas sin respuesta y páginas que no entienden; proponer ejemplos.
- **Marketing:** reportar piezas que no funcionan, preguntas del público y activos faltantes; actualizar guías y FAQ.
- **Líderes de área:** validar prioridades, visar promesas y asegurar tiempo semanal.
- **Academia / contenido:** mantener el build, la auditoría y la calidad de datos.
- **Dirección:** aprobar cambios de política, precios, marca y alcance normativo.

## 8. Cómo priorizar

- **Alto:** promesas incorrectas, material ético o legal, error de portafolio, ruta rota, juego sin datos.
- **Medio:** tema con poca cobertura, guía sin ejemplos o sin checklist, pregunta frecuente repetida.
- **Bajo:** mejora de estilo, ejemplo adicional, tipografía o metadato menor.

## 9. Regla de oro

**Ningún material es perfecto para siempre.** Cada conversación real con un cliente es una oportunidad de actualizar la Academia. Si una lección no se convierte en material, se pierde; si se convierte en material claro y aplicado, se vuelve ventaja competitiva.

## Materiales relacionados

- **MAT-CAP-15 ? Plan de certificación comercial: ruta de 4 semanas**
- **MAT-CAP-34 ? Píldoras de microaprendizaje y FAQ técnico**
- **MAT-CAP-25 ? Manual de marca y tono de voz para Marketing**
