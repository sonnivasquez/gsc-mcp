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

## Estadísticas opcionales · Aviso 6

Sonni Vasquez, persona natural establecida en Perú, es el responsable de
estas estadísticas. Puedes escribirle a [privacy@gscmcp.dev](mailto:privacy@gscmcp.dev).
Con tu consentimiento mide la adopción, el uso recurrente y las actualizaciones
de GSC MCP. No vende estos datos ni los usa para publicidad o para vincularlos
a cuentas de Google.

El asistente interactivo ofrece una sola elección por directorio en todos los
países. Enter rechaza sin perder funciones. Antes de aceptar no se genera un ID,
no se envían estadísticas ni se consulta el país. El acceso a Google y la
comprobación de actualizaciones son independientes. Si otras personas usan el
mismo directorio, deja las estadísticas apagadas o usa uno privado.

### Solo para la copia privada de siete días

Dos invitaciones permiten probar dos clientes distintos. El país no condiciona
el acceso. La copia privada muestra el inicio y el cierre en UTC antes de
pedir permiso. Guarda la elección y las claves en `.gsc-telemetry.json.trial`,
separadas de las del paquete público. Conserva también en privado el archivo
`.gsc-telemetry.json.trial-key`. Tenerlo no activa las estadísticas.

Esta copia usa `trial.gscmcp.dev` para los recuentos, la consulta y el borrado.
Solo los recuentos incluyen la clave de invitación en una cabecera HTTPS.
El primer envío aceptado vincula el cupo a una clave derivada de la instalación.
El borrado elimina ese vínculo y deja el cupo cerrado. La limpieza diaria
retira los cupos al finalizar el piloto. Los envíos se detienen al cumplirse
168 horas desde el inicio común, incluso con el MCP abierto. Conserva la copia
privada y el directorio para consultar o borrar la actividad después del cierre.
El permiso del piloto no activa la telemetría del paquete público.

### Qué se guarda y qué se envía

Al aceptar se guardan en tu directorio la versión e idioma del aviso, la fecha
de aceptación, una clave privada y un ID aleatorio de instalación. Las marcas
locales por periodo evitan envíos repetidos. El ID se comparte entre los
clientes del directorio y permite reconocer actividad entre versiones, incluido
el paso a 2.0. Las instalaciones observadas pueden corresponder a usuarios
anteriores. Una persona puede tener varios directorios.

En el paquete público, las siguientes conexiones MCP pueden enviar a `telemetry.gscmcp.dev` el ID,
la primera observación, conexiones, actividad correcta, familia de cliente,
versión y cambios de versión por periodo. El primer lote incluye la aceptación explícita, la versión del aviso, el idioma y el día
UTC de aceptación. Solo se envía la declaración durante los primeros 90 días UTC,
hasta recibir confirmación o si falta la constancia. El servidor registra también el
día UTC de recepción. Conserva una sola declaración mientras haya actividad
vinculada. La hora exacta y el comprobante completo permanecen en el equipo.
Esta declaración acredita lo informado por el cliente, sin verificar la identidad de una persona.

Tras 90 días UTC sin intentar enviar recuentos, el MCP desactiva los envíos.
A partir del día 90 desde la aceptación, el receptor solo cuenta si conserva
actividad vinculada y la declaración vigente. Si faltan, rechaza el lote y
el MCP deja de compartir. Una copia anterior al borrado confirmado no puede
restablecer el permiso en el servidor. Para volver a participar, ejecuta
`gsc telemetry enable` y acepta. El asistente no vuelve a preguntar por sí solo.

