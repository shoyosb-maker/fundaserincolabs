---
id: MAT-CAP-03
orden: 3
titulo: Glosario técnico: software, IA y ciberseguridad
categoria: Capacitación
tipo: guia
resumen: Los términos que escucharás en reuniones de tecnología, explicados en lenguaje comercial y con una frase para usar con el cliente.
etiquetas: glosario, software, ia, ciberseguridad, owasp, rls, llm, api
fijado: false
---
# Glosario técnico · Software, IA y ciberseguridad

Regla de oro: **si no puedes explicar un término en una frase sin jerga, no lo uses en la reunión.** Este glosario te da la definición corta y una forma de decirlo al cliente.

## A. Desarrollo de software y producto digital

- **Software a medida:** programa construido para el proceso exacto del cliente, no una plantilla adaptada. *En reunión:* “Lo hacemos para el proceso que usted realmente hace hoy, no para obligarlo a cambiar a la forma de un software genérico.”
- **Aplicación web (web app):** sistema que se usa desde el navegador, sin instalar programas en cada equipo. *En reunión:* “Su equipo entra desde cualquier computador o celular con usuario y contraseña.”
- **Landing page:** página de una sola vista pensada para que el visitante entienda, confíe y deje sus datos o escriba. *En reunión:* “La página que convierte visitas en clientes.”
- **CRM:** sistema para gestionar clientes, oportunidades y seguimiento comercial (este mismo CRM es la prueba de que sabemos hacerlo). *En reunión:* “Donde su equipo registra cada cliente y sabe en qué va cada oportunidad.”
- **ERP:** sistema que integra la operación de la empresa: inventario, compras, pedidos, producción o logística. *En reunión:* “El sistema que ordena toda la operación, no solo las ventas.”
- **Base de datos relacional:** tablas conectadas entre sí (clientes, pedidos, facturas) que garantizan información consistente. *En reunión:* “La bodega ordenada donde vive su información.”
- **Frontend / backend:** lo que el usuario ve y usa (frontend) y la lógica, seguridad y datos que corren en el servidor (backend). *En reunión:* “Lo que se ve y el motor que lo hace funcionar de forma segura.”
- **API:** puerta de comunicación entre sistemas; permite que una aplicación pida datos o ejecute acciones en otra. *En reunión:* “El puente para que sus sistemas se hablen sin que alguien copie y pegue a mano.”
- **API REST:** estilo estándar de API sobre HTTP, el más usado para integrar sistemas. *En reunión:* “El puente estándar que casi cualquier sistema moderno entiende.”
- **Integración:** conectar dos sistemas para que intercambien datos automáticamente (pago, CRM, contabilidad, WhatsApp). *En reunión:* “Eliminamos la doble digitación.”
- **Pasarela de pagos:** servicio que cobra en línea de forma segura (tarjetas, PSE, etc.). *En reunión:* “Para que su cliente pague en la web y el pago quede conciliado.”
- **Webhook:** aviso automático que un sistema envía a otro cuando ocurre un evento. *En reunión:* “Una campanada automática entre sistemas: cuando pasa algo, el otro se entera al instante.”
- **Git / repositorio:** herramienta y lugar donde vive el código con su historial de cambios. *En reunión:* “El código queda en su repositorio con historial: cada cambio es rastreable.”
- **CI/CD:** automatización de pruebas y despliegues (integración continua / entrega continua). *En reunión:* “Cada cambio se prueba y se publica de forma automática y controlada.”
- **Prueba E2E (extremo a extremo):** prueba automática que recorre el flujo completo como lo haría un usuario. *En reunión:* “Probamos el recorrido completo antes de que llegue a producción.”
- **UAT (pruebas de aceptación del usuario):** el cliente prueba el sistema con sus casos reales y firma el acta de aceptación. *En reunión:* “Usted prueba y aprueba antes de que cerremos.”
- **Staging:** ambiente de pruebas idéntico a producción, para validar sin riesgo. *En reunión:* “Un ensayo general antes del estreno.”
- **SLA (acuerdo de nivel de servicio):** compromiso de tiempos de respuesta y soporte. *En reunión:* “Lo que podemos garantizarle por escrito si algo falla.”
- **Core Web Vitals:** métricas de experiencia real de carga: LCP (≤ 2,5 s), INP (≤ 200 ms), CLS (≤ 0,1). *En reunión:* “Qué tan rápido siente el cliente su página.”
- **SEO técnico:** buenas prácticas para que buscadores entiendan y posicionen el sitio. *En reunión:* “Que a usted lo encuentren cuando lo buscan.”
- **WCAG 2.2 AA:** estándar de accesibilidad para que cualquier persona pueda usar el sitio. *En reunión:* “Usable por todos, incluso con lector de pantalla o solo teclado.”
- **SBOM (inventario de componentes):** lista de librerías y licencias que usa el software. *En reunión:* “Le entregamos la lista de piezas y licencias, sin cajas negras.”

## B. Ciberseguridad y datos personales

