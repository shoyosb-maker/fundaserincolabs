# 06 — Historial Scrum y Trazabilidad de Decisiones

> **Uso para el agente:** Este documento vive en `/docs/06-scrum-y-trazabilidad.md`. Su propósito es reconstruir y mantener actualizada la historia evolutiva del sistema (desde el PMV inicial hasta el estado vigente), vinculando cada cambio de código con su **objetivo de negocio**, las **decisiones técnicas (*trade-offs*)** y la **Posta `.MD`** correspondiente.
>
> **Regla de oro:** No borres sprints ni decisiones anteriores. Si una decisión cambia, agrega una nueva fila marcando la anterior como `Reemplazada por DEC-XXX`.

---

## 1. Resumen Ejecutivo de Evolución (Vista rápida para reuniones)

| Dato | Valor actual (completar con datos reales) |
| --- | --- |
| **Versión / PMV vigente** | `[Ej. v1.2 — PMV operativo]` |
| **Fecha de inicio aproximada** | `[YYYY-MM-DD]` |
| **Total de Sprints / Hitos registrados** | `[N]` |
| **Última Posta cerrada** | `[Enlace a /docs/postas/POSTA-YYYY-MM-DD-hito.md]` |
| **Estado general de deuda técnica** | `[Baja / Media / Alta — resumen en 1 línea]` |

---

## 2. Épicas y Sprints Reconstruidos (Del PMV hasta hoy)

Reconstruye las etapas por las que ha pasado el sistema usando la información de la entrevista, el historial de Git (si existe) y las Postas cerradas:

### Épica 01: `[Ej. Fundación y PMV inicial]`

* **Objetivo de la épica:** `[Qué problema se buscaba validar primero]`
* **Estado:** `[Completada / En curso / Pausada]`

| Sprint / Hito | Periodo / Fecha | Entregables principales | Bloqueadores / Riesgos encontrados | Posta asociada |
| --- | --- | --- | --- | --- |
| **Sprint 01** | `[YYYY-MM-DD]` | `[Ej. Interfaz base + flujo principal]` | `[Ej. Sin persistencia real]` | `[POSTA-...md]` |
| **Sprint 02** | `[YYYY-MM-DD]` | `[Ej. Conexión a API / DB]` | `[Ej. API key expuesta en cliente]` | `[POSTA-...md]` |

---

## 3. Registro de Decisiones Clave y Trade-offs (ADRs ligeros)

Cada vez que se elija una tecnología, arquitectura o recorte de alcance relevante, regístralo aquí para que el equipo futuro entienda el *porqué*:

| ID | Fecha | Decisión tomada | Alternativa descartada | Motivo / Trade-off | Estado |
| --- | --- | --- | --- | --- | --- |
| **DEC-001** | `[YYYY-MM-DD]` | `[Ej. Usar HTML/CSS/JS Vanilla]` | `[React / Next.js]` | `[Cero compilación, entrega más rápida]` | `[Vigente]` |
| **DEC-002** | `[YYYY-MM-DD]` | `[Ej. Proxy con Cloudflare Worker]` | `[Llamar API desde frontend]` | `[Proteger API keys sin levantar servidor propio]` | `[Vigente]` |
| **DEC-003** | `[YYYY-MM-DD]` | `[Decisión futura o cambio]` | `[Alternativa]` | `[Justificación]` | `[Pendiente]` |

---

## 4. Backlog Priorizado y Deuda Técnica Conocida

Lista honesta de lo que falta por hacer o corregir, separando **nuevas funcionalidades** de **riesgos técnicos**:

| Prioridad | ID | Tipo | Descripción | Impacto / Riesgo si no se atiende | Criterio de cierre |
| --- | --- | --- | --- | --- | --- |
| **Alta** | `BCK-01` | `[Seguridad / Bug / Feature]` | `[Ej. Mover API key fuera del cliente]` | `[Exposición de credenciales / costos]` | `[Key solo en servidor/Worker]` |
| **Media** | `BCK-02` | `[Deuda técnica]` | `[Ej. Desacoplar Torre A de Torre B]` | `[Cambios rompen otros módulos]` | `[Comunicación solo vía Sótano]` |
| **Baja** | `BCK-03` | `[Mejora]` | `[Ej. Agregar modo oscuro / filtros]` | `[Experiencia de usuario]` | `[Validado en navegador]` |

---

## 5. Índice Cronológico de Postas (`/docs/postas/`)

Mantén esta tabla sincronizada cada vez que se cierre un sprint o hito:

| Fecha | Archivo de Posta | Destino alcanzado (Roadmap Dual) | Resumen de cambios |
| --- | --- | --- | --- |
| `[YYYY-MM-DD]` | [`POSTA-YYYY-MM-DD-inicial.md`](./postas/POSTA-YYYY-MM-DD-inicial.md) | `[Hito / Escala]` | `[Estado base y punto de partida]` |

---

## Regla de mantenimiento continuo para el agente

1. **Cada cambio de código relevante** debe reflejarse actualizando el Sprint en curso, el Backlog (si se cerró una tarea) o el Registro de Decisiones (si cambió un *trade-off*).
2. **Al cerrar un hito**, agrega la nueva fila en el **Índice Cronológico de Postas** sin eliminar las filas anteriores.
3. **Nunca inventes fechas ni commits:** si la historia previa no está en Git ni en las respuestas del usuario, márcala como `[Fecha aproximada / No verificada]`.