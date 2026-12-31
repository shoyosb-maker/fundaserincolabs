---
id: MAT-CAP-02
orden: 2
titulo: Guía rápida: las 7 líneas de solución
categoria: Producto
tipo: guia
resumen: Qué resuelve cada línea, qué incluye, cómo se verifica, plazo típico, preguntas para calificar y errores que debes evitar.
etiquetas: portafolio, software, ia, cctv, ciberseguridad, redes, retie, civil, epc, deportivas
fijado: true
---
# Las 7 líneas, un solo responsable

Esta guía es tu **chuleta de portafolio**. Úsala antes de una llamada, durante el diagnóstico y cuando el cliente pregunte “¿y ustedes hacen eso?”. Recuerda el orden comercial: **primero Software e IA y CCTV con ciberseguridad**; alrededor, las cinco líneas de ingeniería que integran todo bajo un mismo alcance.

Frase de encuadre: **“Somos una fundación que integra siete líneas de ingeniería y tecnología con un solo responsable, un solo contrato y una sola acta de entrega.”**

## 1. Software e IA · DEV-05
**Promesa:** producto digital medible, código del cliente y ciberseguridad aplicada en cada desarrollo.
- **Qué incluye:** landing pages de alto rendimiento con SEO técnico; aplicaciones web con roles y base de datos; sistemas de gestión a medida; integración de pasarelas de pago, CRM y APIs; asistentes de IA sobre el catálogo y los datos del negocio; mantenimiento, monitoreo y backups.
- **Cómo se verifica:** Core Web Vitals (LCP ≤ 2,5 s, INP ≤ 200 ms, CLS ≤ 0,1), accesibilidad WCAG 2.2 AA, auditoría OWASP Top 10, pruebas E2E, RLS por fila, repositorio git con historial y CI.
- **Plazo típico:** 2 a 11 semanas. **Normativa de referencia:** REST API, CI-CD, OWASP.
- **Entregables:** alcance funcional y arquitectura; código en repositorio; documentación técnica y manuales; credenciales y dominios; manual de despliegue y staging; garantía por bugs + SLA; inventario de licencias y matriz de cumplimiento.
- **Comprador típico:** gerente de operaciones o dueño de pyme con procesos manuales, desorden operativo o necesidad de vender más y atender mejor.
- **Preguntas de calificación:** ¿cómo llevan hoy los pedidos, clientes y citas? ¿cuántas personas intervienen? ¿qué tarea repetitiva les quita más tiempo? ¿tienen sistema actual y qué les gusta o molesta de él? ¿necesitan roles y permisos por sede o por área? ¿tienen quién mantenga el sistema?
- **Errores que evitar:** prometer “ya quedó para mañana”; cotizar sin alcance; decir que se “reemplaza todo” sin auditoría del sistema actual; usar jerga (RLS, CI/CD) sin traducirla.
- **Traducción al beneficio:** menos reprocesos, control por roles, información centralizada, atención más rápida, decisiones con datos.

## 2. CCTV y ciberseguridad · SEC-02
**Promesa:** un sistema de seguridad no se entrega instalado: se entrega **probado y con acta**.
- **Qué incluye:** CCTV IP y análogo de alta resolución con analítica; control de acceso biométrico, facial y torniquetes; alarmas de intrusión, sensores perimetrales y botón de pánico; monitoreo remoto 24/7 y notificación móvil; cableado estructurado y canalización; mantenimiento preventivo y correctivo.
- **Cómo se verifica:** resolución de 2 MP (1080p) a 8 MP (4K) según distancia; H.265/H.265+ cuando el equipo lo soporta; retención de 15 a 30 días medida en el NVR; presupuesto de potencia PoE del switch; prueba cámara a cámara; latencia de desbloqueo; prueba de UPS y pérdida de red.
- **Plazo típico:** 4 a 8 semanas. **Normativa:** ONVIF S/T, IP-PoE (802.3af/at/bt), NFPA, RETIE/IEC 60529, Ley 1581 de 2012.
- **Ciberseguridad del CCTV:** acceso remoto por VPN o nube del fabricante con usuario limitado y doble factor; nunca publicar el grabador directamente en internet; segmentación de red; usuarios y roles por persona; actualización de firmware; respaldo de configuración.
- **Comprador típico:** bodega, centro logístico, industria, comercio, clínica, colegio, conjunto residencial, entidad pública.
- **Preguntas de calificación:** ¿cuántas cámaras y qué debe quedar grabado? ¿qué distancia y detalle necesita (reconocer un rostro, una placa)? ¿cuántos días de retención exige su política o la ley? ¿quién verá el video y desde dónde? ¿hay riesgo de que publiquen el NVR en internet? ¿necesitan control de acceso además de cámaras? ¿existe cableado o se instala nuevo?
- **Errores que evitar:** prometer “100 % seguro”; vender más cámaras sin mapa de cobertura; asumir retención sin calcular bitrate; decir que con internet el sistema “se cae” (el grabador sigue grabando local; se pierde la visualización remota).
- **Traducción al beneficio:** menos pérdidas, control de accesos, evidencia ante incidentes, cumplimiento en protección de datos, tranquilidad para el dueño.

