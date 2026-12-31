# 03 · Arquitectura de Torres — Fundaserinco CRM

**Fecha:** 2026-12-31  
**Metodología:** Anexo 04 — Metodología de Torres y Plantilla de Posta `.MD` (`kit-documentacion/anexos/anexo-04-plantilla-posta-y-torres.md`).  
**Evidencia:** árbol real del repositorio, `index.html`, `server/*.js`, `rust-backend/src/*.rs`, `assets/`, `tools/`, `deploy/`, README y guía de ubicación del kit.

---

## 1. Mapa arquitectónico de las 5 piezas

| Pieza | Equivalente técnico en este proyecto | Qué hace | Qué NO debe hacer |
|---|---|---|---|
| **Sótano (Motor)** | `rust-backend/src/*.rs` (motor principal en producción) y `server/api.js`, `server/db.js`, `server/ai.js`, `server/demos.js`, `server/insights.js`, `server/users.js`, `server/legal.js`, `server/meta.js`, `server/email.js` (motor Node de respaldo); SQLite `crm.db`. | Fuente única de verdad, lógica de negocio, persistencia, permisos de datos, IA, integraciones y servicios. | No renderizar HTML ni conocer detalles de la interfaz. |
| **Portería** | `server/auth.js` (token/cookie y rate limit), `server/server-node.js` (gate de rutas y RPC), `rust-backend/src/auth.rs`, `rust-backend/src/main.rs` (middleware de sesión, login, logout, webhooks, estáticos) y `server/users.js` / `rust-backend/src/users.rs` (permisos). | Autenticar, firmar/verificar sesión, aplicar roles/permisos y proteger secretos y API keys. | No contener reglas de negocio del dominio (clientes, cotizaciones, etc.). |
| **Planta Baja (Lobby)** | `index.html`: objeto `App`, router de vistas, menú lateral, `Views.dashboard`, `Views.clients`, etc.; `assets/academia/*` y `assets/characters/*` como extensiones de vistas. | Enrutar entre vistas, preservar estado de sesión y mostrar navegación. | No mezclar reglas ni consultas de negocio. |
| **Torres (Verticales)** | Vistas y módulos de: Centro de mando, Pipeline, Clientes, Cuentas 360°, Cotizaciones, Informes, Importar, IA, Demos/VozIA, Bandeja IA, Conversaciones, Automatizaciones, Agenda/Sala, Proyectos, Marketing, Jurídico, Material de apoyo/Academia, Usuarios, Ajustes, Ventas y alcances, Ingenieros. | Renderizar UI, capturar acciones del usuario y consultar al Sótano vía `App.api()`/`/api/rpc`. | **Nunca** comunicarse directamente con otra Torre. |
| **Caché / Bitácora** | `localStorage` del navegador (`lgcrm.academia.v1.<usuario>`, `lgcrm.pipeline.tab`, preferencias de tema/fondo), estado en memoria de `academia.js`/`academia-juegos.js`; en servidor `app_state`, `audit_log`, `activity_log`, `login_log`, `ai_audit`. | Sincronizar estado de UI y registrar eventos/auditoría. | No guardar secretos ni lógica crítica. |

---

## 2. Árbol de archivos relevante

