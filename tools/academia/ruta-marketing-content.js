'use strict';

/* Cartillas de la Ruta de inducción de Marketing: 5 módulos con páginas, claves, checklist y reto. */
module.exports = [
  {
    id: 'mk1', n: 1, titulo: 'Marca Fundaserinco: qué decimos y qué no', claim: 'Promesa, tono de voz y límites de marca', icon: 'campaign', min: 10,
    objetivo: 'Aplicar la promesa, los atributos y los límites de la marca Fundaserinco en cualquier pieza de comunicación.',
    guia: 'MAT-CAP-25',
    paginas: [
      { titulo: 'La marca es una promesa verificable', texto: '**Fundaserinco** no se comunica como un revendedor de equipos: se comunica como una fundación que integra ingeniería y tecnología bajo un solo responsable.\n\nLa promesa central es **“Ingeniería que se puede verificar. Tecnología que se puede auditar.”** Eso significa que cada pieza debe mostrar algo comprobable: un entregable, una prueba, un acta, una certificación de un tercero cuando aplica o una medición.\n\nSi un mensaje suena bonito pero no se puede respaldar con evidencia, no es creatividad: es un riesgo para la reputación y para el trabajo del comercial.' },
      { titulo: 'Tono de voz: claro, sereno y cercano', texto: 'Escribimos como un ingeniero que conversa con un gerente: en español colombiano natural, con frases cortas y sin jerga innecesaria.\n\nUsamos un tono profesional, cercano y directo. Explicamos el beneficio antes que la especificación. Evitamos el alarmismo, las mayúsculas sostenidas, los signos de admiración repetidos y las promesas grandilocuentes.\n\nAntes de publicar pregúntate: ¿un gerente de bodega o de clínica entendería esto sin llamar a un técnico? Si la respuesta es no, reescríbelo.' },
      { titulo: 'Lo que nunca publicamos', texto: 'Hay frases que dañan la confianza y comprometen a la fundación:\n\n- “Riesgo cero”, “seguridad garantizada”, “100 % tranquilo”.\n- Certificaciones que Fundaserinco no emite, especialmente RETIE como si fuera propia.\n- Resultados médicos, académicos, deportivos o financieros asegurados.\n- Logos, fotos o testimonios sin autorización escrita.\n- Cifras o casos que no tengamos documentados.\n\nLa honestidad también comunica: decir **qué no hacemos** hace creíble lo que sí hacemos.' }
    ],
    claves: [
      'Promesa de marca: ingeniería que se puede verificar, tecnología que se puede auditar.',
      'Cada pieza necesita público, mensaje, prueba y llamado a la acción.',
      'Nunca prometas riesgo cero, certificaciones que no emitimos ni resultados que no controlamos.'
    ],
    checklist: [
      'Explico la promesa de Fundaserinco en una frase sin usar jerga.',
      'Identifico si una pieza tiene prueba verificable o solo adjetivos.',
      'Reviso que la pieza no use precios, clientes o imágenes sin autorización.',
      'Adapto el tono al público: gerente, técnico, comprador público o familia.'
    ],
    reto: {
      pregunta: '¿Cuál de estas frases es correcta para una pieza de Fundaserinco?',
      opciones: [
        'Instalamos cámaras con garantía de riesgo cero para su empresa.',
        'Diseñamos CCTV con pruebas cámara a cámara y actas de configuración; la primera conversación es de diagnóstico sin costo.',
        'Somos la única empresa autorizada para certificar RETIE en Colombia.',
        'Nuestro software con IA nunca se equivoca en las predicciones.'
      ],
      correcta: 1,
      explica: 'La opción correcta muestra un entregable verificable (pruebas y actas) y un siguiente paso honesto. Riesgo cero, certificación RETIE propia o IA infalible son promesas que no podemos sostener.'
    }
  },
  {
    id: 'mk2', n: 2, titulo: 'Portafolio para contar sin jerga', claim: 'Las 7 líneas, el HMI y el valor por sector', icon: 'inventory_2', min: 12,
    objetivo: 'Traducir las siete líneas y el Modelo HMI a beneficios comprensibles para cada sector.',
    guia: 'MAT-CAP-26',
    paginas: [
      { titulo: 'Dos prioridades y siete líneas', texto: 'Las prioridades comerciales son **Software e IA (DEV-05)** y **CCTV y ciberseguridad (SEC-02)**. Las cinco líneas de ingeniería que permiten vender integralidad son Telecomunicaciones (TEL-03), Energía y RETIE (PWR-04), Ingeniería civil (CIV-01), Proyectos integrales EPC (EPC-06) e Instalaciones deportivas (ATH-07).\n\nPara comunicar, no listes siglas: conecta cada línea con una consecuencia. Por ejemplo: “red certificada punto por punto para que las cámaras no se caigan”; “RETIE con organismo acreditado para que la operación no se detenga”; “software a medida para que los datos no vivan en diez Excel”.' },
      { titulo: 'El HMI como historia de integración', texto: '**HMI es Human-Machine Interface**: una consola para ver, decidir y operar la sede. Integra energía, accesos, CCTV, red, iluminación, procesos y taquilla, con alarmas priorizadas, permisos y bitácora.\n\nNo es un tablero de solo lectura ni una aplicación cerrada de un fabricante. La historia que cuenta Marketing es: “No le vendemos cinco aplicaciones que no se hablan; le entregamos una consola que opera la sede y le deja la evidencia”.\n\nSiempre aclara que el HMI requiere integración y levantamiento; no es un producto mágico que se conecta solo.' },
      { titulo: 'Prueba, límites y aliados', texto: 'Cada línea tiene una evidencia que la respalda: certificación por punto y OTDR en redes, pruebas cámara a cámara y retención en CCTV, dictamen de organismo acreditado en RETIE, estudio de suelos y memoria de cálculo en civil, Core Web Vitals/OWASP/pruebas E2E en software, SPI/CPI y comisionamiento en EPC, luxometría en nueve puntos en deportes.\n\nCuando una especialidad no es nuestra, trabajamos con aliados técnicos (Dapango, Tenken o TDMek) y lo decimos. Nunca presentes a un aliado como equipo propio ni al revés.' }
    ],
    claves: [
      'Vende consecuencias y evidencias, no siglas ni especificaciones sueltas.',
      'El HMI une las líneas bajo una sola consola con permisos y bitácora.',
      'Cada línea tiene un límite honesto y una prueba que lo respalda.'
    ],
    checklist: [
      'Explico cada una de las 7 líneas en una frase para un gerente.',
      'Puedo contar el HMI con un ejemplo de bodega o industria.',
      'Sé qué evidencia mencionar por cada línea.',
      'Reconozco cuándo un proyecto requiere aliado técnico.'
    ],
    reto: {
      pregunta: 'Un gerente de bodega pregunta: “¿Qué gano con tener todo integrado en un solo HMI?”. ¿Cuál es la mejor respuesta de Marketing?',
      opciones: [
        '“Es un tablero bonito para ver cámaras desde la oficina.”',
        '“Puede ver, decidir y operar accesos, energía, cámaras y procesos en una sola consola, con alarmas priorizadas y bitácora; cada equipo puede cambiar sin rehacer todo.”',
        '“El HMI reemplaza a todos los guardias y elimina cualquier incidente.”',
        '“Es una aplicación de un solo fabricante que no se conecta con nada más.”'
      ],
      correcta: 1,
      explica: 'La opción correcta explica el beneficio operativo y la arquitectura abierta, sin prometer eliminación de incidentes ni presentar el HMI como un simple tablero.'
    }
  },
  {
    id: 'mk3', n: 3, titulo: 'Cliente ideal y recorrido de compra', claim: 'Buyer personas, dolores y detonantes por sector', icon: 'groups', min: 12,
    objetivo: 'Reconocer quién decide, qué le duele y cómo se mueve en el recorrido de compra para crear mensajes relevantes.',
    guia: 'MAT-CAP-27',
    paginas: [
      { titulo: 'Ocho sectores, ocho conversaciones', texto: 'Cada sector compra por razones distintas. En **bodega** duele la pérdida de mercancía y la evidencia; en **clínica** duele la privacidad y el cumplimiento; en **colegio** duele la tranquilidad de familias y directivas; en **industria** duele la parada no planeada; en **alcaldía** duele la transparencia y la documentación; en **retail** duele la merma; en **finca** duele la lejanía y la conectividad; en **club deportivo** duele la experiencia del evento y el estado de la sede.\n\nUn contenido que habla para “todo el mundo” no le habla a nadie. Elige un sector y un rol por pieza.' },
      { titulo: 'Quién decide y quién influye', texto: 'El decisor no siempre es quien firma: en una clínica influyen calidad, TI y jurídica; en un colegio, rectoría y coordinación; en industria, mantenimiento y seguridad; en una alcaldía, secretaría técnica, jurídica y financiera.\n\nAntes de escribir una pieza, define:\n\n- **Dolor:** qué problema le quita el sueño.\n- **Gatillo:** qué evento lo empuja a buscar ayuda ahora (incidente, auditoría, apertura, temporada).\n- **Deseo:** qué resultado quiere poder mostrar a su jefe o a su comunidad.\n- **Objeción:** qué miedo frena la decisión (precio, riesgo, privacidad, tiempo).' },
      { titulo: 'El recorrido de compra', texto: 'El cliente pasa por cinco etapas: **se da cuenta** del problema, **investiga**, **considera** proveedores, **decide** y luego **vive el proyecto**.\n\nCada etapa necesita un contenido distinto:\n\n- Para que se dé cuenta: educación y señales de alerta.\n- Para que investigue: guía de compra, FAQ y glosario.\n- Para que considere: caso de éxito, ficha sectorial y demo.\n- Para que decida: propuesta clara, garantías, pólizas y evidencia.\n- Para que vuelva a comprar y recomiende: reporte de valor, seguimiento y testimonio.\n\nSi solo publicas ofertas, estás hablando a alguien que todavía no confía.' }
    ],
    claves: [
      'Un mensaje por sector y por rol; evita hablarle a “todo el mundo”.',
      'El gatillo explica por qué el cliente busca ayuda ahora.',
      'Cada etapa del recorrido necesita un formato y un CTA distinto.'
    ],
    checklist: [
      'Puedo describir comprador, influenciadores y gatillo de al menos 3 sectores.',
      'Identifico en qué etapa está un lead cuando me escribe.',
      'Escribo una pieza distinta para conciencia y para decisión.',
      'Uso las palabras del cliente, no solo términos técnicos.'
    ],
    reto: {
      pregunta: 'Estás creando contenido para un lead que ya descargó una guía y está comparando proveedores. ¿Qué pieza es más útil en esa etapa?',
      opciones: [
        'Un post genérico de “feliz lunes” con una foto de equipo.',
        'Un caso de éxito de su sector con evidencia, ficha técnica y una invitación a diagnóstico.',
        'Un anuncio con “riesgo cero” y descuento especial.',
        'Un listado de todas las siglas técnicas del portafolio.'
      ],
      correcta: 1,
      explica: 'En consideración el cliente necesita prueba social y evidencia para reducir el riesgo percibido. El caso sectorial con CTA a diagnóstico responde a esa etapa; los otros formatos no ayudan a decidir.'
    }
  },
  {
    id: 'mk4', n: 4, titulo: 'Contenido que genera confianza', claim: 'Pilares, formatos, casos y calendario editorial', icon: 'edit_note', min: 12,
    objetivo: 'Diseñar piezas y un calendario de contenidos que eduquen, demuestren experiencia y generen conversaciones comerciales.',
    guia: 'MAT-CAP-28',
    paginas: [
      { titulo: 'Pilares y canales', texto: 'Un calendario sano mezcla **educar, demostrar, casos, producto, marca y oferta**, con foco en educar y demostrar.\n\nEn **LinkedIn** hablamos con decisores B2B y entidades; en **Instagram y Facebook** mostramos marca, cultura, casos visuales y comunidad; en **WhatsApp** cultivamos relación y atención; en **web/blog** respondemos preguntas que buscan en Google; en **email** acompañamos secuencias y boletines.\n\nNo copies la misma pieza a todos los canales: adapta formato, extensión y llamado a la acción.' },
      { titulo: 'Fórmula de copy y calendario', texto: 'Un buen copy tiene cinco partes: **gancho, contexto, valor, prueba y CTA**. El gancho es una pregunta o una escena reconocible, no un saludo genérico.\n\nEjemplo:\n\n> “Son las 2:00 a.m. y el grabador lleva 40 minutos sin grabar. ¿Su sistema le avisaría?”\n\nCalendario semanal sugerido: lunes educación en LinkedIn; martes reel o carrusel de marca/producto; miércoles caso o prueba en LinkedIn; jueves píldora de valor por WhatsApp/email; viernes cultura o equipo. La proporción mensual recomendada: 40 % educar, 25 % demostrar/casos, 15 % producto, 10 % marca/cultura y 10 % oferta.' },
      { titulo: 'Casos, reutilización y permisos', texto: 'Un caso de éxito es una historia con problema, solución, evidencia y resultado autorizado. Antes de publicar fotos o testimonios necesitas autorización escrita del cliente y de las personas que aparecen; si hay menores, autorización de padres o acudientes.\n\nUna idea fuerte se reutiliza: publicación de LinkedIn, carrusel, guion de reel, fragmento de boletín, píldora de WhatsApp y sección de guía. Producir una vez y adaptar es más eficiente que improvisar cada día.\n\nAntes de programar: revisa ortografía, autorizaciones, límites de promesa, enlace con UTM y CTA.' }
    ],
    claves: [
      'Un solo mensaje por pieza, con gancho, prueba y CTA claro.',
      'Mezcla pilares: educar y demostrar antes de vender.',
      'Sin autorización escrita no se publican fotos, logos ni testimonios.'
    ],
    checklist: [
      'Escribo un gancho que se entiende en la primera línea.',
      'Adapto una idea a por lo menos tres formatos o canales.',
      'Verifico autorizaciones antes de publicar un caso.',
      'Mido resultados y ajusto el calendario siguiente.'
    ],
    reto: {
      pregunta: '¿Cuál es la mejor práctica al publicar fotos de una instalación de un cliente?',
      opciones: [
        'Publicarlas de inmediato; si el cliente dio el contrato, ya dio permiso.',
        'Verificar autorización escrita del cliente, revisar que no haya datos sensibles ni personas sin permiso y guardar la autorización en la carpeta del proyecto.',
        'Etiquetar al cliente y mostrar la dirección exacta para que se vea que es real.',
        'Copiar fotos y logo sin avisar para no incomodar.'
      ],
      correcta: 1,
      explica: 'El contrato no equivale automáticamente a permiso de imagen o publicación. Se necesita autorización escrita, revisar datos sensibles y archivar el permiso.'
    }
  },
  {
    id: 'mk5', n: 5, titulo: 'Leads, campañas y medición', claim: 'Del contenido al lead, y del lead a la venta', icon: 'insights', min: 12,
    objetivo: 'Diseñar campañas y embudos medibles, entregar leads calificados a ventas y usar los datos para mejorar.',
    guia: 'MAT-CAP-30',
    paginas: [
      { titulo: 'Una campaña es un sistema', texto: 'Antes de publicar define **objetivo de negocio, público, oferta, canal, presupuesto y métrica de éxito**. La métrica no es la cantidad de “me gusta”: es leads calificados, citas agendadas o reuniones realizadas.\n\nLa oferta debe dar algo útil y concreto: diagnóstico sin costo, checklist de compra de CCTV, revisión de iluminación de cancha, sesión de preguntas. Debe poder cumplirse sin promesas imposibles.\n\nLa landing es clave: titular claro, para quién, tres beneficios, prueba, formulario corto (4–6 campos), WhatsApp como alternativa, nota de privacidad y CTA repetido.\n\n**Conexión con ventas:** esta ruta es la base para crear campañas que ventas pueda trabajar; coordina siempre con el comercial que recibe los leads.' },
      { titulo: 'Entrega de leads a ventas', texto: 'Un lead no es una venta. Para que ventas lo trabaje:\n\n1. Marketing registra fuente, campaña, sector y necesidad.\n2. Ventas confirma recepción y contacta dentro del tiempo acordado (por ejemplo, 24 horas hábiles).\n3. Se registra próximo paso y fecha en CRM.\n4. Marketing y ventas revisan calidad semanalmente: ¿es del sector?, ¿tiene dolor?, ¿responde?, ¿tiene presupuesto?\n5. Si no está listo, pasa a nutrición con contenido; no se descarta sin seguimiento.\n\nUsa un lead scoring simple: sector objetivo, cargo, dolor, presupuesto/urgencia, acción (descarga o diagnóstico) y validez del contacto. Prioriza los de mayor puntaje y nutre al resto.' },
      { titulo: 'UTM y métricas que importan', texto: 'Usa siempre UTM en los enlaces de campaña (`utm_source`, `utm_medium`, `utm_campaign`, `utm_content`) para saber qué canal originó cada visita y lead.\n\nSigue el embudo completo: alcance → interacción → visitas/leads → leads calificados → citas → reuniones → oportunidades → cierres. Si hay mucho alcance y pocos leads, mejora el CTA o la oferta; si hay muchos leads y pocos calificados, ajusta segmentación y formulario; si hay leads calificados y pocas citas, revisa seguimiento.\n\nReporta una página al mes: objetivo, embudo, campañas, top de contenidos, aprendizajes, decisiones y apoyos necesarios. **Medimos para decidir, no para justificar.**' }
    ],
    claves: [
      'Objetivo, oferta, landing y seguimiento forman un solo sistema.',
      'El acuerdo Marketing–Ventas define qué es un lead calificado y en cuánto tiempo se contacta.',
      'El embudo completo importa más que un solo indicador de vanidad.'
    ],
    checklist: [
      'Defino un objetivo medible y un CTA concreto por campaña.',
      'Uso UTM y reviso el embudo de leads a citas.',
      'Coordino con ventas la entrega y el feedback de leads.',
      'Presento un reporte mensual con decisiones, no solo números.'
    ],
    reto: {
      pregunta: 'Una campaña tuvo mucho alcance e interacción, pero generó pocos leads. ¿Cuál es la primera revisión que harías?',
      opciones: [
        'Duplicar el presupuesto inmediatamente porque el alcance fue alto.',
        'Revisar si el CTA y la oferta realmente invitan a una acción concreta y si la landing facilita dejar los datos.',
        'Cambiar todo el portafolio y hablar de todas las líneas al mismo tiempo.',
        'Culpar a ventas porque no cerró.'
      ],
      correcta: 1,
      explica: 'Alto alcance con bajos leads suele indicar un problema de CTA, oferta o fricción en la landing. Primero se corrige esa conversión antes de invertir más.'
    }
  }
];
