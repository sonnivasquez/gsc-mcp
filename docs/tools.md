# Tools canónicos

## Política de catálogo

- Un único catálogo actual de 34 `gsc_*`, incluidos los 29 anteriores y
  cinco auditorías nuevas. Los 24 nombres legacy equivalentes están retirados;
  sus capacidades viven en los canónicos (ver `compatibility-manifest.json`).
- Una herramienta nueva solo entra si aporta una capacidad diferente:
  no otra versión del mismo análisis por tipo de búsqueda, país,
  dispositivo o filtro. Esas variantes son parámetros, no tools.
- Clases (`kind` en `gsc_capabilities`): `read` (23), `write`
  (`gsc_submit_*`, mutan Google), `fetch` (auditorías web, incluidas `gsc_image_page_audit`,
  descarga tus páginas/imágenes), `local` (`gsc_export_dataset`,
  `gsc_generate_report`, `gsc_change_impact`; sus efectos locales requieren opt-in).
  Historial (`GSC_HISTORY=1`) y exportación (`GSC_EXPORTS=1`) son gates
  independientes; el análisis de cambios transitorio no escribe.
- Escritura: `GSC_ACCESS_MODE=full` habilita los tres envíos. Readonly los
  bloquea antes de llamar a Google; `doctor` informa `write_ops`. Sin la variable
  nueva se conserva el control legacy: `GSC_SCOPES=full` y `GSC_ENABLE_WRITE=1`.

`status`: `ok` | `partial` (lote con fallos) | `error` (fallo total).

Los resultados parciales llevan `status: "partial"` y `meta.incomplete: true`.
Los informes y las recomendaciones incluyen avisos por fuente. Si todas las
fuentes fallan se devuelve `error`. Una consulta válida sin filas es distinta
de un fallo de acceso.

- Si una consulta de páginas falla después de recuperar candidatos,
  `gsc_content_candidates` y la categoría `create` de `gsc_content_recommendations`
  conservan los resultados válidos. El aviso `PARTIAL` incluye el código de
  error y cuántas consultas se completaron. En la cobertura de candidatos,
  `requestBudget` indica que se agotó el presupuesto y `expansionFailed`
  señala un fallo al consultar páginas.

- En las comparaciones de totales, si falta la fila de algún período,
  `changeObserved` es falso y las diferencias absolutas y porcentuales
  son `null`. Si se observó una base de cero, el porcentaje de esa métrica
  es `null` y `deltaClicksPctReason` o `deltaImpressionsPctReason` indica
  `ZERO_BASELINE`. Revisa `NO_OBSERVATIONS` antes de interpretar los totales.
- `gsc_analyze_traffic_drop` distingue `dropsTotal` y `vanishedTotal` de las
  listas de ejemplos. `gsc_check_update_impact` usa esos totales antes de limitar
  las listas y señala si se alcanzó `maxFetchRows`. El calendario de referencia
  usa los intervalos del historial de incidentes de Google en hora del Pacífico.
- En `gsc_detect_cannibalization`, `meta.coverage.fetchedRows` cuenta filas de
  consulta y página. Los candidatos se cuentan en `candidatesTotal`. Cada serie
  temporal tiene su propia `temporalCoverage`.
- Usa `scope` en `gsc_search_analytics`. Las comparaciones y la detección de
  canibalización rechazan ese parámetro. En TypeScript, comprueba si la posición
  es nula cuando el tipo de búsqueda es dinámico. Para una superficie conocida
  como web, conserva el tipo literal con `searchType: "web" as const`.

## Fechas y rangos

- `preset`: `last_7_days`, `last_28_days`, `last_90_days`. Terminan en
  hoy-PT menos 3 días (`conservative_lag`: default de producto, no garantía).
- O rango explícito `startDate/endDate` (`YYYY-MM-DD`, inclusivas).
- `baseline`: `previous_period` (defecto en comparaciones), `previous_year`
  o rango explícito. Ventanas de distinta duración avisan (usa tasas diarias).

## Métricas y unidades

`clicks`, `impressions`: enteros. `ctr`: fracción 0..1 (solo agregados:
`sum(clicks)/sum(impressions)`). `position`: media ponderada por impresiones.
Deltas: `deltaX = actual − base`; `%` solo con base positiva
(`ZERO_BASELINE` si base = 0); `positionImprovement = base − actual`
(positivo = mejora).

