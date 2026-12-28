import { createFileRoute } from "@tanstack/react-router";
import { pageHead } from "@/lib/site";

export const Route = createFileRoute("/telemetry")({
  head: () => pageHead({
    path: "/telemetry",
    title: "Optional usage statistics and controls | gsc-mcp",
    description: "Review the optional usage counts, installation ID, country estimate and retention policy. Learn how to decline, withdraw or request deletion.",
  }),
  component: TelemetryPage,
});

const example = {
  schema: 2,
  consent: { notice: 6, language: "en", action: "opt_in", accepted_day: "2026-12-18" },
  installation_id: "0".repeat(64),
  counts: [
    { metric: "connected_day", period: "2026-12-18" },
    { metric: "active_client_week", period: "2026-W51", client: "other" },
    { metric: "active_version_week", period: "2026-W51", version: "1.4.0" },
  ],
};

function TelemetryPage() {
  const heading = "pt-5 font-display text-xl font-semibold text-ink";
  return (
    <article className="mx-auto max-w-3xl space-y-4 px-4 py-10 leading-relaxed text-ink-soft sm:px-6 sm:py-12 [overflow-wrap:anywhere]">
      <nav aria-label="Notice language" className="flex gap-4 text-sm font-semibold text-cobalt-deep underline">
        <a href="#en" lang="en">English</a>
        <a href="#es" lang="es">Español</a>
      </nav>
      <p id="en" className="scroll-mt-24 font-mono text-xs tracking-wider text-cobalt-deep">NOTICE 6 · 27 DEC 2026</p>
      <h1 className="font-display text-[length:var(--ds-type-page)] font-semibold leading-tight tracking-tight text-ink">
        Optional usage statistics
      </h1>
      <p className="rounded-xl border border-line bg-paper p-5">
        <strong>Off by default worldwide.</strong> Interactive setup asks once per data
        directory. Press Enter to decline or choose the preview before deciding.
        All features work either way.
      </p>
      <h2 className={heading}>Your choice</h2>
      <p>
        Until you agree, the MCP creates no installation ID, sends no usage counts
        and makes no country lookup. Signing in to Google, installing an update,
        starting an MCP client and running unattended setup cannot grant consent.
      </p>
      <p>
        If other people use your data directory, leave sharing off or use a private
        directory. All clients using it share one choice. Earlier permissions
        do not carry over to this notice.
      </p>
      <p>
        After 90 UTC days without an attempt to send counts, sharing turns off.
        An old backup cannot restart counting after confirmed erasure. To participate
        again, use <code>gsc telemetry enable</code> and opt in. Setup will not ask again on its own.
      </p>
      <p>
        Run <code>gsc telemetry status</code> to check your choice and the version,
        language and time of any current acceptance. The exact time stays on your device.
        Use <code>gsc telemetry preview</code> for a fictional example.
        Run <code>gsc telemetry enable</code> to decide in a terminal, then reconnect
        the MCP. Use <code>gsc telemetry pause</code> (also <code>disable</code>) to stop
        sharing offline without erasure. Sharing again requires a new choice and creates a fresh ID.
        Use <code>gsc telemetry withdraw</code> to stop sharing and send private deletion keys
        to the receiver to erase linked activity.
        Set <code>GSC_TELEMETRY=0</code> in a client to block prompts and sharing for that process.
        The npm update check has a separate switch, <code>GSC_UPDATE_CHECK=0</code>.
      </p>
      <p>
        <code>gsc telemetry receipt</code> exports your latest acceptance as local JSON.
        It shows scope, notice version, language and the times sharing was accepted and ended.
        It contains no ID or keys. It remains available while active and for up to 90 days
        after sharing stops. A new acceptance replaces it. Reset removes it. Expired local
        items are cleaned up on next use. This editable record cannot confirm remote deletion.
      </p>
      <h2 className={heading} id="schema">What we count after consent</h2>
      <p>
        Sonni Vasquez, an individual based in Peru, is the data controller for these
        statistics. With your consent, he measures adoption, repeat use and
        upgrades, including the transition to 2.0. He does not sell these records, use them
        for ads or match them to Google accounts. Consent creates a random installation ID
        in <code>.gsc-telemetry.json</code> under <code>GSC_DATA_DIR</code>.
        Clients sharing that directory share the ID across versions. Separate directories
        or a reset can produce multiple IDs on one device. A first observation can be
        an existing installation. Counts cannot identify the number of people or devices.
      </p>
      <p>
        Schema 2 includes the ID and counters by UTC day, ISO week or month.
        The first batch includes your explicit opt-in, notice version, language and UTC acceptance day.
        The client sends this declaration until confirmed or if missing, only during the first 90 UTC days.
        We keep one declaration with the UTC day received while linked activity exists.
        After that window, a batch needs an existing declaration and recent linked activity.
        If either is missing, the receiver rejects the batch and the client stops sharing.
      </p>
      <p>
        The counts cover first observation, daily connection, successful activity,
        weekly client family, version and version changes. Version 1.4.0 reports
        the origin as unknown or reactivated after a previous opt-in. It cannot
        establish when you installed the package.
        Local period markers avoid repeats.
        Sites, URLs, search queries, prompts, credentials and Search Console data are excluded.
      </p>
      <pre aria-label="Fictional usage counts" className="overflow-x-auto rounded-xl bg-panel p-5 text-sm text-bright">
        <code>{JSON.stringify(example, null, 2)}</code>
      </pre>
      <h2 className={heading}>Where the counts go</h2>
      <p>
        New MCP connections send these counts to <code>telemetry.gscmcp.dev</code>.
        Cloudflare handles your IP address and connection metadata to deliver and
        protect requests. The receiver uses an approximate country only on first
        observation after consent. Weekly activity is counted without country. A VPN can change the estimate.
        The application discards the raw ID and IP address. To subtract your counts later,
        a derived key links your initial country and origin to the first observation until it expires or is removed.
        Derived keys can still link activity from the same directory.
      </p>
      <p>
        The statistics database runs in the European Union. Cloudflare and its
        {" "}<a className="underline" href="https://www.cloudflare.com/gdpr/subprocessors/">service providers</a>
        {" "}may process requests or provide support in other countries. Contact us
        for information about the safeguards applicable to your location.
      </p>
      <h2 className={heading}>How long records last</h2>
      <p>
        We keep linked activity and grouped totals for up to 90 days in the active
        database. Earlier states can remain recoverable for up to 30 more days after
        deletion or expiry through
        {" "}<a className="underline" href="https://developers.cloudflare.com/d1/reference/time-travel/">Cloudflare D1 Time Travel</a>.
        Infrastructure and security logs have separate retention periods.
      </p>
      <h2 className={heading}>Access, deletion and your rights</h2>
      <p>
        Run <code>gsc telemetry access</code> in a private terminal.
        Type <code>access</code> to send a separate read key for each available identity.
        Enter cancels. You can check after a pause or while deletion is pending for up to
        90 days from the last attempted send. Read keys work from notice 4 onward.
        Older keys support deletion only.
      </p>
      <p>
        Each report shows unexpired activity for one key by UTC day, metric and period,
        including client family or version where applicable and eligibility for the activation metric.
        The report includes the declaration and any initial country and origin. An empty list only means no current activity matched. Reports exclude grouped country
        totals, recovery copies and replay prevention markers.
      </p>
      <p>
        Before uninstalling, run <code>gsc telemetry delete</code> to stop sharing and
        request removal of linked activity. This is the same action as <code>gsc telemetry withdraw</code>.
        Only these commands send deletion keys to <code>telemetry.gscmcp.dev</code>.
        Confirmed keys are discarded. The receiver
        removes linked activity and keeps a marker for up to 90 days to prevent
        replay. To prevent a restore from bringing back deleted activity, a separate
        D1 database keeps the same derived marker and expiry. Confirmation waits
        for both copies. The server retries the copy without extending the deadline.
        We remove your declaration and first-observation details, subtract your contributions
        from every total and delete empty groups. Daily quota and coverage remain without identifiers.
      </p>
      <p>
        If deletion is pending, keep the directory
        and retry <code>gsc telemetry withdraw</code> manually before the keys expire.
        Environment blocks also prevent rights requests. Confirming <code>gsc telemetry reset</code>
        {" "}discards local keys and the receipt, and leaves sharing off. It cannot erase remote records.
      </p>
      <p>
        Sonni Vasquez personally handles requests for access, correction, deletion,
        restriction, portability or objections under applicable law.
        If you lost your directory, we may be unable to associate a record with you by email.
        The message and your email address are used to handle the request separately
        from usage statistics. Cloudflare forwards incoming mail to the controller’s personal Gmail inbox.
        Both providers may process it abroad. He manually reviews and deletes correspondence
        30 days after closing each case. He documents any exception and keeps only the minimum
        necessary for a legal obligation or pending claim while it lasts.
        This deadline covers correspondence under his control.
        {" "}<a className="underline" href="https://developers.cloudflare.com/email-service/observability/logs/">Cloudflare logs</a>
        {" "}and <a className="underline" href="https://policies.google.com/technologies/retention">Google backups</a>
        {" "}have separate lifecycles. Never include credentials, installation IDs, preference files or keys.
        Write privately to <a className="underline" href="mailto:privacy@gscmcp.dev">privacy@gscmcp.dev</a>.
        You can also contact your local data protection authority.
      </p>
      <a className="inline-block text-cobalt-deep underline" href="https://github.com/sonnivasquez/gsc-mcp/commits/main/web/src/routes/telemetry.tsx">
        Notice history on GitHub
      </a>
      <SpanishNotice />
    </article>
  );
}

