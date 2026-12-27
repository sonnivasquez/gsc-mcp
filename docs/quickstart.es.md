# Guía rápida

Conecta tu asistente de IA con Google Search Console en tres pasos: instala el MCP, inicia sesión en Google y elige una propiedad y un cliente.

For English, see the [English quickstart](quickstart.md).

## 1. Instala

Necesitas **Node.js 22 o superior**. El instalador usa npm de forma predeterminada. También puedes usar Bun como gestor de paquetes, pero Node sigue siendo necesario para ejecutar el comando `gsc`.

Las estadísticas están desactivadas por defecto en todo el mundo. El asistente interactivo pregunta una vez por directorio. Enter rechaza. Para aceptar más adelante usa `gsc telemetry enable` y vuelve a conectar el MCP. [Consulta los datos y controles](https://gscmcp.dev/telemetry#es).

Usa `gsc telemetry status` tras instalar globalmente con npm o Bun, `npx -y @sonnivasquez/gsc-mcp telemetry status` o `bunx @sonnivasquez/gsc-mcp telemetry status` con el mismo directorio de datos. Para bloquear la pregunta y los envíos, configura `GSC_TELEMETRY=0` en la terminal o en el plugin. En Docker usa `-e GSC_TELEMETRY=0`. El agente debe dejarte la decisión.

En una terminal privada, usa `gsc telemetry access` y escribe `access` para consultar la actividad vinculada. El informe incluye tu declaración y, si constan, el país y el origen iniciales. Al retirar el permiso también se resta tu aporte de los totales. Enter cancela. Usa `gsc telemetry receipt` para exportar el último comprobante local sin claves. Para pausar sin conexión, usa `gsc telemetry pause` (o `disable`). Para retirar el permiso y enviar las claves de borrado en un paso, usa `gsc telemetry withdraw` (o `delete`). Si queda pendiente, conserva el directorio y reintenta manualmente.

### curl

Instala la última versión de forma global y abre la configuración:

```bash
curl -fsSL https://gscmcp.dev/install.sh | sh
```

Para instalar con Bun en vez de npm:

```bash
curl -fsSL https://gscmcp.dev/install.sh | sh -s -- --manager bun
```

### npm

```bash
npm install -g @sonnivasquez/gsc-mcp && gsc setup
```

### Bun

```bash
bun install -g @sonnivasquez/gsc-mcp && gsc setup
```

Ambos comandos instalan la última versión de forma global. `gsc` seguirá disponible al cerrar la terminal o borrar la caché del gestor.

## 2. Conecta Google y tu cliente MCP

La configuración es silenciosa por defecto; añade `--verbose` para ver el detalle completo o
`--dry-run` para previsualizar sin cambios. Te guía en tres pasos:

1. Inicia sesión: elige `Quick Connect (recomendado, solo lectura, sin indexación)` e inicia
   sesión en Google desde el navegador. Para acceso completo, usa `Custom OAuth (acceso completo,
   indexación)` o `Service Account (acceso completo, indexación)` con acceso
   `Completo (datos + indexación)` en vez de `Solo lectura (solo datos)`. El acceso completo pide
   una confirmación separada antes de habilitar escrituras.
2. Selecciona la propiedad de Search Console: pulsa Enter para la primera, elige números para una
   lista explícita, o elige `[0]` (o `all`) para todas las actuales y futuras, lo que avisa y pide
   una segunda confirmación.
3. Elige tu cliente MCP (`desktop`, `code`, `cursor`, `codex`, `opencode`, `pi` o `Formato JSON`).
   Revisa la vista previa y aprueba los cambios de configuración cuando se te solicite. La
   configuración conserva los demás servidores MCP. OpenCode y Pi solo se configuran de forma global.

Solo lectura es el valor predeterminado. `--yes` acepta los valores predeterminados, así que nunca
activa las operaciones de escritura, la consulta de muestra ni la instalación de la skill de agente
(ambas estrictamente opt-in).

Copia este prompt en un agente que pueda ejecutar comandos de terminal y configurar servidores MCP. El prompt está en inglés; completa tú el inicio de sesión de Google en el navegador.

```text
Install @sonnivasquez/gsc-mcp globally with npm (or Bun if I prefer), then run gsc setup.
Use read-only Quick Connect. Help me sign in to Google, choose my Search Console property,
and connect this MCP to my client without removing other MCP servers. Never ask me to paste
credentials or tokens into chat. Verify with gsc doctor and tell me if I need to restart
my client. Do not run a Search Console query until I ask.
```

Quick Connect no requiere configurar Google Cloud y solo da acceso de lectura. Para usar tu propio cliente OAuth, una cuenta de servicio o acceso completo, consulta la [guía de credenciales](https://gscmcp.dev/docs/credentials). Para configurar un cliente específico, consulta [clientes compatibles](https://gscmcp.dev/docs/clients).

## 3. Comprueba la conexión

```bash
gsc doctor
gsc auth status
```

`gsc doctor` comprueba el tiempo de ejecución y la configuración local. `gsc auth status` muestra el estado de la sesión guardada. Para validar el acceso con una solicitud mínima a Google, ejecuta:

```bash
gsc auth status --online
```

Si tu cliente no muestra las herramientas MCP al terminar la configuración, reinícialo. El servidor ofrece **34 herramientas** para rendimiento de Search Console, comparaciones, indexación, sitemaps e informes. Consulta el [catálogo de herramientas](tools.md).

Para probar una auditoría, pide una auditoría de página bajo demanda para
una URL autorizada. Se lee el HTML HTTP sin ejecutar JavaScript: revisa estado,
cobertura y advertencias. Continúa con el cursor devuelto cuando lo solicites.
El historial persistente es opcional y requiere `GSC_HISTORY=1`, independiente
de las exportaciones. Consulta [entradas, límites y ejemplos](tools.md#auditorías-bajo-demanda-110).
Comprueba la versión con `gsc --version` y `gsc_capabilities` tras reiniciar
el cliente; 1.0.0 no incluye estas cinco auditorías.

Para analizar búsquedas de marca y sin marca, rendimiento web multimodal o
varios países o dispositivos, usa `gsc_search_analytics` a partir de la
versión 1.2.0. [Ejemplos de Search Analytics](tools.md#ejemplos-de-search-analytics).

## Actualiza o desinstala

El actualizador conserva tus tokens de Google, perfiles y configuraciones de clientes. Revisa las notas de la versión por si necesita pasos específicos y reinicia tu cliente MCP después de actualizar.

Desde la 1.4.0, el actualizador verifica los requisitos de la versión elegida, incluso con `--to`. Si el ejecutable actual es incompatible o faltan requisitos verificables, conserva el paquete. Ejecuta `gsc doctor` sin conexión para ver el gestor de instalación, la versión de Node o Bun y el comando que escribiría el asistente. Compara la ruta con la configurada en tu cliente. Una instalación de Bun puede arrancar con Node.

**Si vienes de una versión anterior y te saltas la 1.4.0**, el actualizador antiguo carece de esta protección. Antes de actualizar, ejecuta `npm view @sonnivasquez/gsc-mcp@latest engines` y consulta la versión del ejecutable del cliente con `node --version` o `bun --version`. Para un destino concreto, sustituye `latest` por su versión exacta. Actualiza ese ejecutable o fija una 1.x compatible. Por ejemplo, en Node 22 puedes mantener `@sonnivasquez/gsc-mcp@1.3.2` en los argumentos de npx. Para un plugin o una ruta local, cambia la copia que usa el cliente. Reconecta y comprueba `gsc_capabilities`.

Para actualizar una instalación global compatible, ejecuta

```bash
gsc update
```

Para comparar la versión instalada con la última del registro sin instalar nada, ejecuta `gsc update --check`. `gsc doctor --online` muestra la misma comparación.

En instalaciones globales con npm o Bun, `gsc setup` y `gsc auth login` pueden
ofrecerte una actualización en una terminal interactiva antes de continuar.
GSC MCP también puede avisarte una vez por versión durante una consulta de
lectura. Si eliges actualizar desde el chat, ejecuta el comando sugerido
`gsc update --to <versión>`, reconecta el servidor y repite la consulta. Define
`GSC_UPDATE_CHECK=0` en el entorno del CLI o del MCP para desactivar la detección automática.

Vuelve a instalar con tu gestor preferido para actualizar:

```bash
npm install -g @sonnivasquez/gsc-mcp
```

Con Bun, ejecuta `bun install -g @sonnivasquez/gsc-mcp`. Después de actualizar, comprueba con `gsc --version` y **reinicia tu cliente MCP**: el servidor anterior sigue corriendo hasta que lo reinicies.

Para quedarte en una versión concreta o volver atrás, indica la versión:

```bash
npm install -g @sonnivasquez/gsc-mcp@1.3.2
```

Actualizar, fijar o revertir versión no toca tus tokens de Google, tus perfiles ni la configuración de tus clientes. Para quitar el CLI, usa `npm uninstall -g @sonnivasquez/gsc-mcp` o `bun remove -g @sonnivasquez/gsc-mcp`. Quitar el paquete tampoco elimina tus tokens locales de Google. Consulta la [guía de desinstalación](https://gscmcp.dev/docs/uninstall) si también quieres borrar los datos locales o revocar el acceso.

## Más ayuda

- [Referencia de comandos CLI](https://gscmcp.dev/docs/commands)
- [Solución de problemas](https://gscmcp.dev/docs/troubleshooting)
- [Privacidad y manejo de datos](../PRIVACY.md)