## Respuestas compactas

Desde la versión 1.4.0, `gsc_search_analytics` y `gsc_performance_overview` aceptan
`"compact": true`. El resultado es el mismo JSON en una línea. Si omites el
parámetro o usas `false`, conservas la sangría habitual. Los espacios dentro de
los valores se conservan. Los filtros, las unidades, los avisos, los errores y
los límites de filas se aplican igual en ambos formatos.

```json
{"tool":"gsc_search_analytics","arguments":{"siteUrl":"https://example.com/","startDate":"2026-11-01","endDate":"2026-11-30","dimensions":["query"],"resultLimit":50,"compact":true}}
```

Para consultar más filas ya recuperadas, pasa `meta.datasetId` a
`gsc_get_dataset` en la misma sesión y perfil. Sigue `data.nextCursor` hasta
que sea `null`. La paginación local evita nuevas consultas a Google.

```json
{"tool":"gsc_performance_overview","arguments":{"siteUrl":"https://example.com/","preset":"last_90_days","includeComparison":true,"compact":true}}
```

El resumen mantiene la serie temporal y la comparación solicitadas. Usa
`includeTimeline: false` si prefieres omitir la serie.

## Catálogo

| Tool | Tipo | Hace |
|---|---|---|
| `gsc_capabilities` | `read` | Tools, auth, límites, allowlist. Sin red ni credenciales. |
| `gsc_list_sites` | `read` | Propiedades autorizadas, incluidos perfiles con `platformProperty` cuando Google lo devuelve. |
| `gsc_search_analytics` | `read` | Consulta por `date,page,query,country,device,hour,searchAppearance,brandedClassification`. Admite `scope=generativeAi`, `searchType=webMultimodal`, `aggregationType` y `filterLists` de país o dispositivo. Ordena el dataset recuperado y devuelve `datasetId`. |
| `gsc_performance_overview` | `read` | Totales de la fila agregada + serie `date` + comparación opcional. Nunca suma tops. |
| `gsc_compare_periods` | `read` | Join completo por clave: `compared`, `not_observed_in_current`, `not_observed_in_baseline`. Ausencia ≠ cero. |
| `gsc_page_queries` | `read` | Queries observadas para una URL exacta (filtro `page equals`). |
| `gsc_query_pages` | `read` | Páginas observadas para una query exacta. Dos URLs ≠ canibalización probada. |
| `gsc_inspect_urls` | `read` | 1–10 URLs, concurrencia 3, orden estable, parcial con éxitos. Inspección de índice, no live. |
| `gsc_list_sitemaps` | `read` | Sitemaps registrados. Lectura; jamás envía. |
| `gsc_get_dataset` | `read` | Pagina un resultado previo (cero llamadas Google). TTL 15 min, por perfil. |
| `gsc_check_update_impact` | `read` | Ventana de caída vs updates confirmados; coincidencia temporal, no causal. |
| `gsc_find_opportunities` | `read` | Candidatos según reglas y umbrales explícitos. |
| `gsc_detect_cannibalization` | `read` | Consultas compartidas; evidencia candidata, temporal opcional. |
| `gsc_analyze_segments` | `read` | Compara segmentos definidos; pueden solaparse. |
| `gsc_export_dataset` | `local` | Exporta dataset local con `GSC_EXPORTS=1`; no sobrescribe. |
| `gsc_analyze_traffic_drop` | `read` | Descompone cambios observados y evidencia faltante. |
| `gsc_content_decay` | `read` | Candidatos de caída en tres ventanas. |
| `gsc_check_alerts` | `read` | Evalúa reglas solo bajo demanda; no monitoriza. |
| `gsc_content_candidates` | `read` | Consultas observadas a posiciones débiles. |
| `gsc_content_recommendations` | `read` | Recomendaciones candidatas con evidencia. |
| `gsc_multi_site_overview` | `read` | Estado por propiedad, con fallos aislados. |
| `gsc_generate_report` | `local` | Informe Markdown; guardado requiere `GSC_EXPORTS=1`. |
| `gsc_verify_claim` | `read` | Contrasta afirmación con evidencia comparable. |
| `gsc_compare_web_image` | `read` | Compara web e imágenes sin sumar audiencias. |
| `gsc_submit_url` | `write` | Notificación Indexing API individual; requiere acceso de escritura. |
| `gsc_submit_batch` | `write` | Hasta 200 notificaciones Indexing API; requiere escritura. |
| `gsc_submit_sitemap` | `write` | Envía sitemap a Google; requiere escritura. |
| `gsc_genai_conversation_queries` | `read` | Clasifica consultas conversacionales observadas. |
| `gsc_image_page_audit` | `fetch` | Descarga páginas e imágenes para auditar atributos y metadatos. |
| `gsc_page_audit` | `fetch` | HTML HTTP y consultas de páginas explícitas. |
| `gsc_indexing_audit` | `fetch` | Sitemaps y muestra del índice de Google. |
| `gsc_internal_link_audit` | `fetch` | Grafo de enlaces HTML acotado. |
| `gsc_change_impact` | `local` | Comparaciones bajo demanda e historial local opt-in. |
| `gsc_migration_audit` | `fetch` | Compara pares declarados de URLs y propiedades. |

