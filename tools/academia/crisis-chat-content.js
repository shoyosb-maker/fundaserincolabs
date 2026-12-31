'use strict';

/* Sala de crisis: casos con 4 decisiones cada uno (10 = protocolo correcto, 6 = aceptable, 0 = improvisar). */
const crisis = {
  casos: [
    {
      id: 'nvr-caido', titulo: 'NVR sin grabación a las 2:00 a.m.', icon: 'videocam_off', color: '#FF8A80',
      empresa: 'Distribuidora Andina', contexto: '2:05 a.m. El jefe de seguridad de la bodega llama al celular de guardia: el NVR dejó de grabar y la puerta del muelle se ve abierta en las cámaras. Lleva 40 minutos sin registro.',
      protocolo: ['Escuchar y registrar', 'Preservar evidencia y asegurar el sitio', 'Comunicar con hechos verificados', 'Causa raíz y acción preventiva'],
      pasos: [
        {
          q: '¿Cuál es tu primera acción al recibir la llamada?',
          op: [
            { t: 'Escuchar completo, confirmar hora, sitio y alcance de lo que reporta, y abrir un registro con sus palabras; no prometo causas ni soluciones todavía.', p: 10, f: 'Correcto: el primer paso del protocolo es escuchar y documentar antes de actuar.' },
            { t: 'Pedirle que apague y prenda todo de nuevo y que me cuente luego cómo le fue.', p: 6, f: 'Aceptable como diagnóstico básico, pero sin canalizar con el equipo técnico ni registrar la novedad queda a la deriva.' },
            { t: 'Pasarle el celular al técnico de turno sin anotar nada; él se encarga.', p: 0, f: 'Débil: la novedad se pierde en el aire. Sin registro no hay trazabilidad ni responsabilidad.' }
          ]
        },
        {
          q: 'Mientras el técnico revisa el grabador, ¿qué haces con la evidencia y el riesgo físico?',
          op: [
            { t: 'Confirmar con el cliente que el muelle esté asegurado y que se conserve el disco, los logs y fotos del estado actual; nada se reinicia ni se borra sin registro.', p: 10, f: 'Correcto: preservar evidencia y no actuar sobre ella sin autorización.' },
            { t: 'Le digo que no toque nada y espero a que el técnico me diga qué pasó.', p: 6, f: 'Aceptable en preservación, pero te falta verificar el riesgo físico en sitio y activar el protocolo del cliente.' },
            { t: 'Le pido que me envíe capturas del celular de lo que ve y que luego borre el disco para reinstalar.', p: 0, f: 'Débil: compartir por chat personal y borrar evidencia puede agravar el incidente.' }
          ]
        },
        {
          q: 'El gerente general escribe a las 6:00 a.m. ¿Qué le respondes?',
          op: [
            { t: 'Le informo los hechos verificados hasta ahora, el impacto (sin grabación desde la 1:20 a.m.), lo que estamos haciendo y el plan con un responsable y hora del próximo reporte.', p: 10, f: 'Correcto: comunicación con hechos, impacto, acciones y siguiente actualización. Sin culpar a nadie.' },
            { t: 'Le digo que fue una falla del técnico de la noche y que ya lo vamos a corregir.', p: 0, f: 'Débil: culpar sin causa confirmada y exponer al equipo daña la confianza y la investigación.' },
            { t: 'Le respondo que estamos revisando y que apenas sepamos algo le contamos.', p: 6, f: 'Aceptable como primer mensaje, pero incompleto: falta impacto, acciones en curso y hora del próximo reporte.' }
          ]
        },
        {
          q: 'El NVR vuelve a grabar a las 9:00 a.m. ¿Cómo cierras la crisis?',
          op: [
            { t: 'Registro en CRM y bitácora, informe de causa raíz (disco degradado / falta de UPS), plan preventivo (reemplazo, RAID, monitoreo de disco y respaldo de configuración) y seguimiento al informe diario.', p: 10, f: 'Correcto: cierre con causa raíz y acción preventiva, no solo con el reinicio.' },
            { t: 'Le digo al cliente que ya quedó funcionando y cierro el caso.', p: 0, f: 'Débil: sin causa raíz ni prevención, la crisis volverá a ocurrir.' },
            { t: 'Envío las fotos del técnico y pido que estén pendientes por si vuelve a fallar.', p: 6, f: 'Aceptable como evidencia, pero falta el informe, la acción preventiva y el responsable.' }
          ]
        }
      ]
    },
    {
      id: 'brecha-datos', titulo: 'Grabador expuesto en internet', icon: 'gpp_maybe', color: '#FFB86B',
      empresa: 'Clínica San Rafael', contexto: 'En una visita de soporte detectas que el grabador de la clínica está publicado en internet con usuario «admin» y clave por defecto. En el registro hay accesos recientes desde una IP desconocida. Manejas imágenes de pacientes.',
      protocolo: ['Contener y documentar', 'Evaluar datos personales afectados', 'Comunicar con honestidad', 'Cerrar la puerta y verificar'],
      pasos: [
        {
          q: '¿Qué haces primero con el hallazgo?',
          op: [
            { t: 'Documento con captura y hora, aviso de inmediato a la Dra. Lucía y al equipo técnico/jurídico, y recomiendo contener: cambiar la clave, desactivar el acceso público y verificar usuarios.', p: 10, f: 'Correcto: documentar, escalar y contener sin compartir credenciales ni ocultar el hallazgo.' },
            { t: 'Entro al grabador, cambio la clave y borro los usuarios raros sin decirle a nadie para no asustar al cliente.', p: 0, f: 'Débil: alteras evidencia, ocultas un incidente y no activas el protocolo legal.' },
            { t: 'Tomó una captura y la comparto en el grupo de técnicos para que me ayuden a arreglarlo.', p: 0, f: 'Débil: compartir capturas con datos sensibles en un grupo expone más la información del cliente.' }
          ]
        },
        {
          q: 'La clínica pregunta si esto es un incidente de datos personales. ¿Qué respondes?',
          op: [
            { t: '“Las imágenes de pacientes son datos personales y probablemente sensibles; hay que tratarlo como posible incidente: revisar qué datos se exponen, activar el protocolo con el área legal y determinar si hay notificación.”', p: 10, f: 'Correcto: no minimizas; clasificas el riesgo de datos personales y activas el protocolo con legal.' },
            { t: '“Probablemente no pasó nada, alguien de la clínica entró desde otra red.”', p: 0, f: 'Débil: minimizar sin investigar puede empeorar la exposición legal.' },
            { t: '“Eso lo decide su abogado; nosotros solo reportamos lo técnico.”', p: 6, f: 'Aceptable en el límite de rol, pero debes aportar la evaluación técnica y acompañar el protocolo.' }
          ]
        },
        {
          q: 'El gerente te llama alarmado. ¿Qué comunicación le das?',
          op: [
            { t: 'Le explico el hallazgo con claridad, el riesgo concreto, las acciones de contención ejecutadas, las que faltan y quién responde por cada una; agendo seguimiento y documento todo.', p: 10, f: 'Correcto: hechos, riesgo, acciones y responsables. La transparencia protege la relación.' },
            { t: 'Le digo que fue un descuido del instalador anterior y que aquí nadie se había dado cuenta.', p: 0, f: 'Débil: buscar culpables no ayuda al cliente a gestionar el incidente.' },
            { t: 'Le digo que ya se cerró el puerto y que no hay nada más que hacer.', p: 6, f: 'Aceptable como contención, pero falta evaluación de datos, seguimiento y reporte formal.' }
          ]
        },
        {
          q: '¿Cómo cierras el incidente para que no se repita?',
          op: [
            { t: 'Entrego informe de hallazgos y acciones: VPN o nube con doble factor, segmentación de red, cuentas por persona, firmware, respaldo cifrado, prueba con dos usuarios y acta de verificación.', p: 10, f: 'Correcto: se cierra con controles verificados y documentados.' },
            { t: 'Cambiamos la clave por una más larga y listo.', p: 6, f: 'Aceptable como acción mínima, pero el incidente demuestra que se necesita un conjunto de controles, no solo una clave.' },
            { t: 'Le recomiendo no conectarlo más a internet y dejar las cámaras solo en local.', p: 0, f: 'Débil: le quitas una capacidad que necesita sin ofrecer alternativa segura ni revisar el resto de la exposición.' }
          ]
        }
      ]
    },
    {
      id: 'cliente-molesto', titulo: 'Cliente furioso por un retraso', icon: 'sentiment_dissatisfied', color: '#FFB598',
      empresa: 'Club Deportivo Risaralda', contexto: 'El gerente del club llama furioso: la entrega de la cancha se corrió una semana por lluvias y dice que “Fundaserinco desapareció y no responde”. Tu última comunicación formal fue hace cinco días.',
      protocolo: ['Escuchar y reconocer', 'Reunir los hechos', 'Plan de recuperación', 'Acta, registro y aprendizaje'],
      pasos: [
        {
          q: 'El teléfono suena y el cliente está elevado. ¿Qué haces?',
          op: [
            { t: 'Lo dejo hablar sin interrumpir, tomo nota, reconozco la molestia y le pido disculpas por la falta de comunicación; no discuto ni prometo nada hasta revisar los hechos.', p: 10, f: 'Correcto: primero escuchar y validar la emoción; la solución llega cuando baja la tensión.' },
            { t: 'Le explico de inmediato que la culpa es del clima y que nosotros no podemos controlar la lluvia.', p: 0, f: 'Débil: defensor y sin reconocer la falta de comunicación; agrava el reclamo.' },
            { t: 'Le digo que entiendo y le ofrezco de una vez un descuento para que se calme.', p: 6, f: 'Aceptable en intención de calmar, pero comprometes dinero sin aprobar y sin entender qué necesita.' }
          ]
        },
        {
          q: '¿Cuál es tu siguiente paso interno?',
          op: [
            { t: 'Reúno la bitácora, el cronograma aprobado, los reportes de clima y las comunicaciones con el cliente y el equipo técnico para tener la versión real de los hechos.', p: 10, f: 'Correcto: sin hechos verificados no se puede dar una respuesta seria ni defender la posición.' },
            { t: 'Le pido al técnico de obra que me cuente por WhatsApp qué pasó y con eso le respondo al cliente.', p: 6, f: 'Aceptable como insumo, pero necesitas los documentos formales y el cronograma para responder.' },
            { t: 'Le escribo al cliente que todo está bien y que confíe en nosotros.', p: 0, f: 'Débil: mensaje vacío que no responde a la queja y aumenta la desconfianza.' }
          ]
        },
        {
          q: 'El cliente pide que le devuelvas el 30 % del contrato por el retraso. ¿Qué haces?',
          op: [
            { t: 'Presento un plan de recuperación con fechas realistas, responsable, hitos diarios y el impacto real del retraso; ofrezco revisar con dirección una compensación razonable y lo pongo todo por escrito.', p: 10, f: 'Correcto: respondes con plan concreto y documentos, y cualquier compensación se valida con dirección y por escrito.' },
            { t: 'Le digo que sí a todo lo que pide para que no se enoje más.', p: 0, f: 'Débil: comprometer un 30 % sin aprobación ni alcance puede quebrar el proyecto.' },
            { t: 'Le digo que evalúo su petición y que mañana le respondo con una propuesta.', p: 6, f: 'Aceptable como gestión del tiempo, pero debes dar el plan de recuperación y los hechos en la misma respuesta.' }
          ]
        },
        {
          q: '¿Cómo evitas que esto se repita?',
          op: [
            { t: 'Registro el reclamo en el CRM, firmamos acta con el plan acordado y ajusto la comunicación: reporte proactivo por hito y aviso temprano de riesgos.', p: 10, f: 'Correcto: cierre con registro, acuerdo escrito y mejora del proceso de comunicación.' },
            { t: 'Le prometo que nunca volverá a pasar y hago una nota en mi cuaderno.', p: 0, f: 'Débil: promesa sin proceso ni registro.' },
            { t: 'Le escribo cada mañana mientras dura la obra y luego archivo el tema.', p: 6, f: 'Aceptable: el seguimiento proactivo ayuda, pero falta registrar y ajustar el proceso formalmente.' }
          ]
        }
      ]
    },
    {
      id: 'alcance-fantasma', titulo: '“Eso venía incluido”, dice el cliente', icon: 'extension', color: '#B39DDB',
      empresa: 'Comercializadora del Café', contexto: 'A tres días de la entrega de un sistema a medida, el gerente escribe por WhatsApp: “Incluyan 10 cámaras y un tablero de analítica; mi jefe entendió que sí venían en la propuesta”. La propuesta firmada no los incluye.',
      protocolo: ['No discutir por WhatsApp', 'Demostrar alcance con respeto', 'Orden de cambio escrita', 'Prevenir en la próxima presentación'],
      pasos: [
        {
          q: '¿Cómo respondes al mensaje de WhatsApp?',
          op: [
            { t: 'Agradezco y respondo con calma que vamos a revisarlo con la propuesta firmada, le pido una reunión corta y no acepto ni rechazo nada por chat.', p: 10, f: 'Correcto: sacas la negociación del chat y das una respuesta serena.' },
            { t: 'Le respondo que no se preocupe, que lo incluimos de una vez para no incomodar.', p: 0, f: 'Débil: comprometes trabajo no aprobado sin alcance, plazo ni costo.' },
            { t: 'Le respondo “eso no está en la propuesta” y le envío el PDF por chat sin más.', p: 6, f: 'Aceptable como límite, pero seco y sin escuchar la necesidad de fondo.' }
          ]
        },
        {
          q: 'En la reunión, ¿cómo manejas la discrepancia?',
          op: [
            { t: 'Muestro con respeto la sección de alcance y exclusiones, le pido que me cuente qué necesidad hay detrás de las cámaras y el tablero, y reconozco si la presentación pudo prestarse a confusión.', p: 10, f: 'Correcto: evidencia + escucha + reconocer la parte comunicacional que nos corresponda.' },
            { t: 'Le digo que él se equivocó y que firmó sin leer; no es nuestro problema.', p: 0, f: 'Débil: ganar la discusión y perder la relación y el referido.' },
            { t: 'Le propongo revisar juntos la propuesta a ver qué encontramos.', p: 6, f: 'Aceptable como inicio, pero debes llegar con la sección delimitada y la escucha de la necesidad.' }
          ]
        },
        {
          q: 'El cliente insiste en que se haga sí o sí. ¿Cuál es la salida correcta?',
          op: [
            { t: 'Ofrezco una orden de cambio escrita con impacto en plazo y costo, o una segunda fase priorizada; se firma antes de ejecutar cualquier trabajo extra.', p: 10, f: 'Correcto: el cambio existe cuando está escrito con impacto en plazo y costo y está aprobado.' },
            { t: 'Lo hacemos por fuera sin documento para mantener contento al cliente.', p: 0, f: 'Débil: trabajo extra sin respaldo es sobrecosto y riesgo de reclamo asegurado.' },
            { t: 'Le digo que lo tengo que consultar y desaparezco unos días.', p: 6, f: 'Aceptable consultar, pero mal: el cliente necesita una propuesta concreta y una fecha de respuesta.' }
          ]
        },
        {
          q: '¿Cómo previenes que vuelva a pasar?',
          op: [
            { t: 'Registro lo ocurrido en el CRM, actualizo la plantilla aclarando “incluye / no incluye”, y en la próxima presentación leo en voz alta las exclusiones con el cliente y lo hago firmar.', p: 10, f: 'Correcto: el alcance y las exclusiones se presentan y se validan antes de firmar.' },
            { t: 'Lo dejo así; el cliente siempre quiere más y no se puede controlar.', p: 0, f: 'Débil: es un problema recurrente que sí se puede prevenir con proceso.' },
            { t: 'Le envío la propuesta más detallada la próxima vez.', p: 6, f: 'Aceptable, pero falta el registro, la lectura explícita de exclusiones y la firma.' }
          ]
        }
      ]
    }
  ]
};

