# PRIVACY

## Dónde viven tus datos

| Qué | Dónde | Quién lo ve |
|---|---|---|
| Sesión OAuth por cliente y modo de acceso | `~/.gsc-mcp/` o `GSC_DATA_DIR`; se intentan aplicar permisos `0700` al directorio y `0600` al archivo | Tu proceso local; los tokens se envían a Google para autenticar |
| Credenciales aportadas por el usuario | Archivo en la ruta que configures; tú administras sus permisos | Tu proceso local, que las usa para autenticarse con Google |
| Perfiles (allowlists) | Mismo directorio, sin secretos | Solo tu máquina |
| Preferencia de estadísticas | `<GSC_DATA_DIR>/.gsc-telemetry.json` | Clientes locales del mismo directorio. El ID y la clave de borrado se generan solo tras aceptar. Mantén el archivo fuera de copias compartidas. |
| Respuestas de tools | Proceso MCP → tu cliente MCP | **Tu cliente y su proveedor de IA** |
| Historial opt-in | `<GSC_DATA_DIR>/history`, aislado por perfil/propiedad; GSC_HISTORY=1, 100 MiB, sin purga automática | Proceso local; las respuestas solicitadas llegan al cliente MCP |
| Caché/datasets y sesiones de auditoría | Memoria del proceso (datasets: 15 min desde su creación; sesiones: 15 min de inactividad; pueden expulsarse por capacidad o al terminar el proceso) | El proceso local; los resultados solicitados llegan al cliente MCP |

## Estadísticas opcionales

El asistente interactivo ofrece una sola elección por directorio en todos los países.
Enter rechaza sin perder funciones. Antes de aceptar no se genera un ID,
no se envían estadísticas ni se solicita el país. Tras aceptar, la siguiente
conexión MCP puede enviar recuentos y un ID aleatorio a `telemetry.gscmcp.dev`.
El ID representa un directorio de datos. Una misma persona
puede tener varios y varios clientes pueden compartir uno. Con permiso, el mismo ID permitiría reconocer el paso
a 2.0 si se conserva el directorio. Una primera observación puede corresponder
a una instalación anterior.