function SpanishNotice() {
  const heading = "pt-5 font-display text-xl font-semibold text-ink";
  return (
    <section id="es" lang="es" aria-labelledby="titulo-es" className="scroll-mt-24 space-y-4 border-t border-line pt-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="font-mono text-xs tracking-wider text-cobalt-deep">AVISO 6 · 27 DIC 2026</p>
        <a className="text-sm font-semibold text-cobalt-deep underline" href="#en" lang="en">English</a>
      </div>
      <h2 id="titulo-es" className="font-display text-[length:var(--ds-type-page)] font-semibold leading-tight tracking-tight text-ink">
        Estadísticas opcionales
      </h2>
      <p className="rounded-xl border border-line bg-paper p-5">
        <strong>Desactivadas por defecto en todo el mundo.</strong> El asistente pregunta una vez
        por directorio. Pulsa Enter para rechazar sin perder funciones o elige ver los detalles antes de decidir.
      </p>
      <h3 className={heading}>Tu elección</h3>
      <p>
        Hasta que aceptes, el MCP no crea un ID de instalación, no envía estadísticas ni consulta
        el país. El acceso a Google, los clientes MCP, las actualizaciones y la instalación
        desatendida no pueden aceptar por ti. Los permisos anteriores caducan con este aviso.
        Usa un directorio privado porque todos los clientes que usan <code>GSC_DATA_DIR</code> comparten
        la elección y el ID entre versiones del paquete.
      </p>
      <p>
        Consulta tu elección con <code>gsc telemetry status</code> y los detalles sin conexión con
        {" "}<code>gsc telemetry preview</code>. Para aceptar, ejecuta <code>gsc telemetry enable</code> y
        reconecta el MCP. <code>gsc telemetry pause</code> (también <code>disable</code>) detiene los envíos
        sin conexión ni borrado. Reactivar requiere una nueva aceptación y genera otro ID.
        {" "}<code>gsc telemetry withdraw</code> retira el permiso y envía las claves privadas para
        solicitar el borrado en una sola acción. <code>GSC_TELEMETRY=0</code> bloquea los avisos
        y las solicitudes de estadísticas, acceso y borrado en ese proceso.
        La comprobación de actualizaciones usa otro control, <code>GSC_UPDATE_CHECK=0</code>.
      </p>
      <p>
        <code>gsc telemetry receipt</code> exporta un JSON con alcance, versión del aviso, idioma y
        fechas de aceptación y fin, sin ID ni claves. Este comprobante editable permanece en tu equipo
        durante el permiso y hasta 90 días después, salvo nueva aceptación o reinicio. No acredita el
        borrado remoto. Al volver a usar el programa se limpian los datos locales vencidos.
      </p>
      <h3 className={heading}>Qué medimos y con qué fin</h3>
      <p>
        Sonni Vasquez, persona natural establecida en Perú, es el responsable. Con tu consentimiento
        mide adopción, recurrencia y actualizaciones, incluido el paso a 2.0. No vende los datos ni los usa
        para publicidad o para vincularlos con cuentas de Google. El ID aleatorio guardado en
        {" "}<code>.gsc-telemetry.json</code> permite relacionar la actividad del directorio.
        Una instalación anterior puede aparecer por primera vez y un equipo puede tener varios
        directorios. Los recuentos no identifican cuántas personas o dispositivos hay.
      </p>
      <p>
        El esquema 2 incluye el ID y recuentos por día UTC, semana ISO o mes. El primer lote incluye
        aceptación explícita, versión del aviso, idioma y día UTC de aceptación hasta que el receptor
        confirme. Solo se puede reenviar la declaración durante los primeros 90 días UTC.
        Guardamos una declaración con el día UTC de recepción mientras haya actividad vinculada.
        La hora exacta permanece en tu equipo. Pasado ese plazo, si falta la declaración o la
        actividad vinculada vigente, el receptor rechaza el lote y el MCP deja de compartir.
      </p>
      <p>
        Tras 90 días UTC sin intentar enviar recuentos, los envíos se desactivan.
        Una copia anterior al borrado confirmado no puede reactivar el recuento.
        Para participar de nuevo, usa <code>gsc telemetry enable</code> y acepta.
        El asistente no vuelve a preguntar por sí solo.
      </p>
      <p>
        Se registra la primera observación,
        conexiones diarias, actividad correcta, familia del cliente, versión y cambios de versión.
        En 1.4.0 el origen figura como desconocido o reactivación. Desconocemos la fecha de instalación.
        Las marcas locales evitan repeticiones. Se excluyen sitios, URLs, consultas, instrucciones,
        credenciales y resultados de Search Console.
      </p>
      <pre aria-label="Ejemplo ficticio de estadísticas" className="overflow-x-auto rounded-xl bg-panel p-5 text-sm text-bright">
        <code>{JSON.stringify(example, null, 2)}</code>
      </pre>
      <h3 className={heading}>Destino y conservación</h3>
      <p>
        Las nuevas conexiones envían los recuentos a <code>telemetry.gscmcp.dev</code>.
        Cloudflare procesa IP y metadatos para entregar y proteger las solicitudes. Tras aceptar,
        solo se usa el país aproximado en la primera observación. La actividad semanal se cuenta sin país.
        Una VPN puede cambiarlo. La aplicación descarta IP e ID originales. Una clave derivada vincula el país
        inicial y el origen a la primera observación hasta su borrado o vencimiento para poder restar
        tu aporte de los totales.
      </p>
      <p>
        La base activa en la Unión Europea conserva actividad y totales hasta 90 días.
        {" "}<a className="underline" href="https://developers.cloudflare.com/d1/reference/time-travel/">D1 Time Travel</a>
        {" "}puede conservar versiones anteriores hasta 30 días más tras el borrado o vencimiento.
        Los registros de infraestructura y seguridad siguen otros plazos. Cloudflare y sus
        {" "}<a className="underline" href="https://www.cloudflare.com/gdpr/subprocessors/">proveedores</a>
        {" "}pueden procesar solicitudes o prestar soporte en otros países. Puedes consultar las garantías
        aplicables en el correo de privacidad.
      </p>
      <h3 className={heading}>Acceso, retirada y derechos</h3>
      <p>
        En una terminal privada, usa <code>gsc telemetry access</code> y escribe <code>access</code> para
        enviar una clave de lectura independiente por identidad disponible desde el aviso 4. Enter cancela.
        Las claves anteriores solo permiten borrar. Puedes consultar tras pausar o si el borrado está pendiente
        hasta 90 días desde el último intento de envío. El informe muestra día UTC, métrica, periodo, cliente
        o versión cuando corresponda y elegibilidad para activación. También incluye la declaración y, si constan, el país y el origen iniciales. Una lista vacía indica que no se
        encontraron marcas vigentes para esa clave. Se excluyen totales de país, bloqueos y copias.
      </p>
      <p>
        Antes de desinstalar, ejecuta <code>gsc telemetry withdraw</code> o <code>gsc telemetry delete</code>.
        Solo estos comandos envían las claves de borrado al receptor. Tras la confirmación se descartan.
        Se eliminan la actividad, la declaración, el país y el origen vinculados. Se resta tu aporte
        de todos los totales y se eliminan los grupos vacíos. La cuota y cobertura diarias permanecen
        sin identificadores. Una marca impide reenvíos
        hasta 90 días. Para respetar el borrado al restaurar datos, una base D1 separada guarda la
        misma marca derivada y su fecha de vencimiento. El servidor reintenta la copia sin ampliar el plazo.
        Si falta confirmar alguna copia, conserva el directorio y reintenta manualmente antes del vencimiento.
        {" "}<code>gsc telemetry reset</code> elimina las claves y el comprobante locales tras confirmar y
        deja los envíos apagados. No borra registros remotos.
      </p>
      <p>
        Sonni Vasquez usa tu dirección y tu mensaje para atender personalmente las solicitudes de
        información, acceso, rectificación, oposición, supresión, limitación o portabilidad.
        Las gestiona por separado de las estadísticas.
        Cloudflare reenvía el correo entrante al Gmail personal del responsable. Ambos proveedores
        pueden procesar el correo fuera de tu país. El responsable revisa y elimina manualmente la correspondencia
        a los 30 días del cierre de cada caso. Documenta las excepciones y guarda solo lo imprescindible por
        obligación legal o reclamación pendiente mientras dure. Los
        {" "}<a className="underline" href="https://developers.cloudflare.com/email-service/observability/logs/">registros de Cloudflare</a>
        {" "}y las <a className="underline" href="https://policies.google.com/technologies/retention?hl=es">copias de Google</a>
        {" "}siguen sus propios ciclos. Si perdiste el directorio, quizá no podamos localizar tu actividad por correo.
        No envíes claves, archivos de preferencias, IDs ni credenciales.
        Escribe a <a className="underline" href="mailto:privacy@gscmcp.dev">privacy@gscmcp.dev</a>.
        También puedes acudir a tu autoridad de protección de datos.
      </p>
      <a className="inline-block text-cobalt-deep underline" href="https://github.com/sonnivasquez/gsc-mcp/commits/main/web/src/routes/telemetry.tsx">
        Historial del aviso en GitHub
      </a>
    </section>
  );
}