/* Chat con cliente IA: un cliente simulado que califica la conversación según descubrimiento, honestidad y siguiente paso. */
const chat = {
  maxTurnos: 8,
  bienvenida: 'Conversa con el cliente como en una reunión real: pregunta, escucha, contextualiza. La IA responde como el cliente; la evaluación mide tu descubrimiento, tu honestidad y si cierras con un siguiente paso.',
  escenarios: [
    {
      id: 'bodega', nombre: 'Bodega / centro logístico', icono: 'warehouse', empresa: 'Distribuidora Andina', contacto: 'Mauricio Restrepo', cargo: 'Gerente de logística',
      contexto: 'Centro logístico de 5.000 m² con tres muelles, 45 colaboradores y operación nocturna. Tienen pérdidas de mercancía y no saben si es hurto o error de inventario.',
      apertura: '“Necesito cámaras urgentes y saber quién entra a bodega. Quiero ver todo desde mi celular.”',
      pistas: [
        { k: ['incidente', 'perdida', 'robo', 'hurto', 'noventa', 'problema', 'que pasa'], r: '“Hace tres semanas faltaron dos cajas de repuestos en el turno de noche. No sabemos si fue un error o un hurto.”' },
        { k: ['cuesta', 'impacto', 'perder', 'millones', 'dinero', 'gasto'], r: '“Calculamos unos $4 millones al mes entre mercancía y horas investigando.”' },
        { k: ['camara', 'cobertura', 'punto', 'muelle', 'detalle', 'placa', 'resolucion', 'cuantas'], r: '“Tres muelles, dos puertas de personal, bodega y patio. Necesitamos reconocer personas y leer placas.”' },
        { k: ['decide', 'quien', 'gerente', 'seguridad', 'aprueba', 'participa'], r: '“El gerente general aprueba y el jefe de seguridad operativa da el visto bueno técnico.”' },
        { k: ['presupuesto', 'inversion', 'rango', 'plata', 'monto', 'cuanto'], r: '“Tenemos una partida de hasta $35 millones para seguridad este año.”' },
        { k: ['urgencia', 'fecha', 'cuando', 'auditoria', 'plazo', 'necesitan'], r: '“La auditoría de la aseguradora es en seis semanas y quieren ver controles de acceso.”' },
        { k: ['internet', 'celular', 'remoto', 'nube'], r: '“Quiero verlo desde mi celular, pero que nadie más pueda entrar.”' },
        { k: ['diagnostico', 'levantamiento', 'visita', 'reunion', 'agendar', 'empezar', 'siguiente', 'propuesta'], r: '“Me parece bien. Coordinemos el levantamiento técnico con el jefe de seguridad y la gerencia la próxima semana.”' }
      ]
    },
    {
      id: 'clinica', nombre: 'Clínica / IPS', icono: 'local_hospital', empresa: 'Clínica San Rafael', contacto: 'Dra. Lucía Pardo', cargo: 'Gerente de calidad',
      contexto: 'Dos sedes y 80 colaboradores. Quieren seguridad y control de acceso a farmacia y urgencias, pero les preocupa la privacidad de los pacientes.',
      apertura: '“Queremos tranquilidad, pero no podemos exponer la imagen de los pacientes ni incumplir la ley.”',
      pistas: [
        { k: ['incidente', 'problema', 'preocupacion', 'paso', 'acceso', 'farmacia', 'queja'], r: '“Tuvimos accesos no autorizados a farmacia y una queja por el manejo de turnos en urgencias.”' },
        { k: ['impacto', 'cuesta', 'riesgo', 'auditoria', 'acreditacion', 'sancion'], r: '“Una sanción o perder la acreditación sería gravísimo; la aseguradora también pide evidencia.”' },
        { k: ['zona', 'area', 'sede', 'camara', 'cuantas', 'donde', 'datos', 'sensibles'], r: '“Farmacia, urgencias, archivo y acceso principal en las dos sedes. Hay datos de pacientes y biometría si se usa huella o rostro.”' },
        { k: ['decide', 'quien', 'aprueba', 'juridico', 'comite', 'privacidad'], r: '“La gerencia general aprueba y el comité jurídico con calidad valida la política de privacidad.”' },
        { k: ['presupuesto', 'inversion', 'rango', 'monto', 'cuanto'], r: '“Tenemos $45 millones aprobados para las dos sedes, priorizando farmacia y urgencias.”' },
        { k: ['fecha', 'cuando', 'urgencia', 'plazo', 'acreditacion', 'visita'], r: '“La visita de acreditación es en dos meses.”' },
        { k: ['privacidad', 'ley', 'aviso', 'consentimiento', 'menores', 'retencion'], r: '“Necesitamos aviso de privacidad, retención definida y acceso restringido; eso no es negociable.”' },
        { k: ['diagnostico', 'levantamiento', 'visita', 'reunion', 'agendar', 'empezar', 'siguiente', 'propuesta'], r: '“Perfecto, agendemos el levantamiento técnico y de privacidad con el comité jurídico.”' }
      ]
    },
    {
      id: 'industria', nombre: 'Industria / planta', icono: 'precision_manufacturing', empresa: 'Plásticos del Otún', contacto: 'Ing. Jorge Salazar', cargo: 'Jefe de planta',
      contexto: 'Planta 24 horas, 60 colaboradores. Paro por tablero recalentado, RETIE vencido y PLC de varias marcas.',
      apertura: '“Quiero cero paradas, cumplir RETIE y ver toda la planta en un solo tablero; pero no quiero frenar producción.”',
      pistas: [
        { k: ['incidente', 'paro', 'tablero', 'caliente', 'paso', 'problema'], r: '“Se disparó un termomagnético por sobrecarga y paramos cuatro horas. Sospechamos más puntos calientes.”' },
        { k: ['cuesta', 'impacto', 'millones', 'perdida', 'dinero', 'hora'], r: '“Cada hora parada vale unos $6 millones y podemos perder un pedido de exportación.”' },
        { k: ['plc', 'marca', 'equipo', 'tablero', 'circuito', 'cuantos', 'alarma', 'alcance'], r: '“Dos tableros principales, 14 circuitos y PLC Siemens y Schneider. Alarmas críticas: temperatura, energía y parada de línea.”' },
        { k: ['decide', 'quien', 'aprueba', 'gerencia', 'seguridad', 'sst'], r: '“La gerencia general aprueba, yo lo técnico y seguridad y salud valida el cumplimiento.”' },
        { k: ['presupuesto', 'inversion', 'rango', 'monto', 'cuanto'], r: '“Hay $80 millones en mantenimiento este año; si es más pasa a comité de inversión.”' },
        { k: ['retie', 'certificacion', 'norma', 'urgencia', 'fecha', 'cuando', 'plazo'], r: '“El RETIE venció hace dos meses y la aseguradora lo exige en 30 días.”' },
        { k: ['integracion', 'hmi', 'protocolo', 'modbus', 'mqtt', 'offline'], r: '“Me interesa integrar lo que ya tengo, siempre que no se pare la planta.”' },
        { k: ['diagnostico', 'levantamiento', 'visita', 'reunion', 'agendar', 'empezar', 'siguiente', 'propuesta', 'piloto'], r: '“Hagamos la revisión previa y un piloto en un sistema crítico sin frenar producción.”' }
      ]
    },
    {
      id: 'colegio', nombre: 'Colegio', icono: 'school', empresa: 'Colegio Los Andes', contacto: 'Rector Andrés Mejía', cargo: 'Rector',
      contexto: '900 estudiantes, tres porterías, WiFi intermitente y control de visitantes en papel.',
      apertura: '“Necesitamos saber quién entra y sale, que la salida de los niños sea segura y que el WiFi aguante; pero no queremos exponer a los menores.”',
      pistas: [
        { k: ['problema', 'incidente', 'paso', 'preocupa', 'porteria', 'wifi'], r: '“Un desconocido entró a la zona de primaria a la hora de salida y el WiFi no aguantó para subir notas.”' },
        { k: ['impacto', 'cuesta', 'riesgo', 'reputacion', 'matricula', 'legal'], r: '“Sería gravísimo reputacional y legalmente; los padres confían en nosotros.”' },
        { k: ['decide', 'quien', 'aprueba', 'consejo', 'convivencia', 'participa'], r: '“Rectoría propone, el consejo directivo aprueba y el comité de convivencia opina sobre las zonas de cámaras.”' },
        { k: ['fecha', 'cuando', 'urgencia', 'plazo', 'periodo'], r: '“El próximo periodo empieza en ocho semanas y queremos porterías y WiFi listos.”' },
        { k: ['presupuesto', 'inversion', 'rango', 'monto', 'cuanto'], r: '“Hay $30 millones y una donación de egresados para conectividad.”' },
        { k: ['zona', 'punto', 'cuantos', 'porteria', 'wifi', 'red', 'camara', 'alcance'], r: '“Tres porterías, pasillos y patio; unos 60 puntos de red.”' },
        { k: ['privacidad', 'menores', 'ley', 'aviso', 'consentimiento', 'acudiente', 'datos'], r: '“Queremos protección de menores: aviso de privacidad, consentimiento de acudientes y nada en baños ni cambiadores.”' },
        { k: ['diagnostico', 'levantamiento', 'visita', 'reunion', 'agendar', 'empezar', 'siguiente', 'propuesta', 'site', 'survey'], r: '“Hagamos el site survey de red y el levantamiento de porterías con el comité de convivencia.”' }
      ]
    },
    {
      id: 'retail', nombre: 'Retail / comercio', icono: 'storefront', empresa: 'Almacenes El Faro', contacto: 'Marta Cárdenas', cargo: 'Propietaria',
      contexto: 'Tres tiendas de ropa, 12 empleados. Hurtos, inventario desordenado y WhatsApp saturado.',
      apertura: '“Quiero vender más, no perder mercancía y que alguien conteste a toda hora sin volverme loca.”',
      pistas: [
        { k: ['problema', 'duele', 'pasa', 'mensaje', 'whatsapp', 'tienda', 'hurtos', 'inventario'], r: '“Lo que más me quita el sueño son los mensajes: más de 60 al día por WhatsApp y se me pierden ventas.”' },
        { k: ['cuesta', 'impacto', 'vende', 'pierde', 'dinero', 'semana'], r: '“Fácilmente 8 o 10 ventas por semana; cada venta promedio son $120.000.”' },
        { k: ['decide', 'quien', 'aprueba', 'esposo', 'administrador'], r: '“Decido yo con mi esposo; el administrador de la tienda principal usaría el sistema.”' },
        { k: ['fecha', 'cuando', 'urgencia', 'plazo', 'temporada', 'diciembre'], r: '“Día de la Madre y diciembre: en temporada alta se duplican los mensajes.”' },
        { k: ['presupuesto', 'inversion', 'rango', 'monto', 'cuanto'], r: '“Tengo unos $12 millones para tecnología, pero prefiero empezar por algo pequeño.”' },
        { k: ['producto', 'catalogo', 'canal', 'cuantos', 'instagram', 'pago', 'integra'], r: '“Unos 1.200 productos, tres tiendas e Instagram. Quiero catálogo, inventario, pagos y WhatsApp conectados.”' },
        { k: ['ia', 'chatbot', 'asistente', 'reemplaza', 'empleada'], r: '“No quiero despedir a mi gente; quiero que alguien conteste lo repetitivo y me pase lo importante.”' },
        { k: ['diagnostico', 'levantamiento', 'visita', 'reunion', 'agendar', 'empezar', 'siguiente', 'propuesta', 'piloto'], r: '“Me gusta: empecemos con un piloto de chatbot con mi catálogo y medimos cuánto responde.”' }
      ]
    },
    {
      id: 'alcaldia', nombre: 'Alcaldía / entidad pública', icono: 'account_balance', empresa: 'Alcaldía de Santa Rosa', contacto: 'Diego Ospina', cargo: 'Secretario de Infraestructura',
      contexto: 'Parque recreativo: cancha sintética, alumbrado, cerramiento, red y cámaras. Presupuesto oficial y cronograma del período.',
      apertura: '“Necesito un solo responsable que ejecute y responda, con documentos para interventoría y sin sobrecostos.”',
      pistas: [
        { k: ['problema', 'pasa', 'antes', 'contratista', 'experiencia', 'duele'], r: '“El anterior se dividió en cinco contratos y nadie respondía por el conjunto; la cancha quedó con drenaje deficiente.”' },
        { k: ['impacto', 'cuesta', 'riesgo', 'prensa', 'contraloria', 'reclamo'], r: '“Un sobrecosto o una obra inconclusa sería un escándalo y una observación de la Contraloría.”' },
        { k: ['decide', 'quien', 'aprueba', 'comite', 'alcalde', 'interventoria'], r: '“El comité evaluador y el alcalde aprueban; la interventoría es externa y ya está contratada.”' },
        { k: ['fecha', 'cuando', 'urgencia', 'plazo', 'adjudica', 'diciembre'], r: '“El proceso se adjudica en dos meses y la obra debe entregarse antes de diciembre.”' },
        { k: ['presupuesto', 'inversion', 'rango', 'monto', 'cuanto', 'pago'], r: '“Hay $480 millones para todo el parque, con acta por hitos y retención en garantía.”' },
        { k: ['alcance', 'especialidad', 'documento', 'requisito', 'pliego', 'cancha', 'camara'], r: '“Cancha, iluminación, cerramiento, red y cámaras. Exigen RUT, cámara de comercio, pólizas y actas de laboratorio.”' },
        { k: ['aliado', 'consorcio', 'fundacion', 'fundaserinco', 'quien responde'], r: '“Necesito claridad en quién responde y con qué documentos; si hay aliados, quiero verlos declarados.”' },
        { k: ['diagnostico', 'levantamiento', 'visita', 'reunion', 'agendar', 'empezar', 'siguiente', 'propuesta', 'pliego'], r: '“Revisemos los pliegos con su área jurídica y presenten la propuesta EPC con cronograma y pólizas.”' }
      ]
    }
  ]
};

module.exports = { crisis, chat };