El [aviso y ejemplo de datos](https://gscmcp.dev/telemetry#schema) detalla
los recuentos previstos de actividad, cliente y versión. Solo con permiso,
Cloudflare procesa la IP para estimar el país en la primera observación
y en la actividad semanal. Podría procesar solicitudes en otros países.
El receptor guarda totales por país y claves derivadas hasta 90 días.
Excluye IP, ID original, credenciales, propiedades, consultas y resultados
de Search Console del almacenamiento. La supresión conserva una marca hasta
90 días para impedir reenvíos. Los totales ya agrupados permanecen hasta su
vencimiento. Los registros técnicos de infraestructura y las copias de seguridad
se gestionan por separado. Para consultas, acceso, oposición, rectificación
o supresión escribe a [privacy@gscmcp.dev](mailto:privacy@gscmcp.dev). Nunca publiques
identificadores o claves en una incidencia.

Consulta la decisión con `gsc telemetry status` y el ejemplo ficticio con
`gsc telemetry preview`. Para decidir más adelante usa `gsc telemetry enable` en tu terminal y vuelve a conectar el MCP.
Puedes retirar un permiso anterior con `gsc telemetry disable` sin conexión. La autorización
de Google y la comprobación de actualizaciones se gestionan por separado.

`gsc telemetry delete` desactiva las estadísticas y comprueba si quedan
claves para solicitar la supresión.
Si aparece una solicitud pendiente, debes repetir el comando cuando el servicio
esté disponible. `gsc telemetry reset` elimina las claves locales tras confirmar
y deja las estadísticas apagadas. Antes de usarlo o desinstalar, solicita la
supresión con `delete` y comprueba el resultado.

## Lo que "local" NO significa

El servidor se ejecuta en tu equipo sin una cuenta de GSC MCP.
NO significa que las respuestas se queden en tu máquina: tu cliente MCP las
envía a su proveedor de IA para redactar la respuesta. Lee la política de tu
cliente antes de consultar propiedades sensibles.

## Avisos de actualización

En instalaciones globales, locales en `node_modules` y npx, una lectura MCP
puede consultar la última versión pública del paquete en el registro de npm.
El resultado se guarda durante una hora. La consulta excluye propiedades,
credenciales de Google y métricas. Usa `GSC_UPDATE_CHECK=0` para desactivarla.

## Limpieza

- `auth logout` borra la sesión local del cliente OAuth y modo de acceso activos, incluida la copia anterior en `oauth-token.json` si coincide. Conserva las demás sesiones y los permisos en Google.
- `auth revoke --yes` solicita la revocación en Google y, si tiene éxito, borra la sesión local correspondiente. [Google puede revocar otros permisos de la misma cuenta en el mismo proyecto](https://developers.google.com/identity/protocols/oauth2/web-server#tokenrevoke).
- Borrar el directorio de datos activo elimina la sesión y los perfiles guardados allí. Si configuraste `GSC_DATA_DIR`, ese es el directorio a revisar, no necesariamente `~/.gsc-mcp/`.
- Las exportaciones y los reportes guardados con opt-in son archivos tuyos; no se borran solos. Tampoco se eliminan las credenciales que aportaste desde otras rutas.

## Permisos mínimos

Quick Connect usa el cliente OAuth compartido y solo admite lectura.
La escritura requiere OAuth propio o service account con permisos adecuados.
Scope único `webmasters.readonly` por defecto. Con esos modos, `GSC_ACCESS_MODE=full` solicita
además `webmasters` e `indexing` y habilita envíos de sitemaps y notificaciones
de URL. No solicita Gmail, Drive ni Analytics. Sin la variable nueva, la
configuración legacy conserva sus scopes y su control separado de escritura.

## Uso de APIs de Google

GSC MCP llama a las APIs de Search Console e Indexing directamente desde tu
máquina. El desarrollador no recibe los datos de Google ni los usa para publicidad. Las lecturas analizan tus propias propiedades cuando lo
pides; las escrituras solo ocurren con acceso `full` y acción explícita tuya
(sitemaps, notificaciones de URL). Las auditorías web descargan páginas, robots.txt y sitemaps de propiedades
autorizadas. La auditoría de imagen también puede descargar imágenes de
hosts públicos externos, como una CDN. Las respuestas van al cliente MCP y
a su proveedor de IA; su retención sigue la política de tu cliente. Antes de
conectar, revisa las condiciones y ajustes de retención, entrenamiento y
revisión humana de ambos. GSC MCP no controla esos servicios ni garantiza
que excluyan tus datos del entrenamiento.
Reglas de datos de Google: https://developers.google.com/terms/api-services-user-data-policy
Esta página no afirma estado de verificación o aprobación.

## Comprobación de actualizaciones

Las instalaciones globales de npm y Bun pueden consultar el registro público de
npm al usar el CLI interactivo o una consulta de lectura del MCP. Esa petición
solo solicita la versión del paquete y no envía credenciales, propiedades ni
datos de Search Console. El resultado se guarda en caché local durante una hora.
Define `GSC_UPDATE_CHECK=0` en el entorno del CLI o del MCP para desactivar la
comprobación automática.

## Contacto

Mantenedor: Sonni Vasquez — https://sonnivasquez.com — https://github.com/sonnivasquez
Privacidad y derechos: [privacy@gscmcp.dev](mailto:privacy@gscmcp.dev). No envíes claves ni credenciales.

## Auditorías e historial bajo demanda

Las auditorías descargan HTML, robots.txt y sitemaps de las propiedades
autorizadas. No ejecutan JavaScript ni tareas programadas. Las sesiones de
auditoría caducan en memoria tras quince minutos de inactividad y se pierden
al cerrar el servidor. GSC_HISTORY=1 habilita, por separado de GSC_EXPORTS,
registro de cambios y mediciones solicitadas explícitamente. Pueden contener
URLs y consultas sensibles; no guardan HTML completo, tokens ni credenciales.
El límite del historial es 100 MiB y una eliminación cancelada después de
borrar archivos puede quedar parcial. Para eliminarlos usa gsc_change_impact
con action=delete y changeId o revisa
el directorio history. Logout no elimina el historial; no hay purga automática.
