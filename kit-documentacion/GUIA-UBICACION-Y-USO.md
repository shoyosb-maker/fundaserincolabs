# Dónde dejar cada archivo en tu proyecto de VS Code

Copia la carpeta `/kit-documentacion/` en la raíz de cualquier repositorio y organiza los archivos así (sin sufijos `_2`, `_3` o `_4`):

```text
tu-proyecto/
├── kit-documentacion/                         <-- Kit de referencia (NO se modifica por proyecto)
│   ├── a01_HANDOFF_DOC_SOFTWARE_NUEVO.md      <-- Usar si el proyecto es NUEVO (desde cero)
│   ├── a02_HANDOFF_DOC_SOFTWARE_EXISTENTE.md  <-- Usar si el proyecto YA EXISTE
│   ├── anexos/
│   │   ├── anexo-01-analisis-objeto-si.md
│   │   ├── anexo-02-checklist-colombia-iso.md
│   │   ├── anexo-03-ficha-tecnica-conectividad.md
│   │   ├── anexo-04-plantilla-posta-y-torres.md
│   │   └── anexo-05-prompt-artefacto-html.md
│   └── plantillas/
│       └── 06-scrum-y-trazabilidad.md         <-- Semilla para crear /docs/06-scrum-y-trazabilidad.md
│
└── docs/                                      <-- La crea y actualiza el agente automáticamente
    ├── 01-radiografia-sistema.md  (o 01-vision-y-datasheet.md en app nueva)
    ├── 02-roadmap-dual.md         (o 02-roadmap-y-pmv.md en app nueva)
    ├── 03-arquitectura-torres.md
    ├── 04-componentes-estructurales.md
    ├── 05-atributos-transversales.md
    ├── 06-scrum-y-trazabilidad.md
    ├── postas/
    │   └── POSTA-YYYY-MM-DD-<hito>.md
    └── export/
        ├── documentacion-interactiva.html
        └── documentacion-sistema-YYYY-MM-DD.pdf
```

## Cómo arrancar en VS Code

* **App nueva:** *"Lee `kit-documentacion/a01_HANDOFF_DOC_SOFTWARE_NUEVO.md` y arranquemos con el Paso 1."*
* **App existente:** *"Lee `kit-documentacion/a02_HANDOFF_DOC_SOFTWARE_EXISTENTE.md` y arranquemos con el Paso 1."*
* **Cuando quieras compilar el HTML y el PDF:** escribe **`genera documentación`**.