## Errores (códigos estables)

`AUTH_SESSION_MISMATCH` (revisar cliente OAuth y modo de acceso),
`AUTH_REQUIRED`, `AUTH_EXPIRED`/`REAUTH_REQUIRED` (→ `auth login`),
`MISSING_SCOPE`, `API_DISABLED`, `PROPERTY_NOT_ALLOWED` (allowlist local),
`PROPERTY_PERMISSION_DENIED`, `INVALID_ARGUMENT`, `RATE_LIMITED`,
`QUOTA_EXCEEDED`, `REQUEST_BUDGET_EXCEEDED`, `UPSTREAM_TIMEOUT`,
`UPSTREAM_SCHEMA_CHANGED`, `DATASET_EXPIRED`/`DATASET_NOT_FOUND`,
`INSUFFICIENT_DATA`, `CANCELLED`. Cada uno trae `retryable` y acción sugerida.

## Auditorías bajo demanda (1.1.0)

El catálogo actual del código contiene **34 herramientas**: 23 `read`, tres
`write`, cinco `fetch` y tres `local`. Se conservan los 29 nombres anteriores.
Las cinco herramientas siguientes no modifican Google ni el sitio.

| Tool | Entrada principal | Resultado |
|---|---|---|
| `gsc_page_audit` | `siteUrl`, `urls` (1–5), periodo | HTML HTTP actual, title/description/H1/canonical/robots, agregados y consultas exactas, coincidencias textuales y candidatos de CTR. |
| `gsc_indexing_audit` | `siteUrl`, `urls` o `sitemapUrls`; sin ambos usa sitemaps registrados | Descubrimiento XML/gzip e inspección de hasta diez URLs por llamada. `selection=sitemap_order` o `recent_lastmod`. |
| `gsc_internal_link_audit` | `siteUrl`, `startUrls`, `sitemapUrls` opcionales | Grafo HTML acotado, enlaces entrantes observados, profundidad desde semillas, problemas comprobados y sugerencias con fragmentos. |
| `gsc_change_impact` | `siteUrl`, `action=record\|list\|analyze\|delete` | Registro explícito y comparación antes/después; historial local opcional. |
| `gsc_migration_audit` | `sourceSiteUrl`, `targetSiteUrl`, `migrationDate`, `mappings` | HTTP/redirecciones actuales, canonical/robots e información del índice y rendimiento por URL. |

### Periodos y ejecución

Página y enlaces usan `last_28_days` por defecto. Admiten los presets existentes
o `startDate/endDate`; las fechas son días de Search Console en PT.
Solo se analiza HTML recibido: JavaScript, enlaces generados en cliente y
contenido renderizado quedan desconocidos. Las coincidencias son literales,
normalizadas, no equivalencia semántica ni prueba de intención.

Ninguna auditoría se ejecuta al iniciar el servidor ni después de devolver una
respuesta. No hay programador, notificaciones ni servicio permanente.
`gsc_check_alerts` conserva su evaluación bajo demanda, sin historial.

Cada llamada tiene 60 segundos, hasta doce intentos Google compartidos,
15 segundos por recurso, 2 MiB por HTML y cinco redirecciones por recurso.
Los recorridos automáticos respetan robots.txt, también en redirecciones.
La lectura de robots se limita al origen de la URL autorizada.

