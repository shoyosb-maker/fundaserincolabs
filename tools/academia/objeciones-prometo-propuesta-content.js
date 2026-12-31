'use strict';

/* Cazador de objeciones (contrarreloj): cada objeción con tres respuestas (10 = excelente, 6 = aceptable, 0 = débil). */
const objeciones = {
  segundos: 100,
  items: [
    {
      frase: '“Está muy caro”',
      op: [
        { t: '“Entiendo. ¿Le parece caro comparado con qué? ¿Con otra cotización o con lo que esperaba invertir?”', p: 10, f: 'Aclaras el punto de comparación antes de defender el precio. Después puedes reencuadrar en costo de no resolverlo.' },
        { t: '“Le puedo bajar un 10 % si firma hoy.”', p: 0, f: 'Descuento inmediato sin aprobar y sin ajustar alcance: destruye valor y credibilidad.' },
        { t: '“Más que el valor, miremos qué le cuesta seguir igual: si el problema le cuesta X al año y la solución Y una vez, hablemos de retorno.”', p: 10, f: 'Excelente: reencuadra en impacto y retorno sin descalificar la objeción.' }
      ]
    },
    {
      frase: '“Ya tenemos proveedor”',
      op: [
        { t: '“Perfecto, tener proveedor habla bien de usted. ¿Qué le gustaría que su proveedor actual hiciera mejor?”', p: 10, f: 'Excelente: escuchas sin atacar al actual y buscas la brecha real.' },
        { t: '“Ese proveedor seguramente le falla; todos fallan.”', p: 0, f: 'Atacar al proveedor actual te hace ver poco profesional.' },
        { t: '“No le pido que reemplace a nadie hoy; le propongo una segunda opinión con un diagnóstico puntual.”', p: 6, f: 'Aceptable como alternativa, pero te falta preguntar qué le gustaría mejorar de su proveedor.' }
      ]
    },
    {
      frase: '“¿Por qué una fundación vende ingeniería?”',
      op: [
        { t: '“Somos una fundación ESAL y además hacemos labor social, no se preocupe.”', p: 0, f: 'Suena a disculpa. La fundación no es una debilidad: es el argumento de integración.' },
        { t: '“Nuestro objeto social amplio y nuestros estatutos habilitan convenios, consorcios y uniones temporales para integrar varias disciplinas bajo un solo responsable.”', p: 10, f: 'Excelente: explicas la fundación como habilitadora de la integración, con hechos.' },
        { t: '“Somos una entidad sin ánimo de lucro, por eso somos más económicos.”', p: 6, f: 'Aceptable como dato, pero reduces todo al precio y no respondes la desconfianza de fondo.' }
      ]
    },
    {
      frase: '“Un freelancer me sale más barato”',
      op: [
        { t: '“Sí, puede ser más barato al inicio. ¿Qué pasa el día que la persona no esté, se caiga el servidor o necesite garantía por escrito?”', p: 10, f: 'Excelente: sacas a la luz los riesgos invisibles del precio bajo sin ofender.' },
        { t: '“Los freelancers no sirven para proyectos serios.”', p: 0, f: 'Descalificar a todo un grupo de profesionales te resta credibilidad.' },
        { t: '“Nosotros ofrecemos equipo interdisciplinario, pruebas, UAT, acta, garantía y soporte con SLA.”', p: 6, f: 'Aceptable: enumeras el valor; úsalo después de preguntar por sus riesgos.' }
      ]
    },
    {
      frase: '“Necesito pensarlo / consultarlo con mi socio”',
      op: [
        { t: '“Claro. ¿Qué es específicamente lo que necesita pensar? Así le dejo un resumen claro para su socio.”', p: 10, f: 'Excelente: aclaras la objeción real y preparas el material para el decisor.' },
        { t: '“¿Le parece si llamamos juntos a su socio 15 minutos y respondemos sus dudas?”', p: 6, f: 'Aceptable como cierre; preguntar primero qué duda tiene haría la llamada más productiva.' },
        { t: '“Perfecto, quedo atento cuando lo decida.”', p: 0, f: 'Débil: te retiras sin siguiente paso y sin descubrir la duda real.' }
      ]
    },
    {
      frase: '“No es el momento, el próximo año”',
      op: [
        { t: '“Entiendo. ¿Qué tendría que cambiar para que sea el momento? ¿Hay una fecha, auditoría o presupuesto que lo dispare?”', p: 10, f: 'Excelente: buscas el disparador de urgencia sin presionar.' },
        { t: '“Le propongo un levantamiento sin costo ahora para que el presupuesto del próximo año salga con números reales.”', p: 6, f: 'Aceptable como siguiente paso; complementa con la pregunta de qué lo dispararía.' },
        { t: '“Si no es ahora, me avisa cuando quiera.”', p: 0, f: 'Débil: no dejas puerta abierta con valor ni fecha de retorno.' }
      ]
    },
    {
      frase: '“Los plazos son muy largos”',
      op: [
        { t: '“El plazo que le doy es típico para el alcance completo; el cronograma detallado sale en la propuesta. ¿Qué fecha necesita operando y qué parte es la más urgente?”', p: 10, f: 'Excelente: aclaras el alcance y buscas prioridades para ofrecer fases.' },
        { t: '“Podemos entregarlo en la mitad del tiempo si trabaja duro el equipo.”', p: 0, f: 'Débil: prometes plazos sin validar con el equipo técnico.' },
        { t: '“Podemos revisar un cronograma por fases con el equipo técnico.”', p: 6, f: 'Aceptable, pero mejor si preguntas primero la fecha objetivo y lo más urgente.' }
      ]
    },
    {
      frase: '“La competencia me ofreció lo mismo más barato”',
      op: [
        { t: '“¿Caro comparado con qué? Seguro la competencia es mala.”', p: 0, f: 'Atacas sin datos y no comparas alcances.' },
        { t: '“Puede ser. ¿Le mostraron por escrito cuántos puntos, cuántos días de retención, qué pruebas y qué garantía?”', p: 10, f: 'Excelente: comparas manzanas con manzanas con preguntas concretas.' },
        { t: '“Nosotros no peleamos por ser los más baratos, sino por ser los más verificables.”', p: 6, f: 'Buen discurso de posicionamiento; falta pedir ver la otra cotización.' }
      ]
    },
    {
      frase: '“La IA es peligrosa y va a reemplazar a mi gente”',
      op: [
        { t: '“No reemplaza el criterio: atiende lo repetitivo y le pasa a una persona lo que necesita juicio. Responde con sus documentos, con límites y registro; si no sabe, deriva.”', p: 10, f: 'Excelente: respondes el miedo con límites concretos y beneficio real.' },
        { t: '“Sí, la IA reemplaza todo; por eso tiene que usarla ya.”', p: 0, f: 'Débil: alimentas el miedo y prometes de más.' },
        { t: '“No se preocupe, la IA solo ayuda un poco.”', p: 6, f: 'Aceptable, pero no explicas controles ni valor; deja la duda abierta.' }
      ]
    },
    {
      frase: '“¿Cómo sé que no van a hackear mis cámaras?”',
      op: [
        { t: '“La seguridad no es una promesa: acceso remoto por VPN o nube con doble factor, segmentación de red, cuentas por persona y acta de configuración. Nunca publicamos el grabador directo a internet.”', p: 10, f: 'Excelente: controles verificables y la práctica clave de no exponer el NVR.' },
        { t: '“Es imposible que lo hackeen, le garantizo seguridad al 100 %.”', p: 0, f: 'Débil: nadie serio promete riesgo cero; te expones legalmente.' },
        { t: '“Tendrá usuario y contraseña y nadie más podrá entrar.”', p: 6, f: 'Aceptable pero insuficiente: una clave compartida no es control por roles.' }
      ]
    },
    {
      frase: '“La ciberseguridad no es prioridad, nunca nos han hackeado”',
      op: [
        { t: '“Muchos incidentes no buscan un banco: buscan cámaras abiertas, correos o datos para extorsionar. ¿Saben si su grabador está visible desde internet hoy?”', p: 10, f: 'Excelente: haces tangible el riesgo con una pregunta que el cliente puede responder.' },
        { t: '“Seguro ya los hackearon y no se han dado cuenta.”', p: 0, f: 'Débil: asustar o acusar sin evidencia genera rechazo.' },
        { t: '“Si guardan imágenes o datos de personas ya aplica la Ley 1581, así que conviene revisarlo.”', p: 6, f: 'Aceptable: relacionas la norma, pero mezcla un diagnóstico de exposición concreto.' }
      ]
    },
    {
      frase: '“Solo quiero que me certifiquen la instalación, ya está hecha”',
      op: [
        { t: '“Nadie serio certifica sin ver. Hacemos revisión previa; si hay hallazgos, se corrigen y después se inspecciona. Además, el dictamen RETIE lo emite un organismo acreditado ONAC.”', p: 10, f: 'Excelente: hablas de evidencia, de proceso y de quién emite la certificación.' },
        { t: '“Claro, le firmamos el certificado RETIE.”', p: 0, f: 'Débil: es falso; no somos organismo acreditado para emitirlo.' },
        { t: '“Podemos revisar la instalación primero y decirle qué hallazgos hay.”', p: 6, f: 'Aceptable como inicio, pero falta aclarar que el dictamen lo emite un tercero.' }
      ]
    },
    {
      frase: '“Envíeme la cotización y ya”',
      op: [
        { t: '“Con gusto. Para que la cotización sirva y no cambie después, necesito 2 o 3 datos del sitio: ¿me permite hacerle 5 preguntas rápidas?”', p: 10, f: 'Excelente: no rechazas la petición, la aterrizas en el levantamiento.' },
        { t: '“Le mando un número aproximado y luego ajustamos.”', p: 6, f: 'Aceptable solo si es un rango orientativo claro; mejor pedir datos primero.' },
        { t: '“Sin visita no puedo hacer nada.”', p: 0, f: 'Débil: cierras la puerta sin ofrecer alternativa ni agendar.' }
      ]
    },
    {
      frase: '“¿Me puede hacer un descuento?”',
      op: [
        { t: '“El precio está atado al alcance y a las verificaciones. Si necesita un valor menor, ajustamos alcance por escrito sin quitar seguridad ni garantía. ¿Qué parte podríamos dejar para una segunda fase?”', p: 10, f: 'Excelente: negocias alcance y fases y validas con dirección, sin regalar margen.' },
        { t: '“Déjeme lo consulto y le bajo algo.”', p: 0, f: 'Débil: creas expectativa de descuento sin control.' },
        { t: '“No manejamos descuentos.”', p: 6, f: 'Aceptable como límite, pero no abres alternativa de alcance ni de fases.' }
      ]
    },
    {
      frase: '“Muéstreme casos reales de clientes”',
      op: [
        { t: '“Tenemos dos casos reales: Bodega CCTV en un centro logístico y CRM/ERP para logística. Lo demás son muestras navegables y se lo aclaro para no venderle algo que no es.”', p: 10, f: 'Excelente: honestidad sobre casos reales y muestras; genera más confianza que inventar clientes.' },
        { t: '“Todos los proyectos del portafolio son casos de clientes.”', p: 0, f: 'Débil: falso. Las nueve demos son muestras, no proyectos de clientes.' },
        { t: '“Le muestro la demo de la bodega y le cuento del CRM/ERP.”', p: 6, f: 'Aceptable, pero falta aclarar que las demás son muestras.' }
      ]
    },
    {
      frase: '“No entiendo la tecnología, explíqueme fácil”',
      op: [
        { t: '“Le voy a explicar sin siglas y, si algo no le queda claro, me detiene. ¿Prefiere que se lo explique a usted o preparamos una sesión con su equipo técnico?”', p: 10, f: 'Excelente: empatía, claridad y opción de incluir al equipo técnico.' },
        { t: '“Es muy sencillo, es una API con RLS y microservicios en la nube.”', p: 0, f: 'Débil: más siglas cuando pidió lenguaje simple.' },
        { t: '“Básicamente es como una bodega ordenada donde vive su información.”', p: 6, f: 'Aceptable: buena analogía, pero falta ofrecer la sesión con su equipo técnico.' }
      ]
    }
  ]
};

