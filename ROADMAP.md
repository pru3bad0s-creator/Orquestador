# Roadmap funcional — Orquestador

**Estado:** alcance aprobado; implementación incremental en curso. La rama `feature/retries-reliability` contiene una mejora de reintentos HTTP y está pendiente de validación CI y revisión antes de integrarse en `main`.  
**Objetivo:** evolucionar el MVP hacia un motor de automatización visual ligero, seguro y persistente, inspirado en n8n y optimizado para HomeDroid.

## Principios de diseño
- Mantener Node.js como runtime principal y evitar dependencias obligatorias innecesarias.
- Instalar en HomeDroid con un comando de inicio sencillo.
- Priorizar funcionamiento local y bajo consumo de memoria.
- Separar editor, API, motor de ejecución, disparadores, integraciones y almacenamiento.
- No exponer servicios ni secretos sin autenticación y controles de seguridad.
- Añadir funciones por fases con pruebas automatizadas y criterios de aceptación.

## Fases aprobadas

### Fase 1 — Motor visual
**Estado: implementación inicial publicada; validación automatizada satisfactoria.**
- Implementado: editor con ordenación Drag & Drop y conexiones explícitas entre nodos.
- Implementado: motor de grafo con rutas IF true/false, nodos Switch, Set, Merge, Loop (salida de colección limitada), Transform, Wait/Delay y HTTP.
- Implementado: expresiones `{{$json.campo}}`, compatibilidad con flujos secuenciales anteriores y límites de nodos/pasos/tiempo.
- Implementado: pruebas unitarias del motor y prueba de integración HTTP que crea, persiste y ejecuta un flujo ramificado.
- Pendiente dentro de esta fase: ejecución individual de nodos, simulación aislada, validación visual en navegador y sincronización real de nodos Merge con múltiples ramas.
- Editor Drag & Drop con conexiones entre nodos.
- Nodos IF/ELSE, Switch, Merge, Loop, Wait y transformación de datos.
- Variables y expresiones para transferir datos entre nodos.
- Ejecución individual de nodos y modo de simulación.
- Validación de parámetros y límites de nodos/tiempo.

**Aceptación:** crear, guardar, editar y ejecutar un flujo ramificado; inspeccionar entradas, salidas y errores de cada nodo.

### Fase 2 — Disparadores y persistencia
**Estado: scheduler por intervalo, webhook entrante y persistencia del historial implementados; Cron avanzado y MQTT pendientes.**
- Implementado: cada flujo obtiene un token aleatorio propio para su webhook.
- Implementado: endpoint POST `/webhook/:workflowId/:token`, validación en tiempo constante y payload inicial disponible mediante expresiones `{{$json.campo}}`.
- Implementado: scheduler por intervalo configurable (60 segundos a 24 horas) para flujos activos.
- Implementado: historial persistente de las últimas 50 ejecuciones.
- Pendiente: expresiones Cron, MQTT Trigger/Publish y recuperación de tareas pendientes tras reinicio.
- Scheduler con intervalos y expresiones Cron.
- Webhooks entrantes con autenticación y validación.
- MQTT Trigger y MQTT Publish.
- Persistencia de workflows, ejecuciones y tareas pendientes.
- Recuperación controlada después de reiniciar el servicio.

**Aceptación:** disparar un flujo manualmente, por horario, webhook y MQTT; verificar persistencia tras reiniciar.

### Fase 3 — Seguridad
**Estado: protección inicial de API publicada; fase incompleta.**
- Implementado: token Bearer para todos los endpoints `/api/*`, comparación de token en tiempo constante y generación/almacenamiento local con permisos restringidos cuando no se define `ORQUESTADOR_API_TOKEN`.
- Implementado: la interfaz solicita el token y lo mantiene en `sessionStorage` durante la sesión.
- Pendiente: login de usuario, roles, bóveda de credenciales cifradas, permisos por operación, protección específica de webhooks y revisión SSRF avanzada.
- Autenticación y cierre de sesión.
- Roles y permisos básicos.
- Bóveda de credenciales cifradas.
- Protección de endpoints, webhooks y operaciones sensibles.
- Restricciones de red, validación de destinos y límites de ejecución.

**Aceptación:** acceso no autorizado denegado; secretos cifrados en reposo y nunca devueltos en respuestas/logs.

