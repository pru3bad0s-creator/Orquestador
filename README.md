# Orquestador para HomeDroid

Aplicación web ligera inspirada en herramientas de automatización visual como n8n. Permite diseñar flujos sencillos, guardarlos en JSON y ejecutarlos desde una interfaz web.

## Despliegue en HomeDroid

Configura un deployment nuevo con estos valores:

| Campo | Valor |
|---|---|
| Repository | `pru3bad0s-creator/Orquestador` |
| Clone URL | `https://github.com/pru3bad0s-creator/Orquestador.git` |
| Branch | `main` |
| Runtime | `Node.js` |
| Build command | Vacío |
| Start command | `npm start` |
| Port | `3000` (o el puerto asignado por HomeDroid mediante `PORT`) |
| Node | `18+` |
| Environment variables | `ORQUESTADOR_API_TOKEN` recomendado; `DATA_DIR` y `HTTP_ALLOWED_HOSTS` opcionales |

El servidor escucha en `0.0.0.0` y respeta la variable `PORT` que inyecte HomeDroid. Configura `ORQUESTADOR_API_TOKEN` con un secreto largo y aleatorio. Si necesitas consultar servicios HTTP privados de tu LAN (por ejemplo `http://192.168.100.40:8800/healthz`), define `HTTP_ALLOWED_HOSTS` con los hosts/IP exactos separados por comas; no agregues rangos completos ni destinos que no controles. Si no lo configuras, Orquestador genera un token y lo muestra una sola vez en los logs de inicio; guárdalo. Monta un directorio persistente y define `DATA_DIR` apuntando a él para conservar flujos y el token generado entre recreaciones.

## Funciones incluidas

- Editor web adaptable a móvil y TV.
- Nodos Trigger manual, Set, IF/Condición, Switch, Merge, Loop (salida de colección), Transform, HTTP Request y Wait/Delay.
- Reintentos configurables por nodo HTTP (0 a 5 intentos adicionales) con espera incremental limitada.
- Motor de ejecución por grafo con conexiones `main`, `true`, `false` y `default`.
- Editor para definir conexiones entre nodos y expresiones `{{$json.campo}}`.
- Compatibilidad con flujos secuenciales guardados por el MVP anterior.
- Límites de ejecución: 100 nodos, 500 pasos y 60 segundos por flujo.
- Guardar, editar, eliminar y ejecutar flujos.
- Historial persistente de las últimas 50 ejecuciones, incluyendo ejecuciones manuales, webhook y scheduler.
- Registro del número de intentos efectuados por cada nodo HTTP.
- API protegida mediante token Bearer; el endpoint `/healthz` y la interfaz estática permanecen públicos. La interfaz solicita el token y lo conserva en la sesión del navegador.
- API REST y endpoint `/healthz`.
- Sin dependencias npm externas.

## Autenticación de API

Todos los endpoints bajo `/api/*` requieren el encabezado `Authorization: Bearer <TOKEN>`. La interfaz solicita el token al abrirse y lo mantiene solo en la sesión actual del navegador. `/healthz` y la página estática no requieren token.

Ejemplo de consulta:

```sh
curl -H "Authorization: Bearer $ORQUESTADOR_API_TOKEN" http://<HOST>:<PORT>/api/workflows
```

No compartas el token ni lo incluyas en capturas, flujos exportados o repositorios.

## Endpoints

- `GET /healthz`
- `GET /api/workflows`
- `POST /api/workflows`
- `PUT /api/workflows/:id`
- `DELETE /api/workflows/:id`
- `POST /api/workflows/:id/run`
- `GET /api/executions`
- `POST /webhook/:workflowId/:token` (token único por flujo, generado al crearlo)

## Seguridad y alcance

Este es un MVP de automatización, no un reemplazo completo de n8n. HTTP Request acepta HTTPS público y bloquea destinos privados/reservados. HTTP hacia hosts locales solo se permite si el host exacto está en `HTTP_ALLOWED_HOSTS`; no admite redirecciones. No hay autenticación integrada: úsalo solo en una red de confianza y no lo publiques directamente en Internet. No introduzcas credenciales ni secretos en los flujos. Las ejecuciones son secuenciales y todavía no hay scheduler, webhooks entrantes, autenticación, bóveda de credenciales ni ejecución de código arbitrario. El motor gráfico y el editor de conexiones constituyen la primera fase de evolución; las fases restantes están descritas en `ROADMAP.md`.

## Validación local

```sh
npm run check
npm test
npm start
```

Luego abre `http://<IP-DE-HOMEDROID>:<PUERTO>/` y valida `/healthz`.