/* ¿Lo prometo o no? Afirmaciones para distinguir promesas verificables de frases riesgosas. */
const prometo = {
  items: [
    { t: '“El dictamen RETIE lo emite un organismo de inspección acreditado por ONAC.”', ok: true, exp: 'Correcto: la certificación RETIE la emite un tercero acreditado, no quien instaló.' },
    { t: '“Nosotros emitimos el certificado RETIE de su instalación.”', ok: false, exp: 'No se puede prometer: Fundaserinco no es organismo acreditado para expedirlo.' },
    { t: '“Bodega CCTV y CRM/ERP para gestión logística son nuestros dos casos reales publicados.”', ok: true, exp: 'Correcto: los demás proyectos del portafolio son muestras navegables.' },
    { t: '“Las nueve demos del portafolio son proyectos de clientes en producción.”', ok: false, exp: 'No se puede prometer: son muestras de capacidades, no casos de clientes.' },
    { t: '“Podemos ver las cámaras desde el celular publicando el grabador directamente en internet.”', ok: false, exp: 'No se puede prometer: eso es una vulnerabilidad grave. Se usa VPN o nube con doble factor.' },
    { t: '“El grabador sigue grabando localmente aunque se caiga internet; solo se pierde la visualización remota.”', ok: true, exp: 'Correcto: la nube complementa la grabación local, no la reemplaza.' },
    { t: '“Nuestros sistemas son 100 % seguros e imposibles de hackear.”', ok: false, exp: 'No se puede prometer: no existe riesgo cero. Se prometen controles verificables.' },
    { t: '“Aplicamos RLS y lo probamos con dos sedes: cero filas ajenas.”', ok: true, exp: 'Correcto: es una afirmación verificable con pruebas de acceso cruzado.' },
    { t: '“El asistente de IA responde con el catálogo y los documentos del negocio; si no sabe, deriva a una persona.”', ok: true, exp: 'Correcto: describe el alcance real de un asistente con RAG, límites y registro.' },
    { t: '“La IA nunca se equivoca porque está entrenada con sus datos.”', ok: false, exp: 'No se puede prometer: los modelos pueden alucinar; se controlan con fuentes, límites y revisión humana.' },
    { t: '“Guardamos el video 5 años por si acaso, sin aviso de privacidad.”', ok: false, exp: 'No se puede prometer: la retención debe ser proporcional a la finalidad y hay que informar el tratamiento.' },
    { t: '“La huella y el rostro son datos sensibles y requieren finalidad, consentimiento y trazabilidad.”', ok: true, exp: 'Correcto: la biometría tiene protección reforzada bajo la Ley 1581.' },
    { t: '“La primera conversación no tiene costo y termina en un alcance por escrito.”', ok: true, exp: 'Correcto: es nuestra oferta de entrada y una promesa que sí cumplimos.' },
    { t: '“Le garantizo que con IA duplica sus ventas en un mes.”', ok: false, exp: 'No se puede prometer: no controlamos todas las variables comerciales; se propone piloto y métricas.' },
    { t: '“El estimador del brochure es el precio final que debe firmar el cliente.”', ok: false, exp: 'No se puede prometer: el estimador da rangos orientativos; el precio final sale del levantamiento y la propuesta.' },
    { t: '“El código fuente se entrega en un repositorio git con su historial y licencias inventariadas.”', ok: true, exp: 'Correcto: es un entregable estándar de la línea DEV-05.' },
    { t: '“Si el proyecto requiere una especialidad que no es nuestra, trabajamos con un aliado y lo decimos desde el principio.”', ok: true, exp: 'Correcto: transparencia con aliados (Dapango, Tenken, TDMek) y todos entregan al Modelo HMI.' },
    { t: '“Podemos certificar una instalación eléctrica que hizo otro sin revisarla.”', ok: false, exp: 'No se puede prometer: primero se revisa, se corrigen hallazgos y luego se inspecciona.' }
  ]
};

