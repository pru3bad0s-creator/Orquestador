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
| Environment variables | Ninguna obligatoria |

El servidor escucha en `0.0.0.0` y respeta la variable `PORT` que inyecte HomeDroid. Si HomeDroid permite persistencia, monta un directorio persistente y define `DATA_DIR` apuntando a él; de lo contrario, los flujos guardados podrían perderse al recrear el deployment.

## Funciones incluidas

- Editor web adaptable a móvil y TV.
- Nodos Trigger manual, Set, Condición, HTTP Request y Delay.
- Guardar, editar, eliminar y ejecutar flujos.
- Historial de las últimas 50 ejecuciones en memoria.
- API REST y endpoint `/healthz`.
- Sin dependencias npm externas.

## Endpoints

- `GET /healthz`
- `GET /api/workflows`
- `POST /api/workflows`
- `PUT /api/workflows/:id`
- `DELETE /api/workflows/:id`
- `POST /api/workflows/:id/run`
- `GET /api/executions`

## Seguridad y alcance

Este es un MVP de automatización, no un reemplazo completo de n8n. HTTP Request acepta solo HTTPS y bloquea destinos que resuelven a direcciones privadas/reservadas; no admite redirecciones. No hay autenticación integrada: úsalo solo en una red de confianza y no lo publiques directamente en Internet. No introduzcas credenciales ni secretos en los flujos. Las ejecuciones son secuenciales y no hay scheduler, webhooks entrantes ni ejecución de código arbitrario.

## Validación local

```sh
npm run check
npm start
```

Luego abre `http://<IP-DE-HOMEDROID>:<PUERTO>/` y valida `/healthz`.