Sitemaps: hasta diez archivos por llamada, 50 MiB descomprimidos acumulados y
10.000 URLs descubiertas. XML con DTD/entidades externas se rechaza.
Un sitemap individual con más de 10.000 entradas requiere proporcionar
sitemaps hijos más pequeños o URLs explícitas; el fallo queda registrado.

Enlaces: `maxPages=100` (máximo 500), `batchSize=20` (máximo 50).
Migraciones: hasta 500 pares por sesión, `batchSize=2` (máximo cinco).
Los límites de tiempo e intentos pueden reducir el lote efectivamente completado.
Los resultados parciales conservan los pasos ya terminados y sus errores:
un fallo de un lote anterior mantiene `status=partial` al finalizar. Al terminar el
rastreo, enlaces consulta hasta cinco páginas prioritarias para sugerencias
basadas también en sus consultas observadas (hasta cinco consultas por página,
con diez impresiones mínimas). La cobertura figura en contextQueryPages.

### Continuación y evidencia completa

`data.complete` indica que terminó el trabajo programado dentro de sus límites;
la cobertura de descubrimiento/grafo puede seguir siendo incompleta.
Los resultados individuales pueden fallar aunque el lote haya terminado.
`status=partial` declara fallos o trabajo pendiente; consulta las advertencias.

Si `data.nextCursor` no es null, llama otra vez a **la misma herramienta** con
el cursor y los parámetros originales sin cambios. También se puede enviar
solo los identificadores de propiedad y el cursor; se recuperan los parámetros
originales. No continuarán solicitudes después de devolver la respuesta.

Al llegar al límite de descubrimiento, la auditoría termina con cobertura
limitada; un sitemap que solo exceda los bytes restantes de la llamada queda
pendiente para otra llamada. Los hijos fuera de alcance se aíslan sin descartar
sus hermanos válidos. El grafo atribuye enlaces a la URL HTTP efectiva y
deduplica alias de redirección; conserva la URL solicitada como evidencia.

Las sesiones están en memoria, aisladas por perfil, propiedades y allowlist.
Caducan tras quince minutos sin uso o al reiniciar el proceso. El almacén admite
hasta cien sesiones y 64 MiB; puede expulsar sesiones inactivas por capacidad.
Un cursor caducado devuelve `DATASET_EXPIRED`; se debe iniciar otra auditoría.
No se persisten sesiones de rastreo en el historial.

La respuesta muestra una vista previa: hasta veinte elementos por array y
2.000 caracteres por texto; `evidencePreview` describe este recorte.
La evidencia completa se recupera usando `meta.datasetId` con
`gsc_get_dataset`, sin nuevas solicitudes a Google. Cada fila incluye
`index`, `part`, `parts`, `evidence`: agrupa por `index`, ordena por `part`,
concatena `evidence` y aplica JSON.parse. No interpretes cada fragmento como
un JSON independiente. El índice indicado por `summaryEvidenceIndex` contiene
el resumen completo (`kind=audit_summary`), incluida su cobertura y fallos.
La paginación puede devolver menos filas que `limit`
para respetar el presupuesto de bytes; sigue `nextCursor`.

### Historial y evaluación de cambios

Activa `GSC_HISTORY=1` en el entorno del servidor y reinicia el cliente MCP.
Es independiente de `GSC_EXPORTS` y no amplía los scopes de Google.

- `record`: `change={date,label?,description?,urls}`, hasta cien URLs;
  `idempotencyKey` opcional evita duplicar un registro idéntico.
- `list`: registros del perfil/propiedad actuales. Con `changeId`, devuelve
  el registro y sus mediciones guardadas cuando suman hasta 1 MiB. Historiales
  mayores se leen con `snapshotChunk` y `nextCursor`, sin cargarlos en el dataset.
- `analyze`: `changeId` guardado o `change` transitorio, mutuamente exclusivos.
  `saveSnapshot=false` por defecto; guardarlo requiere `changeId` e historial.
  `batchSize=1`, máximo tres URLs por lote, y hasta tres `controlUrls` explícitas.
- `delete`: elimina el registro indicado y sus mediciones. Requiere `changeId`.