## 3. Telecomunicaciones · TEL-03
**Promesa:** “sin certificado por punto no hay red entregada”.
- **Qué incluye:** cableado estructurado Cat 6 / Cat 6A y fibra óptica; certificación por punto; WiFi empresarial de alta densidad; enlaces punto a punto y radioenlaces; telefonía IP y troncales SIP; racks y sites rotulados con puesta a tierra.
- **Cómo se verifica:** certificador de campo Fluke DSX-8000 por punto (longitud, atenuación, NEXT, return loss); OTDR para fibra; heatmap WiFi in situ; medición de puesta a tierra.
- **Referencias técnicas:** Cat 6 (250 MHz) hasta 55 m en 10G; Cat 6A (500 MHz) hasta 100 m; OM4 multimodo dentro del edificio y OS2 monomodo entre sedes; WiFi 6 (802.11ax) y 6E en 6 GHz; PoE 802.3af 15,4 W / at 30 W / bt 90 W; TIA-568-E, ISO/IEC 11801-1, TIA-606-C.
- **Plazo típico:** 3 a 8 semanas.
- **Comprador típico:** empresas que estrenan sede, amplían planta, sufren caídas de WiFi, necesitan certificar una red para auditoría o quieren mover telefonía a IP.
- **Preguntas de calificación:** ¿cuántos puntos de red y qué categoría necesitan? ¿habrá WiFi de alta densidad o solo oficinas? ¿requieren telefonía IP? ¿hay rack y puesta a tierra? ¿necesitan certificado por punto para garantía o auditoría? ¿se reutiliza cableado existente?
- **Errores que evitar:** ofrecer “red y listo” sin certificación; recomendar Cat 6A sin necesidad; olvidar la canalización o la UPS; prometer cobertura WiFi sin site survey.

## 4. Energía y RETIE · PWR-04
**Promesa:** instalación medida y luego certificada. El dictamen no lo firma quien instaló.
- **Qué incluye:** instalaciones eléctricas residenciales, comerciales e industriales; tableros de distribución, transferencias y subestaciones; certificación RETIE ante ONAC; sistemas de puesta a tierra (SPT) y apantallamiento; diseño luminotécnico RETILAP; mantenimiento con termografía.
- **Cómo se verifica:** resistencia de puesta a tierra con telurómetro (referencia práctica ≤ 25 Ω); aislamiento ≥ 1 MΩ en instalación nueva; prueba de disparo de diferenciales de 30 mA; termografía en tableros; dictamen ONAC con vigencia y alcance.
- **Normativa:** RETIE (obligatorio en instalación nueva o ampliada), NTC 2050, NTC 4552, RETILAP, ONAC.
- **Plazo típico:** 4 a 12 semanas.
- **Comprador típico:** industria, comercio, edificios, colegios, entidades públicas, conjuntos que necesitan certificación RETIE o sufren cortes y sobrecargas.
- **Preguntas de calificación:** ¿tienen certificado RETIE vigente? ¿cuál es la carga instalada y el tipo de acometida? ¿hay subestación o tablero principal? ¿cuándo fue la última inspección termográfica? ¿hay hallazgos de aseguradora o ente de control? ¿es obra nueva o ampliación?
- **Errores que evitar:** prometer “el certificado lo firmamos nosotros”; decir que RETIE es “opcional”; asumir que se puede certificar una instalación ajena sin revisión previa.

