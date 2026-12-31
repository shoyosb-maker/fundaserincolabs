'use strict';

/* Detective del cliente: casos de diagnóstico con 8 preguntas candidatas (6 buenas por dimensión y 2 trampas),
   de las cuales el jugador elige 5, y un cierre para escoger el mejor siguiente paso. */
const detective = {
  dimensiones: [
    { id: 'dolor', label: 'Dolor', icon: 'healing' },
    { id: 'impacto', label: 'Impacto', icon: 'trending_down' },
    { id: 'decisor', label: 'Decisor', icon: 'how_to_reg' },
    { id: 'urgencia', label: 'Urgencia', icon: 'schedule' },
    { id: 'presupuesto', label: 'Presupuesto', icon: 'payments' },
    { id: 'alcance', label: 'Alcance', icon: 'map' }
  ],
  casos: [
    {
      id: 'bodega', titulo: 'Bodega / centro logístico', icon: 'warehouse', empresa: 'Distribuidora Andina', contacto: 'Mauricio Restrepo', cargo: 'Gerente de logística',
      contexto: 'Centro logístico de 5.000 m² con tres muelles, 45 colaboradores y operación nocturna. Han tenido pérdidas de mercancía y no tienen evidencia de lo que pasa en los turnos.',
      dolor: '“Queremos cámaras urgentes y saber quién entra a bodega. Quiero ver todo desde mi celular.”',
      preguntas: [
        { t: '¿Me cuenta el último incidente que tuvieron en el muelle?', p: 10, dim: 'dolor', r: '“Hace tres semanas faltaron dos cajas de repuestos en el turno de la noche. No sabemos si fue un error de inventario o un hurto.”', f: 'Excelente: pregunta abierta sobre un incidente concreto. El cliente habla con detalle y el dolor real aparece.' },
        { t: '¿Cuánto les cuesta al mes ese tipo de pérdida o el tiempo buscando qué pasó?', p: 10, dim: 'impacto', r: '“Calculamos unos $4 millones mensuales entre mercancía y horas de investigación.”', f: 'Excelente: convierte el dolor en cifra. Con impacto cuantificado se puede justificar la inversión.' },
        { t: 'Además de usted, ¿quién participa en la decisión de este proyecto?', p: 10, dim: 'decisor', r: '“El gerente general aprueba el presupuesto y el jefe de seguridad operativa da el visto bueno técnico.”', f: 'Excelente: identificas al decisor y a un influenciador técnico para la próxima reunión.' },
        { t: '¿Hay alguna fecha, auditoría o evento que haga urgente resolver esto ahora?', p: 10, dim: 'urgencia', r: '“Tenemos la auditoría de la aseguradora en seis semanas y quieren ver controles de acceso.”', f: 'Excelente: encontraste el disparador de urgencia. Ahora hay una fecha real para el cronograma.' },
        { t: '¿Qué rango de presupuesto tienen aprobado para este año y cómo se autoriza?', p: 10, dim: 'presupuesto', r: '“Hay una partida de hasta $35 millones para seguridad; lo aprueba la gerencia con tu propuesta.”', f: 'Excelente: rango y proceso de aprobación claros. Ya puedes dimensionar el alcance sin improvisar.' },
        { t: '¿Cuántas puertas, muelles y zonas necesitan cubrir, y qué detalle esperan del video?', p: 10, dim: 'alcance', r: '“Tres muelles, dos puertas de personal, bodega y patio. Necesitamos reconocer personas y leer placas.”', f: 'Excelente: levantaste sitios y detalle esperado. Eso define cámaras, distancia y retención.' },
        { t: '¿Cuánto vale instalar 30 cámaras 4K?', p: 0, dim: null, r: '“Pues por eso lo llamé… ¿no tiene un precio aproximado de una vez?”', f: 'Trampa: cotizar sin entender el alcance. Un número suelto se convierte después en sobrecostos y reclamos.' },
        { t: 'Nosotros le instalamos un HMI con inteligencia artificial que resuelve todo.', p: 0, dim: null, r: '“Ajá… pero ¿qué necesito para controlar la bodega exactamente?”', f: 'Trampa: presentar solución antes de diagnosticar. El cliente no se siente entendido y la conversación se enfría.' }
      ],
      cierre: {
        pregunta: 'Ya tiene dolor, impacto, decisor, urgencia, presupuesto y alcance. ¿Cuál es el mejor siguiente paso?',
        opciones: [
          { t: 'Proponer un levantamiento técnico en la bodega con el jefe de seguridad y la gerencia, y entregar alcance preliminar por escrito.', ok: true, f: 'Correcto: el levantamiento confirma cantidades, sitios y riesgos; el alcance por escrito ordena la propuesta.' },
          { t: 'Enviar de una vez la propuesta con 30 cámaras 4K y el HMI.', ok: false, f: 'Incorrecto: aún faltan verificar distancias y detalle en sitio. La propuesta se construye sobre el levantamiento.' },
          { t: 'Esperar a que llegue la auditoría y volver a llamar.', ok: false, f: 'Incorrecto: encontraste una urgencia real; dejas que el tiempo decida por ti.' }
        ]
      }
    },
    {
      id: 'clinica', titulo: 'Clínica / IPS', icon: 'local_hospital', empresa: 'Clínica San Rafael', contacto: 'Dra. Lucía Pardo', cargo: 'Gerente de calidad',
      contexto: 'Dos sedes y 80 colaboradores. Quieren cámaras para seguridad y control de acceso a farmacia y urgencias, pero les preocupa la privacidad de los pacientes y el cumplimiento legal.',
      dolor: '“Queremos tranquilidad, pero no podemos exponer la imagen de los pacientes ni incumplir la ley.”',
      preguntas: [
        { t: '¿Qué incidentes o preocupaciones concretas los llevaron a pensar en cámaras ahora?', p: 10, dim: 'dolor', r: '“Tuvimos accesos no autorizados a la farmacia y una queja por el manejo de turnos en urgencias.”', f: 'Excelente: el dolor real es control de accesos y hospitalidad entre turnos, no solo “seguridad” genérica.' },
        { t: '¿Qué pasaría en una auditoría de calidad o ante una queja si no tienen video ni trazabilidad?', p: 10, dim: 'impacto', r: '“Podríamos tener una sanción o perder la acreditación; además la aseguradora pone condiciones.”', f: 'Excelente: conectas el proyecto con riesgo reputacional, regulatorio y de acreditación.' },
        { t: '¿Quién firma la aprobación del proyecto y quién define qué zonas se pueden cubrir?', p: 10, dim: 'decisor', r: '“La gerencia general aprueba, pero la política de privacidad la valida el comité jurídico con calidad.”', f: 'Excelente: hay decisor y un validador jurídico; conviene involucrarlos temprano.' },
        { t: '¿Tienen una fecha de acreditación, auditoría o visita legal que marque el plazo?', p: 10, dim: 'urgencia', r: '“La visita de acreditación es en dos meses y la aseguradora pide evidencia de controles.”', f: 'Excelente: la visita de acreditación es el plazo real para planear fases.' },
        { t: '¿Hay presupuesto asignado para este año entre cámaras, accesos y cumplimiento?', p: 10, dim: 'presupuesto', r: '“Aprobamos $45 millones para las dos sedes, priorizando farmacia y urgencias.”', f: 'Excelente: rango y prioridades definidas. Con eso se arma una propuesta en fases.' },
        { t: '¿Qué zonas, sedes y puertas críticas deben cubrirse y qué datos sensibles se tratan allí?', p: 10, dim: 'alcance', r: '“Farmacia, urgencias, archivo y acceso principal en las dos sedes. Hay datos de pacientes y biometría si se usa huella o rostro.”', f: 'Excelente: defines alcance y datos sensibles. Ahí es donde la privacidad y la Ley 1581 entran al alcance.' },
        { t: '¿Ustedes necesitan poner cámaras en todos los consultorios y con micrófono?', p: 0, dim: null, r: '“Eh… no sé si podamos; los pacientes tienen derecho a la privacidad.”', f: 'Trampa: propones cubrir espacios con expectativa de privacidad y audio sin analizar finalidad ni necesidad.' },
        { t: 'La ciberseguridad es un tema aparte; nosotros solo instalamos las cámaras.', p: 0, dim: null, r: '“Pero el proveedor anterior nos dejó el grabador abierto en internet…”', f: 'Trampa: separar seguridad y privacidad. Si el grabador queda expuesto, la imagen de pacientes está en riesgo.' }
      ],
      cierre: {
        pregunta: 'Con la necesidad y el contexto claros, ¿cuál es el mejor siguiente paso?',
        opciones: [
          { t: 'Levantamiento técnico y de privacidad: mapa de zonas autorizadas, aviso de privacidad, retención, accesos y una propuesta por fases con riesgos normativos explícitos.', ok: true, f: 'Correcto: en salud el proyecto técnico y el cumplimiento legal deben levantarse juntos desde el inicio.' },
          { t: 'Instalar cámaras en todos los consultorios con grabación de audio para tener más evidencia.', ok: false, f: 'Incorrecto: amplía el tratamiento de datos sensibles sin finalidad ni consentimiento.' },
          { t: 'Decir que el tema legal lo ve el abogado del cliente y sellar el alcance solo con las cámaras.', ok: false, f: 'Incorrecto: la privacidad hace parte del alcance; ignorarla te expone y le expone a una sanción.' }
        ]
      }
    },
    {
      id: 'colegio', titulo: 'Colegio / institución educativa', icon: 'school', empresa: 'Colegio Los Andes', contacto: 'Rector Andrés Mejía', cargo: 'Rector',
      contexto: '900 estudiantes, tres porterías, WiFi intermitente y control de visitantes en papel. Urge mejorar seguridad y conectividad, con especial cuidado por los datos de menores.',
      dolor: '“Necesitamos saber quién entra y sale, que la salida de los niños sea segura y que el WiFi aguante; pero no queremos exponer a los menores.”',
      preguntas: [
        { t: '¿Qué situación concreta de seguridad o conectividad les preocupa más hoy?', p: 10, dim: 'dolor', r: '“Un desconocido entró a la zona de primaria a la hora de salida y los profesores no pudieron subir las notas por el WiFi.”', f: 'Excelente: hay dos dolores reales (control de ingreso y caída de WiFi) que se pueden priorizar.' },
        { t: '¿Qué impacto tiene para el colegio un incidente con un menor o una salida sin control?', p: 10, dim: 'impacto', r: '“Reputacional y legal gravísimo; los padres confían en nosotros y podemos perder matrículas.”', f: 'Excelente: conectas seguridad con confianza de las familias y riesgo legal.' },
        { t: '¿Quién participa en la decisión: rectoría, administración, consejo de padres?', p: 10, dim: 'decisor', r: '“Rectoría propone, el consejo directivo aprueba y el comité de convivencia opina sobre zonas de cámaras.”', f: 'Excelente: mapeaste tres actores; el comité de convivencia será clave en el alcance y la privacidad.' },
        { t: '¿Hay una fecha próxima —inicio de periodo, matrícula, evento— que obligue a tener algo funcionando?', p: 10, dim: 'urgencia', r: '“El próximo periodo escolar empieza en ocho semanas y queremos las porterías y el WiFi listos.”', f: 'Excelente: el inicio de periodo es la fecha real para priorizar fases.' },
        { t: '¿Tienen presupuesto aprobado o en discusión para este año? ¿Cómo se aprueba?', p: 10, dim: 'presupuesto', r: '“Hay $30 millones en el presupuesto y una donación de egresados para conectividad; aprueba el consejo.”', f: 'Excelente: conoces el rango y la fuente. Puedes priorizar elegibilidad y tecnología.' },
        { t: '¿Cuántas porterías, zonas comunes y puntos de red WiFi necesitan cubrir, y cómo se autoriza el uso de cámaras con menores?', p: 10, dim: 'alcance', r: '“Tres porterías, pasillos y patio, 60 puntos de red aproximados. Necesitamos aviso de privacidad y consentimiento de acudientes.”', f: 'Excelente: alcance técnico y marco legal de menores en la misma pregunta.' },
        { t: '¿Podemos poner cámaras hasta en baños y cambiadores para evitar problemas?', p: 0, dim: null, r: '“No, eso es absolutamente inaceptable y un delito.”', f: 'Trampa grave: cámaras en zonas íntimas son ilegales y atentan contra la dignidad de los menores.' },
        { t: 'Le cotizo ya 20 cámaras y 60 puntos de red sin visita.', p: 0, dim: null, r: '“¿Y cómo sabe si el WiFi aguanta o dónde falla? Prefiero esperar una propuesta seria.”', f: 'Trampa: sin site survey ni mapa de cobertura la cotización es adivinanza.' }
      ],
      cierre: {
        pregunta: '¿Cuál es el mejor siguiente paso con el colegio?',
        opciones: [
          { t: 'Site survey de red y levantamiento de porterías, con reunión de privacidad para definir zonas de cámaras, aviso y consentimiento de acudientes.', ok: true, f: 'Correcto: un solo levantamiento técnico y legal, con fases para WiFi y seguridad, respeta el calendario escolar.' },
          { t: 'Presentar solo cámaras para todo el colegio y dejar el WiFi para otro proveedor.', ok: false, f: 'Incorrecto: pierdes la oportunidad de integrar la red y atender el dolor de conectividad que tú mismo escuchaste.' },
          { t: 'Pedir que el colegio consulte a su abogado y volver cuando tengan el visto bueno.', ok: false, f: 'Incorrecto: te quitas del proceso; nosotros aportamos la documentación y acompañamos el marco legal.' }
        ]
      }
    },
    {
      id: 'industria', titulo: 'Industria / planta de producción', icon: 'precision_manufacturing', empresa: 'Plásticos del Otún', contacto: 'Ing. Jorge Salazar', cargo: 'Jefe de planta',
      contexto: 'Planta que opera 24 horas con 60 colaboradores. Tuvieron un paro por un tablero recalentado, la certificación RETIE está vencida y conviven PLC y alarmas de varias marcas.',
      dolor: '“Quiero cero paradas, cumplir RETIE y ver toda la planta en un solo tablero; pero no quiero frenar producción.”',
      preguntas: [
        { t: 'Cuénteme cómo fue el paro por el tablero y qué hicieron en ese momento.', p: 10, dim: 'dolor', r: '“Se disparó un termomagnético por sobrecarga; paramos cuatro horas hasta que el electricista cambió el breaker. Sospechamos que hay más puntos calientes.”', f: 'Excelente: el relato confirma un dolor técnico concreto y un riesgo latente, no una queja vaga.' },
        { t: '¿Cuánto le costó ese paro y qué pasa si para la línea crítica en un mes de producción alta?', p: 10, dim: 'impacto', r: '“Cada hora valen unos $6 millones; un paro largo puede costarnos un pedido de exportación.”', f: 'Excelente: el impacto está cuantificado y ligado al negocio.' },
        { t: '¿Quién decide la inversión en planta y quién debe firmar el cumplimiento RETIE?', p: 10, dim: 'decisor', r: '“La gerencia general aprueba, yo lo técnico y el área de seguridad y salud valida el cumplimiento normativo.”', f: 'Excelente: decisor, responsable técnico y validador de cumplimiento identificados.' },
        { t: '¿Hasta cuándo está vencida la certificación RETIE y qué pasa con la aseguradora o un ente externo?', p: 10, dim: 'urgencia', r: '“Venció hace dos meses; la aseguradora pide el dictamen antes de renovar la póliza en 30 días.”', f: 'Excelente: tienes un plazo legal y comercial claro de 30 días.' },
        { t: '¿Qué inversión anual pueden destinar y cómo se decide: presupuesto de mantenimiento o proyecto nuevo?', p: 10, dim: 'presupuesto', r: '“Hay $80 millones en el plan de mantenimiento este año; si es más, pasa a comité de inversión.”', f: 'Excelente: conoces la partida y la escalera de aprobación.' },
        { t: '¿Cuántos tableros, circuitos y equipos PLC de qué marcas necesita monitorear, y qué alarmas son críticas?', p: 10, dim: 'alcance', r: '“Dos tableros principales, 14 circuitos, PLC Siemens y Schneider. Las alarmas críticas son temperatura, energía y parada de línea.”', f: 'Excelente: alcance real de la instalación y de la integración HMI.' },
        { t: 'Le recomendamos cambiar todos los PLC por una sola marca para que todo sea compatible.', p: 0, dim: null, r: '“Eso cuesta muchísimo y pararía la planta. ¿No se puede integrar lo que ya tenemos?”', f: 'Trampa: encerrar al cliente en un fabricante sin justificarlo técnicamente ni evaluar protocolos abiertos.' },
        { t: '¿Qué necesita? Le hago un sistema SCADA y listo.', p: 0, dim: null, r: '“¿Y la termografía y las protecciones? No me está escuchando.”', f: 'Trampa: saltar a la solución de moda sin conectar con el dolor real (tablero recalentado y RETIE).' }
      ],
      cierre: {
        pregunta: 'Con toda la información, ¿cuál es el mejor siguiente paso?',
        opciones: [
          { t: 'Revisión previa con termografía, inventario de puntos PLC y hallazgos RETIE, y proponer un piloto en un solo sistema crítico sin frenar producción.', ok: true, f: 'Correcto: diagnóstico con evidencia + piloto por etapas es la hoja de ruta realista del Modelo HMI.' },
          { t: 'Cambiar los dos tableros completos y certificar RETIE en una semana.', ok: false, f: 'Incorrecto: prometes plazos imposibles y un alcance que no nace del diagnóstico.' },
          { t: 'Iniciar el HMI en toda la planta antes de revisar la parte eléctrica.', ok: false, f: 'Incorrecto: integrar alarmas sobre una instalación con riesgos eléctricos es empezar por el techo.' }
        ]
      }
    },
    {
      id: 'alcaldia', titulo: 'Alcaldía / entidad pública', icon: 'account_balance', empresa: 'Alcaldía de Santa Rosa', contacto: 'Diego Ospina', cargo: 'Secretario de Infraestructura',
      contexto: 'Proyecto para un parque recreativo: cancha sintética, alumbrado, cerramiento, red y cámaras. Presupuesto oficial ajustado y cronograma que debe cerrar dentro del período.',
      dolor: '“Necesito un solo responsable que ejecute y responda, con documentos para interventoría y sin sobrecostos.”',
      preguntas: [
        { t: '¿Qué problemas han tenido en proyectos anteriores del parque o con otros contratistas?', p: 10, dim: 'dolor', r: '“El anterior se dividió en cinco contratos y nadie respondía por el conjunto; la cancha quedó con drenaje deficiente.”', f: 'Excelente: el dolor real es la descoordinación y la falta de un responsable único.' },
        { t: '¿Qué impacto tendría para la administración un sobrecosto, una obra inconclusa o un reclamo de la comunidad?', p: 10, dim: 'impacto', r: '“Un escándalo en prensa y observaciones de la Contraloría; el alcalde quiere entregar el parque funcionando este período.”', f: 'Excelente: entiendes el riesgo político y reputacional del funcionario.' },
        { t: '¿Quién toma la decisión final y quién hará la interventoría del contrato?', p: 10, dim: 'decisor', r: '“El comité evaluador y el alcalde aprueban; la interventoría será externa y ya está contratada.”', f: 'Excelente: sabes quién aprueba y quién vigila; el expediente debe estar impecable para ambos.' },
        { t: '¿Cuál es la fecha límite del proceso y del cierre del período para dejar la obra terminada?', p: 10, dim: 'urgencia', r: '“El proceso se adjudica en dos meses y necesitamos la obra entregada antes de diciembre.”', f: 'Excelente: cronograma real y una fecha política que condiciona la propuesta.' },
        { t: '¿Cuál es el presupuesto oficial y cómo se desembolsa por hitos?', p: 10, dim: 'presupuesto', r: '“Hay $480 millones para todo el parque, con acta por hitos y retención en garantía.”', f: 'Excelente: con presupuesto oficial y esquema de pagos puedes priorizar fases sin sacrificar normas.' },
        { t: '¿Cuántas especialidades incluye el alcance y qué requisitos documentales exige la entidad?', p: 10, dim: 'alcance', r: '“Cancha, iluminación, cerramiento, red y cámaras. Exigen RUT, cámara de comercio, pólizas y actas de laboratorio.”', f: 'Excelente: alcance multidisciplinario y requisitos documentales claros para armar el dossier.' },
        { t: '¿Le bajo el precio un 20 % por debajo del presupuesto oficial para que nos elija?', p: 0, dim: null, r: '“Eso me genera dudas de solvencia y de calidad; en lo público no puedo improvisar así.”', f: 'Trampa: en contratación pública el precio no se ofrece por debajo del pliego ni con descuentos improvisados.' },
        { t: 'Le firmamos como Fundaserinco y que el aliado facture por aparte sin aparecer.', p: 0, dim: null, r: '“Eso es opaco y me traería problemas en la evaluación.”', f: 'Trampa grave: los aliados deben declararse desde el principio y todo se factura a nombre de la fundación.' }
      ],
      cierre: {
        pregunta: '¿Cuál es el mejor siguiente paso con la entidad pública?',
        opciones: [
          { t: 'Revisar pliegos y requisitos con el área jurídica, declarar aliados desde el inicio y presentar una propuesta EPC con alcance, exclusiones, cronograma, pólizas y dossier de evidencias.', ok: true, f: 'Correcto: transparencia, documentos y un solo responsable son exactamente lo que valora la interventoría.' },
          { t: 'Prometer la obra llave en mano con el presupuesto oficial sin leer los pliegos.', ok: false, f: 'Incorrecto: sin revisar requisitos y exclusiones la propuesta es una promesa a ciegas.' },
          { t: 'Ofrecer ejecutar solo la cancha y que el municipio consiga los demás contratistas.', ok: false, f: 'Incorrecto: abandonas el dolor principal que manifestó el funcionario.' }
        ]
      }
    },
    {
      id: 'retail', titulo: 'Retail / comercio', icon: 'storefront', empresa: 'Almacenes El Faro', contacto: 'Marta Cárdenas', cargo: 'Propietaria',
      contexto: 'Tres tiendas de ropa y accesorios, 12 empleados. Tiene hurtos, inventario desordenado y el WhatsApp de la tienda saturado de preguntas repetidas; quiere vender por internet sin contratar más gente.',
      dolor: '“Quiero vender más, no perder mercancía y que alguien conteste a toda hora sin volverme loca.”',
      preguntas: [
        { t: '¿Qué es lo que más le duele hoy: los hurtos, el inventario o la cantidad de mensajes que no alcanza a responder?', p: 10, dim: 'dolor', r: '“Los tres. Pero lo que más me quita el sueño son los mensajes por WhatsApp: son más de 60 al día y se me pierden ventas.”', f: 'Excelente: priorizaste con su propia voz; el dolor más fuerte es la atención saturada.' },
        { t: '¿Cuántas ventas pierde por semana por no contestar a tiempo o por no saber qué producto hay?', p: 10, dim: 'impacto', r: '“Fácilmente 8 o 10 ventas por semana; cada venta promedio son $120.000.”', f: 'Excelente: ya tienes un caso de negocio cuantificado para justificar software e IA.' },
        { t: '¿Quién decide comprar herramientas para las tiendas y quién administraría el sistema?', p: 10, dim: 'decisor', r: '“Decido yo con mi esposo; el administrador de la tienda principal usaría el sistema.”', f: 'Excelente: dos decisores y un usuario clave identificados; conviene incluir al administrador en la demo.' },
        { t: '¿Tienen alguna temporada alta, evento o fecha en la que necesiten vender más?', p: 10, dim: 'urgencia', r: '“Día de la Madre y temporada de fin de año; en diciembre se duplican los mensajes.”', f: 'Excelente: la temporada alta define la fecha para tener el piloto de chatbot listo.' },
        { t: '¿Qué presupuesto tiene pensado para este año y qué prefiere: pagar por fases o de una vez?', p: 10, dim: 'presupuesto', r: '“Tengo unos $12 millones para tecnología, pero prefiero empezar por algo pequeño y crecer.”', f: 'Excelente: rango claro y preferencia por fases. Puedes diseñar un piloto acotado.' },
        { t: '¿Cuántos productos manejan, por qué canales venden y qué procesos deben integrarse?', p: 10, dim: 'alcance', r: '“Unos 1.200 productos, tres tiendas e Instagram. Quiero catálogo, inventario, pagos y WhatsApp conectados.”', f: 'Excelente: dimensión real del catálogo y los canales que definen la arquitectura.' },
        { t: 'Le garantizo que con IA duplica sus ventas en un mes y despide a la empleada.', p: 0, dim: null, r: '“Nadie me puede garantizar eso; y no quiero despedir a mi gente.”', f: 'Trampa: promesa falsa y poco empática. La IA asiste y libera tiempo, no reemplaza el criterio.' },
        { t: 'Le hago una página web bonita y con eso resuelve todo.', p: 0, dim: null, r: '“Pero una página no me contesta los 60 mensajes diarios…”', f: 'Trampa: propones un producto que no atiende el dolor principal que la cliente expresó.' }
      ],
      cierre: {
        pregunta: 'Con el caso claro, ¿cuál es el mejor siguiente paso?',
        opciones: [
          { t: 'Proponer un piloto de chatbot de IA sobre su catálogo y políticas, con métricas de tiempo de respuesta y ventas atendidas, y un catálogo web rápido como fase siguiente.', ok: true, f: 'Correcto: se empieza pequeño, medible y conectado al dolor más fuerte; luego se escala.' },
          { t: 'Vender de una vez el paquete completo con IA, chatbot, tienda, inventario y app móvil.', ok: false, f: 'Incorrecto: un alcance enorme para una pyme sin piloto ni presupuesto para todo.' },
          { t: 'Ofrecer un curso de redes sociales para que ella misma conteste.', ok: false, f: 'Incorrecto: no resuelves el problema que ella trajo y minimizas su necesidad.' }
        ]
      }
    }
  ]
};

