# 01 · Radiografía del Sistema — Fundaserinco CRM

**Fecha:** 2026-12-31  
**Tipo de documento:** radiografía base de software existente (`a02_HANDOFF_DOC_SOFTWARE_EXISTENTE.md`).  
**Fuente:** inspección del código real del repositorio, README, configuración de despliegue, historial Git y documentación histórica en `docs/`.  
**Regla:** lo que no se pudo verificar directamente se marca como `[Pendiente / No verificado]`. Lo legal se marca como `[Revisión jurídica pendiente]`.

---

## 1. Análisis Técnico (DataSheet del Sistema)

| Ítem | Descripción verificada |
|---|---|
| **Nombre del sistema** | Fundaserinco CRM |
| **Organización** | Fundaserinco (Fundación para el Desarrollo de Servicios Integrales en Colombia), Pereira, Risaralda |
| **Versión / Estado actual** | `package.json`: `0.1.0`. En producción está desplegado el commit `aadc2ea` (2026-12-31) con el binario Rust compilado y servicio `fundaserinco` activo. Estado funcional: PMV operativo en producción. |
| **Tipo de solución** | Aplicación web SPA + API HTTP/RPC; híbrida en backend: Node.js 22+ (lanzador y motor de respaldo) y Rust (motor principal en producción); persistencia SQLite; activos estáticos y medios 3D. |
| **Uso principal** | CRM comercial de Fundaserinco: clientes y cartera, pipeline, cotizaciones, agenda y sala de reuniones, proyectos, marketing, jurídico, conversaciones, IA, demos, importación, informes, usuarios/permisos y Academia de capacitación (Material de apoyo). |
| **Usuarios / Roles** | `super`, `admin`, `gerente`, `ventas`, `marketing`, `legal`, `operaciones`, `lectura` e `invitado` (invitado temporal de sala). Los permisos se guardan por rol en `role_permissions` y por usuario en `users.permisos`. |
| **Componentes clave** | Frontend `index.html` + `assets/academia`, `assets/characters`, `assets/brand`; lanzador `server/server.js`; motor Node `server/server-node.js` + `server/api.js`; motor Rust `rust-backend/` y binario `rust-bin/fundaserinco-rust`; SQLite; archivos y medios estáticos; integraciones externas configurables. |
| **Requerimientos de operación** | Node.js >= 22 (usa `node:sqlite`), navegador moderno, Nginx como proxy HTTPS, systemd, variables de entorno en `/etc/fundaserinco.env` (no en el repositorio). Binario Rust estático Linux `x86_64-unknown-linux-musl`. |
| **Datos y persistencia** | SQLite en `/var/lib/fundaserinco/crm.db` (configurable por `DB_PATH`), modo WAL; adjuntos en `FILES_DIR`; medios estáticos en `server/media` y `server/data`; avance de Academia en `localStorage` por usuario. |
| **Riesgos conocidos** | `index.html` es un monolito de ~1,57 MB con vista, estilos y lógica de muchas torres; conviven dos implementaciones (Node y Rust) con 144 métodos RPC en Rust; el binario Rust se compila y sube manualmente; el cumplimiento legal está pendiente de revisión; hay documentos históricos de otros proyectos en `docs/` que no son documentación canónica. |
| **Recomendaciones básicas** | Mantener esta documentación viva; usar el kit de Torres y las postas; no exponer secretos; revisar jurídicamente privacidad y datos personales; ejecutar el arnés de paridad Node/Rust antes de cambios de contrato RPC; reducir el monolito por módulos cuando sea viable. |

### Qué problema resuelve

Antes, la operación comercial y administrativa estaba dispersa en hojas de cálculo, correos, documentos y automatizaciones de Apps Script. El CRM centraliza la relación con el cliente, la cartera, el seguimiento comercial, las cotizaciones, la agenda, los proyectos, la comunicación, la IA, la documentación legal y la capacitación del equipo en una sola aplicación consultable por roles.

---

## 2. Análisis Anatómico (Estructura Lógica y de Interfaz)

### Vista frontal: vistas principales de la SPA

La navegación se resuelve en `index.html` mediante el objeto `App` y las vistas registradas en `Views`/`ROUTES`. Las vistas identificadas en el código son:

- `dashboard` — Centro de mando.
- `pipeline` — Pipeline dual (Redes y Clientes actuales).
- `clients` — Clientes, cartera y comentarios.
- `account` — Cuenta 360°.
- `agenda` — Agenda de reuniones.
- `sala` — Sala de reuniones (LiveKit).
- `quotes` — Cotizaciones.
- `projects` — Proyectos por estado.
- `marketing` — Marketing y Diseño.
- `legal` — Jurídico.
- `library` — Material de apoyo (incluye pestañas de Academia: Biblioteca, Ruta de inducción, Sala de juegos, Mi progreso).
- `demos` — Demos, incluida VozIA.
- `chats` — Conversaciones.
- `inbox` — Bandeja IA.
- `automations` — Automatizaciones.
- `analytics` — Ventas y alcances (mapa 3D de Colombia).
- `reports` — Informes.
- `imports` — Importar base maestra/CSV.
- `ia` — IA y estudio de mercado.
- `integrations` — Integraciones (Meta/WhatsApp, correo, etc.).
- `users` — Usuarios, roles y actividad.
- `settings` — Ajustes y apariencia.
- `characters` — Selección de ingeniero 3D.
- `sala` / `salaData` — videoconferencia y asistencia.