## 5. Ingeniería civil · CIV-01
**Promesa:** el cálculo se entrega firmado y la resistencia se comprueba con ensayos de laboratorio.
- **Qué incluye:** diseño estructural en concreto y acero; estudios de suelos y geotecnia; obra civil integral y acabados; interventoría técnica y administrativa; gestión de licencias y permisos; supervisión técnica continua.
- **Cómo se verifica:** compresión de cilindros (f'c entre 21 y 42 MPa según elemento, NTC 673); acero Grado 60 (420 MPa) con certificados de colada; estudio geotécnico obligatorio (NSR-10 Título H); densidades ≥ 95 % del Proctor modificado; verificación topográfica; recubrimiento de 40 a 50 mm.
- **Normativa:** NSR-10, AIS-100, INVÍAS (obra vial), Ley 80 y Ley 1474 cuando es público.
- **Plazo típico:** 3 a 16 semanas.
- **Comprador típico:** empresas con ampliación o reforzamiento, constructoras que necesitan diseño/interventoría, entidades educativas y públicas.
- **Preguntas de calificación:** ¿obra nueva, reforzamiento o cambio de uso? ¿tienen estudio de suelos y planos? ¿hay patologías visibles (grietas, asentamientos)? ¿quién firma el cálculo? ¿la interventoría la contrata el cliente o nosotros? ¿hay licencia o trámite pendiente?
- **Errores que evitar:** confundir “diseño estructural” con “obra completa”; prometer menos semanas por presión; no aclarar quién firma las memorias (ingeniero civil con matrícula vigente).

## 6. Proyectos integrales EPC · EPC-06
**Promesa:** llave en mano, una sola acta. Un solo responsable responde por todo el conjunto.
- **Qué incluye:** coordinación de todas las especialidades bajo un plan único; interventoría multidisciplinaria; gerencia de cronograma, costos y riesgos; gestión de trámites y licencias; compras estratégicas; entrega llave en mano con puesta en marcha.
- **Cómo se verifica:** matriz de responsabilidades firmada; curva S y ruta crítica actualizadas; informes de avance con SPI y CPI; matriz de riesgos con probabilidad, impacto y dueño; comisionamiento interdisciplinario (Cx); lista de chequeo resuelta y acta final.
- **Normativa:** ISO 21500:2021, PMBOK 7 y 8, NSR-10, RETIE y TIA-568 coordinadas bajo un mismo plan.
- **Plazo típico:** 12 a 26 semanas.
- **Comprador típico:** dueño de proyecto que no quiere coordinar cinco proveedores; sector público; entidades educativas o deportivas; ampliaciones de sede.
- **Preguntas de calificación:** ¿qué especialidades necesita? ¿hay diseños previos? ¿quién controla cambios? ¿cómo se aprobarán los pagos por hitos? ¿existirá interventoría externa? ¿hay prisa por abrir la sede?
- **Errores que evitar:** vender EPC sin alcance y exclusión escrita; aceptar cambios de boca sin orden de cambio; dar fechas sin cronograma técnico.

## 7. Instalaciones deportivas · ATH-07
**Promesa:** la superficie se mide, no se describe.
- **Qué incluye:** canchas sintéticas certificadas (base, drenaje, líneas); cerramientos metálicos y mallas perimetrales; alumbrado deportivo LED con niveles de competencia; dotación deportiva; vestieres y camerinos; mantenimiento preventivo.
- **Cómo se verifica:** infiltración ≥ 60 mm/h; luxometría en nueve puntos (200 lux recreativo, 500 lux competencia, 750+ TV); uniformidad U1 ≥ 0,6 y U2 ≥ 0,7; malla 45×45 mm con postes cada 3 m; pendiente 0,5 a 1 %; ensayos EN 15330-1; estándar FIFA Quality / Quality Pro, World Athletics, ITF.
- **Plazo típico:** 7 a 12 semanas. Vida útil esperada: 8 a 10 años con mantenimiento.
- **Comprador típico:** alcaldías, gobiernos departamentales, clubes, colegios, universidades, parques recreativos y ligas.
- **Preguntas de calificación:** ¿cancha para recreación o competencia? ¿hay transmisión? ¿cuántas horas al día se usa? ¿hay humedad de tierras altas? ¿incluye cerramiento y luz? ¿qué comodidades para usuarios finales?
- **Errores que evitar:** vender solo el gramado sin base ni drenaje; no hablar de mantenimiento; prometer certificación FIFA sin laboratorio.

## Cómo calificar la mezcla correcta de líneas

1. **Empieza por el dolor, no por el catálogo.** “¿Qué le está pasando hoy?”.
2. **Si el cliente pide una línea, identifica las que hacen crisis en el conjunto.** Un colegio que quiere cámaras puede necesitar control de acceso, red WiFi y aviso de privacidad.
3. **No fuerces venta cruzada.** Ofrece otras líneas solo cuando nacen de una necesidad real y dejando claro el alcance.
4. **Si el proyecto es multidisciplinario, menciona EPC.** Una sola acta, un solo responsable.
5. **Cierra siempre con el siguiente paso:** diagnóstico sin costo, visita técnica o levantamiento.

**Mapa de bolsillo:** Software e IA · CCTV y ciberseguridad · Telecomunicaciones · Energía y RETIE · Ingeniería civil · Proyectos integrales EPC · Instalaciones deportivas.

## Materiales relacionados

- **MAT-CAP-01 ? Manual de inducción comercial Fundaserinco**
- **MAT-CAP-19 ? Catálogo técnico vendible: las 7 líneas sin jerga**
- **MAT-CAP-26 ? Manual de productos y servicios para Marketing**