El análisis transitorio no necesita historial ni escribe archivos.
Las ventanas por defecto son 28 días anteriores, siete días de transición
(incluido el día del cambio) y los siguientes 28 días. `before` y `after`
permiten rangos explícitos. Una ventana posterior todavía incompleta es
preliminar; no se extrapola ni se inventan filas. Se comparan tasas diarias
cuando las duraciones difieren. Base cero produce porcentaje null.
Los controles muestran la media simple de variaciones porcentuales válidas y
su diferencia descriptiva con la URL evaluada; no es atribución causal.

Las páginas de historial grande contienen `change={id}`, `changeDetails`,
`snapshotsTotal`, `snapshotChunk={snapshotId,offset,totalBytes,encoding,data,validation}`
y `nextCursor`. Cada bloque contiene hasta 24 KiB de bytes JSON codificados
como base64. Agrupa por snapshotId, decodifica cada bloque, concatena los bytes
en orden de offset y luego decodifica UTF-8 y aplica JSON.parse. No interpretes
cada bloque como JSON ni decodifiques UTF-8 antes de reunir sus bytes.
`validation=raw_json_bytes_not_validated` indica que el servidor transmite los
bytes locales sin validar el JSON de esa instantánea grande. Para recuperar
el registro completo del cambio, usa `list` sin changeId y su dataset.

Continúa con `action=list`, el mismo `siteUrl/changeId` y el cursor devuelto.
Estos cursores pertenecen al historial persistente, no a las sesiones de
quince minutos. Se rechazan si cambia el perfil/propiedad/cambio o si el archivo
referenciado cambia o desaparece. `snapshotsTotal` refleja los archivos presentes
en cada llamada. La creación de nuevas instantáneas requiere una llamada explícita.

Las operaciones de historial comprueban cancelación y plazo antes de efectos
persistentes y después de esperas de E/S. Una cancelación previa no guarda ni
borra registros. Si se cancela una eliminación después de borrar algún archivo,
puede quedar parcialmente aplicada: no se promete rollback de efectos terminados.

Los archivos viven en `<GSC_DATA_DIR>/history` (o `~/.gsc-mcp/history`), con
subdirectorios derivados del perfil y propiedad, esquemas versionados,
permisos POSIX 0700/0600 donde el sistema los admite y escrituras atómicas.
En Windows se aplican las ACL heredadas del directorio local del usuario.
Límite acumulado: 100 MiB.
No hay purga automática. Se rechazan enlaces simbólicos en el historial.
Las escrituras simultáneas se bloquean de forma explícita: reintenta después.
Si un proceso se interrumpe durante la escritura puede quedar
`history/.write-lock`; verifica que no haya otro escritor antes de quitarlo
manualmente. No se elimina por temporizador.

Las mediciones guardan métricas, consultas observadas, parámetros y cobertura;
no tokens, credenciales ni HTML completo. Registrar hoy un cambio pasado no
crea una captura anterior al cambio. Los datos están sujetos a la retención
que Search Console tenga disponible al solicitarlos.

### Migraciones

Cada par es `{oldUrl,newUrl}` y debe pertenecer a su propiedad declarada.
Se permiten muchas URLs antiguas hacia un destino, pero no una URL antigua
con destinos contradictorios. El mapa se envía como datos MCP; no se importan
archivos CSV. Las métricas del destino se reutilizan y no se suman por par.
Se distinguen redirecciones permanentes/temporales, cadenas, bucles,
destinos inesperados, antigua con 200, noindex y canonicals discrepantes.
El estado HTTP es actual; Google puede conservar un estado de índice anterior.
No se certifica recuperación de tráfico ni éxito global por una redirección.

### Nuevos parámetros de consultas y canibalización