/* Arma la propuesta: cada escenario trae las piezas correctas (8) y los distractores (4). */
const propuesta = {
  escenarios: [
    {
      id: 'bodega', titulo: 'CCTV + red para bodega', icon: 'warehouse', empresa: 'Distribuidora Andina',
      contexto: 'El cliente aprobó seguir con una propuesta para 18 cámaras IP 4 MP, 22 puntos Cat 6A y control de acceso en tres muelles. Arma la propuesta con las piezas que sí deben ir.',
      correctas: [
        'Resumen ejecutivo con el problema y la solución propuesta',
        'Alcance incluido con cantidades: cámaras, puntos y puertas',
        'Exclusiones explícitas: obra civil fuera de ruta, licencias y trámites',
        'Responsabilidades del cliente: acceso al sitio, energía y un interlocutor',
        'Cronograma por etapas con hitos de aprobación',
        'Pruebas y evidencia: certificación Fluke, retención real y acta',
        'Garantías separadas: equipos, mano de obra y póliza de estabilidad',
        'Inversión, forma de pago por hitos y vigencia de la oferta'
      ],
      distractores: [
        { t: 'Lista de empleados de Fundaserinco con sus salarios', f: 'Información interna y confidencial: nunca va en una propuesta.' },
        { t: 'Promesa de incluir todo lo que el cliente necesite sin costo adicional', f: 'Alcance abierto: invita a sobrecostos y reclamos.' },
        { t: 'Certificado RETIE emitido por Fundaserinco', f: 'No podemos emitirlo: lo expide un organismo acreditado ONAC.' },
        { t: 'Margen de utilidad de Fundaserinco por ítem', f: 'Confidencial: jamás se comparte con el cliente.' }
      ]
    },
    {
      id: 'retail', titulo: 'Software + IA para retail', icon: 'storefront', empresa: 'Almacenes El Faro',
      contexto: 'Marta aprobó un piloto de catálogo web y asistente de IA para atender WhatsApp, con inventario integrado. Arma la propuesta.',
      correctas: [
        'Resumen ejecutivo con el problema, el piloto y la métrica de éxito',
        'Alcance por módulos: catálogo, inventario, pagos y asistente de IA',
        'Exclusiones: licencias de terceros, cargas masivas y hardware',
        'Supuestos: catálogo actualizado, WhatsApp Business y dominio propio',
        'Entregables por fase: prototipo, build, staging, UAT y producción',
        'Pruebas: E2E, Core Web Vitals, OWASP y acta de aceptación',
        'Propiedad intelectual: código en repositorio del cliente y SBOM',
        'Inversión: módulos, add-on de IA, soporte y forma de pago'
      ],
      distractores: [
        { t: 'Garantía de duplicar las ventas en un mes', f: 'Promesa no medible ni controlable: se propone piloto y métricas.' },
        { t: 'Recomendación de despedir a la empleada de WhatsApp', f: 'La IA asiste y libera tiempo; no reemplaza el criterio de las personas.' },
        { t: 'Entrega del 100 % del código antes de cualquier pago', f: 'Riesgo de caja y forma de pago improvisada; se paga por hitos.' },
        { t: 'Certificación ISO 27001 incluida para la próxima semana', f: 'No se prometen certificaciones que no se pueden emitir ni en plazos irreales.' }
      ]
    },
    {
      id: 'alcaldia', titulo: 'EPC parque recreativo', icon: 'account_balance', empresa: 'Alcaldía de Santa Rosa',
      contexto: 'La alcaldía requiere cancha sintética, alumbrado, cerramiento, red y cámaras con un solo responsable. Arma la propuesta EPC con el expediente que pedirá la interventoría.',
      correctas: [
        'Resumen ejecutivo con alcance por especialidades y un solo responsable',
        'Matriz de responsabilidades y exclusiones explícitas',
        'Cronograma maestro con hitos, ruta crítica y curva S',
        'Plan de procura con proveedores homologados y control de calidad',
        'Pruebas y evidencia: laboratorio, luxometría, actas y planos as-built',
        'Gestión de cambios con orden escrita que declara plazo y costo',
        'Pólizas, garantías y estabilidad del proyecto',
        'Inversión por hitos y retención en garantía'
      ],
      distractores: [
        { t: 'Ofertar 20 % por debajo del presupuesto oficial sin justificación', f: 'Improcedente y riesgoso en contratación pública.' },
        { t: 'Prometer entrega en 4 semanas sin cronograma ni levantamiento', f: 'Plazo imposible: compromete solvencia y cumplimiento.' },
        { t: 'Facturar a través de un aliado no declarado', f: 'Opaco e improcedente: los aliados se declaran desde el inicio.' },
        { t: 'Plan de contenidos para redes sociales del proyecto', f: 'No es una pieza técnica de la propuesta; desvía la atención del alcance y el expediente.' }
      ]
    }
  ]
};

module.exports = { objeciones, prometo, propuesta };
