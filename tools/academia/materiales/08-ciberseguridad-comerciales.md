---
id: MAT-CAP-08
orden: 8
titulo: Guía de ciberseguridad para comerciales
categoria: Producto
tipo: guia
resumen: Qué vendemos cuando decimos ciberseguridad, cómo detectar exposición en software y CCTV, preguntas de calificación y límites de lo que puedes prometer.
etiquetas: ciberseguridad, owasp, rls, cctv, nvr, ley 1581, datos, respaldo
fijado: false
---
# Ciberseguridad: qué significa en Fundaserinco y cómo venderla

Ciberseguridad no es un producto único ni una licencia: es **cómo diseñamos, configuramos, vigilamos y respaldamos** para reducir el riesgo. En nuestro portafolio vive en dos frentes: los desarrollos de software (SEC dentro de DEV-05) y la protección de cámaras, grabadores, red y datos en CCTV (SEC-02). También toca todas las líneas porque cualquier equipo conectado es una puerta.

**Principio honesto:** no existe riesgo cero. Vender miedo no es vender seguridad. Lo correcto es: “Estos son los riesgos, estos son los controles, así se verifica cada uno”.

## 1. Cinco ideas que debes dominar

1. **La seguridad se decide en el servidor y en la base de datos, no en la pantalla.** Ocultar un botón no es seguridad; validar permisos en backend y con RLS sí lo es.
2. **La mayoría de incidentes son básicos:** contraseña débil o repetida, grabador expuesto a Internet, puerto abierto, equipo sin actualizar, clave compartida por WhatsApp.
3. **Mínimo privilegio:** cada persona ve y hace solo lo que necesita. Los permisos por rol y por sede se configuran y se auditan.
4. **Respaldo sin restauración probada no es respaldo.** Copias cifradas, fuera del sitio y prueba documentada de restauración.
5. **Las imágenes y accesos son datos personales.** Aplica Ley 1581 de 2012 y Decreto 1377 de 2013: finalidad, aviso de privacidad, retención limitada, acceso restringido.

## 2. El alcance real que ofrecemos

### En desarrollo de software (DEV-05)
- **OWASP Top 10:** revisión de los riesgos más comunes (control de acceso, criptografía, inyección, diseño inseguro, configuración, componentes vulnerables, autenticación, integridad de datos, registro y monitoreo, SSRF).
- **RLS por fila y FORCE RLS:** cada usuario o sede ve solo sus filas. Se prueba con dos usuarios y dos sedes: cero filas ajenas.
- **Autenticación y sesión:** contraseñas con argon2id; sesión en cookie HttpOnly con rotación de token; opcional doble factor.
- **Comunicaciones:** TLS 1.2+ obligatorio, HSTS y cabeceras de seguridad.
- **Datos:** volumen cifrado; columnas sensibles con pgcrypto; llaves fuera de la base; auditoría de accesos y cambios (quién, qué y cuándo).
- **Respaldos:** copia diaria cifrada con retención definida y restauración completa probada y documentada.
- **Cumplimiento:** derechos del titular (consulta, corrección, borrado), consentimientos de cookies/correos, política de privacidad y matriz de cumplimiento.
- **Pruebas:** unitarias e integración automatizadas, pruebas de carga, pruebas E2E, UAT y acta.

### En CCTV y seguridad electrónica (SEC-02)
- **Acceso remoto seguro:** VPN o nube del fabricante con usuario limitado y doble factor. **Nunca publicar el NVR/DVR directamente en Internet.**
- **Segmentación:** separar la red de cámaras de la red corporativa y de invitados (VLANs); si el sistema de cámaras se ve comprometido, no arrastra la oficina.
- **Cuentas:** eliminar usuarios y claves por defecto; una cuenta por persona; roles de visualización, operación y administración.
- **Actualizaciones:** firmware soportado y política de parcheo; revisar fin de soporte del fabricante.
- **Grabación local y respaldo:** el NVR graba local; la nube complementa. Respaldo de configuración y plan de recuperación.
- **Hardening de red:** puertos cerrados, administración por VPN, registro de accesos, revisión de exposición externa.
- **Cumplimiento:** aviso de privacidad visible, retención proporcional (15 a 30 días típicos), acceso restringido y borrado programado; el Dueño del proceso define la finalidad.
- **Pruebas y acta:** usuarios, roles, accesos, prueba cámara a cámara y acta de configuración.

### En redes y energía (apoyo a TEL-03 y PWR-04)
- Redes certificadas y **puesta a tierra** del rack (una buena tierra también protege equipos).
- **UPS** para grabadores, switches y servidores críticos.
- Cableado y canalización certificados; documentación de puertos y VLANs.
- Electricidad segura: protecciones diferenciales, aislamiento, RETIE y termografía.

## 3. Preguntas de descubrimiento en ciberseguridad

