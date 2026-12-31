---
id: MAT-CAP-04
orden: 4
titulo: Glosario técnico: infraestructura, energía, obra y normativa
categoria: Capacitación
tipo: guia
resumen: Glosario de CCTV, redes, energía, ingeniería civil, proyectos EPC y normativa, con traducción comercial para la conversación.
etiquetas: glosario, cctv, retie, redes, nsr-10, epc, norma, infraestructura
fijado: false
---
# Glosario técnico · Infraestructura, energía, obra y normativa

Dominar estos términos no te convierte en ingeniero: te permite **hacer mejores preguntas** y entender al equipo técnico. Si un término tiene sigla, aprende primero la traducción comercial.

## A. CCTV, seguridad electrónica y control de acceso

- **CCTV:** circuito cerrado de televisión. Sistema de cámaras y grabación para monitoreo y evidencia. *En reunión:* “Cámaras con grabación y acceso controlado.”
- **Cámara IP:** cámara conectada por red (Ethernet/WiFi) que entrega video digital. *En reunión:* “Más resolución, analítica y acceso remoto seguro.”
- **Cámara análoga / HD analógica:** usa cable coaxial; útil para renovar instalaciones existentes sin obra. *En reunión:* “Si ya tiene cableado, se puede actualizar sin romper todo.”
- **NVR / DVR:** grabador de video en red / grabador digital; almacena las grabaciones. *En reunión:* “La caja donde quedan grabados los días de video.”
- **ONVIF (S/T):** estándar de interoperabilidad entre cámaras y grabadores de distintas marcas. *En reunión:* “Que los equipos se entiendan aunque sean de marcas diferentes.”
- **Resolución (MP / 1080p / 4K):** cantidad de píxeles; de 2 MP (1080p) a 8 MP (4K) según cuánto detalle se necesite. *En reunión:* “A más resolución, más cerca o más nitidez para reconocer.”
- **Píxeles por metro (PPM):** criterio para saber si la cámara alcanza para identificar personas, placas o solo ver movimiento. *En reunión:* “La distancia define si sirve para reconocer o solo para disuadir.”
- **Bitrate:** cantidad de datos por segundo que consume el video; define cuánto ocupa y cuánto dura la grabación. *En reunión:* “Cuánto pesa el video para calcular días de grabación.”
- **H.265 / H.265+:** códecs de compresión más eficientes que H.264; permiten más días de grabación o mejor calidad con el mismo disco. *En reunión:* “Comprime mejor: más días de video sin comprar más disco.”
- **FPS (fotogramas por segundo):** fluidez del video. *En reunión:* “Más fps, más fluido y más peso.”
- **Analítica de video:** funciones que interpretan la imagen (detección de intrusión, cruce de línea, conteo de personas, aglomeraciones). *En reunión:* “La cámara no solo graba: avisa cuando pasa algo relevante.”
- **IR / visión nocturna:** iluminación infrarroja para ver en oscuridad.
- **Retención de video:** días que se conservan las grabaciones (comercial: 15 a 30 días según política y ley). *En reunión:* “Definimos cuántos días guardar, ni más ni menos de lo necesario.”
- **PoE (Power over Ethernet):** la red lleva energía y datos por el mismo cable. Estándares: 802.3af (15,4 W), at (30 W), bt (90 W). *En reunión:* “Un solo cable alimenta y conecta la cámara.”
- **Presupuesto de potencia PoE:** suma de watts de todos los equipos contra la capacidad del switch. *En reunión:* “Calculamos la energía antes de prometer.”
- **Control de acceso:** sistemas que autorizan o niegan el paso (tarjeta, PIN, huella, rostro, torniquete). *En reunión:* “Quién entra, cuándo y por dónde, con registro.”
- **Biometría:** reconocimiento por huella, rostro o iris; dato sensible. *En reunión:* “Es dato sensible: exige más cuidado legal y técnico.”
- **Torniquete / barrera:** dispositivo físico de control de acceso.
- **Alarma de intrusión / perimetría:** sensores que detectan intento de entrada; incluyen puertas, ventanas, muros, patio. *En reunión:* “Detectar antes de que entren.”
- **Botón de pánico:** activación manual de emergencia.
- **UPS:** respaldo de energía para equipos críticos. *En reunión:* “Si se va la luz, los equipos siguen un tiempo.”
- **Monitoreo remoto:** visualización y notificación a distancia; se recomienda por VPN o nube del fabricante con usuario limitado y doble factor. Publicar el NVR en internet es la causa más común de incidentes.
- **VPN:** túnel cifrado para acceder a una red interna de forma segura.
- **Segmentación de red:** separar la red de cámaras de la red corporativa para limitar daños. *En reunión:* “Si algo pasa en una parte, no se lleva toda la red.”
- **Grabación local:** el NVR graba aunque falle internet; la nube complementa, no reemplaza. *En reunión:* “La nube la complementa, no la reemplaza.”

## B. Telecomunicaciones y redes