El origen figura como desconocido o
como reactivación si antes se aceptó y después se retiró el permiso.
El [ejemplo del aviso](https://gscmcp.dev/telemetry#schema) usa datos ficticios.
Se excluyen propiedades, URLs, consultas, instrucciones, credenciales y
resultados de Search Console.

Cloudflare procesa la IP y metadatos de conexión para entregar y proteger
las solicitudes. Solo tras aceptar se usa la estimación de país por IP en la
primera observación del directorio. La actividad semanal se cuenta sin país. Una VPN puede cambiar el país.
La base D1 de estadísticas de GSC MCP está en la Unión Europea. Cloudflare y
sus [subencargados](https://www.cloudflare.com/gdpr/subprocessors/) pueden
procesar solicitudes o prestar soporte en otros países. Puedes consultar las
garantías aplicables al contacto de privacidad.

### Plazos y supresión

La aplicación conserva marcas de actividad con claves derivadas y totales
agrupados, incluidos los de país, hasta 90 días en la base activa. Esas claves
permiten relacionar la actividad del mismo directorio. Para restar su aporte
de los totales se vinculan el país inicial y el origen a la primera observación
hasta su retirada o vencimiento, como máximo 90 días. La aplicación descarta
la IP y el ID original. Tras el borrado o vencimiento, los estados anteriores
pueden seguir siendo recuperables hasta 30 días más mediante
[Time Travel de D1](https://developers.cloudflare.com/d1/reference/time-travel/).
Los registros de seguridad e infraestructura tienen plazos independientes.

Para evitar que una restauración recupere actividad eliminada, el receptor
guarda también en una base D1 separada la marca de bloqueo con su clave
derivada y su fecha de vencimiento. Ambas copias vencen a la vez. El borrado
queda pendiente de confirmación si falla la segunda copia. El servidor vuelve
a intentar copiar la marca sin prolongar el plazo.

- `gsc telemetry status` muestra la elección y, si está vigente, el aviso, idioma y fecha de aceptación. La hora exacta solo está en tu equipo. `gsc telemetry preview` muestra un ejemplo ficticio.
- Los permisos de avisos anteriores quedan desactivados. Para aceptar usa `gsc telemetry enable` en tu terminal y vuelve a conectar el MCP.
- `gsc telemetry receipt` exporta el último comprobante local en JSON. Muestra el alcance, la versión del aviso, el idioma y las fechas de aceptación y fin. No incluye claves ni ID. Se conserva durante el permiso y hasta 90 días después, salvo nueva aceptación o reinicio. Es editable y no certifica el borrado remoto. Las claves y comprobantes vencidos se limpian al volver a usar el programa.
- `gsc telemetry pause` (también `disable`) detiene los envíos sin conexión ni solicitud de borrado. Volver a compartir requiere aceptar de nuevo y genera otro ID.
- Desde el aviso 4, `gsc telemetry access` permite ver las marcas de actividad vigentes de este directorio. En una terminal privada, escribe `access` para enviar una clave de lectura independiente por cada identidad disponible. Enter cancela. La consulta funciona también durante la pausa o mientras el borrado esté pendiente, hasta 90 días desde el último intento de envío, sin reactivar las estadísticas. Las claves de pruebas anteriores solo permiten solicitar el borrado.
- El informe muestra día UTC, métrica, periodo, familia de cliente o versión cuando corresponda y elegibilidad para el cálculo de activación. También muestra la declaración y, cuando corresponda, el país y origen iniciales. No incluye totales de país, copias de recuperación ni la marca de bloqueo. Una lista vacía solo indica que no se encontraron marcas de uso vigentes para esa clave.
- `gsc telemetry withdraw` (también `delete`) retira el permiso y solicita el borrado en un paso. Detiene el envío de inmediato y después envía las claves privadas de supresión disponibles al receptor. Este elimina las marcas de actividad vinculadas y conserva un bloqueo de reenvío hasta 90 días. En la versión pública también se borran la declaración, el país y el origen vinculados, se resta el aporte del directorio de todos los totales y se eliminan los grupos vacíos. El control de cuota diaria y la cobertura, sin identificador, se conservan por separado. Se descarta cada clave confirmada.
- Si el borrado queda pendiente, conserva el directorio y repite el comando antes de que venzan las claves. El cliente no reenvía las claves automáticamente. Los bloqueos del entorno como `GSC_TELEMETRY=0` impiden también la consulta y el borrado remotos. Antes de desinstalar, solicita la supresión. Confirmar `gsc telemetry reset` descarta las claves y el comprobante locales y deja los envíos apagados. No borra datos remotos.

### Privacidad y derechos

Para información, acceso, rectificación, oposición, supresión, limitación o
portabilidad según corresponda, escribe a [privacy@gscmcp.dev](mailto:privacy@gscmcp.dev).
Sonni Vasquez atiende personalmente las solicitudes y usa tu dirección y
mensaje para ese fin, por separado de las estadísticas. Cloudflare reenvía el
correo entrante al Gmail personal del responsable. Ambos proveedores pueden
procesarlo fuera de tu país. A los 30 días del cierre de cada caso, el responsable revisa
y elimina manualmente la correspondencia. Si existe una obligación legal o una
reclamación pendiente, documenta la excepción y conserva solo lo indispensable
mientras dure. El plazo se aplica a la correspondencia bajo su control. Los
[registros de Cloudflare](https://developers.cloudflare.com/email-service/observability/logs/)
y las [copias de Google](https://policies.google.com/technologies/retention?hl=es) siguen sus
propios ciclos. Este plazo es independiente de la recuperación de D1.

Si perdiste el directorio, puede que no podamos localizar tus
registros a partir del correo. No envíes IDs, claves, archivos de preferencias
ni credenciales. También puedes acudir a la autoridad de protección de datos
de tu jurisdicción.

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