| Ruta | Torre / Capa | Tipo | Qué hace | Con qué se conecta |
|---|---|---|---|---|
| `index.html` | Planta Baja / Torres | SPA monolítica | HTML, CSS y JS de toda la interfaz, router, vistas, modales y carga de assets. | `/api/rpc/*`, `/api/media/*`, `assets/*` |
| `assets/academia/academia.js` | Torre Material de apoyo / Academia | JS | Núcleo de Academia: biblioteca, rutas, progreso, juegos, contenedor 3D. | `index.html` (App), `/api/media/academia-*.json`, `localStorage` |
| `assets/academia/academia-juegos.js` | Torre Academia / juegos | JS | Implementa los 8 juegos de habilidad y el chat con cliente IA. | `academia.js`, `App.api('academiaChat')`, `localStorage` |
| `assets/academia/academia3d.js` | Torre Academia / 3D | Módulo JS | Escenas 3D de estudio y sala con Three.js. | `server/media/academia-estudio.glb`, `academia-sala.glb` |
| `assets/academia/academia.css`, `academia-juegos.css` | Torre Academia / UI | CSS | Estilos de la Academia y juegos. | `index.html` |
| `assets/characters/characters.js`, `characters3d.js`, `characters.css` | Torre Ingenieros | JS/CSS | Selector y personalización 3D del ingeniero; guarda selección. | `App`, `server/media/ingeniero*.glb`, `localStorage` |
| `assets/brand/*` | Identidad | Activos | Logos, símbolo, favicons. | `index.html` |
| `server/server.js` | Portería / arranque | Node | Lanzador reversible: usa Rust si existe el binario; si no, ejecuta `server-node.js`. | `rust-bin/fundaserinco-rust`, `server/server-node.js` |
| `server/server-node.js` | Portería / Sótano Node | Node | HTTP, sesión, login/logout, webhooks, estáticos, `/api/files`, `/api/media`, gate `/api/rpc`. | `server/api.js`, `server/db.js`, `server/auth.js`, `server/users.js` |
| `server/api.js` | Sótano Node | Node | Métodos RPC del CRM (≈351 funciones internas/exportadas, incluye auxiliares). | `server/db.js`, `server/ai.js`, `server/demos.js`, `server/insights.js`, `server/users.js` |
| `server/db.js` | Sótano / Persistencia | Node | Esquema SQLite, seeds, migraciones, `seedAcademiaLibrary`, `dropLegacyLogistics`. | SQLite `DB_PATH` |
| `server/users.js` | Portería / Permisos | Node | Usuarios, roles, permisos, contraseñas scrypt, provisionales AES-256-GCM, `METHOD_RULES`. | SQLite, `server/auth.js` |
| `server/auth.js` | Portería | Node | Firma/verificación de token `lg_session`, rate limit de login. | `server/server-node.js`, `server/users.js` |
| `server/ai.js` | Sótano / Integración IA | Node | Proveedores de IA, modelos, `runAgent`, selección de proveedor. | APIs externas de IA |
| `server/demos.js` | Sótano / Demos | Node | Catálogo de demos, proxy VozIA/ElevenLabs/DeepSeek y endpoints de demostración. | `server/demos/vozia/*`, `/api/demos/*` |
| `server/insights.js` | Sótano / IA | Node | Construye contexto agregado para estudio de mercado. | `server/api.js`, `server/ai.js` |
| `server/legal.js`, `meta.js`, `email.js`, `transaccional.js`, `activitylog.js`, `loginlog.js`, `csvimport.js`, `png.js`, `voice.js`, `ops.js` | Sótano / soporte | Node | Servicios de apoyo: legal, Meta/WhatsApp, correo, plantillas, auditoría, login, CSV, imágenes, voz y operaciones. | `server/api.js` |
| `server/media/*` | Medios / recursos | Datos | JSON de Academia (`academia-data.json`, `academia-library.json`, `academia-auditoria.json`), GLB, videos, imágenes, fondos. | `/api/media/*`, assets 3D |
| `server/data/*` | Datos / medios | Datos | Recursos de datos estáticos/seed local. | `server/db.js`, app |
| `server/seed/*.json` | Datos iniciales | JSON | Marca, ajustes y cuentas iniciales (solo se aplican con base vacía). | `server/db.js` |
| `rust-backend/src/main.rs` | Sótano / Portería Rust | Rust | Servidor Axum, rutas HTTP, static/media, sesión y login. | módulos `rpc`, `auth`, `db`, etc. |
| `rust-backend/src/rpc.rs` | Sótano / Portería Rust | Rust | Registro `IMPLEMENTED` (144 métodos), `allowed()` por permisos, dispatch RPC. | módulos de dominio Rust |
| `rust-backend/src/users.rs`, `auth.rs`, `db.rs`, `config.rs`, `state.rs` | Sótano / Portería Rust | Rust | Usuarios/permisos, autenticación, SQLite con `Mutex<Connection>`, configuración y estado. | `main.rs`, `rpc.rs` |
| `rust-backend/src/accounts.rs`, `portfolio.rs`, `pipeline.rs`, `quotes.rs`, `agenda.rs`, `content.rs`, `reports.rs`, `analytics.rs`, `ai_core.rs`, `ai_extra.rs`, `ai_tools.rs`, `ai_async.rs`, `ai_ops.rs`, `chats.rs`, `demos.rs`, `email.rs`, `meta_ops.rs`, `meta_ads.rs`, `webhooks.rs`, `legal.rs`, `user_admin.rs`, `admin_ops.rs`, `settings.rs`, `states.rs`, `attachments.rs`, `audit.rs`, `activity_log.rs`, `login_log.rs`, `password_reset.rs`, `smtp.rs` | Sótano Rust por dominio | Rust | Puertos de los dominios del CRM; cada módulo implementa RPC y lógica. | `rpc.rs`, SQLite, servicios externos |
| `tools/academia/` | Academia / producción | Node | Materiales editables (`materiales/*.md`), compiladores `build-library.js`, `build-data.js`, contenido de rutas/juegos y auditoría `auditoria.js`. | `server/media/academia-*.json`, `assets/academia/*` |
| `tools/importar-base-maestra.js`, `tools/leer-xlsx.py` | Importación | Herramientas | Importan la base maestra histórica desde Excel/JSON. | `server/api.js`, `server/data` |
| `tools/blender/academia/` y `blender/` | 3D / Activos | Scripts Python/Blender | Generación de escenas 3D `academia-estudio.glb` y `academia-sala.glb`; recursos de personaje. | `server/media/*.glb` |
| `deploy/` | Infraestructura / Despliegue | Shell/systemd/Nginx | `deploy.sh` (git reset + reinicio si cambia commit), `fundaserinco.service`, timer, unidad Rust, Nginx, TLS, setup Hetzner. | VPS Hetzner, `/etc/fundaserinco.env`, `systemd`, Nginx |
| `.github/workflows/deploy.yml`, `academia-audit.yml` | CI/CD | YAML | Despliegue opcional a Hetzner y auditoría semanal/push de Academia. | GitHub Actions, servidor |
| `kit-documentacion/` | Documentación | Markdown | Kit de referencia inmutable de documentación (handoffs, anexos, plantilla). | `docs/*` |
| `docs/01-radiografia-sistema.md` … `docs/06-scrum-y-trazabilidad.md` | Documentación viva | Markdown | Documentación canónica del sistema. | `kit-documentacion/*`, postas |
| `docs/postas/*.md` | Bitácora histórica | Markdown | Postas inmutables por hito. | `06-scrum-y-trazabilidad.md` |
| `docs/export/` | Documentación exportada | HTML/PDF futuro | Artefacto interactivo y PDF cuando se solicite `genera documentación`. | `docs/*`, `anexo-05` |
| `src/` | Legado | Apps Script | Backend histórico de Google Apps Script; no se usa en producción. | Ninguna |
| `docs/*.txt`, `docs/manual-usuario/*`, `docs/preview.html` | Documentación histórica | Varios | Documentación del proyecto original/referencia; no es la documentación canónica nueva. | Ninguna |
| `*.glb`, `*.blend`, `*.mp4`, `*.jpg` en raíz | Activos de trabajo | Medios | Recursos 3D/video/fondos fuera de `assets/`/`server/media`; algunos no están versionados. | Activos de Fundaserinco/Blender |

