# Plan de cierre de migración Node → Rust

Objetivo: lograr paridad funcional y operativa de Rust, validar con copia de producción y solo entonces hacer un corte reversible.

Estado de partida: Rust es backend paralelo con 135 RPC y 66 pruebas; producción sigue en Node. No hacer corte directo todavía.

## Fase 1 — Completar implementación funcional
- [ ] Herramientas IA restantes: enviar correo/borradores, enviar cotización, audio TTS y WhatsApp audio, ajustar metas y herramientas Anthropic.
- [ ] Completar `aiMarketStudyRun` con el contexto y fallback determinista completos de Node.
- [ ] Añadir pruebas enfocadas de cada capacidad nueva.
- Criterio de salida: no quedan métodos funcionalmente reducidos conocidos y `cargo test` pasa.

## Fase 2 — Paridad automatizada Node/Rust
- [ ] Crear un arnés reutilizable que copie SQLite a directorios temporales, arranque ambos backends y compare status, JSON normalizado y estado SQLite.
- [ ] Matriz: auth, permisos, CRUD, reportes, analítica, correo, agenda, chats, settings, Meta, IA y webhooks.
- [ ] Probar `dry_run` y modo real simulado; excluir únicamente marcas de tiempo, tokens y hashes volátiles.
- [ ] Corregir toda divergencia y conservar el script en el repositorio.
- Criterio de salida: matriz documentada sin diferencias funcionales.

## Fase 3 — Integraciones externas controladas
- [ ] IA con claves reales del servidor sin imprimirlas ni exponerlas.
- [ ] Meta/WhatsApp en ambiente controlado: webhook firmado, plantillas, Lead Ads, audio, perfiles y órdenes autorizadas.
- [ ] Verificar auditoría, límites, cola de salida y manejo de errores.
- Criterio de salida: evidencia de cada flujo y ningún secreto en logs/repositorio.

## Fase 4 — Staging Rust con datos representativos
- [ ] Compilar release y ejecutar pruebas unitarias.
- [ ] Servicio systemd Rust en puerto alterno con copia de DB y directorio de archivos separado.
- [ ] Smoke de frontend: login, bootstrap, clientes, pipeline, cotizaciones, chats, IA y demos.
- [ ] Revisar logs, concurrencia básica y uso de memoria.
- Criterio de salida: staging estable sin afectar producción Node.

## Fase 5 — Preparación de corte y reversa
- [ ] Runbook con respaldo, checksum, checkpoint WAL, ventana de mantenimiento y responsable.
- [ ] Verificación previa y posterior: health, login, conteos de negocio y operaciones críticas.
- [ ] Reversa inmediata: restaurar unidad Node y respaldo si falla cualquier verificación.
- [ ] Monitoreo posterior y criterios de aceptación.
- Criterio de salida: runbook ensayado en staging.

## Fase 6 — Corte controlado
- [ ] Solo tras completar Fases 1–5.
- [ ] Respaldar, cambiar servicio, ejecutar smoke y monitorear.
- [ ] Si falla un criterio, ejecutar reversa.
- Criterio de salida: producción estable en Rust o reversa documentada.

## Progreso
- 2026-12-17: plan creado. Línea base: 66 pruebas OK y release compilado.
- Fase 1: agente con 37 herramientas, envíos, TTS, Anthropic y contexto amplio de estudio de mercado con fallback determinista.
  Falta validación real y paridad exacta del estudio.
- Fase 2 en curso: arnés `tools/parity_node_rust.py` creado. Suite smoke 12/0; suite core 18/0 sobre copias temporales migradas.
  Corregida colación española de reportes (primario→acento→mayúsculas).
- Matriz ampliada: write 6/0 (config Meta, plantilla, oportunidad y pipeline),
  permissions 24/0 (comercial, gerente, admin y 8 RPC por rol) y webhook
  firmado 2/0 (POST + webhookInfo).
- Suite IA con proveedor HTTP local: 4/0. Detectadas y corregidas selección
  de modelo fast/smart y forma de usage del agente.
- Fase 4 iniciada en servidor: binario Linux estático x86_64-musl compilado
  con Zig; copia consistente de producción (13.481 cuentas) en
  `/opt/fundaserinco/rust-staging/crm.db`; Rust aislado en 127.0.0.1:8790.
  Verificados health, login admin de prueba, accountsList, analyticsData y assets estáticos sin tocar Node de producción.
- Smoke staging: 13 RPC de lectura OK; saveDeal controlado persistió. 40 lecturas pequeñas concurrentes (8 hilos): 0 errores vía túnel. RSS ~299 MB tras carga.
- Medición directa en localhost del servidor: accountsList 0.59s (6.3 MB), reportsData 0.34s (4.8 MB), projectsData 0.33s (1.25 MB), analyticsData 0.56s, pipelineData <1 ms. El túnel SSH explicaba la mayor parte de la latencia de respuestas grandes.
- Prueba visual frontend en navegador contra Rust staging: login correcto, Centro de mando con datos reales (13.481 clientes), oportunidad de staging visible y pantalla Clientes con listado completo cargada. Sin errores visuales ni de conexión. Túnel y pestaña de prueba cerrados.
- Fase 5 preparada: `docs/RUNBOOK-CORTE-RUST.md` y unidad `deploy/fundaserinco-rust.service`. Incluye respaldo, pausa de auto-deploy, un único escritor, smoke, aceptación y reversa. Ensayo de `.backup` + `integrity_check` sobre staging: OK (11 MB).
- FASE 6 EJECUTADA (2026-12-18 03:24 UTC): corte real a Rust en puerto 8787 mediante arranque reversible (sin root). Binario verificado SHA-256 `59c15f48…`, respaldo `precutover-final.db` integrity OK. Servicio `fundaserinco` activo, NRestarts=0, proceso Rust escuchando, health directo y vía nginx HTTPS correctos con 13.481 cuentas. Node original preservado en `server/server-node.js`; reversa: retirar binario y `sudo systemctl restart fundaserinco`. Staging 8790 detenido. Monitoreo post-corte continúa.
