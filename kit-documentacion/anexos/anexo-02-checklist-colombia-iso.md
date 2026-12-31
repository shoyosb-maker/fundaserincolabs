# ANEXO 02 — Checklist Colombia / ISO / MinTIC / DNP para documentación de Sistemas de Información

> **Estado del archivo:** **[Reconstrucción de trabajo / Original no recibido]**
>
> El archivo original del Anexo 02 no llegó en el paquete compartido. Esta versión se reconstruye el 2026-12-31 como **lista de verificación de trabajo** para contrastar el sistema; no es el texto oficial del anexo ni un concepto jurídico ni una certificación. Todo lo que dependa de cumplimiento legal debe revisarse con abogado o auditor: **`[Revisión jurídica pendiente]`**.

## 0. Cómo usarlo

1. Aplicar cada ítem al sistema documentado y registrar evidencia verificable (archivo, configuración, captura, log).
2. Marcar el estado con: `Cumple`, `Parcial`, `No cumple`, `No aplica` o `[Pendiente / No verificado]`.
3. No declarar cumplimiento de una norma sin evidencia y sin auditoría independiente.
4. Contrastar con el checklist original cuando esté disponible; actualizar este archivo y `docs/05-atributos-transversales.md`.

## 1. Marco legal colombiano general (referencia)

| Ítem | Referencia | Aplica si | Evidencia esperada | Estado en Fundaserinco CRM |
|---|---|---|---|---|
| Protección de datos personales | Ley 1581 de 2012, Decreto 1377 de 2013, Decreto 1074 de 2015 (compilatorio), Circular Externa 002 de 2022 SIC (según aplique) | Trata datos de personas naturales | Política de tratamiento, avisos de privacidad, autorizaciones, contratos con encargados, procedimiento de derechos | `[Revisión jurídica pendiente]` |
| Habeas data financiero | Ley 1266 de 2008 | Datos financieros/crediticios de personas | Política y controles específicos | `[Revisión jurídica pendiente]` si aplica |
| Mensajes de datos y firma electrónica | Ley 527 de 1999 | Documentos y comunicaciones electrónicas | Política de conservación y validez de mensajes | `[Revisión jurídica pendiente]` si aplica |
| Transparencia y acceso a información pública | Ley 1712 de 2014 y normas de transparencia | Entidades públicas o relación con ellas | Política de publicación y clasificación | `[Revisión jurídica pendiente]` si aplica |
| Protección al consumidor / comercio electrónico | Estatuto del Consumidor (Ley 1480 de 2011 y normas concordantes) | Relación de consumo | Términos, condiciones, garantías | `[Revisión jurídica pendiente]` si aplica |
| Facturación / tributario | Normas DIAN vigentes | Cotizaciones/facturación electrónica | Integración y validación DIAN | `[Pendiente / No verificado]`; el alcance actual es CRM, no facturación verificada |
| Seguridad y salud en el trabajo / trabajo en alturas | Normativa del cliente y propia | Servicios de instalación de campo | Procedimientos y permisos | `[Revisión jurídica pendiente]` (gestión de proyectos de ingeniería) |

## 2. Seguridad de la información (ISO/IEC 27001 / 27002, OWASP ASVS)

| Control | Referencia | Evidencia esperada | Estado en el CRM |
|---|---|---|---|
| Inventario de activos de información | ISO 27001 A.5 / A.8 | Inventario con dueño y clasificación | `[Pendiente / No verificado]` |
| Control de acceso por rol y mínimo privilegio | ISO 27002 5.15–5.18 | Matriz de roles/permisos, roles por método RPC | Parcial: roles/permisos y `allowed()` por método verificados en código; revisión formal `[Pendiente / No verificado]` |
| Autenticación y gestión de credenciales | ISO 27002 5.17 | Contraseñas fuertes, sesión segura, MFA si aplica | Parcial: scrypt, cookie firmada, rate limit; MFA `[Pendiente / No verificado]` |
| Cifrado en tránsito y en reposo | ISO 27002 8.24 | HTTPS, cifrado de datos sensibles/adjuntos | HTTPS en Nginx; cifrado de adjuntos/sensibles `[Pendiente / No verificado]` |
| Registro de eventos y monitoreo | ISO 27002 8.15–8.16 | Logs, auditoría, alertas | Parcial: `login_log`, `activity_log`, `audit_log`, `ai_audit`; alertas/monitoreo formal `[Pendiente / No verificado]` |
| Gestión de vulnerabilidades | ISO 27002 8.8, OWASP Top 10/ASVS | Escaneo, pentest, dependencias | `[Pendiente / No verificado]` |
| Gestión de incidentes | ISO 27001 A.5.24–5.26 | Plan y responsables | `[Pendiente / No verificado]` |
| Continuidad y respaldos | ISO 27001 A.5.29–5.30, 8.13 | Backup automático, pruebas de restauración | Runbook y backups manuales documentados; automatización `[Pendiente / No verificado]` |
| Seguridad en desarrollo seguro | OWASP ASVS / SAMM | Revisión de código, pruebas, control de cambios | Parcial: Git, auditoría de Academia, arnés de paridad documentado; ejecución en CI `[Pendiente / No verificado]` |
| Seguridad de APIs y webhooks | OWASP API Top 10 | Autenticación, firma, validación, límites | Parcial: RPC autenticado y permisos; revisión formal `[Pendiente / No verificado]` |
| Secretos y claves | ISO 27002 8.24 | Bóveda/gestión de secretos y rotación | Parcial: variables de entorno y claves en `settings`; inventario/rotación `[Pendiente / No verificado]` |