`gsc_search_analytics` añade `hour`, `searchAppearance` y `hourly_all`.
`hour` requiere `hourly_all` y viceversa. Las horas mantienen sus offsets.
Google limita los datos horarios a los últimos diez días; usa fechas dentro
de esa ventana ([documentación oficial](https://developers.google.com/search/blog/2025/04/san-hourly-data)).
Los campos `metadata.first_incomplete_date/first_incomplete_hour` señalan datos
provisionales. `upstreamAggregationType` conserva la agregación comunicada
por Google; `responseAggregationType=by_row` se mantiene por compatibilidad.
El parámetro público `searchType` sigue existiendo; al proveedor se envía `type`.
Sus valores son `web`, `image`, `video`, `news`, `discover`, `googleNews`
y `webMultimodal`.

`searchAppearance` se consulta como única dimensión. Para desglosar un tipo,
haz una segunda llamada filtrando ese valor y agrupando por page/query/etc.
El filtro `searchAppearance` requiere `equals`. Discover no admite query ni
device; Google News no admite query. La pestaña News (`news`) sí admite query.
`aggregationType` acepta `auto`, `byPage`, `byProperty` y
`byNewsShowcasePanel`: `byProperty` excluye agrupación/filtro por page y los
tipos Discover/Google News; Showcase requiere esos tipos, filtro `equals`
`NEWS_SHOWCASE` y ninguna agrupación/filtro por page.
Las herramientas con ventanas diarias conservan sus contratos anteriores.

#### IA generativa y perfiles de plataformas

A partir de la versión 1.3.0, comprueba que `gsc_capabilities` incluya
`generativeAi` en `searchAnalyticsScopes`. Para obtener las páginas con más
clics desde funciones de IA de Google, usa esta consulta de ejemplo.

```json
{"tool":"gsc_search_analytics","arguments":{"siteUrl":"https://example.com/","startDate":"2026-11-01","endDate":"2026-11-30","searchType":"web","scope":"generativeAi","dimensions":["page"],"resultLimit":10}}
```

- `overall` es el valor predeterminado e incluye la IA. Sumar ambos informes duplicaría datos.
- Para calcular el porcentaje de clics de IA sin filtros, divide los clics de
  la fila agregada de IA entre `data.totals.clicks` de `gsc_performance_overview`
  con la misma propiedad, fechas, tipo de búsqueda e `includeTimeline: false`.
  Omite el porcentaje si falta un total, el denominador es cero o los filtros difieren.
- `generativeAi` ofrece clics, impresiones y CTR desde el 18 de mayo de 2026.
  Admite `web`, `webMultimodal` y `discover`. Agrupa por página, país, fecha o
  dispositivo, excepto en Discover, que excluye dispositivo. Usa `dimensions: []`
  para pedir el total de IA sin sumar páginas. Filtra las fechas con
  `startDate` y `endDate`. Google no identifica consultas individuales ni separa
  AI Mode de AI Overviews en estas filas. Una respuesta vacía conserva cero filas.
- Los informes de IA, Discover y Google News omiten `position` en las filas y en el dataset.
  Ordena por `clicks`, `impressions` o `ctr`.
- Para YouTube, Instagram, TikTok y X, copia el `siteUrl` exacto de `gsc_list_sites`,
  por ejemplo `sc-creator-profile:tiktok.com/user/xyz`. Configura el mismo valor
  en `--site` o `GSC_SITE_URLS`. El objeto opcional `platformProperty` incluye
  `platform` y, cuando existe, `handle`. El historial empieza al verificar el perfil.
  La propiedad mide visibilidad en Google. No habilita auditorías de la web de la
  plataforma, inspección de URLs ni gestión de sitemaps.

[Anuncio de Google](https://developers.google.com/search/blog/2026/12/search-console-api-ai-platforms) ·
[Search Analytics](https://developers.google.com/webmaster-tools/v1/searchanalytics/query) ·
[Sites](https://developers.google.com/webmaster-tools/v1/sites)

#### Novedades de Search Analytics

Estos parámetros están disponibles a partir de la versión 1.2.0. Consulta los
[ejemplos de Search Analytics](#ejemplos-de-search-analytics).

**Marca.** Agrupa por `brandedClassification` para obtener la clasificación
de Google o filtra con `equals` y el valor `BRANDED` o `NON_BRANDED`. Si
agrupas o filtras por marca, omite los filtros sobre `query`. Puedes incluir
`query` como dimensión. La API ofrece datos de marca desde el 21 de febrero de
2026 en propiedades de nivel superior con suficiente volumen de consultas e
impresiones. Una respuesta vacía deja el tráfico y la
clasificación sin determinar. `gsc_analyze_segments` sigue usando las
coincidencias literales de `brandTerms` que proporciones.
[Referencia de Search Analytics](https://developers.google.com/webmaster-tools/v1/searchanalytics/query).

**Multimodal.** Usa `searchType=webMultimodal` para consultar tráfico de
Google Lens, Rodea para Buscar y búsquedas con imágenes subidas a Google.
Agrupa por `page`, `country` o `date`, por ejemplo. Omite la dimensión
`query` y los filtros sobre `query`. El MCP valida ambas condiciones antes
de llamar a Google. Conserva las métricas por tipo de búsqueda.
[Ayuda de Search Console](https://support.google.com/webmasters/answer/17011259?hl=en).

**Listas.** `filterLists` admite `country` con códigos ISO 3166-1 alfa-3
y `device` con `DESKTOP`, `MOBILE` o `TABLET`. Cualquier valor dentro de la
lista satisface esa condición. Deben coincidir todas las condiciones, incluidas
dos listas de la misma dimensión. Usa cada dimensión en `filters` o en
`filterLists`. Omite el campo si no necesitas listas. El MCP requiere al
menos una lista cuando envías el campo y un valor como mínimo en cada lista.
[Anuncio de Google](https://developers.google.com/search/blog/2026/11/search-analytics-api-update).

Si `maxFetchRows` recorta las filas recuperadas, `meta.coverage` indica
`truncatedByProduct` y registra `maxFetchRows` en `stoppedBecause`.
`meta.googleDataAttempts` cuenta los intentos de esta consulta, incluidos los
reintentos. Un error local de validación devuelve cero intentos de datos.

#### Cronología de canibalización

`gsc_detect_cannibalization` admite `includeTimeline=false`,
`timelineQueryLimit=5` (1–10) y `minDailyImpressions=10`.
El análisis opt-in consulta date/page por consulta exacta. La dominancia se
ordena por clics, después impresiones; un empate total es indeterminado.
Se necesitan siete días observados para el resumen y tres días naturales
consecutivos para un cambio sostenido. Ausencias no completan secuencias.
La coexistencia diaria no demuestra simultaneidad en una SERP ni perjuicio.
Los candidatos sin analizar conservan estado `pending`; el presupuesto se
comparte con la consulta agregada. `verdict` sigue siendo `candidate`.

La vista previa de canibalización temporal se limita por el tamaño del mensaje
MCP completo, conserva `meta.coverage` y expone `meta.datasetId` con todos los
candidatos recuperados. Sus filas usan `index,part,parts,evidenceBase64`: agrupa
por index, concatena evidenceBase64 por part, decodifica base64 a UTF-8 y aplica
JSON.parse. Este formato es distinto de los fragmentos `evidence` de auditorías.
Las líneas temporales conservan el alcance de la consulta agregada. El esquema MCP
de esta herramienta no expone filtros, `searchType` ni `dataState`. `PREVIEW_TRIMMED` señala un recorte recuperable.


## Ejemplos de llamadas MCP

Cada bloque contiene el nombre de la herramienta y sus argumentos, no es una
respuesta real. Sustituye la propiedad, las URLs y las fechas. Estos ejemplos
no envían URLs a Google ni crean un seguimiento automático.

```json
{"tool":"gsc_page_audit","arguments":{"siteUrl":"https://example.com/","urls":["https://example.com/page"],"preset":"last_28_days"}}
```

```json
{"tool":"gsc_indexing_audit","arguments":{"siteUrl":"https://example.com/","sitemapUrls":["https://example.com/sitemap.xml"],"selection":"sitemap_order","inspectLimit":5}}
```

```json
{"tool":"gsc_internal_link_audit","arguments":{"siteUrl":"https://example.com/","startUrls":["https://example.com/"],"maxPages":25,"batchSize":10}}
```

```json
{"tool":"gsc_change_impact","arguments":{"siteUrl":"https://example.com/","action":"analyze","change":{"date":"2026-01-01","urls":["https://example.com/page"]}}}
```

Para registrar o eliminar un cambio, el usuario debe pedirlo y activar
`GSC_HISTORY=1`; `record` devuelve un ID usado en otras acciones:

```json
{"tool":"gsc_change_impact","arguments":{"siteUrl":"https://example.com/","action":"record","change":{"date":"2026-01-01","label":"Title","urls":["https://example.com/page"]},"idempotencyKey":"change-2026-01-01"}}
```

```json
{"tool":"gsc_migration_audit","arguments":{"sourceSiteUrl":"https://example.com/","targetSiteUrl":"https://example.com/","migrationDate":"2026-01-01","mappings":[{"oldUrl":"https://example.com/old","newUrl":"https://example.com/new"}]}}
```

Para continuar una auditoría sustituye el marcador por `data.nextCursor`
devuelto. Para `analyze` conserva `action`; para migración se necesitan ambas
propiedades. El cursor corresponde a la sesión y no al dataset:

```json
{"tool":"gsc_change_impact","arguments":{"siteUrl":"https://example.com/","action":"analyze","cursor":"CURSOR_DEVUELTO"}}
```

En una migración hay que conservar las dos propiedades:

```json
{"tool":"gsc_migration_audit","arguments":{"sourceSiteUrl":"https://example.com/","targetSiteUrl":"https://example.com/","cursor":"CURSOR_DEVUELTO"}}
```

El cursor de `list` con `changeId` sirve exclusivamente para continuar una
instantánea persistente grande, no una auditoría ni un dataset:

```json
{"tool":"gsc_change_impact","arguments":{"siteUrl":"https://example.com/","action":"list","changeId":"ID_DEVUELTO","cursor":"CURSOR_DEVUELTO"}}
```

Para la evidencia completa usa el `meta.datasetId` devuelto y sigue el
`nextCursor` de cada página del dataset, si existe:

```json
{"tool":"gsc_get_dataset","arguments":{"datasetId":"DATASET_DEVUELTO","limit":100}}
```

### Ejemplos de Search Analytics

Usa el identificador exacto de tu propiedad y ajusta las fechas. Los ejemplos de
marca, listas y web multimodal requieren los [nuevos parámetros](#novedades-de-search-analytics).

Ejemplo horario con fechas ilustrativas: sustitúyelas por días dentro de los
últimos diez días. Las fechas son inclusivas y se conservan los offsets recibidos:

```json
{"tool":"gsc_search_analytics","arguments":{"siteUrl":"https://example.com/","startDate":"2026-01-01","endDate":"2026-01-07","dimensions":["hour"],"dataState":"hourly_all"}}
```

Para elegir páginas de imagen antes de `gsc_image_page_audit`, usa la
dimensión `page` y `searchType=image`:

```json
{"tool":"gsc_search_analytics","arguments":{"siteUrl":"https://example.com/","startDate":"2026-01-01","endDate":"2026-01-28","dimensions":["page"],"searchType":"image"}}
```

Consulta la clasificación de marca para Perú o México en móvil o tablet.

```json
{"tool":"gsc_search_analytics","arguments":{"siteUrl":"https://example.com/","startDate":"2026-10-01","endDate":"2026-10-28","dimensions":["brandedClassification"],"filterLists":[{"dimension":"country","expressions":["PER","MEX"]},{"dimension":"device","expressions":["MOBILE","TABLET"]}]}}
```

Para obtener las páginas con tráfico de búsquedas de marca, agrupa por `page`
y filtra por `BRANDED`. Usa `NON_BRANDED` para consultar la otra clasificación.

```json
{"tool":"gsc_search_analytics","arguments":{"siteUrl":"https://example.com/","startDate":"2026-10-01","endDate":"2026-10-28","dimensions":["page"],"filters":[{"dimension":"brandedClassification","operator":"equals","expression":"BRANDED"}]}}
```

Consulta el rendimiento web multimodal por página.

```json
{"tool":"gsc_search_analytics","arguments":{"siteUrl":"https://example.com/","startDate":"2026-10-01","endDate":"2026-10-28","dimensions":["page"],"searchType":"webMultimodal"}}
```

Primero descubre apariencias y luego usa un valor devuelto por Google como
filtro `equals`; el valor del ejemplo es ilustrativo:

```json
{"tool":"gsc_search_analytics","arguments":{"siteUrl":"https://example.com/","startDate":"2026-01-01","endDate":"2026-01-28","dimensions":["searchAppearance"]}}
```

```json
{"tool":"gsc_search_analytics","arguments":{"siteUrl":"https://example.com/","startDate":"2026-01-01","endDate":"2026-01-28","dimensions":["page"],"filters":[{"dimension":"searchAppearance","operator":"equals","expression":"APARIENCIA_DEVUELTA"}]}}
```

```json
{"tool":"gsc_detect_cannibalization","arguments":{"siteUrl":"https://example.com/","preset":"last_28_days","includeTimeline":true,"timelineQueryLimit":5,"minDailyImpressions":10}}
```
