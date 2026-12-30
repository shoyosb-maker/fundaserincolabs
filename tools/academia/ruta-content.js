'use strict';

/* Cartillas de la Ruta de inducción: 7 módulos con páginas, claves, checklist y reto. */
module.exports = [
  {
    id: 'm1', n: 1, titulo: 'ADN Fundaserinco', claim: 'Quiénes somos y por qué somos distintos', icon: 'handshake', min: 10,
    objetivo: 'Explicar en 60 segundos qué es Fundaserinco, qué prometemos y cuáles son nuestras dos prioridades comerciales.',
    guia: 'MAT-CAP-01',
    paginas: [
      { titulo: 'Una fundación que integra ingenierías', texto: 'FUNDASERINCO es la **Fundación para el Desarrollo de Servicios Integrales en Colombia**: una entidad sin ánimo de lucro (ESAL), de derecho privado y utilidad común, constituida en **Pereira el 9 de abril de 2015** (NIT 900841066-9).\n\nSu **objeto social amplio** —TIC, hábitat, deporte, medio ambiente, emprendimiento, entre otros— le permite articular disciplinas distintas, celebrar convenios, consorcios y alianzas y entregar **proyectos integrales bajo un solo responsable**.\n\n- Esa amplitud es la que nos deja pasar del software al CCTV, la red, la energía y la obra sin que el cliente coordine cinco proveedores.\n- Siempre se explica como **argumento de integración**, nunca como una disculpa.' },
      { titulo: 'La promesa que vendemos', texto: '**“Ingeniería que se puede verificar. Tecnología que se puede auditar.”**\n\nEso significa tres cosas concretas en la conversación:\n\n- Cada etapa cierra con un **entregable** que el cliente revisa y aprueba.\n- Cada componente se **prueba y queda en acta**: cámara por cámara, punto por punto, medición por medición.\n- Al final recibe **dossier de calidad, manuales, garantías y pólizas**.\n\nLa oferta de entrada es el **diagnóstico sin costo**: la primera conversación no cuesta y termina en un alcance por escrito.' },
      { titulo: 'Las dos prioridades comerciales', texto: 'No vendemos las siete líneas con el mismo peso en la conversación. Dos concentran la operación y son protagonistas:\n\n1. **Software e IA (DEV-05):** software a medida, web apps con roles, CRM/ERP, integraciones y asistentes de IA sobre los datos del negocio.\n2. **CCTV y ciberseguridad (SEC-02):** CCTV con analítica, control de acceso, alarmas y monitoreo remoto, más protección de cámaras, NVR, red y datos.\n\nAlrededor giran cinco líneas de ingeniería que integran todo: **Telecomunicaciones, Energía y RETIE, Ingeniería civil, Proyectos integrales EPC e Instalaciones deportivas**.' }
    ],
    claves: [
      'Somos una fundación ESAL con objeto social amplio: eso habilita integrar siete líneas bajo un solo responsable.',
      'Prometemos evidencia: entregables, pruebas, actas, garantías y pólizas.',
      'La oferta de entrada es el diagnóstico sin costo que termina en alcance por escrito.'
    ],
    checklist: [
      'Puedo decir la promesa de marca sin leer el manual.',
      'Explico la fundación como habilitadora de integración, no como debilidad.',
      'Nombro las dos prioridades y las cinco líneas que las acompañan.',
      'Cierro una conversación ofreciendo diagnóstico sin costo con fecha.'
    ],
    reto: {
      pregunta: '¿Cuál de estas frases describe mejor por qué una fundación puede vender ingeniería integrada?',
      opciones: [
        'Porque somos una empresa constructora disfrazada de fundación.',
        'Porque su objeto social amplio y sus estatutos habilitan convenios, consorcios y uniones temporales para articular varias disciplinas.',
        'Porque las fundaciones no necesitan cumplir normas t?cnicas.'
      ],
      correcta: 1,
      explica: 'La amplitud del objeto social y las cláusulas de convenios/consorcios son lo que permite integrar las siete líneas con un solo responsable. No es una disculpa: es el argumento comercial.'
    }
  },
  {
    id: 'm2', n: 2, titulo: 'Las siete líneas', claim: 'Qué resolvemos, cómo se verifica y cuándo', icon: 'grid_view', min: 14,
    objetivo: 'Conectar la necesidad del cliente con la línea correcta: promesa, evidencia, plazo típico y blanco.',
    guia: 'MAT-CAP-02',
    paginas: [
      { titulo: 'Software e IA · CCTV y ciberseguridad', texto: '**Software e IA (DEV-05, 2 a 11 semanas):** producto digital medible. Web apps con roles, sistemas de gesti?n, integraciones, pagos y asistentes de IA. Evidencia: Core Web Vitals, OWASP, pruebas E2E, RLS por fila, repositorio git y acta de UAT.\n\n**CCTV y ciberseguridad (SEC-02, 4 a 8 semanas):** cámaras IP con analítica, control de acceso biométrico, alarmas, perimetría y monitoreo remoto. La seguridad del sistema tambien se vende: VPN o nube con doble factor, segmentaci?n, usuarios por persona. Evidencia: pruebas cámara a cámara, retención real y acta de configuración.\n\n- **Frase clave:** un sistema de seguridad no se entrega instalado: se entrega probado y con acta.' },
      { titulo: 'Telecom, Energía y Civil', texto: '**Telecomunicaciones (TEL-03, 3 a 8 semanas):** cableado estructurado Cat 6/6A, fibra, WiFi empresarial y telefonía IP. Sin certificado por punto no hay red entregada. Evidencia: Fluke DSX, OTDR, heatmap.\n\n**Energía y RETIE (PWR-04, 4 a 12 semanas):** instalaciones, tableros, subestaciones y puesta a tierra con certificaci?n RETIE. El dictamen lo firma un organismo acreditado ONAC, no quien instaló.\n\n**Ingeniería civil (CIV-01, 3 a 16 semanas):** diseño estructural firmado, estudio de suelos obligatorio (NSR-10 T?tulo H), obra civil e interventor?a. Evidencia: compresión de cilindros y actas.' },
      { titulo: 'EPC, Deportivas y aliados', texto: '**Proyectos integrales EPC (EPC-06, 12 a 26 semanas):** todas las especialidades bajo un plan único: cronograma, riesgos, procura, comisionamiento y una sola acta. Evidencia: curva S, SPI/CPI, matriz de riesgos.\n\n**Instalaciones deportivas (ATH-07, 7 a 12 semanas):** canchas sint?ticas, cerramientos, alumbrado LED y dotaci?n. La superficie se mide: drenaje, planimetr?a, rebote y luxometr?a (200 lux recreativo, 500 competencia, 750+ TV).\n\n- Cuando el proyecto pide una especialidad que no es nuestra, lo decimos desde el principio y trabajamos con un **aliado t?cnico** (Dapango, Tenken o TDMek). Todos entregan al mismo Modelo HMI.\n- Empieza por el **dolor**, no por el cat?logo.' }
    ],
    claves: [
      'Cada línea tiene una promesa, una evidencia y un plazo típico; no des plazos distintos sin consultar.',
      'Sin certificado por punto no hay red; el RETIE lo emite un organismo acreditado ONAC.',
      'Si el proyecto es multidisciplinario, hablamos de EPC y de un solo responsable.'
    ],
    checklist: [
      'Nombro las 7 líneas con su código y su plazo típico.',
      'Explico la evidencia principal de al menos 5 líneas.',
      'Distingo cuándo ofrecer EPC y cuándo una sola línea.',
      'Menciono aliados cuando la especialidad no es nuestra.'
    ],
    reto: {
      pregunta: 'Un cliente tiene una red lenta y caídas de WiFi en una sede nueva. ¿Qué línea l?lidera y qué evidencia ofrecerías?',
      opciones: [
        'Ingeniería civil, con ensayo de compresión de cilindros.',
        'Telecomunicaciones (TEL-03), con site survey, heatmap y certificación por punto.',
        'Instalaciones deportivas, con luxometría.'
      ],
      correcta: 1,
      explica: 'Es Telecomunicaciones: cableado estructurado y WiFi empresarial se verifican con site survey, heatmap y certificación por punto (Fluke DSX/OTDR).'
    }
  },
  {
    id: 'm3', n: 3, titulo: 'Método, verificaciones y HMI', claim: 'Cómo trabajamos y por qué se puede auditar', icon: 'account_tree', min: 12,
    objetivo: 'Recitar las 5 etapas con sus entregables, las 6 verificaciones y explicar el Modelo HMI en palabras simples.',
    guia: 'MAT-CAP-01',
    paginas: [
      { titulo: 'Cinco etapas, cinco entregables', texto: '1. **Diagnosticamos** → hallazgos y alcance preliminar.\n2. **Diseñamos** → propuesta con presupuesto y cronograma.\n3. **Ejecutamos** → informes de avance y bitácora.\n4. **Verificamos** → dossier de calidad con acta.\n5. **Entregamos** → dossier + pólizas + manuales.\n\n**Nada avanza sin que la etapa anterior esté demostrada por escrito.** Tu proceso de venta sigue la misma logica: diagnosticas, presentas propuesta, haces seguimiento, acompamas pruebas y cierras con acta.' },
      { titulo: 'Seis verificaciones que generan confianza', texto: '- **Identidad y habilitación:** Cámara de Comercio, RUT, matrícula profesional y pólizas vigentes.\n- **Alcance y exclusiones:** qué se incluye, qué no y con qué cantidades.\n- **Pruebas y evidencia:** mediciones, actas y registro fotográfico con fecha y responsable.\n- **Garantías por escrito:** equipos, mano de obra y póliza de estabilidad separadas.\n- **Certificación independiente:** dictamen RETIE de organismo acreditado ONAC cuando aplica.\n- **Soporte post-entrega:** l?nea de atención, tiempos de respuesta y mantenimiento preventivo.' },
      { titulo: 'El Modelo HMI, en palabras del cliente', texto: '**HMI = interfaz humano-máquina.** Una sola consola para ver el estado real, recibir alarmas priorizadas y ejecutar mandos con permisos, interbloqueos y bitácora.\n\n- **Que es:** el panel donde una persona opera la sede (energía, acceso, CCTV, red, iluminación, riego, taquilla) y cada acción queda registrada.\n- **Que NO es:** un tablero pasivo ni la app cerrada de un fabricante. *El tablero muestra; el HMI opera.*\n- **Las 5 capas:** sensores/equipos → gateway local (opera sin nube) → normalización → panel operativo → IA que resume incidentes.\n- **Protocolos abiertos:** Modbus, OPC-UA, MQTT, BACnet, ONVIF, REST. El código y los protocolos son del cliente.' }
    ],
    claves: [
      'Las 5 etapas: diagnosticar, diseñar, ejecutar, verificar y entregar; cada una con entregable concreto.',
      'Las 6 verificaciones son el argumento de confianza: identidad, alcance, pruebas, garantías, certificación independiente y soporte.',
      'HMI: una sola consola que opera la sede, con roles, interbloqueos y bitácora; no es un tablero pasivo.'
    ],
    checklist: [
      'Digo las 5 etapas en orden y su entregable.',
      'Menciono al menos 4 de las 6 verificaciones.',
      'Explico HMI sin siglas y doy un ejemplo de mando con rol y bitácora.',
      'Cuento el modo offline del gateway.'
    ],
    reto: {
      pregunta: '¿Cuál es la diferencia esencial entre un tablero de indicadores y un HMI?',
      opciones: [
        'El HMI muestra indicadores hermosos; el tablero no.',
        'El tablero informa; el HMI opera con mandos, permisos, interbloqueos y bitácora.',
        'Son lo mismo; solo cambia el color.'
      ],
      correcta: 1,
      explica: 'Un tablero solo muestra. El HMI permite ejecutar mandos con rol autorizado, deja registro y verifica el resultado.'
    }
  },
  {
    id: 'm4', n: 4, titulo: 'El cliente y el diagnóstico', claim: 'Preguntar mejor para vender mejor', icon: 'record_voice_over', min: 12,
    objetivo: 'Conducir un diagnóstico 70/30 con preguntas abiertas, calificar señales reales y cerrar con siguiente paso concreto.',
    guia: 'MAT-CAP-05',
    paginas: [
      { titulo: 'Tres compradores, tres conversaci?nes', texto: '1. **Gerente de operaciones** (bodega, planta, comercio, log?stica): quiere seguridad, energ?a confiable, red estable, cumplimiento y un responsable único. Decide por **confianza, plazo y presupuesto**.\n2. **Pyme que quiere digitalizarse:** quiere vender más, ordenar pedidos, automatizar WhatsApp, tener panel. Decide por **resultado comercial y precio**.\n3. **Sector público, educativo, deportivo y cooperación:** decide por **cumplimiento, documentos, experiencia, convenios y capacidad de ejecución**.\n\nHabla el idioma de cada uno: el 1 quiere control y evidencia; la 2 quiere resultados y simpleza; el 3 quiere cumplir y ejecutar.' },
      { titulo: 'El método D.I.A.G.N.O.S.T.I.C.O.', texto: '- **D**olor · **I**mpacto · **A**lcance · **G**obernante del negocio.\n- **N**ecesidad urgente · **O**bservaciones (que intentaron) · **S**uceso o prueba.\n- **T**iempo · **I**nversión · **C**riterios y competencia · **O**bligaciones normativas.\n\nNo es un formulario: es tu mapa mental. Encadena con conversaci?n: “¿Desde cuándo pasa?”, “¿Qué han intentado?”, “¿Quién más participa?”, “¿Qué tendría que pasar para decidir este año?”' },
      { titulo: 'Calificar, cerrar y registrar', texto: 'Punt?a de 0 a 2: dolor claro, impacto cuantificado, decisor identificado, urgencia, presupuesto, alcance factible y fit con Fundaserinco. **8/14 o más = oportunidad calificada.**\n\n**Señales de alerta:** solo les interesa el precio más bajo, piden cotización sin levantamiento, no hay decisor, quieren que prestemos el RUT o prometan plazos imposibles.\n\n**Cierre:** resume con sus palabras, propone el levantamiento con fecha y env?a resumen en menos de 24 horas hábiles.\n\n**Registra en el CRM** la etapa, la siguiente acción con fecha, el valor estimado y tus notas. Un diagnóstico sin registro no existe.' }
    ],
    claves: [
      'El diagnóstico no es contar el portafolio: es entender el problema con las palabras del cliente.',
      'Califica dolor, impacto, decisor, urgencia, presupuesto, alcance y fit: 8/14 para avanzar.',
      'Cierra siempre con siguiente paso concreto y registra en el CRM en el mismo día.'
    ],
    checklist: [
      'Tengo 10 preguntas de descubrimiento memorizadas.',
      'Escucho el 70 % del tiempo y reviso el problema antes de proponer solución.',
      'Uso la rúbrica de 7 criterios para decir sí o “lo maduramos”.',
      'Envío resumen del diagnóstico en menos de 24 horas.'
    ],
    reto: {
      pregunta: 'El cliente responde: “solo mándeme la cotización ya”. ¿Cuál es la mejor respuesta?',
      opciones: [
        'Enviar un precio aproximado de una vez para no perder la oportunidad.',
        'Explicar que la cotización necesita 2 o 3 datos del sitio, hacer 5 preguntas rápidas y proponer el levantamiento con fecha.',
        'Decirle que sin cotización no hay nada que hacer.'
      ],
      correcta: 1,
      explica: 'Sin alcance no hay cotización seria. Se piden datos mínimos, se hace el levantamiento y se entrega propuesta por escrito con cantidades.'
    }
  },
  {
    id: 'm5', n: 5, titulo: 'Del interés al cierre', claim: 'Precio, propuesta, objeciones y seguimiento', icon: 'trending_up', min: 14,
    objetivo: 'Llevar una oportunidad por el pipeline hasta una propuesta validada y cerrar con método, sin descuentos sin control.',
    guia: 'MAT-CAP-11',
    paginas: [
      { titulo: 'Pipeline dual y etapas', texto: '**Redes:** Kanban de oportunidades nuevas que llegan por canales digitales.\n**Clientes actuales:** seguimiento sobre la cartera existente.\n\n**Etapas:** sin gestión → contactado → interesado → propuesta / cotización → negociación → ganado / perdido.\n\n- No pasas a **propuesta** sin propuesta env?ada.\n- No pasas a **ganado** sin aceptación documentada y coordinaci?n de orden de inicio.\n- Cada movimiento deja **siguiente acción con fecha**, valor estimado y notas.' },
      { titulo: 'Precio: reglas y rangos orientativos', texto: '**Cinco reglas:** no hay precio sin alcance; el diagnóstico no es cotización; los rangos orientan y no comprometen; ningun comercial descuenta por su cuenta; todo va por escrito.\n\nEl **estimador del brochure** calcula rangos orientativos por línea con factores de escala (0,6 / 1,0 / 2,2) y add-ons. Los rangos base que documenta (COP) son: civil $1,8–2,7 M · seguridad $1,2–2,2 M · telecom $0,9–1,8 M · energía $1,4–2,4 M · software $3,9–8,9 M · integrales $4,2–7,0 M · deportivas $3,8–6,5 M. Add-ons: automatizaciones $1,45 M · IA $9,0 M · dashboard $1,85 M · integraciones y pagos $1,2 M · soporte $300 mil/mes.\n\n**No son tarifas oficiales de venta:** valida con dirección antes de mencionarlas. El precio real sale del levantamiento y la propuesta.' },
      { titulo: 'Propuesta, objeciones y seguimiento', texto: 'Una propuesta que cierra incluye: resumen ejecutivo, problema entendido, **alcance incluido**, **exclusiones explícitas**, responsabilidades, cronograma por etapas, pruebas y evidencia, garantías y pólizas, inversión, vigencia y aceptación. **Nunca la envíes sin revisión técnica y de dirección.**\n\n**Objeciones:** escucha, valida, aclara, responde con evidencia y cierra con siguiente paso. Nunca respondas “caro” con descuento ni desconfianza con más promesas.\n\n**Seguimiento:** presenta la propuesta en llamada de 30 minutos; llama a los 2 días; luego a los 5 y 10 días con valor; cierra el ciclo como ganado, perdido o madurar con fecha.' }
    ],
    claves: [
      'Pipeline: sin gestión, contactado, interesado, propuesta, negociación, ganado/perdido. Cada etapa con siguiente acción.',
      'El estimador da rangos orientativos; el precio real nace del levantamiento y se valida con dirección.',
      'Una propuesta sin exclusiones ni revisión interna es una bomba de tiempo.'
    ],
    checklist: [
      'Puedo mover una oportunidad con coherencia por todas las etapas.',
      'Explico los rangos orientativos sin comprometer un precio.',
      'Enumera 8 secciones mínimas de una propuesta.',
      'Manejo 3 objeciones con la secuencia escucha-valida-aclara-evidencias-cierra.'
    ],
    reto: {
      pregunta: '¿Cuál es la forma correcta de responder a “está muy caro”?',
      opciones: [
        'Ofrecer un descuento inmediato para no perder la venta.',
        'Preguntar “¿caro comparado con qué?” y reencuadrar en el costo de no resolverlo, ofreciendo fases sin bajar calidad.',
        'Decir que la competencia cobra más.'
      ],
      correcta: 1,
      explica: 'Primero se aclara el punto de comparación; luego se reencuadra en impacto y se ofrecen alternativas de alcance o fases con aprobación, nunca un descuento improvisado.'
    }
  },
  {
    id: 'm6', n: 6, titulo: 'Lenguaje técnico sin miedo', claim: 'Traducir siglas en beneficios', icon: 'translate', min: 12,
    objetivo: 'Explicar los términos clave de TI, IA, ciberseguridad e infraestructura sin jerga y sin prometer de más.',
    guia: 'MAT-CAP-03',
    paginas: [
      { titulo: 'Diez siglas que debes traducir', texto: '- **RLS:** el filtro vive en la base de datos; cada sede ve solo sus filas aunque alguien cambie la URL.\n- **API:** el puente para que los sistemas se hablen sin copiar y pegar.\n- **OWASP:** los diez errores de seguridad más comunes, revisados antes de p?blicar.\n- **SLA:** lo que garantizamos por escrito y en cuánto tiempo respondemos.\n- **UAT:** el cliente prueba y firma el acta antes de producción.\n- **PoE:** un solo cable lleva energía y datos a la cámara.\n- **NVR:** el grabador donde quedan los días de video.\n- **RETIE:** reglamento eléctrico; el dictamen lo emite un organismo acreditado ONAC.\n- **SPT:** la puesta a tierra que hace que las protecci?nes actúen.\n- **EPC:** ingeniería, procura y construcción bajo un solo contrato.' },
      { titulo: 'Ciberseguridad en cuatro controles', texto: '1. **Quién entra:** cuentas por persona, roles, doble factor (MFA), contraseñas cifradas con argon2id.\n2. **Qué ve:** RLS por fila y permisos validados en el servidor; ocultar un botón no es seguridad.\n3. **Cómo viaja y se guarda:** TLS 1.2+, HSTS, volumen cifrado, llaves fuera de la base.\n4. **Qué pasa si falla:** respaldo diario cifrado con restauración probada, bitácora de accesos y plan de respuesta.\n\n**En CCTV:** nunca p?blicar el grabador directamente en Internet; acceso por VPN o nube con doble factor, segmentaci?n de red y firmware actualizado.\n\n**Nunca prometas:** “seguro al 100 %”, “imposible de hackear”, “cero riesgo”.' },
      { titulo: 'IA en tres piezas', texto: '1. **Cerebro:** modelo de lenguaje que entiende y redacta.\n2. **Biblioteca:** sus documentos, catálogo y datos buscados por significado (RAG). Primero busca y después responde.\n3. **Reglas:** límites, permisos, registro de cada conversación y revisión humana.\n\n- La IA **no inventa porque no la dejamos responder de memoria**; si no encuentra, deriva a una persona.\n- **No reemplaza criterio:** atiende lo repetitivo y libera tiempo.\n- No entrenamos modelos propietarios con datos del cliente ni cargues datos confidenciales en herramientas públicas no aprobadas.' }
    ],
    claves: [
      'Si no lo puedes explicar en una frase sin jerga, no lo uses en la reunión.',
      'Ciberseguridad = controles verificables, no promesas de riesgo cero.',
      'IA = cerebro + biblioteca (RAG) + reglas; primero busca en lo propio y si no sabe deriva.'
    ],
    checklist: [
      'Traduzco RLS, API, OWASP, SLA, PoE y NVR sin leer.',
      'Digo lo que nunca se promete en ciberseguridad y en IA.',
      'Explico la diferencia entre dato personal y dato sensible.',
      'Uso una analogía para explicarle a un cliente no técnico.'
    ],
    reto: {
      pregunta: '¿Qué significa que un asistente de IA use RAG?',
      opciones: [
        'Que responde de memoria sin consultar nada.',
        'Que primero busca en los documentos y datos del negocio y después responde con esa evidencia.',
        'Que reemplaza por completo la base de datos de la empresa.'
      ],
      correcta: 1,
      explica: 'RAG = generación aumentada por recuperación: busca evidencia en las fuentes propias (catálogo, manuales, políticas) y responde con base en ella.'
    }
  },
  {
    id: 'm7', n: 7, titulo: 'Ética, datos y reglas de oro', claim: 'Lo que no se negocia', icon: 'verified_user', min: 10,
    objetivo: 'Actuar con integridad: verdad verificable, protección de datos, confidencialidad y manejo responsable de conflictos e IA.',
    guia: 'MAT-CAP-16',
    paginas: [
      { titulo: 'Las reglas de oro del comercial', texto: '1. Escucha antes de presentar.\n2. No prometas lo que no está en el alcance por escrito.\n3. No inventes precios, plazos ni certificaci?nes.\n4. Distingue muestra de caso real: solo Bodega CCTV y CRM/ERP log?stica son casos reales.\n5. Lleva la ciberseguridad a controles verificables, no a “riesgo cero”.\n6. Con la IA: límites, registro y revisión humana.\n7. Si el proyecto no es para nosotros, dilo con honestidad.' },
      { titulo: 'Datos personales y videos', texto: '**Ley 1581 de 2012 y Decreto 1377 de 2013.** Cualquier dato que identifique a una persona es dato personal: nombres, correos, teléfonos, imágenes de video, grabaciones y accesos.\n\n- **Finalidad** concreta, **minimizaci?n** (solo lo necesario) y **consentimiento** previo, expreso y verificable.\n- **Datos sensibles:** salud, biometr?a (huella, rostro), origen ?tnico; protecci?n reforzada.\n- **Menores:** consentimiento verificable del acudiente y protecci?n especial.\n- **Video vigilancia:** aviso visible, acceso restringido y retención limitada segun la finalidad.\n- **Nunca** compartas datos de clientes por WhatsApp personal, correo personal o USB.\n- Si sospechas una brecha: documenta, avisa a tu l?der y al equipo t?cnico/jur?dico; no ocultes ni investigues solo.' },
      { titulo: 'Conflictos, regalos y confidencialidad', texto: '- **No aceptes** pagos, comisiones, regalos de valor ni favores de proveedores o clientes para favorecer decisiones. **No ofrezcas** incentivos a empleados o funcionarios.\n- **Declara** cualquier relaci?n familiar o econ?mica con proveedores, clientes o competidores.\n- **Aliados** se presentan como aliados desde el principio.\n- Toda propuesta y cobro es a nombre de **Fundaserinco**, nunca personal.\n- Contraseñas, accesos, planos y documentos del cliente son **confidenciales**: no se comparten por grupos ni canales no aprobados.\n- Si tienes duda, detente, documenta y avisa. Si no puedes cont?rselo a tu l?der con tranquilidad, no lo hagas.' }
    ],
    claves: [
      'La verdad es el centro: solo afirmamos lo que podemos demostrar y solo prometemos lo que está por escrito.',
      'Datos personales: finalidad, minimización, consentimiento y protección reforzada para sensibles y menores.',
      'Sin regalos, comisiones ni incentivos; sin conflictos sin declarar; confidencialidad siempre.'
    ],
    checklist: [
      'Señalo qué es un dato personal en un proyecto de CCTV o software.',
      'Explico qué hacer ante una sospecha de brecha de datos.',
      'Distingo un caso real de una muestra y lo digo con naturalidad.',
      'Tengo claro que no acepto regalos ni incentivos de valor.'
    ],
    reto: {
      pregunta: 'Un proveedor te ofrece una bonificación personal para que recomiendes sus equipos. ¿Qué haces?',
      opciones: [
        'Aceptarla si el equipo es bueno; nadie sale perjudicado.',
        'Rechazarla, no recomendar por el incentivo y declarar la situación a tu líder.',
        'Aceptarla y repartirla con el equipo.'
      ],
      correcta: 1,
      explica: 'Cualquier pago o comisión personal de un proveedor es un conflicto de interés y un riesgo de corrupción. Se rechaza, no influye en la recomendación y se declara.'
    }
  }
];
