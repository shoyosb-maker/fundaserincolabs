# POSTA: Línea base documental del CRM Fundaserinco

## Fecha
2026-12-31

## Destino alcanzado (Roadmap Dual)
- **Ruta planeada (baseline):** `[Por definir con dirección]` / `[Pendiente / No verificado]`. La prioridad inmediata confirmada es documentar primero el CRM existente completo y abrir la línea base.
- **Ruta ejecutada (real):** aplicación del kit de documentación de software existente (`a02_HANDOFF_DOC_SOFTWARE_EXISTENTE.md`); creación de `/kit-documentacion/` y de la documentación canónica `/docs/01` a `/docs/06` con la primera posta de línea base.

## Estado del complejo al finalizar este sprint
- **Torres activas:** Centro de mando, Pipeline, Clientes, Cuentas 360°, Cotizaciones, Agenda, Sala de reuniones, Informes, Importar, IA, Demos/VozIA, Bandeja IA, Conversaciones, Automatizaciones, Ventas y alcances, Proyectos, Marketing, Jurídico, Material de apoyo/Academia, Usuarios, Ajustes e Ingenieros.
- **Sótano / Motor y DB:** producción en Rust (Axum 0.8 + SQLite) con lanzador reversible a Node en `server/server.js`; commit `aadc2ea`; 144 métodos RPC en Rust; base `/var/lib/fundaserinco/crm.db`; 31 tablas declaradas en el esquema Node (inventario exacto en producción `[Pendiente / No verificado]`).
- **Portería / Seguridad:** cookie firmada `lg_session`, contraseñas scrypt, provisionales AES-256-GCM, permisos por rol/método, rate limit de login, auditoría (`login_log`, `activity_log`, `audit_log`, `ai_audit`). Revisión jurídica y de secretos: `[Revisión jurídica pendiente]` / `[Pendiente / No verificado]`.
- **Integraciones activas:** proveedores de IA configurables (DeepSeek/OpenAI/Anthropic/Kimi/Qwen), Meta/WhatsApp, SMTP, LiveKit, VozIA (ElevenLabs Agents/Twilio/DeepSeek). Estado real de credenciales/activación: `[Pendiente / No verificado]` (no se consultaron secretos).
- **Deuda técnica aceptada:** `index.html` monolítico (~1,57 MB), doble motor Node/Rust, binario Rust manual, Academia con progreso en `localStorage`, Anexos 02 y 03 del kit pendientes de recibir, revisión jurídica pendiente.

## Cambios respecto a la posta anterior
- Torres agregadas / modificadas / eliminadas: sin cambios de código funcional en esta posta; se crea documentación canónica y estructura del kit.
- Cambios en base de datos o contratos de API: ninguno.
- Cambios en seguridad o configuración: ninguno; se documentan controles existentes y brechas.

## Decisiones clave y trade-offs
- **Decisión:** aplicar el kit como software existente (`a02`), no como app nueva.
  - **Motivo / Trade-off:** el CRM ya está en producción; la documentación es forense/evolutiva y no un plano desde cero.
- **Decisión:** continuar con los anexos disponibles y marcar los Anexos 02 y 03 como `[Pendiente de recibir / No verificado]` en lugar de inventar su contenido.
  - **Motivo / Trade-off:** preservar la regla anti-humo; algunas secciones de cumplimiento y ficha técnica quedan explícitamente incompletas hasta recibir los originales.
- **Decisión:** no generar todavía `docs/export/documentacion-interactiva.html` ni PDF.
  - **Motivo / Trade-off:** el Anexo 05 exige que el artefacto se compile solo cuando el usuario diga `genera documentación` y ya exista `/docs/` con posta; queda pendiente de solicitud.

## Próximo destino planificado
- Recibir e incorporar Anexo 02 y Anexo 03; revisar jurídicamente privacidad y datos personales; ejecutar `genera documentación` cuando Dirección lo solicite; cerrar brechas del backlog (`BCK-01` a `BCK-11` en `06-scrum-y-trazabilidad.md`).
- Criterio: documentación revisada, anexos completos y artefacto HTML/PDF generado.

## Artefactos y archivos modificados
- `kit-documentacion/` (handoffs, guía, anexos 01/04/05, placeholders 02/03 y plantilla 06)
- `docs/01-radiografia-sistema.md`
- `docs/02-roadmap-dual.md`
- `docs/03-arquitectura-torres.md`
- `docs/04-componentes-estructurales.md`
- `docs/05-atributos-transversales.md`
- `docs/06-scrum-y-trazabilidad.md`
- `docs/postas/POSTA-2026-12-18-corte-motor-rust.md`
- `docs/postas/POSTA-2026-12-30-academia-comercial-marketing.md`
- `docs/postas/POSTA-2026-12-31-linea-base.md`