- **Ciberseguridad:** conjunto de prácticas para proteger sistemas, redes, equipos y datos. *En reunión:* “No es un producto; es cómo diseñamos, configuramos y vigilamos para reducir el riesgo.”
- **OWASP Top 10:** las diez familias de riesgos de seguridad web más críticas (inyección, control de acceso roto, fallas criptográficas, etc.). *En reunión:* “Revisamos los diez agujeros más comunes antes de publicar.”
- **RLS (Row Level Security):** política de la base de datos que filtra filas según quién consulta. Cada sede o usuario ve solo lo suyo, aunque el código pida toda la tabla. *En reunión:* “El filtro vive en la base de datos; aunque alguien cambie un número en la dirección web, no puede ver datos de otra sede.”
- **FORCE ROW LEVEL SECURITY:** obliga a que incluso el dueño de la tabla cumpla las políticas. *En reunión:* “Ni el administrador técnico se salta el filtro por descuido.”
- **Hardening:** endurecer servidores y equipos: cerrar puertos, cambiar claves por defecto, mínimo privilegio, actualizaciones. *En reunión:* “Dejamos cada equipo sin puertas abiertas innecesarias.”
- **MFA / 2FA:** autenticación de dos factores: algo que sabes (clave) + algo que tienes (código o aplicación). *En reunión:* “Además de la clave, un segundo candado.”
- **TLS / HTTPS:** cifrado del tráfico entre navegador y servidor. *En reunión:* “La conversación viaja cifrada.”
- **HSTS:** cabecera que obliga al navegador a usar siempre HTTPS.
- **Cookie HttpOnly:** cookie que el JavaScript de la página no puede leer, reduce robo de sesión. *En reunión:* “La sesión está protegida para que no la roben desde un script.”
- **Argon2id:** algoritmo moderno y resistente para almacenar contraseñas cifradas. *En reunión:* “Las contraseñas no se guardan legibles; se guardan cifradas con un estándar fuerte.”
- **Cifrado en reposo / pgcrypto:** proteger los datos guardados y las columnas sensibles con llaves fuera de la base. *En reunión:* “Aunque alguien llegara al archivo, no lee los datos sensibles.”
- **Respaldo 3-2-1:** tres copias, en dos medios, una fuera del sitio. *En reunión:* “Y probamos que la copia se puede restaurar: un respaldo que no se restaura no existe.”
- **Pentest (prueba de penetración):** ejercicio autorizado para intentar vulnerar el sistema y reportar hallazgos. *En reunión:* “Un simulacro controlado de ataque con informe de correcciones.”
- **Phishing:** engaño por correo o mensaje para que alguien entregue credenciales o instale malware. *En reunión:* “La mayoría de los incidentes empieza con un correo; por eso capacitamos y ponemos doble factor.”
- **Ransomware:** software malicioso que cifra archivos y pide rescate. *En reunión:* “Por eso hay respaldos aislados y probados.”
- **Brecha de datos:** incidente en el que datos personales salen del control de la organización. *En reunión:* “Tiene protocolo de respuesta y notificación; no se oculta.”
- **Ley 1581 de 2012 y Decreto 1377 de 2013:** régimen colombiano de protección de datos personales. *En reunión:* “Cualquier video, correo o dato de una persona es un dato personal y tiene reglas.”
- **Dato personal / dato sensible:** información que identifica a una persona / categorías especialmente protegidas (salud, biometría, origen étnico, etc.). *En reunión:* “Una imagen de una persona ya es dato personal; una huella o rostro es dato sensible.”
- **Consentimiento informado:** autorización previa, expresa y verificable para tratar datos, con finalidad definida. *En reunión:* “Le decimos para qué usamos el dato y le pedimos permiso.”
- **SIC:** Superintendencia de Industria y Comercio, autoridad de protección de datos en Colombia.
- **NDA / acuerdo de confidencialidad:** acuerdo para proteger información que se comparte. *En reunión:* “Firmamos confidencialidad antes de revisar su información.”
- **Doble opt-in:** confirmar por segunda vez que la persona quiere recibir correos. *En reunión:* “Solo escribimos a quien nos dio permiso y lo puede demostrar.”
- **Retención de video:** cuántos días se conservan las grabaciones; debe ser proporcional a la finalidad informada (referencia comercial: 15 a 30 días). *En reunión:* “Guardar más tiempo del necesario también es un riesgo; por eso definimos retención con su política.”

## C. Inteligencia artificial