/* Match Fundaserinco: tableros de parejas para memorizar relaciones del portafolio. */
const match = {
  tableros: [
    {
      id: 'lineas', titulo: 'Líneas y evidencias', icon: 'hub',
      desc: 'Cada línea de solución con su prueba o entregable principal.',
      parejas: [
        { a: 'Telecomunicaciones · TEL-03', b: 'Certificación por punto: Fluke DSX y OTDR' },
        { a: 'Energía y RETIE · PWR-04', b: 'Dictamen de organismo acreditado ONAC' },
        { a: 'CCTV y ciberseguridad · SEC-02', b: 'Prueba cámara a cámara y acta de configuración' },
        { a: 'Software e IA · DEV-05', b: 'Core Web Vitals, OWASP y pruebas E2E' },
        { a: 'Ingeniería civil · CIV-01', b: 'Compresión de cilindros y estudio geotécnico' },
        { a: 'Instalaciones deportivas · ATH-07', b: 'Luxometría en nueve puntos y drenaje' },
        { a: 'Proyectos integrales EPC · EPC-06', b: 'Comisionamiento, SPI y CPI' }
      ]
    },
    {
      id: 'siglas', titulo: 'Siglas y significados', icon: 'translate',
      desc: 'Traduce las siglas técnicas al lenguaje del cliente.',
      parejas: [
        { a: 'RLS', b: 'Filtra filas por usuario o sede en la base de datos' },
        { a: 'HMI', b: 'Consola que ve, alarma y opera con permisos y bitácora' },
        { a: 'PoE', b: 'Lleva energía y datos por el mismo cable de red' },
        { a: 'NVR', b: 'Grabador de video en red' },
        { a: 'ONVIF', b: 'Estándar para que cámaras y NVR de distintas marcas convivan' },
        { a: 'RETIE', b: 'Reglamento Técnico de Instalaciones Eléctricas' },
        { a: 'UAT', b: 'Pruebas de aceptación del usuario antes de producción' },
        { a: 'SLA', b: 'Acuerdo de nivel de servicio y tiempos de respuesta' },
        { a: 'EPC', b: 'Ingeniería, procura y construcción bajo un solo contrato' }
      ]
    },
    {
      id: 'sectores', titulo: 'Sector y su prioridad', icon: 'apartment',
      desc: 'Relaciona cada sector con la necesidad que más se repite.',
      parejas: [
        { a: 'Bodega logística', b: 'CCTV con trazabilidad, accesos y orden operativo' },
        { a: 'Clínica / IPS', b: 'Privacidad de datos de pacientes y control de accesos' },
        { a: 'Colegio', b: 'Protección de menores, control de portería y WiFi' },
        { a: 'Industria / planta', b: 'Continuidad, RETIE vigente y eliminar paradas' },
        { a: 'Alcaldía / entidad pública', b: 'EPC con expediente para interventoría y sin sobrecostos' },
        { a: 'Retail / comercio', b: 'Atención 24/7 con IA, inventario y vender más' },
        { a: 'Finca cafetera', b: 'Operar sin internet, clima y riego con telemetría' },
        { a: 'Club deportivo', b: 'Cancha, iluminación y control de alquileres' }
      ]
    }
  ]
};

module.exports = { detective, match };