## 3. Calidad de producto y gestión (ISO/IEC 25010, ISO 9001)

| Ítem | Referencia | Evidencia esperada | Estado en el CRM |
|---|---|---|---|
| Requisitos funcionales y no funcionales documentados | ISO 25010 | Especificación y trazabilidad | Parcial: `docs/01..06`; requisitos formales `[Pendiente / No verificado]` |
| Adecuación funcional y completitud | ISO 25010 | Pruebas funcionales y matriz de cobertura | Parcial: funciones en producción; matriz formal `[Pendiente / No verificado]` |
| Eficiencia de desempeño | ISO 25010 | Mediciones y objetivos | Parcial: mediciones históricas de staging en el plan de migración; benchmark continuo `[Pendiente / No verificado]` |
| Compatibilidad e interoperabilidad | ISO 25010 | Contratos/estándares e integraciones | Parcial: RPC JSON propio; OpenAPI/esquema estándar `[Pendiente / No verificado]` |
| Usabilidad y accesibilidad | ISO 25010, WCAG 2.x, NTC 5854 | Pruebas con usuarios y auditoría de accesibilidad | Parcial: interfaz responsive en secciones trabajadas; auditoría formal `[Pendiente / No verificado]` |
| Fiabilidad y tolerancia a fallos | ISO 25010 | Manejo de errores, reinicio, respaldo | Parcial: systemd `Restart=always`, lanzador reversible; plan formal `[Pendiente / No verificado]` |
| Seguridad | ISO 25010 | Controles y pruebas | Ver sección 2 |
| Mantenibilidad | ISO 25010 | Documentación, modularidad, deuda | Parcial: backend Rust modular; frontend monolítico y doble motor documentados como deuda |
| Gestión de la calidad y mejora continua | ISO 9001 | Procedimientos, indicadores, auditorías | Parcial: auditoría de Academia y modo de mejora continua; SGC formal `[Pendiente / No verificado]` |
| Satisfacción del usuario | ISO 9001 | Encuestas/indicadores | `[Pendiente / No verificado]` |

## 4. MinTIC / Gobierno Digital (si hay relación con entidades públicas)

| Ítem | Referencia de trabajo | Evidencia esperada | Estado en el CRM |
|---|---|---|---|
| Arquitectura institucional alineada al MRAE | Marco de Referencia de Arquitectura Empresarial MinTIC | Vista de arquitectura, dominios, inventario de sistemas | Parcial: `docs/03-arquitectura-torres.md`; alineación formal al MRAE `[Pendiente / No verificado]` |
| Política de Gobierno Digital | Decreto 767 de 2022 y lineamientos MinTIC | Habilitadores (seguridad, datos, arquitectura) | `[Pendiente / No verificado]` si aplica |
| PETIC / plan estratégico TI | Lineamientos MinTIC | Documento PETIC | `[Pendiente / No verificado]` si aplica |
| Seguridad digital | Modelo de Seguridad Digital MinTIC / lineamientos | Análisis de riesgos, controles, planes | `[Pendiente / No verificado]` |
| Servicios ciudadanos digitales | Lineamientos MinTIC | Integración si aplica | `[No aplica / No verificado]` para el alcance actual del CRM |
| Datos abiertos / interoperabilidad | Lineamientos MinTIC | Catálogo y APIs estándar | `[Pendiente / No verificado]` si aplica |
| Accesibilidad web | NTC 5854 / WCAG | Auditoría y correcciones | `[Pendiente / No verificado]` |

## 5. DNP (proyectos de inversión pública / MGA, si aplica)

| Ítem | Referencia de trabajo | Evidencia esperada | Estado en el CRM |
|---|---|---|---|
| Cadena de valor y objetivos | Metodología General Ajustada (MGA) | Documento MGA | No aplica al CRM como producto interno; `[Revisión jurídica pendiente]` si se usa en proyectos con entidades públicas |
| Indicadores de producto y gestión | MGA / DNP | Fichas de indicadores | `[Pendiente / No verificado]` si aplica |
| Riesgos del proyecto | MGA / DNP | Matriz de riesgos | `[Pendiente / No verificado]` si aplica |
| Seguimiento y evaluación | DNP | Informes periódicos | `[Pendiente / No verificado]` si aplica |
| PETIC y plan de acción | DNP / MinTIC | Documentos aprobados | `[Pendiente / No verificado]` si aplica |

## 6. Evidencia mínima para declarar un ítem como "Cumple"

- Documento o configuración localizable con fecha y responsable.
- Prueba o auditoría independiente cuando la norma lo exija.
- Registro de revisión y aprobación por el área responsable.
- Sin `[Pendiente / No verificado]` ni `[Revisión jurídica pendiente]` en el ítem.

## 7. Registro de revisión de este anexo

| Fecha | Autor | Cambio | Estado |
|---|---|---|---|
| 2026-12-31 | Documentación técnica | Reconstrucción de trabajo del Anexo 02; original no recibido. | `[Reconstrucción de trabajo / Original no recibido]` |