- **Inteligencia artificial (IA):** sistemas que realizan tareas que normalmente requieren inteligencia humana (entender texto, clasificar, predecir, conversar).
- **Modelo / LLM (modelo de lenguaje grande):** el “cerebro” entrenado que genera y entiende texto. *En reunión:* “El motor de lenguaje; nosotros lo conectamos a su información con límites.”
- **Token:** unidad de texto que procesa un modelo; se usa para medir consumo y costo. *En reunión:* “Así se mide lo que consume la IA.”
- **Prompt:** instrucción o contexto que se le da al modelo. *En reunión:* “La orden y las reglas con las que trabaja.”
- **RAG (generación aumentada por recuperación):** técnica que busca primero en tus documentos o base de datos y luego responde con esa evidencia. *En reunión:* “Primero busca en sus manuales y luego contesta; no responde de memoria.”
- **Embeddings / búsqueda semántica:** representación numérica de textos para encontrar lo más parecido por significado, no solo por palabra exacta. *En reunión:* “Encuentra la respuesta aunque usted no use las mismas palabras.”
- **Alucinación:** cuando un modelo inventa algo que suena creíble pero es falso. *En reunión:* “Por eso lo limitamos a sus documentos, le pedimos citar y lo auditamos.”
- **Guardrails (barreras):** reglas que limitan lo que el asistente puede responder o hacer (no prometer precios, no salirse del tema, derivar a humano). *En reunión:* “Le ponemos límites claros para que no prometa lo que no puede.”
- **Agente:** asistente de IA que no solo responde: ejecuta acciones (agendar, consultar catálogo, crear ticket) con permisos y registro. *En reunión:* “No solo contesta: hace la tarea y deja rastro.”
- **Chatbot:** interfaz conversacional para atender preguntas frecuentes, agendar o calificar. *En reunión:* “Atiende lo repetitivo 24/7 y le pasa a una persona lo que necesita criterio.”
- **IA multimodal:** entiende texto, imagen o audio; por ejemplo, análisis de video o de voz.
- **Clon de voz / voz sintética:** tecnología que genera voz natural; usada en VozIA para llamadas. *En reunión:* “Contestamos y hacemos seguimiento con voz natural, con guion, consentimiento y control.”
- **Transcripción:** convertir audio en texto; base para analizar llamadas y reuniones.
- **Auditoría de IA:** registro de prompts, respuestas y consumo para revisar calidad y uso responsable. *En reunión:* “Cada conversación queda registrada para revisar y mejorar.”
- **IA sobre datos propios:** los asistentes responden con el catálogo, manuales y bases del cliente, no con información pública genérica. *En reunión:* “Entrenada con su información, no con la de internet.”

## D. Automatización y modelo HMI

- **Automatización:** reglas que ejecutan tareas repetitivas sin intervención humana (enviar correo, mover una oportunidad, generar un reporte). *En reunión:* “Si se repite siempre igual, se automatiza.”
- **Flujo / workflow:** secuencia de pasos automáticos disparados por un evento. *En reunión:* “Cuando entra un cliente por WhatsApp, se crea la oportunidad y se avisa al comercial.”
- **HMI (Human-Machine Interface):** interfaz humano-máquina. Consola única para ver estado, recibir alarmas y ejecutar mandos con permisos, interbloqueos y bitácora. *En reunión:* “El tablero muestra; el HMI opera.”
- **SCADA:** sistema de supervisión y control de procesos industriales; el HMI es su cara visible.
- **IoT (Internet of Things):** equipos con sensores conectados a internet (medidores, cámaras, sensores de clima). *En reunión:* “Equipos que reportan solos.”
- **Sensor / actuador:** el que mide (temperatura, apertura) / el que ejecuta (válvula, cerradura, relé).
- **PLC:** controlador industrial programable que opera equipos en campo.
- **Protocolo de comunicación:** lenguaje entre equipos: Modbus, OPC-UA, MQTT, BACnet, ONVIF, REST. *En reunión:* “Hablamos el idioma de cada equipo para integrarlo sin cambiar de marca.”
- **Gateway local:** equipo que traduce y guarda datos en sitio; sostiene la operación si se cae internet y sincroniza al volver. *En reunión:* “Si se cae la nube, la sede sigue operando y al volver se pone al día.”
- **Tag / punto:** cada variable o equipo monitoreado, con nombre, unidad, rango y responsable. *En reunión:* “El censo ordenado de todo lo que se mide y se manda.”
- **Alarma priorizada:** alerta con severidad, causa probable y responsable. *En reunión:* “No 300 avisos iguales; tres que importan y un plan para atenderlos.”
- **Interbloqueo:** regla que impide ejecutar un mando peligroso si no se cumple una condición. *En reunión:* “Reglas que evitan maniobras inseguras.”
- **Bitácora:** registro de quién hizo qué, cuándo y con qué resultado. *En reunión:* “La memoria de la operación, lista para auditoría.”
- **Gemelo digital:** representación virtual 3D de una sede o instalación con sus puntos e histórico. *En reunión:* “Un mapa vivo de su operación.”

## Cómo explicar sin jerga (mini tabla mental)

- **RLS** → “cada uno ve solo lo suyo, aunque manipule el enlace”.
- **API** → “el puente para que los sistemas se hablen”.
- **RAG** → “primero busca en sus documentos y después responde”.
- **HMI** → “una sola consola para ver, decidir y operar”.
- **OWASP** → “los diez errores de seguridad más comunes, revisados antes de publicar”.
- **SLA** → “lo que garantizamos por escrito y en cuánto tiempo respondemos”.

## Materiales relacionados

- **MAT-CAP-04 ? Glosario técnico: infraestructura, energía, obra y normativa**
- **MAT-CAP-34 ? Píldoras de microaprendizaje y FAQ técnico**
- **MAT-CAP-09 ? Guía de IA aplicada para comerciales**