- ¿Quién tiene acceso hoy a las cámaras y al grabador? ¿Comparten una sola clave?
- ¿El grabador se ve desde Internet? ¿Usan VPN o abrieron puertos en el router?
- ¿Las cámaras están en la misma red del computador de contabilidad?
- ¿Cuándo se actualizó por última vez el firmware de los equipos?
- ¿Tienen doble factor en el correo y en los sistemas críticos?
- ¿Qué pasa si se daña el disco del grabador o si cambian de sede? ¿Tienen respaldo?
- ¿Existe aviso de privacidad para las zonas con cámaras? ¿Cuántos días guardan video y por qué?
- ¿Quién revisa los registros de accesos y con qué frecuencia?
- ¿La empresa tiene un responsable de seguridad o un proveedor de TI?
- Si reciben un correo sospechoso, ¿saben a quién reportar?

## 4. Señales de exposición que puedes detectar en una visita

- Grabador accedido por su IP pública o por una aplicación móvil sin segundo factor.
- Usuario “admin” con contraseña por defecto o compartida en un grupo.
- Cámaras, oficina y WiFi de invitados en la misma red.
- Equipos con firmware de hace años o sin soporte del fabricante.
- Disco único sin RAID ni copia; nadie ha probado una restauración.
- Documentos con datos de clientes en equipos compartidos o en correos personales.
- Sitio web con formularios que envían datos a un correo personal sin cifrado.
- Instalaciones eléctricas sin puesta a tierra ni UPS en equipos críticos.

Cuando detectes algo, **no asustes ni diagnostiques como experto**: documéntalo y proponlo como hallazgo para revisión técnica. “Esto lo detecté en la visita; le propongo que el equipo técnico lo verifique.”

## 5. Lo que SÍ puedes prometer y lo que NUNCA

**Sí:**
- “Revisamos OWASP Top 10 antes de publicar.”
- “Aplicamos RLS y lo probamos con dos sedes: cero filas ajenas.”
- “Dejamos el acceso remoto por VPN o nube con doble factor; no exponemos el grabador.”
- “Entregamos acta de configuración de usuarios, roles y accesos.”
- “Respaldo diario cifrado con restauración probada.”
- “La retención de video se define según su política y la ley.”

**Nunca:**
- “Es imposible que lo hackeen” / “seguro al 100 %”.
- “Nosotros emitimos el certificado RETIE” (lo emite un organismo acreditado ONAC).
- “Garantizamos que nadie tendrá un incidente”.
- “Sus datos están en la nube y ya” sin explicar controles.
- “Cumplimos la Ley 1581 totalmente” sin revisión legal: nosotros implementamos controles y documentación; la responsabilidad legal es compartida y debe validarse.
- “Borramos los datos con solo pulsar un botón” si no existe procedimiento firmado y prueba.

## 6. Qué hacer si el cliente reporta un incidente o sospecha

1. **Escucha y no minimices.** Toma datos: qué pasó, cuándo, qué sistemas o equipos están involucrados, quién lo detectó.
2. **No pidas ni compartas credenciales por WhatsApp.** Pide que las cambien de inmediato si hay sospecha de robo.
3. **Consulta al equipo técnico y al área legal** antes de dar declaraciones o compromisos.
4. **Registra todo** en el CRM: hora, descripción, acciones y responsables.
5. **Propón contención:** aislar el equipo de la red, cambiar claves, activar doble factor, revisar respaldos. No intentes “arreglar” en el sitio algo que no es tu rol.
6. **Después:** informe de causa raíz, correcciones y verificación. Si es un incidente de datos personales, se activa el protocolo de notificación con el área legal.

## 7. Cómo vender ciberseguridad sin miedo

- **Contextualiza por sector:** clínica (datos sensibles), colegio (datos de menores), bodega (accesos y video), pyme (correo y pagos), entidad pública (cumplimiento y trazabilidad).
- **Conéctalas con una necesidad que ya duele:** una pérdida, una auditoría, un incidente en el sector, un requisito de cliente corporativo o de la aseguradora.
- **Vende en dos pasos:** primero diagnóstico de exposición (rápido, de bajo costo o incluido en el levantamiento); luego plan de correcciones priorizado por riesgo.
- **Cierra con evidencia:** informe de hallazgos, plan, acta de configuración, prueba de restauración.

**Frase de posicionamiento:** “La seguridad no es un gasto de TI: es lo que evita que una cámara expuesta o un correo robado le cueste clientes, confianza o una sanción. Le mostramos qué está expuesto y cómo cerrarlo con evidencia.”

## Materiales relacionados

- **MAT-CAP-22 ? Normativa, datos y compras públicas por sector**
- **MAT-CAP-19 ? Catálogo técnico vendible: las 7 líneas sin jerga**
- **MAT-CAP-16 ? Ética comercial, protección de datos y reglas de oro**