> La lista de módulos Rust y funciones de `server/api.js` se verificó por inspección directa el 2026-12-31. El inventario de métodos RPC implementados en Rust es `IMPLEMENTED` con 144 entradas; el detalle de cada método y su permiso está en `rust-backend/src/rpc.rs`.

---

## 3. Ciclo de vida de las Torres

| Torre / módulo | Inicialización | Render | Conexión de eventos | Limpieza |
|---|---|---|---|---|
| **App SPA (`index.html`)** | `App.boot()` al cargar el documento; sesión vía `/api/session` y `bootstrap`. | `App.render()` / vistas `Views.<vista>` y `App.after` por vista. | Delegación `App.on('acción', ...)` sobre `data-act`. | `[Pendiente / No verificado]` para un destroy global; el estado se conserva en memoria. |
| **Academia (`assets/academia/academia.js`)** | `window.Academia` y `alListo()` cuando el usuario abre Material de apoyo; carga de `academia-data.json` y `academia-library.json`. | `vistaRuta`, `vistaProgreso`, `vistaMenuJuegos` y contenedores de juego. | `App.on('acad-tab')`, `acad-abrir-mod`, `acad-juego-open`, etc. | `cerrarJuegoActual`, `detenerJuegoExterno`, `parar3D`; `cerrarJuegoActual` se invoca al salir/cambiar pestaña. |
| **Juegos (`academia-juegos.js`)** | `g.abrir()` / `g.iniciar()` al abrir un juego desde la Sala. | `g.actualizar()` o `g.html()`; render propio en `#acad-game-ui`. | Acciones delegadas `acad-*` y listeners de input en chat/teclado. | `g.detener()`; limpia intervalos (`objTimer`, `matTimer`), invalida tokens de chat y reinicia estado. |
| **Academia 3D (`academia3d.js`)** | Módulo Three.js; `activar3D()` cuando el juego lo requiere. | Escena con GLB `academia-estudio.glb` / `academia-sala.glb`. | `App` / eventos de juego. | `parar3D()`; libera renderizado/estado 3D. |
| **Ingenieros (`assets/characters/*`)** | Carga de catálogo y GLB; estado guardado en `localStorage`. | Tarjetas y escena Three.js. | Eventos de selección/personalización. | `[Pendiente / No verificado]` (limpieza de render 3D al salir). |
| **Backend Rust (`main.rs`)** | Arranque por systemd/lanzador; abre DB SQLite con `Mutex<Connection>`, ejecuta siembra de Academia. | No renderiza UI. | `rpc_handler`, `session_handler`, `login_handler`, `files_handler`, `media_handler`, `demos_handler`. | Proceso termina por señal SIGTERM/SIGINT; el lanzador Node reenvía señales. |
| **Backend Node (`server-node.js`)** | Arranque por `server/server.js` si no hay Rust o `FUNDASERINCO_ENGINE=node`; `db.js` inicializa esquema y seeds. | No renderiza UI. | `http.createServer` con rutas `/api/*`. | Cierre del proceso; `[Pendiente / No verificado]` para cierre ordenado de conexiones. |