- **Cableado estructurado:** instalación organizada de cableado de datos con normas, rotulado y certificación.
- **Cat 6 / Cat 6A:** categorías de cable de cobre. Cat 6 (250 MHz) hasta 55 m en 10G; Cat 6A (500 MHz) hasta 100 m. *En reunión:* “6A si quiere 10G, PoE++ o una instalación que dure más de una década.”
- **Fibra óptica:** transmisión por luz; muy alta velocidad y distancia. OM4 multimodo dentro del edificio; OS2 monomodo entre sedes.
- **OTDR:** equipo que mide pérdidas y reflejos en fibra óptica. *En reunión:* “El certificado de cada enlace de fibra.”
- **Certificador Fluke DSX-8000:** equipo de campo que mide cada punto de red contra la norma.
- **NEXT:** interferencia entre pares del mismo cable; uno de los parámetros que se certifican.
- **Return loss / atenuación:** pérdida y reflejos que se miden en un enlace.
- **Patch panel / rack:** panel de conexiones y gabinete que organiza la red. Rotulado según TIA-606-C.
- **Site survey:** levantamiento previo de rutas, distancias y obstáculos. *En reunión:* “Medimos antes de cotizar un solo metro.”
- **WiFi 6 / WiFi 6E:** estándares 802.11ax en 2,4 y 5 GHz / extensión en 6 GHz. *En reunión:* “6E cuando hay alta densidad de equipos y compatibilidad; si no, WiFi 6 en 5 GHz.”
- **Heatmap:** mapa de calor de cobertura WiFi. *En reunión:* “Le mostramos dónde hay señal real, no prometida.”
- **VLAN:** red lógica separada dentro del mismo físico (invitados, cámaras, oficina).
- **Telefonía IP / SIP:** voz sobre la red mediante el protocolo SIP. *En reunión:* “Telefonía por la red, con más control y menos costo.”
- **Certificado por punto:** informe que prueba que cada punto de red cumple la norma. *En reunión:* “Sin certificado por punto no hay red entregada.”

## C. Energía eléctrica y RETIE

- **RETIE:** Reglamento Técnico de Instalaciones Eléctricas; obligatorio en instalación nueva o ampliada, con revalidación periódica (según resolución y tipo).
- **ONAC:** Organismo Nacional de Acreditación de Colombia; los certificados RETIE los emite un organismo acreditado por ONAC. *En reunión:* “El dictamen no lo firma quien instaló: lo firma un tercero acreditado.”
- **NTC 2050:** Código Eléctrico Colombiano (diseño, cálculos y protecciones).
- **NTC 4552 / RETILAP:** protección contra descargas atmosféricas / reglamento de iluminación y alumbrado público.
- **SPT (sistema de puesta a tierra):** red de electrodos que drena corrientes de falla. Referencia práctica ≤ 25 Ω, medida con telurómetro. *En reunión:* “Sin buena puesta a tierra, las protecciones no actúan como deben.”
- **Telurómetro / megóhmetro:** instrumentos para medir resistencia de tierra / aislamiento (≥ 1 MΩ en instalación nueva).
- **Diferencial (30 mA):** protección contra choque eléctrico en tomas de uso general; se prueba su disparo.
- **Acometida / tablero / subestación:** entrada de la energía / centro de distribución de circuitos / transformación de media a baja tensión.
- **Baja y media tensión:** < 1 kV y 1 a 57,5 kV.
- **Diagrama unifilar:** esquema de una línea con acometida, tableros, protecciones y circuitos.
- **Memoria de cálculo:** documento con cargas, regulación y calibres que justifica el diseño.
- **Termografía:** cámara térmica que detecta puntos calientes en tableros y conexiones.
- **Factor de potencia:** relación entre potencia útil y aparente; afecta multas y capacidad instalada.
- **Grado IP / IK:** protección contra agua y polvo / contra impactos mecánicos (IEC 60529).
- **THHN:** tipo de conductor eléctrico muy usado en tubería.

## D. Ingeniería civil, suelos y obra

