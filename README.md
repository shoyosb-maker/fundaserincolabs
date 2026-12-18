# Fundaserinco CRM

CRM comercial de **Fundaserinco** (soluciones integrales de ingeniería y tecnología, Pereira, Colombia). Está construido sobre la base funcional del Luxe Grip CRM: conserva todos los menús, pantallas y conexiones, con la identidad de Fundaserinco y los fondos animados desactivados en esta fase.

## Estado de esta copia

- Secciones activas: Centro de mando, Pipeline, Clientes, Cuentas 360°, Cotizaciones, Informes, Importar, IA, Demos, Bandeja IA, Conversaciones, Automatizaciones, Equipo y metas, Integraciones, Usuarios y Ajustes. La operación logística (Pedidos, Envíos/Guías, Bodega, Cronograma y el rastreo USPS) se retiró del CRM en esta fase: no quedan pantallas, API ni tablas de esa operación.
- Marca Fundaserinco aplicada: logos oficiales en `assets/brand/` (símbolo, logo completo y favicons) y paleta azul/coral. El símbolo se usa en la barra lateral y en el acceso; el favicon en la pestaña del navegador.
- El acceso usa la tipografía oficial **Plus Jakarta Sans** y la paleta del manual de identidad (#0086C8, #4EA8DE, #F48A56 y #FAF8FF). El CTA “Entrar” es solo texto, sin caja.
- **Fondo de pantalla elegible** en el CRM: cada persona elige en Apariencia (botón de la paleta, arriba a la derecha) entre el **video en movimiento** de la finca (`server/media/fondo-app.mp4`), la **imagen fija** (`server/media/fondo-app.jpg`) o **sin fondo** (oscuro liso). La preferencia se guarda por usuario en `users.tema.fondoModo`; si el sistema pide reducir movimiento, el video se sustituye por la imagen. El acceso se divide en dos secciones: a la izquierda el montaje de 40 s con cuatro escenas de innovación (recortado proporcionalmente dentro de su contenedor, sin franjas) con música original opcional silenciada por defecto, y a la derecha un panel con la fotografía de la finca cafetera fundaserinco sobre el que flota la tarjeta glass con la burbuja del logo, las constelaciones y estrellas sutiles; la unión entre ambas secciones se disuelve (el video se prolonga bajo el panel y la foto aparece con un degradado suave) y la planta de café recortada en PNG (`server/media/cafe-*.png`) asoma detrás de la tarjeta; sobre el video se apoyan la casa de la finca (esquina inferior izquierda) y el ingeniero colgado de una liana (esquina superior izquierda); incluye luz que sigue al cursor, mostrar/ocultar contraseña y aviso de error con vibración. La tarjeta se ajusta al tamaño de pantalla: en escritorio el panel mide aproximadamente el ancho de la tarjeta, en tablet y móvil las dos secciones se apilan (video arriba, acceso abajo) y la tarjeta se compacta para caber sin desplazamiento. La calidad del video se elige automáticamente entre 360p, 720p60 y 1080p60 según núcleos, memoria, tamaño de pantalla, tipo de red y ahorro de datos.
- **Sala de reuniones propia** (videoconferencia dentro del CRM, motor LiveKit): en la Agenda, la reunión tiene un botón **Iniciar sala** / **Entrar a la sala**; la sala es una capa a pantalla completa con cámara, micrófono, compartir pantalla, chat del equipo y cronómetro. Los **moderadores** (quien organiza la reunión, el **gerente comercial**, los comerciales con permiso de asignar y el super usuario) tienen el botón **Invitar**, que abre dos opciones: **Compañero del CRM** (`invitablesReunion` / `invitarColaborador`), que queda como asistente de la reunión y entra con su propio usuario; o **Invitado externo** (`invitarExterno`): usuario y contraseña temporal atados a esa reunión, que entran en **sala de espera** hasta que un moderador los admita (mientras esperan no ven ni escuchan). Al pulsar **Terminar reunión** se cierra la sala para todos en ese instante y se revoca el acceso de los invitados externos. Credenciales en **Ajustes → Sala de reuniones** (o variables `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`); el secreto nunca llega al navegador, solo se firma un token por persona y reunión. El enlace de Meet/Teams se conserva como respaldo.
- El logo completo (`assets/brand/logo-fundaserinco.png`) queda disponible para piezas externas como correos, documentos y redes.
- Base de datos limpia: solo el super usuario inicial y los ajustes de marca (sin cuentas ni clientes demo). Al arrancar, `dropLegacyLogistics()` borra las tablas heredadas de pedidos, envíos, bodega y rastreo, junto con sus archivos.
- El mapa de **Equipo y metas** ya es de Colombia: 32 departamentos + Bogotá D.C., con `server/media/mapa-colombia.glb` y un GeoJSON de departamentos, clics, fichas y colores por ventas. Al pulsar un departamento la cámara lo encuadra centrado en el espacio libre (entre los paneles laterales, la barra superior, la leyenda y la ficha), se oculta el resto del puzzle y la ficha permite volver al mapa.
- Dentro de cada departamento se dibujan los **edificios 3D de las ciudades** (misma capa que el visor de Luxe Grip): la **capital** siempre aparece con halo y haz de luz, junto con las ciudades principales y las que tienen ventas. El catálogo vive en `window.CO_CITIES` (90 ciudades: 33 capitales + principales) y la ficha lista capital y ciudades con su venta o "sin ventas".
- **Clientes** es el repositorio de la base: el administrador, el **Gerente comercial** y los **comerciales** (rol Ventas) seleccionan uno o varios clientes y los asignan a uno o varios comerciales (un cliente puede tener varios responsables), con búsqueda, filtros por estado de cartera y por comercial, alta manual de clientes y "Actividad de cartera" con el historial de cada alta y retiro (quién y cuándo). Las asignaciones viven en la tabla `account_assignments`, mientras que `accounts.owner_id` conserva el responsable principal para ventas y metas. El rol **Gerente comercial** (`gerente`), el rol **Ventas** y el permiso *Asignar clientes y ver toda la cartera* (`assign`) definen quién reparte cartera; quien no tiene ese permiso solo ve sus clientes en Clientes, en Cuentas 360° y en los selectores de cuenta. En el modal de edición, quien tenga el permiso **Eliminar registros** (`delete`) dispone de **Eliminar cliente**: previa confirmación, borra el cliente y sus datos vinculados (contactos, direcciones, cartera, pipeline, reuniones, cotizaciones, proyectos, correos y oportunidades del tablero) en una transacción y deja constancia en auditoría.
- **Roles y permisos** se administran desde Usuarios: cada rol (Super usuario, Administrador, **Gerente comercial**, Ventas, Operaciones y Solo lectura) tiene sus permisos editables y guardados en la tabla `role_permissions`. Al asignar un rol, la persona recibe automáticamente esos permisos; si se cambian, se pueden aplicar a la vez a todos los usuarios que ya tienen el rol. Los permisos de un rol se pueden devolver a los de fábrica con **Restaurar predeterminados**, y cada persona puede tener ajustes propios (el formulario avisa cuando no coinciden con su rol). El super usuario conserva siempre acceso total. Por defecto, el rol **Ventas** (comerciales) tiene exactamente las mismas funciones y permisos que **Gerente comercial**: ambos incluyen reparto de cartera (`assign`), importación y automatizaciones.
- **Jurídico** (`legal`): sección para asuntos legales, contratos y sus observaciones, pólizas y seguros, alertas de vencimiento y checklist de organización jurídica. El super usuario tiene acceso total; el rol **Gerente comercial** incluye `legal` por defecto (Carlos Rueda tiene el permiso activo). El rol **Jurídico** (`legal`) solo accede a esta sección y queda listo para asignárselo a la abogada desde Usuarios. La información se guarda en `app_state.legalWorkspace`; `statesData` y `saveState` permiten la clave solo a usuarios con permiso `legal` (sin exigir el permiso genérico `edit`). Cada asunto, contrato, póliza o tarea admite **documentos de soporte** (PDF, Word, Excel, PowerPoint, OpenDocument, RTF, imágenes, texto o ZIP; hasta 12 MB por archivo) guardados en `attachments` con `scope = 'legal'` y binarios en el directorio de archivos del CRM. Los RPC `legalDocsData`, `uploadLegalDoc` y `deleteLegalDoc` exigen permiso `legal`, y la descarga por `/api/files/<id>` también valida ese permiso cuando el adjunto es legal.
- **La cartera la reparte el equipo comercial**: el permiso `assign` es el que habilita el tablero, la asignación en bloque, el botón *Asignar comerciales* y el selector de comercial de Cuentas 360° (`updateAccountOwner` y `clientAssign` lo exigen en el servidor). Tanto el gerente comercial como los comerciales lo tienen por defecto; quien no lo tenga ve únicamente sus clientes, no puede asignarse ni quitarse cartera, y el cliente que cree queda a su cargo hasta que el equipo comercial lo mueva.
- **Alcance de datos por cartera** (`alcanceCartera`): quien tenga sección `clients` sin `assign` solo recibe lo suyo en **Pipeline** (tablero recortado; al guardar se mezcla con el guardado para no tocar las oportunidades de otros), **Centro de mando**, **Equipo y metas** y su ficha, **Analítica/ciudad**, **Informes**, **Cotizaciones** (listado, detalle y envío) y **buscador global**. El gerente comercial, los comerciales con `assign`, el administrador y el super usuario ven todo.
- La base se separa en dos secciones con conteo: **Ya trabajados** y **En frío** (`accounts.gestion`). Cada cliente guarda una descripción de lo que se ha hablado con él (`accounts.notas`, con fecha y autor en `notas_at` / `notas_por`), que se edita en el drawer **Gestión** o desde **Cuentas 360° → Gestión comercial**. Marcar el estado es manual y escribir una descripción deja el cliente como ya trabajado; también se puede cambiar en bloque desde la barra de selección.
- **Tablero de asignación**: en Clientes, la vista **Tablero** muestra una columna por comercial y una columna *Sin asignar*; arrastrando una tarjeta se mueve el cliente a otra cartera, con **Ctrl** se suma un comercial sin quitar el actual y soltando en *Sin asignar* se retira la cartera. El movimiento usa `clientAssign` con la acción `mover` (atómica, con historial) y en el teléfono se resuelve con el botón *Asignar comerciales* de cada tarjeta.
- **Proyectos** (`projects`): todos los proyectos con su estado — **Por hacer**, **Vigente** (en ejecución) o **Realizado** — con pestañas y conteos por estado, cliente, sector, ubicación, fecha, resumen, resultados, servicios, valor y enlace. Tarjetas con buscador y filtro por sector, opción de destacar, cambio rápido de estado, *Copiar ficha* y *Copiar portafolio* para compartir con clientes, y ficha completa con edición. Los proyectos que ya existían quedaron como *Realizado*.
- **Material de apoyo** (`library`): guías, documentos, plantillas, videos y enlaces para el equipo comercial, organizados por categoría (incluye *Demos interactivas*, *Portafolio y marca* y *Propuestas* para las piezas hechas que se muestran al cliente), con buscador, materiales fijados y lector con formato (títulos, viñetas, negritas y enlaces). Cada persona puede crear material; borrar queda para quien lo creó o para un administrador con permiso de borrar.
- **Demos** (`demos`): sección de pruebas donde se elige un proyecto y se abre su demo dentro del CRM. Incluye **VozIA — Llamadas con clon de voz IA** centrado en la **llamada real por teléfono**. El simulador interno y el panel de claves siguen presentes en el código del demo, pero están ocultos en la vista (`vozia-oculto`) para que no sean visibles. En la interfaz, los proveedores se muestran con nombres genéricos: **Modelo de voz IA** (voz sintética), **Modelo neural** (análisis de la conversación) y **Teléfono** (telefonía). En la llamada real, el número de Twilio `+17867339362` está importado en **ElevenLabs Agents** con el agente **Sofía - VozIA Fundaserinco** y la voz femenina colombiana **Estefania · Colombia**; la persona llama, conversa con Sofía y, al colgar, el CRM consulta la transcripción de la conversación, la muestra en un botón **Ver conversación transcrita** que abre una ventana modal con todo el diálogo y el resumen, y permite analizarla con DeepSeek en **Estudio de mercado con análisis IA**: datos de la persona (nombre completo, cédula/documento, teléfono, correo, empresa, cargo, ciudad, lugar de residencia, dirección, estrato y sector socioeconómico), análisis de la persona, datos a tener en cuenta, datos no mencionados, sentimiento, interés de compra, objeciones, oportunidades y próximos pasos. El simulador conserva la voz clonada y síntesis de ElevenLabs, el cliente simulado con DeepSeek, micrófono o texto, análisis al colgar e historial por usuario. El backend es el mismo servidor Node del CRM (`server/demos.js`): las claves se configuran en la configuración del servidor, se guardan en la tabla `settings` (`vozia_elevenlabs_key`, `vozia_deepseek_key`, `vozia_agents_agent_id`, `vozia_agents_phone_number`, `vozia_agents_phone_number_id`, `vozia_agents_voice_id`, `vozia_agents_voice_name`; si no hay clave propia de DeepSeek reutiliza la clave de IA del CRM), nunca se devuelven al navegador y las llamadas a ElevenLabs/DeepSeek se proxyan desde el servidor. La integración nativa de Twilio la administra ElevenLabs: el Auth Token de Twilio no se guarda en el CRM. El historial vive en `demo_vozia_historial` y los análisis de llamadas reales se guardan con origen `real`. La tarjeta de llamada real muestra el número de prueba (`+17867339362`), permite recibir llamadas y además incluye un formulario con campo de número destino y botón **Llamar** para que Sofía llame al número indicado; las llamadas salientes usan el endpoint de ElevenLabs Agents con el número de prueba como origen y tienen un límite de frecuencia por usuario. Endpoints autenticados del modo real: `GET /api/demos/vozia/agents`, `GET /api/demos/vozia/agents/calls`, `GET /api/demos/vozia/agents/calls/:conversationId`, `DELETE /api/demos/vozia/agents/calls/:conversationId` y `POST /api/demos/vozia/agents/call` (requiere `demos` + `edit`). Cada llamada de la lista tiene un botón de papelera para eliminarla tras confirmación; el backend valida que pertenezca al agente configurado, la borra en ElevenLabs y la retira de la lista del demo. La sección la reciben por defecto **Gerente comercial**, **Ventas** y **Operaciones**; solo quien tenga `demos` + `edit` puede cambiar las claves, la configuración telefónica, eliminar llamadas o lanzar llamadas salientes.
- **Agenda de reuniones** (`meetings`): calendario mensual con las reuniones de cada cliente (fecha, hora, duración, tipo, enlace de Google Meet, Microsoft Teams o Zoom, descripción de los temas y asistentes del equipo más invitados externos). Se crea desde el día del calendario o desde la ficha del cliente (Cuentas 360° muestra sus próximas reuniones), el enlace se guarda y se abre con un clic, y la reunión se puede marcar como realizada o cancelar. El gerente comercial y los comerciales con permiso de asignar ven la agenda completa; el resto de comerciales ve las suyas, las que le invitan y las de sus clientes. La sección `agenda` se activa con el permiso de sección y usa `edit` para crear o cambiar y `delete` para borrar.
- **Sala de la reunión** (`meetings.sala_estado`, `meeting_attendance`): la sala se abre con `iniciarSala` y se cierra con `terminarSala` (que además revoca a los invitados y cierra las asistencias). `salaData` entrega a cada persona un token firmado para esa sala; `admitirInvitado` y `expulsarParticipante` usan la API de administración de LiveKit; `registrarAsistencia` guarda quién entró, a qué hora y cuánto duró, visible en el detalle de la reunión. `salaEstado` devuelve también `equipo` (compañeros del CRM invitados y si están dentro). Son moderadores el organizador, quien tenga el permiso `assign` (gerente comercial y comerciales) y el super usuario. Los invitados son usuarios con rol `invitado` (permiso solo de `sala`), campo `acceso_hasta` y `reunion_id`; vencida la fecha, el login y cualquier sesión abierta dejan de valer.
- **Registro de inicios de sesión**: cada intento de ingreso (exitoso o fallido) al CRM se guarda en la tabla `login_log` con usuario, nombre, rol, resultado, motivo del fallo (`usuario_no_existe`, `clave_incorrecta`, `inactivo`, `vencido` o `bloqueado`), IP, agente de usuario/dispositivo y fecha. Solo el **super usuario** puede consultarlo desde **Usuarios → Registro de inicios de sesión** (método RPC `loginLogData`, protegido en el servidor para el super usuario), con resumen global, resumen por usuario, filtros por texto, resultado y fechas, y exportación CSV. El campo **Buscar usuario, IP o motivo** despliega la lista de todos los usuarios del CRM para seleccionar uno y también admite escribir libremente una IP, un motivo o un dispositivo para buscar en todos los registros. Las fechas **Desde** y **Hasta** se eligen desde un modal de calendario en tarjeta, con navegación por mes, selección de día y rangos rápidos (Hoy, Ayer, Últimos 7 días, Últimos 30 días, Este mes, Mes anterior). La contraseña nunca se registra y la bitácora solo guarda los intentos ocurridos desde su activación.
- **Contraseñas provisionales**: cuando el super usuario crea un usuario o restablece su contraseña, la clave queda como **provisional** (`users.debe_cambiar` + `users.pass_temporal`). La persona debe elegir su propia contraseña al entrar (pantalla bloqueante `#pass-force`); solo se guarda la versión cifrada con AES-256-GCM (clave en el archivo `.passkey` junto a la base) para que el super usuario pueda volver a mostrarla mientras siga pendiente, y se borra en cuanto la persona define la suya. En Usuarios aparece la etiqueta *Clave provisional* con el botón **Ver clave** y el botón **Restablecer contraseña** genera una nueva si alguien la olvida.
- Las cuentas, direcciones y audiencias usan **departamentos de Colombia**, código postal de 6 dígitos y país `Colombia`. Las exportaciones para Meta Ads y Google Ads salen con `country = CO` y el departamento como región.
- **Informes** trabaja sobre la cartera (clientes por departamento, ciudad, comercial y riesgo) con exportación CSV; el mapa 3D de Equipo y metas y sus fichas por departamento se alimentan de los clientes y su ARR, no de envíos.

## Arranque local (Windows)

Requiere **Node.js 22 o superior** (usa `node:sqlite`, sin dependencias externas).

```powershell
cd "D:\escritorio\Personal\CRM FUNDASERINCO"
npm start
```

También puedes arrancarlo manualmente:

```powershell
$env:SERVE_STATIC = "1"
$env:PORT = "8787"
node server/server.js
```

Abre <http://127.0.0.1:8787>. La app arranca en **modo real sin datos de ejemplo**; en **Ajustes → Modo de operación** puedes pasar a simulación para ver la interfaz con datos de demostración.

- Super usuario inicial: `admin` · contraseña: `123`. **Cámbiala al entrar.**
- La base SQLite se crea sola en `server/data/crm.db`.
- Para producción: `node server/server.js` detrás de nginx, que sirve `index.html` y publica `/api/`; define `AUTH_SECRET` para que las sesiones sobrevivan reinicios.

## Base maestra de clientes (Excel histórico)

La base consolidada `Base_Maestra_Clientes_Consolidada_FINAL.xlsx` se carga en la misma SQLite del CRM con:

```powershell
node tools\importar-base-maestra.js "Base_Maestra_Clientes_Consolidada_FINAL.xlsx"
```

El importador lee el libro con `tools/leer-xlsx.py` (requiere Python + `openpyxl` solo para esta herramienta; el servidor sigue sin dependencias) y respeta `DB_PATH` si se define. Es idempotente: si se vuelve a ejecutar refresca los datos de la maestra, pero **no** pisa la gestión comercial hecha en el CRM (estado frío/ya trabajado, notas, cartera, etiquetas propias).

Si el servidor no tiene `openpyxl`, se extrae el libro en local y se importa el JSON resultante (no requiere Python en el servidor):

```powershell
python tools\leer-xlsx.py "Base_Maestra_Clientes_Consolidada_FINAL.xlsx" > libro.json
# subir libro.json por scp y, en el servidor:
DB_PATH=/var/lib/fundaserinco/crm.db node tools/importar-base-maestra.js libro.json
```

| Hoja del Excel | Destino en el CRM |
| --- | --- |
| `Base_maestra` | `accounts` con `id = ID cliente` (CLI-...). La columna «Clasificación de cuenta» (A-D) va a `clasificacion`; «Tipo de relación / cliente» a `tipo_relacion`; «Estado(s)» a `estado_cliente`; además `sitio_web`, `ciudades`/`departamentos`, `celulares`, `correos`, `telefonos_originales`, `responsable_historico`, `ultimo_contacto`, `variantes_nombre`, `ids_origen`, `datos_tecnicos`, `fuentes`, `num_origenes` y `num_conversaciones`. Las cuentas con «Resumen de observaciones / conversaciones» entran como **Ya trabajado** con ese texto en `notas`. Cada dirección consolidada queda como fila en `account_addresses`. |
| `Contactos` | `account_contacts` (CON-...), con nombre, cargo, celulares, correos, teléfonos originales, ciudad, responsable, observaciones y calidad del celular. El primer contacto con nombre se usa como `accounts.contacto`. |
| `Conversaciones` | `account_interactions` (INT-...), con fecha normalizada y fecha original, tipo, detalle, próximo paso, prioridad, si cuenta como conversación y fuente. Se ven en la pestaña **Conversaciones** de la ficha 360°. |
| `Consolidaciones` | `accounts.criterio_consolidacion` (nombre normalizado o NIT). |
| `Revision_celulares` y `Revision_clientes` | `accounts.alertas`: celular por confirmar por prefijo 606 retirado y posibles duplicados con NIT distinto. La ficha 360° los muestra como aviso. |
| `Prospectos_Eje_2020` | Los 300 del directorio: los que ya existen en la base solo reciben la etiqueta `Directorio Eje Cafetero 2020`; los demás entran como cuentas `PRO-EJE-###` con clasificación «Prospecto de directorio empresarial». |

En **Clientes** la clasificación se ve en cada fila y se filtra por *Tipo de relación*, *Clasificación de cuenta* (A-D) y *Estado del cliente*, además de la búsqueda y los filtros de cartera existentes. También hay filtro de **ubicación**: por departamento y por ciudad (la lista de ciudades se ajusta al departamento elegido y agrupa variantes de mayúsculas, tildes y códigos postales; incluye «Sin departamento» y «Sin ciudad») y filtro de **clasificación por industria** (con conteo por sector e incluye «Sin industria»). La industria se muestra como etiqueta en la columna Clasificación y se puede cambiar desde el modal de cada cliente. Al hacer clic sobre un cliente se abre un **modal** con su información (datos del CRM, base maestra, contactos y conversaciones recientes) y el botón **Editar datos** (permiso `clients` + `edit`, método `updateAccount`) permite modificar nombre, tipo, NIT, industria, contacto, teléfono, correo, sitio web, ciudad, departamento, dirección, clasificación A-D, estado, tipo de relación y etiquetas; los cambios quedan en `audit_log` y sincronizan las listas de la base maestra (celulares, correos, ciudades, departamentos) y la dirección principal. La ficha 360° muestra el bloque **Datos de la base maestra**, los contactos ampliados y la pestaña **Conversaciones**. La carga queda registrada en `import_jobs` (`IMP-BASE-MAESTRA`) y en `audit_log`.

## Pipeline dual: Redes y Clientes actuales

La sección **Pipeline** tiene dos pestañas y recuerda la última abierta (`localStorage`, `lgcrm.pipeline.tab`; por defecto abre **Clientes actuales**):

- **Redes**: tablero Kanban de oportunidades nuevas que llegan por redes y canales digitales. Se guarda en `app_state` (`pipelineData`) y ahora se opera contra el servidor: `pipelineData` arma el tablero con el alcance de cartera del usuario, `saveDeal` crea oportunidades (`OPP-####`, score y probabilidad inicial) y `moveDeal` cambia etapa y probabilidad. Permisos: `pipeline` para consultar y `pipeline` + `edit` para crear o mover.
- **Clientes actuales**: pipeline comercial sobre las cuentas que ya están en la base de datos (más de 13 mil), sin límite de tarjetas. Se muestra como **lista detallada paginada** (50 clientes por página, búsqueda con retardo y filtros por etapa con conteo) para no saturar el tablero. Columnas: cliente, etapa editable en línea, contacto, ubicación, clasificación/industria, cartera, seguimiento (siguiente acción, valor estimado, notas, fecha y responsable) y acciones para abrir el modal del cliente, ver el seguimiento o ir a la ficha 360°.

Etapas del pipeline de clientes (`server/api.js`, `CLIENT_PIPELINE_STAGES`): `sin_gestion`, `contactado`, `interesado`, `propuesta`, `negociacion`, `ganado` y `perdido`. Solo se guardan en la tabla `client_pipeline` los clientes a los que se les asigna etapa o seguimiento; el resto cuenta como «Sin gestión». Es independiente de la gestión frío/ya trabajado de la base maestra. El modal **Seguimiento y etapa** permite guardar etapa, siguiente acción, valor estimado y notas; los cambios parciales conservan los campos existentes y quedan en `audit_log` (`pipeline_clientes`). Métodos RPC: `clientPipelineData` (lista filtrada/paginada y estadísticas; permiso `pipeline`) y `clientPipelineMove` (permisos `pipeline` + `edit`). Al iniciar el servidor, `server/db.js` crea `client_pipeline` automáticamente en bases existentes.

## Estudio de mercado con IA

En la sección **IA**, la tarjeta **Estudio de mercado de la cartera** analiza los clientes del entorno activo (real o simulación) con la API de IA configurada en Ajustes (`ai_provider` y su clave; por defecto DeepSeek).

- El servidor agrega en `server/insights.js` (`buildMarketContext`): tamaño y composición de la cartera (frío/ya trabajado, clasificación A‑D, estados), tipos de relación, industrias, ubicación por departamento y ciudad (normalizando mayúsculas y tildes), cobertura de datos de contacto, contactos y calidad del celular, actividad comercial histórica, alertas, prospectos del directorio Eje Cafetero, oportunidades y cotizaciones abiertas.
- Solo se envían **datos agregados** al modelo (sin teléfonos, correos ni nombres). El informe en Markdown se guarda en `app_state` (`ai_market_study`) y se muestra con el botón **Actualizar estudio** para regenerarlo.
- Métodos RPC: `aiMarketStudyData` (último estudio guardado) y `aiMarketStudyRun` (genera; requiere permisos `ia` + `edit`). Cada llamada a la IA queda en `ai_audit` con su consumo de tokens y la generación en `audit_log`.
- Si no hay proveedor configurado, se alcanzó el límite mensual o la API falla, se genera igualmente un **análisis determinista** con los mismos agregados y la pantalla lo indica con un aviso; al corregir el proveedor basta pulsar **Actualizar estudio**.

## Configuración

- `server/seed/brand.json`: nombre, monograma, etapas de pipeline, flujos y canales. Solo se lee si la base está vacía.
- `server/seed/settings.json`: ajustes iniciales (marca, remitente, cuotas y credenciales vacías de Meta). También solo se aplica con la base vacía.
- `server/seed/accounts.json`: cuentas iniciales; está vacío a propósito.
- En la app: **Ajustes** cambia marca, remitente, credenciales y modo simulación; **Usuarios** crea colaboradores con roles y permisos; **Integraciones** concentra Meta, Gmail, WhatsApp y el estado de los flujos; **Demos → VozIA** muestra la tarjeta de llamada real (número de Twilio, últimas llamadas, transcripción y análisis con DeepSeek). La configuración de claves se administra en la base del CRM y se guarda en `settings` (`vozia_elevenlabs_key`, `vozia_deepseek_key`, `vozia_agents_agent_id`, `vozia_agents_phone_number`, `vozia_agents_phone_number_id`, `vozia_agents_voice_id`, `vozia_agents_voice_name`).

## Estructura

```
index.html          Aplicación completa (HTML + CSS + JS en un solo archivo)
assets/brand/       Logos y favicons oficiales de Fundaserinco
server/             API Node + SQLite, sin dependencias externas
  server.js         HTTP, sesión, estáticos y ruteo /api/rpc
  api.js            Métodos del CRM (clientes, cartera, cotizaciones, IA, etc.)
  demos.js          Catálogo Demos, proxy ElevenLabs/DeepSeek, integración ElevenLabs Agents/Twilio y configuración del demo VozIA
  demos/vozia/      Demo VozIA integrado (llamada real por teléfono, transcripción y análisis; simulador y panel de claves ocultos)
  db.js             Esquema SQLite y seeds
  media/            Modelos 3D y librerías que usa la interfaz
tools/              Importador de la base maestra (importar-base-maestra.js + leer-xlsx.py) y utilidades de Blender
docs/               Documentación histórica del proyecto original (referencia)
src/                Backend histórico de Google Apps Script (no se usa)
```

## Recursos 3D

- `constructor fundaserinco animado.glb`: personaje con esqueleto de 30 huesos (incluye dedos), clips `Idle`, `Caminar` y `Saludar`, y el logo de Fundaserinco en la espalda del chaleco y en el bolsillo delantero (4,7 MB, listo para three.js).
- `constructor fundaserinco rig.blend`: escena editable en Blender 5.3.
- `assets/brand/`: símbolo (512, 180 y 128 px), logo completo y `favicon.ico` oficiales.
- `assets/logo fundaserinco*.png`: logo recortado con fondo transparente y versión con borde blanco.
- Scripts y detalles en [tools/blender/constructor/README.md](tools/blender/constructor/README.md).
- `server/media/ingeniero.glb`: el mismo constructor, usado como asistente 3D del CRM.
- `server/media/login-innovacion-360p.mp4`, `login-innovacion-720p60.mp4`, `login-innovacion-1080p60.mp4` y su póster: video de la sección izquierda del acceso, montaje de 40 s con cuatro escenas de innovación y música original. El reproductor elige la calidad según el rendimiento del dispositivo y la conexión.
- `server/media/login-panel-fondo.jpg`: fotografía de la finca cafetera fundaserinco usada como fondo del panel de acceso (se recorta proporcionalmente para cubrir el panel en cualquier pantalla).
- `server/media/casa-finca.webp` e `ingeniero-liana.webp`: recortes con transparencia de la casa de la finca y del ingeniero, que se apoyan sobre el video del acceso (casa en la esquina inferior izquierda, ingeniero en la superior izquierda) con degradado para integrarse.
- `server/media/mapa-colombia.glb`: mapa 3D de Colombia para **Equipo y metas**. La capa de departamentos clicables y el heatmap están en [src/ColombiaMap.html](src/ColombiaMap.html) (también embebida en `index.html`).
- `server/media/fondo-app.mp4` y `server/media/fondo-app.jpg`: fondos del CRM (video de la finca e imagen fija del mismo paisaje). Se sirven en `/api/media/fondo-app.mp4` y `/api/media/fondo-app.jpg` y cada usuario elige el suyo en Apariencia.

## Despliegue

- Repositorio: <https://github.com/shoyosb-maker/fundaserincolabs>
- Servidor: `89.167.99.218` (Hetzner)
- Dominio: `fundaserincolabs.com` (DNS en Hostinger)

El servidor revisa el repositorio cada 2 minutos con `fundaserinco-deploy.timer`, actualiza `/opt/fundaserinco` y reinicia `fundaserinco` solo si cambió el commit. Opcionalmente, `.github/workflows/deploy.yml` despliega al instante si se configuran los secrets de Hetzner. La app corre en `127.0.0.1:8787` detrás de Nginx, con la base en `/var/lib/fundaserinco/crm.db` y HTTPS con Let's Encrypt.

Los pasos completos (DNS, primer push, preparación del servidor, secrets de GitHub Actions y HTTPS) están en [deploy/README.md](deploy/README.md).

## Pendiente para las siguientes fases

1. Fondos animados del CRM (el acceso ya tiene video y escena astral).
2. Modelo de negocio: moneda COP en todos los importes y datos de ejemplo colombianos.
3. Revisar textos de ayuda y el manual de usuario con la operación real.

> Los archivos de `docs/` y `src/` provienen del proyecto Luxe Grip y se conservan solo como referencia técnica.
