# ANEXO 01 — Guía y Ejemplo: Análisis de Objeto Tecnológico aplicado a un Sistema de Información (SI)

> **Uso para el agente:** Lee este archivo antes de redactar `/docs/01-radiografia-sistema.md`. Tu objetivo es replicar esta estructura de 6 análisis y su nivel de claridad pedagógica (sin jerga vacía), **llenándola exclusivamente con datos reales del proyecto analizado** y las respuestas de la entrevista.

---

## 1. Análisis Técnico (DataSheet del Sistema)

**Propósito:** Explicar qué es el software, para qué sirve, cómo está constituido, cómo funciona y qué problema resuelve, como si se lo presentaras a un cliente que nunca lo ha visto.

### Preguntas orientadoras obligatorias

* ¿Qué es el sistema de información?
* ¿Para qué sirve (uso principal)?
* ¿Cómo es (partes visibles para el usuario y partes ocultas en backend/infraestructura)?
* ¿Cómo funciona a grandes rasgos?
* ¿Qué necesidad o punto de dolor concreto resuelve?

### Plantilla de entregable: DataSheet del SI

| Ítem | Descripción (completar con datos reales) |
| --- | --- |
| **Nombre del sistema** | `[Nombre de la aplicación]` |
| **Versión / Estado actual** | `[Ej. PMV v1.2 en producción / Prototipo funcional]` |
| **Tipo de solución** | `[Web app / SaaS / API / Escritorio / Híbrida]` |
| **Uso principal** | `[Resumen en 1-2 líneas del propósito operativo]` |
| **Usuarios / Roles** | `[Ej. Administrador, Operador, Cliente final]` |
| **Componentes clave** | `[Frontend, Backend, DB, Integraciones, Hardware si aplica]` |
| **Requerimientos de operación** | `[Navegador, conectividad, hosting, variables de entorno]` |
| **Riesgos conocidos** | `[Ej. Dependencia de API externa, falta de backups, deuda técnica]` |
| **Recomendaciones básicas** | `[Ej. Usar HTTPS, rotar credenciales, no exponer API keys]` |

---

## 2. Análisis Anatómico (Estructura Lógica y de Interfaz)

**Propósito:** Representar de forma visual o esquemática cómo está organizado el sistema por dentro y por fuera (capas, módulos principales y vistas).

### Elementos a incluir

* **Vista frontal (UI / Usuario):** Pantallas, menús o vistas principales que ve el usuario.
* **Vista lateral (Flujos y navegación):** Cómo pasa el usuario de un módulo a otro (router / pestañas).
* **Vista interna (Corte de arquitectura):** Qué vive en el navegador (cliente), qué en el servidor/proxy y qué en la base de datos.

```text
[Vista de Usuario / Frontend]
   ├── Módulo / Pantalla A
   ├── Módulo / Pantalla B
   └── Módulo / Pantalla C
          ↓
[Capa intermedia / Router / Proxy / API]
          ↓
[Motor / Base de Datos / Servicios Externos]
```

---

## 3. Análisis Funcional (Entradas → Procesos → Salidas)

**Propósito:** Entender el sistema como un flujo que transforma insumos (datos, acciones, señales) en resultados útiles.

### Tabla de Componentes Funcionales

| Componente | Descripción aplicada al sistema |
| --- | --- |
| **Entradas** | `[Formularios, archivos Excel/PDF, webhooks, eventos de sensores/cámaras, etc.]` |
| **Proceso** | `[Validaciones, cálculos, reglas de negocio, llamadas a IA/LLMs, transformaciones]` |
| **Salidas** | `[Tablas en pantalla, reportes PDF, registros en DB, alertas, respuestas API]` |
| **Alimentación / Insumos** | `[Credenciales, catálogos maestros, acceso a red, tokens de APIs]` |
| **Recursos consumidos** | `[Cuota de API/tokens, almacenamiento en DB, ancho de banda, cómputo]` |

---

## 4. Análisis de Materiales (Stack Tecnológico y Licencias)

**Propósito:** Listar de qué "materiales" digitales está hecho el software, cómo se construye y bajo qué licencias opera.

### Tabla de Materiales Tecnológicos

| Capa / Parte | Tecnología principal | Propósito / Proceso | Licencia / Proveedor |
| --- | --- | --- | --- |
| **Frontend (UI)** | `[Ej. HTML/CSS/JS Vanilla o React]` | `[Interfaz de usuario]` | `[Ej. Estándar web / MIT]` |
| **Backend / Lógica** | `[Ej. Node.js, Apps Script, Python]` | `[Reglas de negocio y API]` | `[Ej. Propietario / Open Source]` |
| **Persistencia / DB** | `[Ej. PostgreSQL, Sheets, localStorage]` | `[Almacenamiento de datos]` | `[Ej. Managed / Self-hosted]` |
| **Servicios externos / IA** | `[Ej. OpenAI, DeepSeek, CRM, ERP]` | `[Procesamiento especializado]` | `[API comercial / SaaS]` |
| **Hosting / Despliegue** | `[Ej. Cloudflare, Vercel, GitHub Pages]` | `[Publicación y disponibilidad]` | `[Tier gratuito / Pago]` |

---

## 5. Análisis Sistémico (Ecosistema y Dependencias)

**Propósito:** Ubicar el software dentro de un entorno más amplio para identificar de qué depende y con quién intercambia información.

* **Sistema superior al que pertenece:** `[Ej. Operación comercial / Sistema de gestión documental / Ecosistema de monitoreo]`
* **Relaciones sistémicas clave:** Qué otros sistemas, plataformas o dispositivos (CRM, ERP, correo, cámaras IP, servidores) interactúan con él.

```text
[Usuarios / Roles]
        ↓
[Sistema Analizado] ↔ [Servicios Internos / DB]
        ↕
[Sistemas Externos: CRM / ERP / APIs de IA / Hardware]
```

---

## 6. Análisis Histórico (Origen, Evolución y Proyección)

**Propósito:** Registrar cómo nació la herramienta, qué versiones ha tenido y hacia dónde puede evolucionar.

| Periodo / Versión | Hito o Cambio Principal | Motivo / Impacto |
| --- | --- | --- |
| `[Inicio / v0.1]` | `[Prototipo inicial / PMV]` | `[Validar idea o resolver urgencia]` |
| `[Iteración / v1.0]` | `[Funcionalidad clave agregada]` | `[Mejorar operación o estabilidad]` |
| `[Actualidad]` | `[Estado real vigente]` | `[Punto de partida actual]` |
| `[Futuro previsto]` | `[Evolución esperada]` | `[Escalabilidad, seguridad, nuevas torres]` |

---

## Regla de verificación para el agente

Al terminar `/docs/01-radiografia-sistema.md`, confirma que:

1. Cualquier persona **no técnica** pueda entender qué hace el sistema en menos de 2 minutos.
2. No se haya inventado ninguna integración, usuario o métrica que no esté en el código o en la entrevista.