- **NSR-10:** Reglamento Colombiano de Construcción Sismo Resistente. El Título H exige estudio geotécnico antes del diseño estructural.
- **AIS-100:** norma sismorresistente de la Asociación Colombiana de Ingeniería Sísmica.
- **Estudio de suelos / geotecnia:** sondeos, perfil estratigráfico y recomendación de cimentación. *En reunión:* “Antes de calcular, se conoce el terreno.”
- **Sondeo / granulometría / límites:** ensayos para caracterizar el suelo.
- **f'c (MPa):** resistencia a la compresión del concreto (21 a 42 MPa según el elemento). Se comprueba con cilindros (NTC 673).
- **Acero Grado 60 (420 MPa):** refuerzo estructural; se exige certificado de calidad y trazabilidad de colada.
- **Proctor modificado / cono de arena (NTC 1667):** ensayo de compactación de llenos y sub-base (≥ 95 %).
- **Recubrimiento:** capa de concreto que protege el acero (40 a 50 mm según exposición).
- **Patología estructural:** grietas, asentamientos, corrosión; se diagnostica antes de intervenir.
- **Reforzamiento estructural:** intervención para aumentar capacidad o cambiar uso.
- **Interventoría:** vigilancia técnica y administrativa de la obra en nombre del cliente. **Dirección de obra:** quien ejecuta y controla en nombre del constructor. *En reunión:* “La interventoría vigila por usted; la dirección ejecuta.”
- **APU (análisis de precios unitarios):** descomposición del costo de cada actividad (materiales, mano de obra, herramienta).
- **Matrícula profesional:** registro del ingeniero firmante; las memorias y planos se entregan firmados con responsabilidad identificada.
- **Curaduría:** entidad que aprueba licencias de construcción.
- **INVÍAS:** especificaciones de obra vial; **Ley 80 y Ley 1474:** contratación estatal e interventoría cuando el proyecto es público.

## E. Proyectos integrales, EPC y gestión

- **EPC (Engineering, Procurement, Construction):** ingeniería, procura y construcción bajo un solo contrato y responsable.
- **Llave en mano:** el cliente recibe el proyecto funcionando, con una sola acta de entrega y el dossier completo. *En reunión:* “Usted no persigue cinco proveedores que se echan la culpa; responde uno.”
- **Alcance y exclusiones:** lista de lo que se incluye y lo que no, con cantidades. Evita sobrecostos y reclamos.
- **Cronograma / ruta crítica:** fechas y actividades que no pueden atrasarse sin mover todo el proyecto.
- **Curva S:** gráfica de avance planificado vs. real en el tiempo.
- **EVM / valor ganado:** método que compara valor planificado, costo real y avance. **SPI:** eficiencia del cronograma. **CPI:** eficiencia del costo.
- **Matriz de riesgos:** riesgo con probabilidad, impacto y responsable.
- **Procura:** compras y suministros con homologación de proveedores.
- **Comisionamiento (Cx):** pruebas interdisciplinarias que demuestran que el sistema completo funciona como se diseñó.
- **Orden de cambio:** documento escrito que declara impacto en plazo y costo antes de ejecutar cualquier cambio. *En reunión:* “Sin orden de cambio escrita, el cambio no existe.”
- **Dossier de calidad / acta:** carpeta con certificados, pruebas, planos as-built y recibo formal a satisfacción.
- **Póliza de estabilidad:** garantía de la obra o entrega por un plazo definido, separada de la garantía de equipos y de mano de obra.
- **ISO 21500:2021 / PMBOK 7 y 8:** estándares de dirección de proyectos.
- **SPI / CPI en ventas:** no aplican; no los uses fuera de contexto técnico.

## F. Instalaciones deportivas

- **FIFA Quality / Quality Pro:** programas de certificación de césped artificial para uso recreativo o de competencia.
- **EN 15330-1:2013:** ensayos de superficies sintéticas (absorción de impactos, deformación vertical, resistencia a la rotación).
- **World Athletics / ITF:** certificaciones de pistas de atletismo / reconocimiento de canchas de tenis.
- **Luxometría:** medición de iluminación en nueve puntos. Referencias: 200 lux recreativo, 500 lux competencia, 750+ para TV. **Uniformidad U1 ≥ 0,6 y U2 ≥ 0,7.**
- **Infiltración / drenaje:** capacidad de evacuar agua (≥ 60 mm/h en el ensayo). *En reunión:* “Si no drena, la cancha se inutiliza.”
- **Grama sintética 40 a 60 mm:** altura de fibra; con o sin relleno de caucho según uso.
- **Cerramiento / malla 45×45 mm:** estructura perimetral con postes cada 3 m.
- **Pendiente 0,5 a 1 %:** inclinación para evacuación de agua.

## G. Institucional y contractual

- **ESAL:** entidad sin ánimo de lucro. *En reunión:* “Somos una fundación; eso habilita el objeto social amplio y la integración de disciplinas.”
- **Objeto social:** actividades que la entidad puede desarrollar por estatutos (TIC, hábitat, deporte, medio ambiente, emprendimiento, etc.).
- **Consorcio / unión temporal:** figuras para ejecutar proyectos en conjunto con otra entidad; los estatutos lo habilitan.
- **Convenio:** acuerdo formal con otra entidad para cooperar o ejecutar un proyecto.
- **RUT / Cámara de Comercio / matrícula:** documentos de existencia y representación legal que se entregan en procesos de contratación.
- **Póliza de cumplimiento:** garantía que respalda el cumplimiento de un contrato; se coordina con el área jurídica.

## Materiales relacionados

- **MAT-CAP-03 ? Glosario técnico: software, IA y ciberseguridad**
- **MAT-CAP-22 ? Normativa, datos y compras públicas por sector**
- **MAT-CAP-34 ? Píldoras de microaprendizaje y FAQ técnico**
