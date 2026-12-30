'use strict';

/* Banco de preguntas del juego ¿Quién quiere ser millonario? · 20 por nivel. */
module.exports = {
  facil: [
    {
      q: '¿Cuál es la promesa de marca de Fundaserinco?',
      op: ['Ingeniería que se puede verificar. Tecnología que se puede auditar.', 'La tecnología más barata del mercado.', 'Hacemos todo y lo entregamos ayer.'],
      c: 0,
      exp: 'La promesa es certeza y control: cada entrega con pruebas, acta y una sola consola.'
    },
    {
      q: '¿En qué año se constituyó Fundaserinco?',
      op: ['2008', '2015', '2020'],
      c: 1,
      exp: 'Se constituyó el 9 de abril de 2015 en Pereira (Acta No. 1) y está inscrita en la Cámara de Comercio de Pereira.'
    },
    {
      q: '¿Qué tipo de entidad es Fundaserinco?',
      op: ['Una sociedad anónima', 'Una fundación sin ánimo de lucro (ESAL)', 'Una empresa industrial y comercial del Estado'],
      c: 1,
      exp: 'Es una ESAL, de derecho privado y utilidad común. Su objeto social amplio es lo que habilita la integración de disciplinas.'
    },
    {
      q: '¿Cuál es la oferta de entrada de Fundaserinco?',
      op: ['Un descuento del 20 % el primer mes', 'El diagnóstico sin costo, que termina en un alcance por escrito', 'La instalación gratuita de cámaras'],
      c: 1,
      exp: 'La primera conversación no tiene costo y termina en un alcance por escrito con precios, cantidades y cronograma.'
    },
    {
      q: '¿Qué significa HMI?',
      op: ['Interfaz humano-máquina', 'Sistema híbrido de monitoreo industrial', 'Herramienta manual de inspección'],
      c: 0,
      exp: 'HMI = Human-Machine Interface: la consola donde una persona ve el estado, recibe alarmas y ejecuta mandos con permisos y bitácora.'
    },
    {
      q: '¿Cuál de estas es una de las dos verticales comerciales prioritarias?',
      op: ['Venta de computadores', 'CCTV con ciberseguridad', 'Mantenimiento de ascensores'],
      c: 1,
      exp: 'Las prioridades son Software e IA (DEV-05) y CCTV con ciberseguridad (SEC-02).'
    },
    {
      q: '¿Cuál de estas NO es una de las siete líneas de Fundaserinco?',
      op: ['Telecomunicaciones', 'Instalaciones deportivas', 'Fabricación de electrodomésticos'],
      c: 2,
      exp: 'Las siete líneas son: Software e IA, CCTV y ciberseguridad, Telecomunicaciones, Energía y RETIE, Ingeniería civil, Proyectos EPC e Instalaciones deportivas.'
    },
    {
      q: '¿Qué significa que la tecnología “se pueda auditar”?',
      op: ['Que se puede revisar con pruebas, registros y evidencia', 'Que se puede modificar la factura', 'Que cuesta menos que la de la competencia'],
      c: 0,
      exp: 'Se entrega evidencia verificable: mediciones, actas, certificados, bitácora y documentación.'
    },
    {
      q: '¿Cuántas etapas tiene nuestro método de trabajo?',
      op: ['3', '5', '7'],
      c: 1,
      exp: 'Cinco: diagnosticar, diseñar, ejecutar, verificar y entregar. Cada etapa cierra con un entregable.'
    },
    {
      q: '¿Qué entregable sigue a la etapa “Diagnosticamos”?',
      op: ['Dossier de calidad con acta', 'Hallazgos y alcance preliminar', 'Pólizas de estabilidad'],
      c: 1,
      exp: 'Al diagnosticar se levanta la información y se entregan hallazgos y alcance preliminar.'
    },
    {
      q: '¿Quién emite el dictamen RETIE?',
      op: ['Quien instaló el sistema eléctrico', 'Un organismo de inspección acreditado por ONAC', 'El gerente comercial de Fundaserinco'],
      c: 1,
      exp: 'El dictamen lo firma un tercero acreditado por ONAC, distinto de quien instaló.'
    },
    {
      q: '¿Qué significa que una demo sea una “muestra” y no un caso real?',
      op: ['Que es una solución construida para mostrar capacidades y no un proyecto de cliente', 'Que es un proyecto de un cliente publicado sin permiso', 'Que no funciona de verdad'],
      c: 0,
      exp: 'Las muestras demuestran capacidades. Los dos casos reales publicados son Bodega CCTV y CRM/ERP logística.'
    },
    {
      q: '¿Cuáles son los dos casos reales publicados de Fundaserinco?',
      op: ['Invernadero y Lenesens', 'Bodega CCTV (centro logístico) y CRM/ERP para gestión logística', 'MotoBot y SentinelOps'],
      c: 1,
      exp: 'Solo esos dos son casos reales con enlace funcional. Todo lo demás son muestras navegables.'
    },
    {
      q: '¿Cómo debe terminar un primer contacto comercial?',
      op: ['Con “quedo atento”', 'Con una pregunta o una propuesta de siguiente paso con fecha', 'Con el enlace del brochure únicamente'],
      c: 1,
      exp: 'Nunca cierres con “quedo atento”. Propón el diagnóstico o el levantamiento con día y hora.'
    },
    {
      q: '¿Qué es el pipeline “Redes”?',
      op: ['El tablero Kanban de oportunidades nuevas que llegan por canales digitales', 'La red de fibra óptica de los clientes', 'El listado de proveedores de Internet'],
      c: 0,
      exp: 'Redes es el Kanban de oportunidades nuevas; Clientes actuales es el seguimiento a la cartera existente.'
    },
    {
      q: '¿Cómo se llama el modelo con el que integramos las siete líneas en una sola consola?',
      op: ['Modelo ERP', 'Modelo HMI', 'Modelo API'],
      c: 1,
      exp: 'El Modelo HMI integra energía, acceso, CCTV, red y procesos en una sola consola con roles y bitácora.'
    },
    {
      q: '¿Qué queda registrado en la bitácora de un HMI?',
      op: ['Quién actuó, cuándo, en qué punto y con qué resultado', 'Solo los errores del sistema', 'Los datos personales de los visitantes sin restricción'],
      c: 0,
      exp: 'Cada mando y reconocimiento queda con usuario, hora, punto y resultado: evidencia auditable.'
    },
    {
      q: '¿Cuál es la afirmación correcta sobre el estimador de inversión?',
      op: ['Es el precio final que debemos cerrar en la primera llamada', 'Da rangos orientativos; el precio final sale del levantamiento y la propuesta', 'Lo usan solo los técnicos y no se puede mostrar al cliente'],
      c: 1,
      exp: 'El estimador sirve para cualificar presupuesto. El valor definitivo se fija en la propuesta tras el levantamiento.'
    },
    {
      q: 'Después de una llamada de diagnóstico, ¿qué debes registrar en el CRM?',
      op: ['Solo el nombre del cliente', 'La gestión, la siguiente acción con fecha y la etapa del pipeline', 'Nada, porque todavía no hay venta'],
      c: 1,
      exp: 'Si no está registrado no existe: etapa, siguiente acción con fecha, valor estimado y notas.'
    },
    {
      q: '¿Cuál es el plazo típico de la línea de CCTV y ciberseguridad?',
      op: ['4 a 8 semanas', '12 a 26 semanas', '24 horas'],
      c: 0,
      exp: 'CCTV y ciberseguridad tiene un plazo típico de 4 a 8 semanas; el plazo definitivo sale del cronograma de la propuesta.'
    }
  ],
  media: [
    {
      q: '¿Qué significa RLS en un desarrollo de software?',
      op: ['Row Level Security: filtro de filas por usuario o sede dentro de la base de datos', 'Una librería de estilos para la interfaz', 'El tiempo de respuesta de una página web'],
      c: 0,
      exp: 'RLS hace que cada consulta devuelva solo las filas que el usuario puede ver, aunque el código pida la tabla completa.'
    },
    {
      q: 'Según las especificaciones de Telecomunicaciones, Cat 6A soporta 10GBASE-T hasta:',
      op: ['10 metros', '55 metros', '100 metros'],
      c: 2,
      exp: 'Cat 6A (500 MHz) hasta 100 m; Cat 6 (250 MHz) hasta 55 m en 10G.'
    },
    {
      q: '¿Qué rango de retención de video se recomienda como referencia comercial?',
      op: ['1 a 3 días', '15 a 30 días según política y ley', 'Siempre 5 años'],
      c: 1,
      exp: 'Entre 15 y 30 días para la mayoría de usos comerciales. Guardar más tiempo del necesario también es un riesgo legal.'
    },
    {
      q: '¿Cuál es la práctica correcta para ver las cámaras desde el celular?',
      op: ['Publicar el grabador directamente en Internet', 'VPN o nube del fabricante con usuario limitado y doble factor', 'Compartir la clave de administrador por WhatsApp'],
      c: 1,
      exp: 'Publicar el NVR en Internet es la causa más común de incidentes. Se usa VPN o nube con usuario limitado y 2FA.'
    },
    {
      q: '¿Qué significa EPC?',
      op: ['Ingeniería, procura y construcción bajo un solo contrato', 'Equipo de protección contra cortos', 'Evaluación de procesos comerciales'],
      c: 0,
      exp: 'EPC = Engineering, Procurement, Construction: todas las especialidades bajo un solo responsable y una sola acta.'
    },
    {
      q: '¿Cuál es la evidencia principal de la línea de Telecomunicaciones?',
      op: ['Fotos del rack terminado', 'Certificación por punto con Fluke DSX y OTDR, más planos y acta', 'La promesa del instalador'],
      c: 1,
      exp: 'Sin certificado por punto no hay red entregada: se miden longitud, atenuación, NEXT y return loss.'
    },
    {
      q: '¿Qué exige la NSR-10 (Título H) antes del diseño estructural?',
      op: ['Un estudio de suelos y geotecnia', 'La aprobación del cliente por WhatsApp', 'Una póliza de estabilidad'],
      c: 0,
      exp: 'El estudio geotécnico es obligatorio antes del diseño estructural; su alcance depende del terreno y del tipo de obra.'
    },
    {
      q: '¿Qué hace el gateway local del Modelo HMI si se cae internet?',
      op: ['Apaga todos los equipos', 'Conserva la lectura y los mandos locales, guarda eventos y sincroniza al reconectar', 'Manda los datos a un correo personal'],
      c: 1,
      exp: 'El gateway sostiene la operación local; la nube es un canal de supervisión, no la única vía para operar.'
    },
    {
      q: 'En una propuesta, ¿qué sección evita los sobrecostos en obra?',
      op: ['La carta de agradecimiento', 'El alcance y las exclusiones explícitas con cantidades', 'La lista de empleados de Fundaserinco'],
      c: 1,
      exp: 'Decir qué se incluye y qué no, con cantidades, evita reclamos y sobrecostos.'
    },
    {
      q: '¿Qué significa que un asistente de IA use RAG?',
      op: ['Que primero busca en los documentos y datos del negocio y después responde con esa evidencia', 'Que responde de memoria sin consultar fuentes', 'Que reemplaza la base de datos del cliente'],
      c: 0,
      exp: 'RAG = generación aumentada por recuperación: busca en las fuentes propias y responde con evidencia; si no encuentra, deriva.'
    },
    {
      q: 'Un cliente pregunta por qué una fundación vende ingeniería. ¿Cuál es la mejor respuesta?',
      op: ['“También hacemos labor social, no se preocupe”.', '“Nuestro objeto social amplio y nuestros estatutos habilitan convenios, consorcios y uniones temporales para integrar disciplinas”.', '“No importa quiénes somos, solo mire el precio”.'],
      c: 1,
      exp: 'La fundación se explica como lo que habilita la integración de todas las ingenierías bajo un solo responsable.'
    },
    {
      q: '¿Cuál es el plazo típico de Software e IA?',
      op: ['2 a 11 semanas', '12 a 26 semanas', '6 meses mínimo'],
      c: 0,
      exp: 'Software e IA: 2 a 11 semanas según módulos y alcance (fases: alcance 1 sem, diseño 2 sem, build 4-8 sem, QA y despliegue 2-3 sem).'
    },
    {
      q: '¿Qué miden los Core Web Vitals?',
      op: ['La cantidad de empleados de una empresa', 'La experiencia real de carga y estabilidad visual (LCP, INP, CLS)', 'El consumo eléctrico del servidor'],
      c: 1,
      exp: 'LCP ≤ 2,5 s, INP ≤ 200 ms y CLS ≤ 0,1: velocidad y estabilidad que percibe el usuario.'
    },
    {
      q: '¿Qué es la UAT?',
      op: ['Pruebas de aceptación del usuario: el cliente prueba y firma el acta antes de producción', 'Un tipo de cableado de fibra', 'El presupuesto final del proyecto'],
      c: 0,
      exp: 'User Acceptance Testing: el cliente valida el sistema con casos reales y se archiva el acta de aceptación.'
    },
    {
      q: '¿Qué significa PoE?',
      op: ['Power over Ethernet: energía y datos por el mismo cable de red', 'Protocolo de conexión externa', 'Prueba de operación eléctrica'],
      c: 0,
      exp: 'PoE permite alimentar cámaras y otros equipos por el cable de red: 802.3af 15,4 W, at 30 W, bt 90 W.'
    },
    {
      q: '¿Qué es un NVR?',
      op: ['El grabador de video en red donde se almacenan las grabaciones', 'Una cámara de alta resolución', 'El cable que alimenta las cámaras'],
      c: 0,
      exp: 'Network Video Recorder: graba y almacena el video; la retención se mide en días reales en el grabador.'
    },
    {
      q: 'En un diagnóstico, ¿cuál es la primera prioridad?',
      op: ['Presentar todo el catálogo de servicios', 'Entender el dolor o problema actual del cliente con sus propias palabras', 'Hablar del precio más bajo posible'],
      c: 1,
      exp: 'Primero se escucha el problema y el impacto; el portafolio se conecta después con una necesidad real.'
    },
    {
      q: '¿Cuál es el plazo típico de un proyecto integral EPC?',
      op: ['1 a 2 semanas', '12 a 26 semanas', '3 a 5 años'],
      c: 1,
      exp: 'EPC: 12 a 26 semanas típicas, con cronograma, curva S, SPI/CPI y comisionamiento.'
    },
    {
      q: 'El cliente dice que no tiene presupuesto. ¿Qué respuesta es la mejor?',
      op: ['Bajar el precio de inmediato sin consultar', 'Preguntar qué rango tiene aprobado y proponer fases o ajustar alcance por escrito sin bajar calidad', 'Decirle que entonces no hay nada que hacer'],
      c: 1,
      exp: 'Nunca se descuenta por cuenta propia: se aclara el rango aprobado y se ajusta el alcance por escrito, validando con dirección.'
    },
    {
      q: '¿Qué es un “tag” en un proyecto HMI?',
      op: ['Una etiqueta de precio', 'Un punto monitoreado con nombre, unidad, rango, alarma y responsable', 'Un tipo de cámara con IA'],
      c: 1,
      exp: 'El inventario de puntos o tags es el índice técnico de la instalación: sin él no se pueden definir alarmas ni mandos.'
    }
  ],
  dificil: [
    {
      q: 'Según el brochure, ¿cuál es el rango base de referencia de Software e IA antes de escala y add-ons?',
      op: ['$1,2 – 2,2 M COP', '$3,9 – 8,9 M COP', '$12 – 20 M COP'],
      c: 1,
      exp: 'El estimador usa $3,9 – 8,9 M COP como rango base orientativo de software; luego aplica factor de escala y add-ons. No es tarifa oficial de venta.'
    },
    {
      q: '¿Qué implica FORCE ROW LEVEL SECURITY?',
      op: ['Que ni el propietario de la tabla queda exento de las políticas de seguridad', 'Que las contraseñas se guardan en texto plano', 'Que se puede desactivar la seguridad en producción'],
      c: 0,
      exp: 'FORCE RLS impide que incluso el dueño de la tabla se salte las políticas por descuido.'
    },
    {
      q: '¿Qué norma regula el tratamiento de datos personales en Colombia?',
      op: ['Ley 80 de 1993', 'Ley 1581 de 2012 y Decreto 1377 de 2013', 'ISO 9001:2015'],
      c: 1,
      exp: 'La Ley 1581 de 2012 y el Decreto 1377 de 2013 rigen la protección de datos personales; la vigilancia la ejerce la SIC.'
    },
    {
      q: 'En gestión de proyectos EPC, un SPI menor que 1 indica que:',
      op: ['El proyecto está adelantado al cronograma', 'El proyecto presenta atraso frente al cronograma planificado', 'El presupuesto está subejecutado necesariamente'],
      c: 1,
      exp: 'SPI mide eficiencia del cronograma (valor ganado / valor planificado). SPI < 1 = atraso; CPI mide eficiencia del costo.'
    },
    {
      q: '¿Qué es la luxometría en instalaciones deportivas?',
      op: ['La medición de iluminación en nueve puntos para verificar niveles y uniformidad', 'La medición del drenaje de la cancha', 'El ensayo de rebote del balón'],
      c: 0,
      exp: 'Se mide en nueve puntos: 200 lux recreativo, 500 lux competencia, 750+ para TV, con uniformidad U1 ≥ 0,6 y U2 ≥ 0,7.'
    },
    {
      q: '¿Qué instrumento mide la resistencia del sistema de puesta a tierra (SPT)?',
      op: ['Megóhmetro', 'Telurómetro', 'Fluke DSX-8000'],
      c: 1,
      exp: 'El telurómetro mide la resistencia de puesta a tierra (referencia práctica ≤ 25 Ω). El megóhmetro mide aislamiento.'
    },
    {
      q: '¿Qué es el NEXT en la certificación de cableado de red?',
      op: ['La interferencia entre pares del mismo cable', 'El tiempo de respuesta del servidor', 'La potencia máxima de un switch PoE'],
      c: 0,
      exp: 'NEXT (Near-End Crosstalk) es la diafonía entre pares; junto con longitud, atenuación y return loss se mide por punto.'
    },
    {
      q: '¿Qué significa que el HMI tenga interbloqueos?',
      op: ['Que reglas impiden ejecutar mandos peligrosos si no se cumple una condición', 'Que se bloquea a los usuarios sin permiso', 'Que apaga todos los equipos cuando falla internet'],
      c: 0,
      exp: 'Los interbloqueos y el rol autorizado evitan maniobras inseguras; cada mando queda firmado en la bitácora.'
    },
    {
      q: '¿Cuál es el alcance correcto de ciberseguridad en un proyecto de CCTV?',
      op: ['Solo instalar un antivirus en el PC del vigilante', 'Proteger cámaras, NVR, red y datos: acceso remoto seguro, segmentación, cuentas por persona, firmware y retención', 'Cambiar la contraseña del WiFi de invitados'],
      c: 1,
      exp: 'La ciberseguridad del CCTV cubre cámaras, NVR, red y datos: VPN/2FA, segmentación, hardening, respaldos y acta de configuración.'
    },
    {
      q: 'Un cliente reporta un posible incidente de seguridad informático. ¿Qué haces primero?',
      op: ['Intentas entrar a los equipos para arreglarlo tú mismo', 'Escuchas, documentas los hechos, no compartes credenciales por WhatsApp y avisas al equipo técnico y legal', 'Le dices que no es tu responsabilidad'],
      c: 1,
      exp: 'El protocolo: escuchar, registrar, contener sin comprometer más datos, escalar al equipo técnico y legal; nunca ocultar.'
    },
    {
      q: '¿Cuál es el factor de escala máximo que usa el estimador del brochure?',
      op: ['1,0', '2,2', '5,0'],
      c: 1,
      exp: 'Los factores de escala son 0,6 / 1,0 / 2,2 para base, intermedio y avanzado/multi-sede.'
    },
    {
      q: '¿Qué es el comisionamiento (Cx) en un proyecto EPC?',
      op: ['Las pruebas interdisciplinarias que demuestran que el sistema completo opera como se diseñó', 'La comisión que cobra el comercial', 'La compra de equipos a proveedores'],
      c: 0,
      exp: 'El comisionamiento verifica de punta a punta que todo el sistema funciona; cierra con lista de chequeo y acta final.'
    },
    {
      q: 'En una propuesta de software, ¿qué es el SBOM?',
      op: ['El inventario de dependencias y licencias entregado con el proyecto', 'El botón de inicio de sesión', 'El presupuesto de mantenimiento mensual'],
      c: 0,
      exp: 'SBOM (Software Bill of Materials) es el inventario de componentes y licencias que se entrega para dar tranquilidad legal y técnica.'
    },
    {
      q: '¿Cuál es la diferencia entre dirección de obra e interventoría?',
      op: ['Son sinónimos', 'La dirección ejecuta y controla en nombre del constructor; la interventoría vigila en nombre del cliente', 'La interventoría instala y la dirección paga'],
      c: 1,
      exp: 'La dirección ejecuta la obra en nombre del constructor; la interventoría vigila técnica y administrativamente en nombre del cliente.'
    },
    {
      q: '¿Qué significa que Fundaserinco sea una ESAL de utilidad común?',
      op: ['Que es una entidad sin ánimo de lucro de derecho privado que persigue fines de utilidad común', 'Que es una empresa estatal que vende servicios de ingeniería', 'Que reparte utilidades entre sus asociados'],
      c: 0,
      exp: 'Es una fundación ESAL, de derecho privado y utilidad común, con objeto social amplio y sin reparto de utilidades.'
    },
    {
      q: '¿Qué recubrimiento de concreto se verifica en obra según exposición ambiental?',
      op: ['5 a 10 mm', '40 a 50 mm', '200 mm'],
      c: 1,
      exp: 'El recubrimiento protege el acero: 40 a 50 mm según la exposición ambiental; se verifica antes de cada vaciado.'
    },
    {
      q: '¿Qué es el valor ganado (EVM) en gerencia de proyectos?',
      op: ['El monto total del contrato', 'Un método que compara valor planificado, costo real y avance para calcular SPI y CPI', 'Una propuesta de pago por resultados comerciales'],
      c: 1,
      exp: 'Earned Value Management mide desempeño de cronograma (SPI) y costo (CPI) con curva S e informes de avance.'
    },
    {
      q: '¿Qué mide un OTDR en un enlace de fibra óptica?',
      op: ['Pérdidas y reflejos a lo largo del enlace (atenuación, empalmes, distancia)', 'La velocidad del WiFi', 'El consumo de energía del switch'],
      c: 0,
      exp: 'El OTDR es la reflectometría óptica: mide pérdida por empalme y distancia en fibra. Se entrega informe y diagrama topológico.'
    },
    {
      q: '¿Qué significa que un modelo de IA “alucine”?',
      op: ['Que inventa información creíble pero falsa; se controla limitándolo a fuentes verificadas y auditando', 'Que consume demasiada energía', 'Que responde más lento de lo normal'],
      c: 0,
      exp: 'Una alucinación es una respuesta falsa que suena verdadera. Con RAG, guardrails, citas y revisión humana se reduce el riesgo.'
    },
    {
      q: '¿Qué es el consentimiento informado en protección de datos?',
      op: ['La autorización previa, expresa y verificable para tratar datos con una finalidad definida', 'Un contrato de arrendamiento', 'La firma del gerente en la cotización'],
      c: 0,
      exp: 'Se debe informar la finalidad y obtener autorización previa, expresa y verificable; con minimización y derecho de los titulares.'
    }
  ]
};