### Fase 4 — Confiabilidad y observabilidad
**Estado: persistencia básica de ejecuciones implementada; reintentos y diagnóstico avanzado pendientes.**
- Implementado: almacenamiento atómico de workflows e historial de las últimas 50 ejecuciones en `DATA_DIR`.
- Implementado: cada registro identifica si la ejecución se originó manualmente, por webhook o por scheduler.
- Implementado: reintentos configurables y backoff incremental limitado para nodos HTTP; número de intentos visible en el resultado del nodo.\n- Pendiente: reintentos configurables para otros tipos de integración y backoff exponencial con jitter.
- Rutas de error y timeout por nodo.
- Logs por ejecución y nodo.
- Historial persistente y estados de ejecución.
- Dashboard de salud y métricas.

**Aceptación:** simular fallos temporales y permanentes, observar reintentos y recuperar el estado sin duplicar acciones no idempotentes.

### Fase 5 — Integraciones
- HTTP Request con métodos REST y autenticación mediante credenciales.
- MQTT.
- Telegram y correo.
- Archivos y SSH.
- SQLite inicialmente; conectores opcionales PostgreSQL/MySQL.
- GitHub.

**Aceptación:** cada integración dispone de configuración validada, manejo de errores, timeout y documentación.

### Fase 6 — Administración
- Exportación/importación JSON.
- Backup y restore.
- Versionado y restauración de workflows.
- Plantillas reutilizables y subflujos.

**Aceptación:** exportar, importar y restaurar un workflow conservando configuración y conexiones.

### Fase 7 — IA asistida
- Conexión configurable a proveedores compatibles y modelos locales.
- Generación de borradores de workflows desde lenguaje natural.
- Diagnóstico y sugerencias de corrección.
- Aprobación humana antes de acciones sensibles.

**Aceptación:** IA genera un borrador revisable; no puede ejecutar acciones sensibles sin autorización explícita.

### Fase 8 — Rendimiento y escalabilidad
- Límites de memoria, concurrencia, tiempo y tamaño de datos.
- Ejecución local ligera por defecto.
- Workers opcionales para despliegues mayores.
- Pruebas de carga y estabilidad.

**Aceptación:** documentar consumo medido, límites recomendados y comportamiento bajo carga.

## Caso de uso de aceptación integral
Monitoreo de HomeDroid/NAS:
1. Schedule cada cinco minutos.
2. Consultar un endpoint de salud HTTP.
3. Evaluar la respuesta con IF.
4. Reintentar hasta tres veces con espera configurable.
5. Si persiste el fallo, registrar incidente y enviar Telegram.
6. Mostrar estado e historial en el dashboard.

## Puerta de calidad para deployment
No declarar una versión lista para deployment hasta cumplir:
- npm run check y suite de pruebas automatizadas satisfactorias.
- Pruebas de API, editor, motor, persistencia y recuperación.
- Revisión de seguridad: autenticación, autorización, secretos y protección SSRF.
- Prueba de arranque y /healthz en el entorno objetivo o entorno equivalente.
- Configuración de PORT y almacenamiento persistente documentada.
- README y notas de versión actualizados.
- Confirmación explícita de qué funciones están implementadas y cuáles siguen pendientes.

## Fuera de alcance inicial
- Replicar todas las integraciones de n8n.
- Ejecutar código arbitrario sin aislamiento.
- Exponer el panel directamente a Internet sin controles de seguridad.
- Hacer obligatorios Redis, Docker o servicios cloud.

## Estado actual
- Fase 1: primera entrega de motor de grafo y editor de conexiones publicada en `main`; GitHub Actions pasó las pruebas de sintaxis, motor, API y smoke test del servicio.
- Fase 2: webhook, scheduler por intervalo e historial persistente implementados; Cron avanzado, MQTT y recuperación tras reinicio pendientes.
- Fase 4: persistencia básica del historial y reintentos HTTP configurables implementados; rutas de error, recuperación de trabajos pendientes, logs por nodo y métricas pendientes.
- Fases 5 a 8: pendientes de implementación.
- Fase 3: protección inicial por token implementada; resto pendiente.
- Deployment HomeDroid: no ejecutado ni validado en el dispositivo.
- La aprobación del alcance no significa que todas las fases estén terminadas; no declarar el proyecto completo hasta superar todas las puertas de calidad.
\n\n## Actualización de implementación — reintentos HTTP\n- Rama de trabajo: `feature/retries-reliability`.\n- El nodo HTTP permite configurar `retryCount` (0–5 reintentos adicionales) y `retryDelayMs` (0–5000 ms); la espera aumenta por intento.\n- El resultado del nodo informa `attempts`; si se agotan los intentos, la ejecución finaliza con error explícito.\n- Pruebas añadidas para recuperación tras dos fallos transitorios y límite máximo de reintentos.\n- Pendiente: confirmar GitHub Actions para esta rama y revisar el resultado antes de integrar en `main`. No se considera validado por el mero hecho de añadir las pruebas.\n