### Vista lateral: flujos de navegación

El usuario entra por el login (`/api/session`, `/api/login`), recibe una cookie `lg_session` y carga la SPA. El menú lateral muestra las secciones habilitadas según sus permisos. Dentro de la SPA, cada vista se renderiza en el contenedor principal y algunas abren modales, drawers o pestañas internas (por ejemplo, Material de apoyo → Academia; Demos → VozIA; Clientes → tablero/lista).

### Vista interna: corte de arquitectura

```text
[Navegador · SPA index.html + assets]
   ├── Vistas CRM (dashboard, pipeline, clients, quotes, agenda, ...)
   ├── Asset Academia (academia.js, academia-juegos.js, academia3d.js)
   ├── Asset Characters (characters.js, characters3d.js)
   └── Capa App.api() / fetch a /api/rpc/<método>
              │
              ▼
[Nginx HTTPS · fundaserincolabs.com · proxy /api/ y estáticos]
              │
              ▼
[server/server.js · lanzador reversible]
   ├── si existe rust-bin/fundaserinco-rust → ejecuta motor Rust (Axum)
   └── si no existe o FUNDASERINCO_ENGINE=node → ejecuta server/server-node.js
              │
              ├── Autenticación / sesión / permisos RPC
              ├── Lógica de negocio (RPC)
              ├── Servicio de archivos y medios (/api/files, /api/media)
              ├── Webhooks (/api/webhooks/meta)
              └── SQLite (/var/lib/fundaserinco/crm.db · WAL)
```

---

## 3. Análisis Funcional (Entradas → Procesos → Salidas)

| Componente | Descripción aplicada al sistema |
|---|---|
| **Entradas** | Formularios y acciones de la SPA; login; importación de base maestra XLSX/JSON (`tools/importar-base-maestra.js`); webhooks de Meta; correos entrantes; adjuntos PDF/Word/Excel/imágenes/ZIP; prompts y configuraciones de IA; datos de VozIA; progreso de Academia en `localStorage`. |
| **Proceso** | Autenticación y autorización por rol/permiso; alcance de cartera (`alcanceCartera`); CRUD de clientes, cotizaciones, agenda, proyectos, legal y biblioteca; cálculo de métricas y reportes; extracción y estudio de mercado con IA; fallback determinista si la IA no está configurada; integración con proveedores externos; siembra de materiales de Academia; auditoría de acciones. |
| **Salidas** | Vistas HTML renderizadas en el navegador; respuestas JSON de los RPC; tablas y fichas; exportaciones CSV y documentos descargables; correos; contenido de biblioteca y datos estáticos `server/media/*.json`; entradas de auditoría en SQLite; recursos 3D/GLB y medios. |
| **Alimentación / Insumos** | Credenciales de usuarios; claves de proveedores de IA y de integraciones en `settings`/entorno; catálogo de proyectos y materiales; base maestra de clientes; configuración de marca en `server/seed/*.json`; archivos de `server/media` y `FILES_DIR`. |
| **Recursos consumidos** | SQLite y disco local del VPS; CPU/RAM del servidor; ancho de banda de medios; tokens/cuotas de APIs de IA; recursos de LiveKit y de telefonía/voz cuando se usan; almacenamiento de adjuntos. |

---

## 4. Análisis de Materiales (Stack Tecnológico y Licencias)

| Capa / Parte | Tecnología principal verificada | Propósito / Proceso | Licencia / Proveedor |
|---|---|---|---|
| **Frontend (UI)** | HTML5 + CSS3 + JavaScript vanilla en `index.html`; módulos `assets/academia/*`, `assets/characters/*`; Three.js para 3D (según README y código de assets) | Interfaz SPA, vistas, formularios, visualización 3D y Academia | Código propio del proyecto; dependencias de terceros: `[Pendiente / No verificado]` |
| **Backend / Lógica** | Node.js >= 22 con `node:sqlite` y módulos propios (`server/*.js`); motor Rust 2024 con Axum, Tokio, Serde, Reqwest, Rusqlite, Scrypt, AES-GCM, etc. (`rust-backend/Cargo.toml`) | Lógica de negocio, API RPC, autenticación y servicios | Código propio; crates open source con sus licencias (detalle `[Pendiente / No verificado]`) |
| **Persistencia / DB** | SQLite (WAL, foreign keys, busy timeout) en `/var/lib/fundaserinco/crm.db`; 31 tablas en el esquema Node (`server/db.js`) | Almacenamiento principal del CRM | SQLite (dominio público según estándar; verificar versión/licencia exacta) |
| **Archivos y medios** | Sistema de archivos del VPS: `FILES_DIR` para adjuntos, `server/media` para JSON/GLB/video/imágenes, `server/data` | Adjuntos, recursos estáticos, modelos 3D | Archivos propios y de terceros; licencias de medios `[Pendiente / No verificado]` |
| **Servicios externos / IA** | Proveedores configurables: DeepSeek, OpenAI, Anthropic, Kimi/Moonshot y Qwen (`server/ai.js`); DeepSeek/ElevenLabs/Twilio para VozIA; WhatsApp/Meta; correo SMTP; LiveKit para sala | Procesamiento de IA, mensajería, correo, llamadas y videoconferencia | APIs comerciales/SaaS; claves en ajustes/servidor; estado real de cada integración `[Pendiente / No verificado]` |
| **Hosting / Despliegue** | VPS Hetzner `89.167.99.218`; systemd `fundaserinco.service`; Nginx + Let's Encrypt; timer `fundaserinco-deploy.timer`; GitHub Actions opcional; binario Rust estático musl | Publicación, proxy HTTPS, despliegue y reinicio | Infraestructura contratada; configuración en `deploy/` |

