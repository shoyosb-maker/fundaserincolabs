# ANEXO 04 — Metodología de Torres y Plantilla de Posta `.MD`

> **Uso para el agente:** Lee este archivo antes de redactar `/docs/03-arquitectura-torres.md` y cada vez que cierres un hito o sprint creando una nueva posta en `/docs/postas/POSTA-YYYY-MM-DD-<hito>.md`. La **Posta** es tu memoria externa obligatoria: permite retomar el proyecto sin depender del historial del chat.

---

## 1. Reglas de la Metodología de Torres (Mapa Arquitectónico)

Al documentar un sistema existente, mapea sus archivos y módulos en estas **5 piezas**:

| Pieza | Equivalente Técnico | Qué hace | Qué NO debe hacer |
| --- | --- | --- | --- |
| **Sótano (Motor)** | Backend, API remota, `app.js` central o DB | Fuente única de verdad, estado global, lógica de negocio crítica y persistencia | No renderizar HTML/UI |
| **Portería** | Auth / Login / Proxy (ej. Cloudflare Worker) | Autenticación, roles, permisos y protección de API keys | No contener lógica de negocio de dominio |
| **Planta Baja (Lobby)** | Router (`goTo()`) / Barra de navegación | Enrutar entre vistas y preservar estado de sesión | No mezclar reglas ni consultas de negocio |
| **Torres (Verticales)** | Módulos independientes del negocio (ej. Ventas, Inventario, Soportes) | Renderizar UI, capturar acciones del usuario y consultar al Sótano | **Nunca** comunicarse directamente con otra torre |
| **Caché / Bitácora** | Estado en memoria, `localStorage` o log de eventos | Sincronizar datos y registrar eventos entre partes desacopladas | No guardar secretos ni lógica crítica |

### Reglas de validación obligatorias

* **Independencia lateral:** Si detectas que una Torre llama directamente a otra, regístralo explícitamente como **`[Deuda técnica: acoplamiento lateral]`**.
* **Ciclo de vida de cada Torre:** Documentar brevemente cómo se inicializa (`init`), dibuja (`render`), conecta eventos (`wireup`) y se limpia (`destroy`) si aplica.
* **Árbol de archivos:** Todo archivo relevante debe aparecer con `Ruta`, `Torre/Capa`, `Tipo`, `Qué hace` y `Con qué se conecta`.

---

## 2. Plantilla de Posta `.MD` (Obligatoria al cerrar cada Sprint / Hito)

Copia y completa exactamente esta estructura en `/docs/postas/POSTA-YYYY-MM-DD-<nombre-hito>.md`:

```markdown
# POSTA: <nombre_del_destino_alcanzado>

## Fecha
YYYY-MM-DD

## Destino alcanzado (Roadmap Dual)
- **Ruta planeada (baseline):** <hito original equivalente>
- **Ruta ejecutada (real):** <escala real alcanzada o desvío tomado>

## Estado del complejo al finalizar este sprint
- **Torres activas:** [lista de verticales]
- **Sótano / Motor y DB:** [estado actual]
- **Portería / Seguridad:** [auth, proxy/Worker, estado de API keys]
- **Integraciones activas:** [CRM, ERP, APIs, hardware si aplica]
- **Deuda técnica aceptada:** [lista honesta de riesgos o pendientes]

## Cambios respecto a la posta anterior
- Torres agregadas / modificadas / eliminadas:
- Cambios en base de datos o contratos de API:
- Cambios en seguridad o configuración:

## Decisiones clave y trade-offs
- **Decisión:** <qué se eligió>
  - **Motivo / Trade-off:** <por qué se eligió frente a otra opción>

## Próximo destino planificado
- <siguiente hito del roadmap y criterio para darlo por cumplido>

## Artefactos y archivos modificados
- `/ruta/al/archivo1`
- `/docs/archivo-actualizado.md`
```

---

## 3. Regla de Continuidad para el Agente

1. Al iniciar una nueva sesión de trabajo en VS Code, **lee primero la última `POSTA-*.md`** en `/docs/postas/`.
2. **Nunca borres ni sobrescribas** postas anteriores: son el historial trazable (tipo Scrum) de cómo evolucionó el sistema desde el PMV inicial hasta el estado vigente.