---

## 4. Acoplamientos y deudas detectadas

- **`[Deuda técnica: acoplamiento lateral]` en el frontend:** `index.html` contiene en un solo archivo la Planta Baja y la mayoría de Torres; las vistas comparten `App`, estado global y helpers. No hay límites físicos de módulo entre torres.
- **`[Deuda técnica: acoplamiento lateral]` Academia ↔ App:** `academia.js` y `academia-juegos.js` dependen de `window.App` (`App.api`, `App.on`, `App.state`, `App.esc`) y de `window.Academia._`; es una extensión desacoplada por archivo, pero comparte el runtime global del CRM.
- **Doble motor Node/Rust:** `server/api.js` y `rust-backend/src/*` implementan el mismo contrato RPC. La paridad se apoya en `tools/parity_node_rust.py` y en la documentación de migración; cualquier cambio de contrato debe verificar ambos motores. `[Deuda técnica: paridad entre motores]`.
- **Monolito `server/api.js`:** concentra cientos de funciones en un archivo; el motor Rust ya tiene separación por dominios (`accounts`, `quotes`, `pipeline`, `ai_*`, etc.).
- **`server/server.js` como lanzador:** la Selección de motor depende de la existencia del binario en `rust-bin/fundaserinco-rust`; no es un servicio systemd separado en producción (el unit es `fundaserinco.service` sobre el lanzador).
- **`index.html` tamaño:** ~1,57 MB (2026-12-31) y crece con nuevas vistas; impacta mantenimiento y tiempos de carga.
- **Dependencia de archivos en disco:** `server/media/*.json` y GLB son insumo directo de la UI; los cambios de contenido de Academia requieren reconstruir JSON (`npm run academia:build`), no solo editar la base.
- **Legado:** `src/` contiene Apps Script histórico que no participa en la ejecución; `docs/*.txt` y `docs/manual-usuario/` son documentación histórica/referencia y no deben confundirse con la documentación canónica nueva.