---

## 5. Análisis Sistémico (Ecosistema y Dependencias)

- **Sistema superior:** operación comercial y administrativa de Fundaserinco (áreas Comercial, Marketing, Jurídico, Operaciones y Dirección).
- **Sistemas y actores que interactúan:**

```text
[Usuarios del CRM: super, admin, gerente, ventas, marketing, legal, operaciones, lectura, invitados]
        ↓
[Fundaserinco CRM · SPA + API RPC]
   ├──↔ SQLite local (/var/lib/fundaserinco/crm.db)
   ├──↔ Archivos y medios locales (FILES_DIR, /api/media)
   ├──↔ Proveedores de IA configurables (DeepSeek/OpenAI/Anthropic/Kimi/Qwen)
   ├──↔ Meta / WhatsApp Cloud API (webhooks y envíos)
   ├──↔ SMTP (correo saliente)
   ├──↔ LiveKit (sala de reuniones)
   └──↔ ElevenLabs Agents / Twilio (VozIA, marcación real y transcripción)
```

- **Dependencias críticas:** VPS Hetzner, Nginx, SQLite local, disponibilidad de proveedores externos cuando se habilitan. Si un proveedor de IA falla, el sistema tiene mecanismos de respaldo en algunas funciones (por ejemplo estudio de mercado con análisis determinista), pero el estado de cada fallback debe verificarse en código `[Pendiente / No verificado]` para todas las funciones.
- **Límite de alcance:** el CRM no controla hardware de CCTV, IoT ni instalaciones eléctricas; vende y documenta servicios de ingeniería, pero no se encontraron integraciones directas con dispositivos de campo en este repositorio. Si existen, están en otro sistema o pendientes de documentar: `[Pendiente / No verificado]`.

---

## 6. Análisis Histórico (Origen, Evolución y Proyección)

| Periodo / Versión | Hito o cambio principal | Motivo / Impacto |
|---|---|---|
| **2026-12-12 / base** | Preparación de despliegue en Hetzner y GitHub Actions; ingeniero 3D como asistente; inicio de identidad Fundaserinco. | Poner en línea el CRM base del proyecto Luxe Grip adaptado a Fundaserinco. |
| **2026-12-13 / v0.1** | Mapa 3D de Colombia, logos/favicons, rediseño del acceso con video y escena astral, clientes con cartera y roles. | Identidad propia y primeras capacidades comerciales. |
| **2026-12-14 / v0.2** | Pipeline dual, cuentas 360°, agenda, proyectos, material de apoyo, permisos por rol, sala de reuniones LiveKit, base maestra e importador, estudio de mercado IA. | Convertir el CRM en una herramienta operativa integral. |
| **2026-12-16 al 2026-12-18** | Demos y VozIA (llamadas reales, transcripción y análisis); backend Rust compatible; arnés de paridad Node/Rust; staging; **corte a Rust el 2026-12-18 03:24 UTC** con arranque reversible. | Mejorar rendimiento y portabilidad manteniendo reversa a Node. |
| **2026-12-18 al 2026-12-21** | Jurídico y documentos de soporte, recorrido de actividad y alertas de acceso, permisos de comerciales, selección y rig de ingenieros 3D, comentarios de trabajo por cliente. | Cerrar brechas operativas y de trazabilidad. |
| **2026-12-30 al 2026-12-31** | Academia Comercial y de Marketing: 36 materiales, dos rutas de inducción, 10 juegos, chat con cliente IA (`academiaChat`), escenas 3D, auditoría automática y modo de mejora continua. | Capacitar al equipo comercial y de marketing dentro del propio CRM. |
| **Actualidad (2026-12-31)** | Producción activa en Rust, commit `aadc2ea`; base con 36 materiales reales y 36 de simulación; documentación canónica iniciada con este kit. | Punto de partida de la línea base documental. |

La proyección y el roadmap dual se documentan en [`02-roadmap-dual.md`](./02-roadmap-dual.md). El **baseline ideal original** no está formalizado en el repositorio y queda **`[Por definir con dirección]`**.
