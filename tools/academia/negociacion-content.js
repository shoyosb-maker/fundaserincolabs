'use strict';

/* Salas de negociación: cada sector es un cliente con 5 preguntas y 3 respuestas posibles.
   formato opción: [texto, puntos (10 = excelente, 6 = aceptable, 0 = débil), retroalimentación] */
module.exports = [
  {
    id: 'bodega', nombre: 'Bodega / centro logístico', icono: 'warehouse', color: '#FFB648', avatar: 'constructor',
    empresa: 'Distribuidora Andina', contacto: 'Mauricio Restrepo', cargo: 'Gerente de logística',
    contexto: 'Centro logístico de 5.000 m² con tres muelles, 45 colaboradores y operación nocturna. Han tenido pérdidas de mercancía y no tienen evidencia de lo que pasa en los turnos.',
    dolor: '“Queremos cámaras urgentes y saber quién entra a bodega. Quiero ver todo desde mi celular.”',
    preguntas: [
      {
        q: '“Necesitamos cámaras urgentes. ¿Cuánto vale instalar 30 cámaras?”',
        opciones: [
          ['“Antes de cotizar necesito entender qué quiere grabar y qué incidentes han tenido: ¿qué detalle necesitan, reconocer una persona o leer una placa?”', 10, 'Excelente: calificas antes de cotizar. El alcance y el detalle definen la cámara, la distancia y el presupuesto.'],
          ['“Le mando un rango aproximado de 30 cámaras y luego ajustamos.”', 6, 'Aceptable si aclaras que es un rango orientativo. Te falta conocer el dolor y el detalle que necesita.'],
          ['“Le cotizo 30 cámaras 4K de una vez y listo.”', 0, 'Débil: cotizas sin levantamiento. Después llegan los sobrecostos y las promesas incumplidas.']
        ]
      },
      {
        q: '“Ya hemos tenido pérdidas en el muelle. ¿Cómo sé que las cámaras van a servir?”',
        opciones: [
          ['“Hacemos un mapa de cobertura sobre el plano real, definimos píxeles por metro según la distancia y probamos cámara a cámara con acta. Una cámara 4K lejos no sirve si no está bien instalada.”', 10, 'Excelente: hablas de evidencia y verificación, no de especificaciones sueltas.'],
          ['“Son cámaras 4K de la mejor marca; con eso se ve todo.”', 6, 'Aceptable pero incompleto: resolución no es igual a cobertura ni a prueba.'],
          ['“Pues con cámaras ya se acaba el robo.”', 0, 'Débil: promesa absoluta sin evidencia. Vender miedo o certezas falsas daña la confianza.']
        ]
      },
      {
        q: '“¿Puedo ver las cámaras desde mi celular sin que cualquiera entre?”',
        opciones: [
          ['“Sí: acceso por VPN o por la nube del fabricante con usuario limitado y doble factor. Nunca p?blicamos el grabador directamente en internet; esa es la causa más común de incidentes.”', 10, 'Excelente: seguridad en CCTV y frase de autoridad técnica que el cliente entiende.'],
          ['“Sí, le damos un usuario y contraseña para el celular; lo configuramos.”', 6, 'Aceptable pero falta doble factor y la advertencia de no exponer el NVR.'],
          ['“Claro, le abrimos los puertos del router para que entre desde cualquier lado.”', 0, 'Débil y riesgoso: exponer el grabador a internet es una vulnerabilidad grave.']
        ]
      },
      {
        q: '“También queremos saber quién entra a bodega. ¿Eso es aparte?”',
        opciones: [
          ['“Se integra: control de acceso en muelles y puertas, con roles y trazabilidad junto al video en una sola consola HMI. Un solo responsable y una sola acta.”', 10, 'Excelente: venta cruzada basada en necesidad real y en integración con el Modelo HMI.'],
          ['“Sí, también lo podemos hacer, pero es otro proyecto por separado.”', 6, 'Aceptable, aunque pierdes la oportunidad de mostrar la integración bajo un solo responsable.'],
          ['“No, eso es otro sistema que no manejamos.”', 0, 'Débil: negamos una capacidad real y no conectamos con el dolor de trazabilidad.']
        ]
      },
      {
        q: '“¿Y si se cae internet? ¿Perdemos la grabación?”',
        opciones: [
          ['“No: el NVR sigue grabando localmente; solo se pierde la visualización remota. Además recomendamos UPS y respaldo de configuración: la nube complementa, no reemplaza la grabación local.”', 10, 'Excelente: tranquilidad técnica con explicación clara y la frase “complementa, no reemplaza”.'],
          ['“Tendríamos que revisar el equipo; creo que sí sigue grabando.”', 6, 'Aceptable pero inseguro: muestra duda en un punto básico de la línea.'],
          ['“Sin internet no hay nada que hacer; todo se graba en la nube.”', 0, 'Débil: técnicamente falso y deja al cliente expuesto.']
        ]
      }
    ]
  },
  {
    id: 'clinica', nombre: 'Clínica / IPS', icono: 'local_hospital', color: '#56E5A9', avatar: 'estratega',
    empresa: 'Clínica San Rafael', contacto: 'Dra. Lucía Pardo', cargo: 'Gerente de calidad',
    contexto: 'Dos sedes, 80 colaboradores. Quieren cámaras para seguridad y control de acceso a farmacia y urgencias, pero les preocupa la privacidad de los pacientes y el cumplimiento legal.',
    dolor: '“Queremos tranquilidad, pero no podemos exponer la imagen de los pacientes ni incumplir la ley.”',
    preguntas: [
      {
        q: '“Queremos cámaras en todos los consultorios. ¿Es viable?”',
        opciones: [
          ['“Les recomiendo un mapa de cobertura por zonas, priorizando áreas comunes y accesos. En consultorios hay expectativa de privacidad: si algún espacio es necesario, se justifica la finalidad y se limita el acceso. Todo con aviso de privacidad y retención definida.”', 10, 'Excelente: asesoras con criterio legal y de privacidad, no solo vendes cámaras.'],
          ['“Sí, podemos poner cámaras en todos los consultorios; la ley no lo prohíbe.”', 6, 'Aceptable en lo técnico, pero riesgoso: no adviertes finalidad, aviso ni retención.'],
          ['“Claro, y con audio para escuchar mejor a los pacientes.”', 0, 'Débil: el audio en zonas de pacientes aumenta exponencialmente el riesgo y puede ser dato sensible.']
        ]
      },
      {
        q: '“¿Cómo garantizan que no se filtre la imagen de pacientes?”',
        opciones: [
          ['“Con acceso por roles (quién ve, quién exporta), retención limitada, segmentación de red, auditoría de consultas y respaldo cifrado. La seguridad es un conjunto de controles verificables, no una promesa.”', 10, 'Excelente: hablas de controles verificables y respondes con el marco de ciberseguridad.'],
          ['“Tendrá usuario y contraseña; nadie más va a poder entrar.”', 6, 'Aceptable pero insuficiente: una sola clave compartida no es control por roles.'],
          ['“Eso es imposible de garantizar al 100 %, pero confíe en nosotros.”', 0, 'Débil: honesto a medias, pero no ofreces controles concretos ni evidencia.']
        ]
      },
      {
        q: '“Necesitamos control de acceso a farmacia con huella o rostro. ¿Eso es seguro?”',
        opciones: [
          ['“La huella y el rostro son datos sensibles. Definimos la finalidad, documentamos el consentimiento y el tratamiento, asignamos roles y dejamos trazabilidad de cada acceso. Es seguro si se hace con esa disciplina legal y técnica.”', 10, 'Excelente: reconoces dato sensible, consentimiento, finalidad y trazabilidad.'],
          ['“Sí, es muy seguro; la biometría es lo más moderno.”', 6, 'Aceptable pero te falta la parte legal y de privacidad.'],
          ['“Eso da igual, nadie revisa esos datos.”', 0, 'Débil y riesgoso: minimiza un requisito legal y de confianza.']
        ]
      },
      {
        q: '“Nuestra historia clínica está en Excel y se pierde información entre sedes. ¿Ustedes qué harían?”',
        opciones: [
          ['“Primero entender el flujo actual y qué debe conservarse. Luego proponer un sistema con roles por sede, auditoría de cambios y RLS por fila: cada sede ve solo sus datos aunque alguien manipule un identificador.”', 10, 'Excelente: diagnóstico primero, luego arquitectura segura y RLS explicado en beneficio.'],
          ['“Le hacemos un sistema a medida con IA y listo.”', 6, 'Aceptable en dirección, pero sin diagnóstico ni controles suena a promesa suelta.'],
          ['“Con IA se arregla solo; ella organiza todo.”', 0, 'Débil: la IA no reemplaza un diagnóstico ni arregla datos desordenados sin alcance.']
        ]
      },
      {
        q: '“¿Qué garantía tengo de confidencialidad y cumplimiento legal?”',
        opciones: [
          ['“Firmamos acuerdo de confidencialidad y de tratamiento de datos, entregamos documentación de cumplimiento, pruebas con dos usuarios y dos sedes, y revisión legal cuando el caso lo exige. No sustituimos a su abogado: lo hacemos auditable.”', 10, 'Excelente: evidencia, acuerdo de tratamiento y honestidad sobre el alcance legal.'],
          ['“Cumplimos la Ley 1581 totalmente, puede estar tranquila.”', 6, 'Aceptable como mensaje, pero arriesgado si no muestras cómo se comprueba.'],
          ['“Eso lo ve su abogado; nosotros solo instalamos.”', 0, 'Débil: la privacidad es parte del proyecto, no un anexo que se ignora.']
        ]
      }
    ]
  },
  {
    id: 'colegio', nombre: 'Colegio / institución educativa', icono: 'school', color: '#91CDFF', avatar: 'trazador',
    empresa: 'Colegio Los Andes', contacto: 'Rector Andrés Mejía', cargo: 'Rector',
    contexto: '900 estudiantes, tres porterías, WiFi intermitente y control de visitantes en papel. Urge mejorar seguridad y conectividad, con especial cuidado por los datos de menores.',
    dolor: '“Necesitamos saber quién entra y sale, que la salida de los niños sea segura y que el WiFi aguante; pero no queremos exponer a los menores.”',
    preguntas: [
      {
        q: '“Queremos controlar la salida de los estudiantes y el ingreso de visitantes. ¿Qué recomienda?”',
        opciones: [
          ['“Primero entendamos el flujo: porterías, horarios, quién autoriza recogida. Luego proponemos control de acceso con registro y cámaras en zonas comunes integradas, con un protocolo claro para el personal.”', 10, 'Excelente: diagnóstico del flujo antes de proponer producto.'],
          ['“Le ponemos torniquetes en todas las porterías.”', 6, 'Aceptable como idea, pero sin analizar flujo ni protocolo puede ser incómodo e inseguro para niños pequeños.'],
          ['“Llenamos el colegio de cámaras y listo.”', 0, 'Débil: más cámaras no es más seguridad, y agrava el riesgo de datos de menores.']
        ]
      },
      {
        q: '“¿Se pueden poner cámaras en pasillos donde hay menores?”',
        opciones: [
          ['“Sí, en zonas comunes y con criterio: minimización de datos, aviso visible de videovigilancia, retención limitada, acceso restringido y, cuando aplica, consentimiento verificable del acudiente. Evitamos baños, cambiadores y espacios íntimos.”', 10, 'Excelente: aplicas minimización, aviso, retención y protección reforzada de menores.'],
          ['“Sí, con un aviso en la entrada es suficiente.”', 6, 'Aceptable pero incompleto: falta retención, acceso restringido y consentimiento.'],
          ['“No hay problema, nadie mira esas cámaras.”', 0, 'Débil: minimizas un dato sensible de menores y un riesgo legal serio.']
        ]
      },
      {
        q: '“El WiFi se cae y los profesores no pueden subir notas. ¿Será que faltan routers?”',
        opciones: [
          ['“Hagamos un site survey: medimos cobertura, interferencia y densidad de usuarios. Probablemente el problema es de diseño de red y no de más routers. Luego certificamos por punto y separamos la red de invitados de la administrativa.”', 10, 'Excelente: evitas vender equipos al azar y propones diagnóstico y certificación.'],
          ['“Le ponemos más routers y un repetidor para que llegue mejor.”', 6, 'Aceptable como parche, pero sin análisis puede empeorar la interferencia.'],
          ['“Con WiFi 7 se arregla todo.”', 0, 'Débil: tecnología de moda sin diagnóstico.']
        ]
      },
      {
        q: '“¿Esto lo puede hacer una fundación? Quiero ver respaldo.”',
        opciones: [
          ['“Somos una fundación ESAL con objeto social amplio en educación y TIC; su naturaleza habilita convenios y alianzas. Le compartimos registro y representación legal, y si hace falta una especialidad puntual trabajamos con un aliado que lo decimos desde el principio.”', 10, 'Excelente: explicas la fundación como habilitadora y ofreces evidencia verificable.'],
          ['“Sí, somos expertos en tecnología.”', 6, 'Aceptable pero no responde la preocupación de fondo.'],
          ['“Somos una fundación sin ánimo de lucro, eso no importa.”', 0, 'Débil: desperdicias la oportunidad de usar el argumento de integración.']
        ]
      },
      {
        q: '“El rector quiere ver las cámaras en su celular, pero solo el rector.”',
        opciones: [
          ['“Configuramos roles: el rector ve lo que le corresponde y nadie más. Acceso por VPN o nube con doble factor, nunca el grabador expuesto a internet. Y cada consulta queda registrada.”', 10, 'Excelente: permisos, seguridad remota y auditoría.'],
          ['“Sí, le compartimos la clave del administrador y ya.”', 0, 'Débil: la clave compartida elimina el control y la trazabilidad.'],
          ['“Se puede crear un usuario para el rector, aunque no sé si solo vea lo suyo.”', 6, 'Aceptable si lo confirmas con el equipo técnico antes de prometerlo.']
        ]
      }
    ]
  },
  {
    id: 'industria', nombre: 'Industria / planta de producción', icono: 'precision_manufacturing', color: '#FFB598', avatar: 'constructor',
    empresa: 'Plásticos del Otún', contacto: 'Ing. Jorge Salazar', cargo: 'Jefe de planta',
    contexto: 'Planta que opera 24 horas, 60 colaboradores. Tuvieron un paro por un tablero recalentado, la certificación RETIE está vencida y conviven PLC y alarmas de varias marcas.',
    dolor: '“Quiero cero paradas, cumplir RETIE y ver toda la planta en un solo tablero; pero no quiero frenar producción.”',
    preguntas: [
      {
        q: '“Tuvimos un paro por un tablero recalentado. ¿Qué hacemos?”',
        opciones: [
          ['“Hagamos una revisión previa: termografía bajo carga, protecci?nes, puesta a tierra y estado de la instalación. Le entregamos hallazgos priorizados y un plan de corrección antes de intervenir.”', 10, 'Excelente: diagnosticas con evidencia y no vendes una solución a ciegas.'],
          ['“Le cambiamos el tablero completo por uno nuevo.”', 6, 'Aceptable como posible solución, pero sin diagnóstico puedes cambiar lo que no falla o dejar la causa.'],
          ['“Le vendo un UPS y se acaban los problemas.”', 0, 'Débil: el UPS no resuelve sobrecalentamiento ni protecci?nes deficientes.']
        ]
      },
      {
        q: '“¿Cómo sé que mi instalación eléctrica está certificada?”',
        opciones: [
          ['“El dictamen RETIE lo emite un organismo de inspección acreditado por ONAC, distinto de quien instaló. Nosotros revisamos, corregimos hallazgos y acompañamos la inspección; el certificado responde por lo que se midió en sitio.”', 10, 'Excelente: precisión normativa y honestidad sobre quién emite.'],
          ['“Nosotros le damos el certificado RETIE.”', 0, 'Débil: es falso; no somos organismo acreditado para emitirlo.'],
          ['“Eso es obligatorio, pero en la práctica nadie lo revisa.”', 0, 'Débil: invita a incumplir y nos expone como empresa.']
        ]
      },
      {
        q: '“Tenemos PLC de varias marcas y alarmas por todos lados. ¿Se puede unificar?”',
        opciones: [
          ['“Sí, con el Modelo HMI: inventario de puntos y tags, matriz de alarmas y roles, protocolos abiertos (Modbus, OPC-UA, MQTT, BACnet), gateway local para operar aunque falle internet. Primero un inventario, luego un piloto.”', 10, 'Excelente: hablas el idioma del jefe de planta y explicas el modelo sin siglas vacías.'],
          ['“Sí, le instalamos un SCADA y listo.”', 6, 'Aceptable como referencia, pero sin modelo de integración ni etapa piloto.'],
          ['“Hay que cambiar todos los PLC por una sola marca.”', 0, 'Débil: encierra al cliente en un fabricante y aumenta el costo sin justificación.']
        ]
      },
      {
        q: '“¿Podemos empezar con algo pequeño sin frenar producción?”',
        opciones: [
          ['“Sí: piloto en un solo sistema crítico, por etapas, con pruebas en sitio y acta. Cada etapa cierra un entregable verificable; con el piloto operando escalamos a las demás líneas.”', 10, 'Excelente: hoja de ruta realista del Modelo HMI.'],
          ['“Sí, en un mes montamos toda la planta.”', 6, 'Aceptable como aspiración, pero un plazo así sin levantamiento se convierte en promesa incumplida.'],
          ['“Primero hay que parar la planta una semana completa.”', 0, 'Débil: frena la venta sin necesidad.']
        ]
      },
      {
        q: '“Si metemos IA, ¿cómo garantizan que no tome una decisión peligrosa?”',
        opciones: [
          ['“La IA resume incidentes y propone procedimientos; no manda sobre equipos. Los mandos críticos exigen rol autorizado, interbloqueo y doble confirmación, y cada acción queda en bitácora.”', 10, 'Excelente: separas asistencia de control y explicas las salvaguardas.'],
          ['“La IA solo muestra información, no hace nada.”', 6, 'Aceptable, pero subestima la capacidad del modelo HMI y de la asistencia.'],
          ['“La IA controla todo automáticamente y aprende sola.”', 0, 'Débil: genera miedo o falsas expectativas; nada más lejos de las reglas de seguridad.']
        ]
      }
    ]
  },
  {
    id: 'alcaldia', nombre: 'Alcaldía / entidad pública', icono: 'account_balance', color: '#A5B4FC', avatar: 'estratega',
    empresa: 'Alcaldía de Santa Rosa', contacto: 'Diego Ospina', cargo: 'Secretario de Infraestructura',
    contexto: 'Proyecto para un parque recreativo: cancha sintética, alumbrado, cerramiento, red y cámaras. Presupuesto oficial ajustado y cronograma que debe cerrar dentro del período.',
    dolor: '“Necesito un solo responsable que ejecute y responda, con documentos para interventoría y sin sobrecostos.”',
    preguntas: [
      {
        q: '“¿Qué documentos tienen para revisar la viabilidad en el proceso?”',
        opciones: [
          ['“Le compartimos existencia y representación legal, RUT, registro en Cámara de Comercio y pólizas vigentes. Revisamos los pliegos y requisitos con nuestra área jurídica y le decimos con claridad qué cumplimos y qué no.”', 10, 'Excelente: respondes con evidencia y sin prometer lo que no está confirmado.'],
          ['“Tenemos mucha experiencia, confíe en nosotros.”', 6, 'Aceptable como mensaje, pero un funcionario público necesita documentos verificables.'],
          ['“No necesita documentos; le podemos entregar directo.”', 0, 'Débil y riesgoso: ignora las reglas de contratación pública.']
        ]
      },
      {
        q: '“El proyecto necesita cancha, iluminación, cerramiento y red. ¿Quién responde si algo falla?”',
        opciones: [
          ['“Fundaserinco, como gerente de proyecto EPC: un solo contrato, un solo cronograma y una sola acta. Las especialidades de aliados se declaran desde el principio y todos entregan al mismo Modelo HMI.”', 10, 'Excelente: respondes con el valor central del modelo EPC y transparencia de aliados.'],
          ['“Cada proveedor responde por su parte; nosotros coordinamos.”', 6, 'Aceptable, pero pierdes el diferencial de un solo responsable.'],
          ['“Que el municipio coordine a los contratistas.”', 0, 'Débil: le devuelves el problema al cliente.']
        ]
      },
      {
        q: '“¿Qué evidencia nos entregan para el acta y la interventoría?”',
        opciones: [
          ['“Un dossier con planos as-built, memorias, certificados de materiales, ensayos de laboratorio, dictamen RETIE del organismo acreditado, pruebas y actas por etapa, más pólizas y manuales. La interventoría recibe el expediente completo.”', 10, 'Excelente: hablas el idioma del expediente público y de la interventoría.'],
          ['“Le entregamos fotos y la factura.”', 6, 'Aceptable como mínimo, pero no satisface una interventoría técnica.'],
          ['“Confíe en nosotros; todo queda bien hecho.”', 0, 'Débil: sin evidencia no hay acta ni tranquilidad para el funcionario.']
        ]
      },
      {
        q: '“¿Pueden ajustarse al presupuesto oficial y al cronograma?”',
        opciones: [
          ['“Analizamos el alcance y el presupuesto con el equipo técnico: priorizamos fases, revisamos cantidades y proponemos la mejor alternativa sin sacrificar normas ni pruebas. Cualquier cambio se documenta con orden escrita.”', 10, 'Excelente: negocias alcance con rigor, sin prometer descuentos ni sacrificar calidad.'],
          ['“Le bajamos el precio un 20 % para ganar el proceso.”', 0, 'Débil: descuento improvisado y riesgo de incumplir el alcance.'],
          ['“Sí, hacemos lo que sea por ese valor.”', 0, 'Débil: promesa imprudente que después se convierte en sobrecostos o en incumplimiento.']
        ]
      },
      {
        q: '“¿Cómo evitan sobrecostos y cambios eternos?”',
        opciones: [
          ['“Alcance y exclusiones por escrito, matriz de riesgos, órdenes de cambio que declaran impacto en plazo y costo antes de ejecutar, e informes con SPI, CPI y curva S. Así usted puede defender cada decisión ante la interventoría.”', 10, 'Excelente: control de cambios y valor ganado explicados en beneficio del funcionario.'],
          ['“Todo está incluido; no habrá cambios.”', 6, 'Aceptable como intención, pero sin mecanismo de control suena ingenuo en obra pública.'],
          ['“Los cambios los vemos después.”', 0, 'Débil: así nacen los sobrecostos y los pleitos.']
        ]
      }
    ]
  },
  {
    id: 'retail', nombre: 'Retail / comercio', icono: 'storefront', color: '#F48A56', avatar: 'nucleo',
    empresa: 'Almacenes El Faro', contacto: 'Marta Cárdenas', cargo: 'Propietaria',
    contexto: 'Tres tiendas de ropa y accesorios, 12 empleados. Tiene hurtos, inventario desordenado y el WhatsApp de la tienda saturado de preguntas repetidas; quiere vender por internet sin contratar más gente.',
    dolor: '“Quiero vender más, no perder mercancía y que alguien conteste a toda hora sin volverme loca.”',
    preguntas: [
      {
        q: '“Quiero vender por Instagram y WhatsApp, pero me escriben a toda hora y no doy abasto.”',
        opciones: [
          ['“Cuénteme cuántos mensajes recibe al día y qué preguntan siempre. Con eso le propongo un chatbot de IA que responde con su catálogo y sus políticas, agenda y pasa a una persona lo que necesita criterio. Lo medimos con un piloto.”', 10, 'Excelente: diagnosticas volumen y preguntas, propones IA con límites y métrica.'],
          ['“Le hago una página web bonita y listo.”', 6, 'Aceptable, pero no resuelve la saturación de mensajes que es el dolor principal.'],
          ['“Con IA todo se responde solo; puede despedir a la empleada.”', 0, 'Débil: promesa exagerada y poco empática; la IA asiste, no reemplaza el criterio.']
        ]
      },
      {
        q: '“¿Cuánto vale? Necesito algo económico.”',
        opciones: [
          ['“Le doy un rango orientativo del estimador después de tres preguntas: qué quiere vender, cuántos productos y qué necesita atender primero. Luego empezamos con un piloto acotado y crecemos con resultados.”', 10, 'Excelente: rango honesto con alcance y fases, sin comprometer precio final.'],
          ['“Le sale desde $500.000 y después miramos.”', 0, 'Débil: precio inventado sin alcance que después no se puede sostener.'],
          ['“Es caro, pero vale la pena; la calidad se paga.”', 6, 'Aceptable en discurso, pero no responde con un rango ni con alternativas.']
        ]
      },
      {
        q: '“¿Cómo sé que me van a comprar por la web?”',
        opciones: [
          ['“No le voy a prometer ventas. Le entrego una página rápida y accesible, catálogo claro, pagos y WhatsApp conectados, analítica de conversión y pruebas antes de p?blicar. Medimos visitas, consultas y ventas para decidir con datos.”', 10, 'Excelente: honestidad total sobre lo que se puede garantizar y foco en medir.'],
          ['“Con la página las ventas suben solas.”', 0, 'Débil: promesa que no se puede cumplir.'],
          ['“Le garantizo que duplica sus ventas en un mes.”', 0, 'Débil: garantía falsa; viola las reglas de verdad verificable.']
        ]
      },
      {
        q: '“En las tiendas se pierden cosas y no sé si es hurto o error de inventario.”',
        opciones: [
          ['“Primero: cámaras con buena cobertura en caja y probadores autorizados, control de acceso donde aplique y un sistema de inventario que registre entradas y salidas. Lo integramos para que usted compare lo que vende, lo que tiene y lo que grabó.”', 10, 'Excelente: combinas líneas (CCTV + inventario/ERP) según el dolor real.'],
          ['“Ponga cámaras y revisa a sus empleados.”', 0, 'Débil: acusa sin datos y no resuelve el inventario.'],
          ['“Le instalamos cámaras con analítica; eso le dice exactamente qué pasa.”', 6, 'Aceptable como parte de la solución, pero no indagas el inventario ni el proceso.']
        ]
      },
      {
        q: '“¿En cuánto tiempo lo tendría funcionando?”',
        opciones: [
          ['“Depende del alcance: un chatbot básico o una página pueden estar en pocas semanas; un sistema con inventario e integraciones toma más. En la propuesta le damos cronograma por etapas y empezamos por lo que más le duele.”', 10, 'Excelente: plazos por etapa y foco en el piloto.'],
          ['“En una semana está listo.”', 0, 'Débil: promesa imposible que destruye la confianza.'],
          ['“Como en dos o tres meses, más o menos.”', 6, 'Aceptable como orientación, pero suena improvisado; mejor con fases y levantamiento.']
        ]
      }
    ]
  },
  {
    id: 'finca', nombre: 'Finca cafetera / agroindustria', icono: 'agriculture', color: '#86EFAC', avatar: 'constructor',
    empresa: 'Hacienda La Esperanza', contacto: 'Gabriel Marín', cargo: 'Propietario',
    contexto: '40 hectáreas de café, beneficio y bodega. Riega y controla clima de forma manual, tiene conectividad irregular y ha sufrido robos en la bodega.',
    dolor: '“Quiero tecnificar sin volverme esclavo de la tecnología; y aquí el internet va y viene.”',
    preguntas: [
      {
        q: '“Quiero medir el clima y automatizar el riego, pero no sé si eso es para mi finca.”',
        opciones: [
          ['“Empecemos por lo que le cuesta hoy decidir a ojo: heladas, déficit de agua, horas de riego. Le muestro un gemelo digital de invernadero que construimos como muestra, y luego definimos un piloto con pocas variables y un tablero claro.”', 10, 'Excelente: conectas con el dolor, aclaras que es una muestra y propones piloto.'],
          ['“Sí, es fácil: le instalamos sensores y listo.”', 6, 'Aceptable como entusiasmo, pero sin diagnóstico ni alcance.'],
          ['“Eso es solo para grandes empresas.”', 0, 'Débil: descartas al cliente sin preguntar.']
        ]
      },
      {
        q: '“¿Y si no hay internet en la finca?”',
        opciones: [
          ['“El gateway local lee los sensores y opera el riego en sitio; guarda los eventos y sincroniza cuando vuelve la señal. La nube es un canal de supervisión, no la única forma de operar. Si la conectividad es mala, revisamos alternativas de red o radioenlace.”', 10, 'Excelente: explicas el modo offline del Modelo HMI, diferencial claro.'],
          ['“Necesitaría contratar buen internet; sin eso no se puede.”', 6, 'Aceptable como preocupación real, pero no explicas la capacidad offline.'],
          ['“Sin internet no funciona nada.”', 0, 'Débil y falso para nuestro modelo: el gateway sostiene la operación local.']
        ]
      },
      {
        q: '“¿Cómo protejo la bodega de café y el beneficio?”',
        opciones: [
          ['“Cámaras con analítica en accesos y bodega, control de acceso, UPS para equipos críticos y monitoreo remoto seguro por VPN o nube con doble factor. Si el suministro es inestable, revisamos energía y protecci?nes.”', 10, 'Excelente: integras CCTV, acceso, energía y conectividad según el contexto.'],
          ['“Le ponemos cámaras y un celular para que las vea.”', 6, 'Aceptable como base, pero sin seguridad remota ni energía se queda corto.'],
          ['“Contrate un vigilante, es más barato.”', 0, 'Débil: menosprecias la solución y no exploras su necesidad.']
        ]
      },
      {
        q: '“¿Cuánto se demora y cuánto cuesta?”',
        opciones: [
          ['“Le doy un rango orientativo con el estimador, pero el valor real sale del levantamiento en la finca: cuántas variables, cuántos puntos y cómo está la conectividad. Luego organizamos por fases para que vea resultados temprano.”', 10, 'Excelente: rango transparente, levantamiento y fases.'],
          ['“Cuesta $3 millones y se demora dos semanas.”', 0, 'Débil: número al aire sin alcance.'],
          ['“Muy poquito y muy rápido, no se preocupe.”', 0, 'Débil: informalidad que resta credibilidad.']
        ]
      },
      {
        q: '“¿Y eso de la IA para qué me sirve en el campo?”',
        opciones: [
          ['“Le ayuda a leer datos y alertas: resúmenes de lo que pasó con clima y riego, avisos cuando una variable pasa el umbral y un asistente que responde con sus protocolos de cultivo. No reemplaza su experiencia: le ahorra tiempo y le da información para decidir.”', 10, 'Excelente: IA aterrizada al agro, con límites y respeto por la experiencia del caficultor.'],
          ['“La IA le predice el futuro y le dice cuánto va a cosechar.”', 0, 'Débil: promesa exagerada e imposible.'],
          ['“Es tecnología de moda; se la instalamos y ya.”', 0, 'Débil: no vendes valor, vendes moda.']
        ]
      }
    ]
  },
  {
    id: 'club', nombre: 'Club deportivo / escenario', icono: 'sports_soccer', color: '#6EE7B7', avatar: 'trazador',
    empresa: 'Club Deportivo Risaralda', contacto: 'Hernán Gómez', cargo: 'Gerente general',
    contexto: 'Cancha sintética de 8 años con drenaje deficiente, iluminación insuficiente para torneos nocturnos y control de alquileres en cuaderno. Quieren aumentar ingresos con torneos.',
    dolor: '“La cancha se inunda, en la noche no se ve bien y no sé cuánto gano ni quién entra a alquilar.”',
    preguntas: [
      {
        q: '“La cancha se inunda y se ve mal en la noche. Quiero cambiar el gramado.”',
        opciones: [
          ['“Cambiar la grama sin revisar la base y el drenaje es repetir el problema. Hacemos diseño y topografía, ensayo de infiltración (≥ 60 mm/h) y proponemos base, drenaje y superficie como un solo proyecto. La luz se mide aparte con luxometría.”', 10, 'Excelente: evitas vender grama por vender y aplicas el criterio técnico de la línea ATH-07.'],
          ['“Sí, le cambiamos el gramado y queda nuevo.”', 6, 'Aceptable como idea, pero si la base y el drenaje están mal, vuelve a inundarse.'],
          ['“Solo necesita más iluminación.”', 0, 'Débil: no atiende el dolor principal ni la causa.']
        ]
      },
      {
        q: '“¿Cuánta luz necesito para torneos nocturnos?”',
        opciones: [
          ['“La referencia es 500 lux para competencia, 750 o más si hay transmisión por TV, con uniformidad U1 ≥ 0,6 y U2 ≥ 0,7. Lo verificamos con luxometría en nueve puntos, no con promesas.”', 10, 'Excelente: cifras correctas, uniformidad y verificación.'],
          ['“Le ponemos reflectores LED potentes y ya se verá.”', 6, 'Aceptable, pero falta el nivel, la uniformidad y la medición.'],
          ['“Con 100 lux alcanza para todo.”', 0, 'Débil: nivel muy por debajo de competencia.']
        ]
      },
      {
        q: '“¿La cancha va a cumplir estándar FIFA?”',
        opciones: [
          ['“Le explico con precisión: hay programas FIFA Quality y Quality Pro y ensayos EN 15330-1. La garantía del fabricante y los ensayos de la superficie van separados de la mano de obra. Lo que prometemos es cumplir especificaciones y demostrarlo con ensayos; no inventamos certificados.”', 10, 'Excelente: precisión, límites honestos y foco en ensayos.'],
          ['“Sí, le garantizo certificación FIFA.”', 0, 'Débil: prometes una certificación cuya potestad no tienes.'],
          ['“Todas las canchas sintéticas son iguales.”', 0, 'Débil: demuestra desconocimiento técnico.']
        ]
      },
      {
        q: '“También quiero controlar quién entra y cobrar alquileres.”',
        opciones: [
          ['“Lo integramos en un solo sistema: control de acceso, reservas y taquilla en la misma consola HMI, con roles para administrador y recepción y bitácora de cada movimiento. Así usted ve ocupación e ingresos en un tablero.”', 10, 'Excelente: venta cruzada con EPC/HMI orientada al ingreso del club.'],
          ['“Le hacemos una app de reservas.”', 6, 'Aceptable, pero no mencionas acceso ni integración con taquilla.'],
          ['“Contrate un vigilante y lleve el cuaderno.”', 0, 'Débil: no aportas valor.']
        ]
      },
      {
        q: '“¿Quién me responde si algo falla en la obra?”',
        opciones: [
          ['“Fundaserinco, con un solo contrato y una gerencia de proyecto EPC. Cada etapa cierra con pruebas y acta; al final recibe póliza de estabilidad, manual de mantenimiento y línea de soporte. Los aliados que participen se declaran desde el principio.”', 10, 'Excelente: transmites el valor EPC con transparencia y evidencia.'],
          ['“El fabricante de la grama; nosotros solo la instalamos.”', 6, 'Aceptable como límite, pero diluyes la responsabilidad que el cliente busca.'],
          ['“Cada uno responde por lo suyo.”', 0, 'Débil: justo lo que el cliente quiere evitar.']
        ]
      }
    ]
  }
];
