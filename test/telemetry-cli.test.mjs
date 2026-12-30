import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CLI_TEST_TIMEOUT_MS, homeEnvironment } from "./helpers/subprocess.mjs";
import { parseCountsV2 } from "../dist/telemetry/contract.js";
import { NOTICE } from "../dist/telemetry/preferences.js";
import { translateSetup } from "../dist/setup/i18n.js";

test("the consent text matches the version recorded on local receipts in both languages", () => {
  // Review changes against the consent scope before updating these fingerprints.
  const expected = {
    es: "23430ffa56b38cef397d15ee54076e62da29d51d741be548877df71102b1ce08",
    en: "d4c5ba511b303591313ed6477d1adea17a446c062cf1acedebf98586b2c16f67",
  };
  assert.equal(NOTICE, 6);
  for (const [locale, fingerprint] of Object.entries(expected)) {
    const text = ["telemetryScope", "telemetryNotice", "telemetryChoice", "telemetryDetails"]
      .map(key => translateSetup(locale, key, {notice: NOTICE, host: "telemetry.gscmcp.dev"}));
    assert.equal(createHash("sha256").update(JSON.stringify(text)).digest("hex"), fingerprint, locale);
  }
});

test("the privacy contact describes incoming forwarding without promising a reply provider", () => {
  const sources = ["README.md", "PRIVACY.md", "web/src/routes/privacy.tsx", "web/src/routes/telemetry.tsx"];
  const notices = sources.map(path => readFileSync(new URL("../" + path, import.meta.url), "utf8"));
  for (const locale of ["en", "es"]) {
    notices.push(translateSetup(locale, "telemetryDetails", { notice: NOTICE, host: "telemetry.gscmcp.dev" }));
  }
  for (const text of notices) {
    const prose = text.replace(/\s+/g, " ");
    assert.match(prose, /privacy@gscmcp\.dev/);
    assert.match(prose, /Cloudflare (?:forwards incoming (?:requests|mail) to [^.]+personal Gmail inbox|reenvía el correo entrante [^.]+Gmail personal)/);
    assert.doesNotMatch(prose, /handles (?:outgoing )?replies|gestiona (?:la salida de )?las respuestas/i);
  }
});

test("each website email link explains forwarding before the address in the same paragraph", () => {
  for (const [route, locales] of [
    ["terms", ["en"]], ["privacy", ["en"]], ["telemetry", ["en", "es"]],
  ]) {
    const source = readFileSync(new URL("../web/src/routes/" + route + ".tsx", import.meta.url), "utf8");
    const links = [...source.matchAll(/href="mailto:privacy@gscmcp\.dev"/g)];
    assert.equal(links.length, locales.length, route);
    for (const [i, link] of links.entries()) {
      const prefix = source.slice(0, link.index);
      const start = prefix.lastIndexOf("<p");
      assert.ok(start > prefix.lastIndexOf("</p>"), route);
      const paragraph = prefix.slice(start).replace(/\s+/g, " ");
      assert.match(paragraph, locales[i] === "es"
        ? /Cloudflare reenvía el correo entrante [^.]+Gmail personal[^.]*\..*fuera de tu país/
        : /Cloudflare forwards incoming (?:requests|mail) to [^.]+personal Gmail inbox\..*abroad/, route);
    }
  }
});

test("the website and shipped privacy notice match the consent version and D1 recovery window", () => {
  for (const [path, label, window] of [
    ["web/src/routes/telemetry.tsx", "NOTICE", "30 more days"],
    ["PRIVACY.md", "Aviso", "30 días más"],
  ]) {
    const text = readFileSync(new URL("../" + path, import.meta.url), "utf8");
    assert.ok(text.includes(label + " " + NOTICE), path);
    assert.ok(text.includes(window), path);
    assert.ok(text.includes("90 días UTC sin intentar enviar recuentos"), path);
    assert.doesNotMatch(text, /again after 90 days|a los 90 días o si falta/);
    assert.match(text,/La actividad semanal se cuenta sin país\./);
    for (const command of ["access","receipt","pause","withdraw","reset"]) {
      assert.ok(text.includes("gsc telemetry " + command), path + " " + command);
    }
    if (path.endsWith(".tsx")) {
      const [en,es] = text.split('id="es"');
      assert.match(en,/Weekly activity is counted without country\./);
      assert.ok(en.includes('href="#es"'));
      assert.ok(en.includes("90 UTC days without an attempt to send counts"));
      assert.ok(es.includes("AVISO " + NOTICE));
      for (const section of [en,es]) {
        for (const marker of ["gsc telemetry withdraw","gsc telemetry receipt","Gmail","privacy@gscmcp.dev"]) {
          assert.ok(section.includes(marker), marker);
        }
      }
    }
    assert.match(text, /30 days after closing each case|30 días del cierre de cada caso/);
    assert.ok(text.includes("privacy@gscmcp.dev"), path);
    assert.ok(text.includes("https://developers.cloudflare.com/d1/reference/time-travel/"), path);
  }
});

// Run the compiled CLI with a fake terminal and synthetic Search Console data.
// Fail even when application code catches a network exception.
const driver = `
  const opts = JSON.parse(process.env.INPUT);
  const offline = () => { console.error("NETWORK_ATTEMPT"); throw Error("offline"); };
  global.fetch = async (url, options) => {
    if (opts.access && url === "https://telemetry.gscmcp.dev/v1/access") {
      const payload = JSON.parse(options.body);
      if (Object.keys(payload).join() !== "access_secret" || !/^[a-f0-9]{64}$/.test(payload.access_secret) ||
          options.method !== "POST" || options.redirect !== "error" || options.credentials !== "omit") return offline();
      if (opts.access === "injected") return Response.json({records:[], key:"PRIVATE_CANARY"});
      if (opts.access === "big") return Response.json({records:["PRIVATE_CANARY".repeat(17000)]});
      if (opts.access === "error") return new Response("PRIVATE_CANARY",{status:503});
      return Response.json({records:[{day:"2026-12-22",metric:"active_day",period:"2026-12-22",dimension:"",eligible:0}]});
    }
    if (!opts.erase || url !== "https://telemetry.gscmcp.dev/v1/delete" || options.method !== "POST") return offline();
    const data = JSON.parse(options.body);
    if (Object.keys(data).join() !== "deletion_secret,id_version" || data.id_version !== 2 || options.redirect !== "error") return offline();
    return new Response(null, {status: opts.erase});
  };
  require("node:net").Socket.prototype.connect = offline;
  require("node:dns").lookup = offline;
  if (opts.tty) {
    Object.defineProperty(process.stdin, "isTTY", { value: true });
    Object.defineProperty(process.stdout, "isTTY", { value: !opts.redirected });
    require("./dist/setup/flow.js").terminalPromptAdapter = (silent) => ({
      interactive: !silent, close() {},
      choose: async (_, __, fallback) => fallback,
      text: async (question, fallback) => {
        if (/^1\\)|reset|Type access|Escribe access/.test(question)) {
          console.log(question);
          return opts.answers.shift() || fallback;
        }
        return fallback;
      },
    });
  }
  const cli = require("./dist/cli.js");
  cli.runCli(opts.args, {
    setup: args => require("./dist/setup.js").runSetup(args, {
      listSitesRaw: async () => ({ siteEntry: [{ siteUrl: "sc-domain:a.example" }] }),
    }),
  }).then(code => { process.exitCode = code; });
`;

function cliTest(name, fn) {
  test(name, { timeout: CLI_TEST_TIMEOUT_MS }, () => {
    const home = mkdtempSync(join(tmpdir(), "gsc-telemetry-cli-"));
    const dir = join(home, "data");
    const file = join(dir, ".gsc-telemetry.json");
    const key = join(home, "example.json");
    writeFileSync(key, JSON.stringify({
      type: "service_account", client_email: "test@example.iam.gserviceaccount.com",
      private_key: "-----BEGIN PRIVATE KEY-----\\nfake\\n-----END PRIVATE KEY-----\\n",
    }));
    const setup = ["setup", "--auth", "service-account", "--key-file", key, "--client", "print",
      "--site", "sc-domain:a.example", "--language", "es"];
    const env = { ...process.env };
    for (const k of Object.keys(env)) {
      if (/^(GSC_|OTEL_|CI$|DO_NOT_TRACK$|GOOGLE_)/.test(k)) delete env[k];
    }
    const run = (cmd, { tty = false, erase, access, answers = [], redirected = false, code = 0, extra = {} } = {}) => {
      const args = typeof cmd === "string" ? ["telemetry", ...cmd.split(" ")] : cmd;
      const result = spawnSync("node", ["-e", driver], {
        env: { ...env, ...homeEnvironment(home), LC_ALL: "en_US", GSC_DATA_DIR: dir, GSC_UPDATE_CHECK: "0",
          INPUT: JSON.stringify({ args, tty, erase, access, answers, redirected }), ...extra },
        input: "1\n", encoding: "utf8", timeout: 15000,
      });
      const output = result.stdout + result.stderr;
      assert.doesNotMatch(output, /NETWORK_ATTEMPT/);
      assert.equal(result.status, code, result.error?.message ?? output);
      return output;
    };
    try { fn({ run, setup, file, state: () => JSON.parse(readFileSync(file, "utf8")) }); }
    finally { rmSync(home, { recursive: true, force: true }); }
  });
}

cliTest("the environment never consents, only an explicit interactive choice creates an ID", ({run,setup,state}) => {
  const opts = { tty:true, extra:{ GSC_TELEMETRY:"1" } };
  assert.match(run(setup, opts), /Compartir estadísticas/);
  assert.equal(state().active, null);
  assert.match(run("enable", {...opts, answers:["1"]}), /consent saved/);
  assert.match(state().active.installation_id, /^[0-9a-f]{64}$/);
  assert.doesNotMatch(run(setup, opts), /Compartir estadísticas/);
});

cliTest("silent, dry run, --yes, redirected and CI setup never consent, even with piped input", ({ run, setup, file }) => {
  for (const opts of [{}, { tty: true, redirected: true }, { tty: true, extra: { CI: "true" } }]) {
    assert.doesNotMatch(run(setup, opts), /Compartir estadísticas/);
  }
  for (const flag of ["--yes", "--dry-run"]) {
    assert.doesNotMatch(run([...setup, flag], { tty: true, answers: ["1"] }), /Compartir estadísticas/);
  }
  assert.match(run("enable", { code: 1 }), /interactive terminal/);
  assert.match(run("enable", { tty: true, code: 1, extra: { DO_NOT_TRACK: "1" } }), /blocked/);
  run("enable --yes", { tty: true, code: 2 });
  run("reset --yes", { tty: true, code: 2 });
  assert.equal(existsSync(file), false);
});

cliTest("setup offers one localized choice, details and Enter leave a persistent refusal", ({ run, setup, state }) => {
  const output = run(setup, { tty: true, answers: ["3", ""] });
  assert.match(output, /Compartir estadísticas/);
  assert.match(output, /Ejemplo ficticio/);
  const firstChoice = output.split("1) Sí, compartir")[0];
  assert.match(firstChoice, /Aviso 6/);
  assert.match(firstChoice, /aceptación explícita.*idioma y día UTC/);
  assert.match(firstChoice, /vincula ese país y el origen al primer registro/);
  assert.match(firstChoice, /Sonni Vasquez en Perú/);
  assert.match(firstChoice, /90 días.*30 días/);
  assert.match(firstChoice, /privacy@gscmcp\.dev/);
  assert.match(output, /No, gracias.*\[2\]/);
  assert.equal(state().active, null);
  assert.doesNotMatch(run(setup, { tty: true, answers: ["1"], extra: { GSC_TELEMETRY: "1" } }), /Compartir estadísticas/);
  run(["--version"]);
  assert.equal(state().active, null);
  run("enable", { tty: true, answers: ["yes"] });
  assert.equal(state().active, null);
  run("enable", { tty: true, answers: ["1"] });
  assert.equal(state().active.locale, "en");
  assert.match(run("disable"), /sharing is off/);
  assert.equal(state().active, null);
  assert.doesNotMatch(run(setup, { tty: true }), /Compartir estadísticas/);
});

cliTest("preview is synthetic and status, diagnostics and repeat setup never reveal the ID or secret", ({ run, setup, file, state }) => {
  const preview = run("preview");
  assert.match(preview, /Notice 6/);
  assert.match(preview, /country estimate only on first observation\./);
  assert.match(preview, /Sonni Vasquez in Peru/);
  assert.match(preview, /90 days.*30 days/);
  const example = JSON.parse(preview.slice(preview.indexOf("{")));
  assert.equal(example.installation_id, "0".repeat(64));
  assert.ok(parseCountsV2(JSON.stringify(example), Date.parse("2026-12-18"), new Set(["1.4.0"])));
  assert.match(run("status"), /sharing is off/);
  assert.equal(existsSync(file), false);
  run(setup, { tty: true, answers: ["1"] });
  const { secret, installation_id, locale } = state().active;
  assert.equal(locale, "es");
  assert.equal(run("preview"), preview);
  const status = run("status", { extra: { GSC_TELEMETRY: "0", LC_ALL: "es_PE" } });
  assert.match(status, /Consentimiento/);
  assert.ok(status.includes("Aviso 6 (es) aceptado el " + new Date(state().active.acceptedAt).toISOString()));
  assert.match(run("status"), /Notice 6 \(es\) accepted on/);
  assert.match(status, /bloquea/);
  const output = status + run(setup, { tty: true }) + run(["doctor"]) + run(["--help"]);
  assert.doesNotMatch(output, /Compartir estadísticas/);
  assert.ok(!output.includes(secret) && !output.includes(installation_id));
  assert.equal(state().active.installation_id, installation_id);
  assert.match(run("delete"), /No remote request/);
  assert.equal(state().active, null);
});

cliTest("pending delete is explicit, reset requires confirmation, malformed preferences do not break setup", ({ run, state, file, setup }) => {
  run("enable", { tty: true, answers: ["1"] });
  const fixture = state();
  fixture.active.lastAttempt = fixture.active.acceptedAt;
  writeFileSync(file, JSON.stringify(fixture));
  assert.match(run("delete", { code: 1, erase: 503 }), /pending/);
  assert.equal(state().active, null);
  assert.match(run("status"), /pending/);
  assert.match(run("reset", { code: 1 }), /interactive/);
  assert.match(run("reset", { tty: true }), /Cancelled/);
  assert.equal(state().retired.length, 1);
  assert.match(run("reset", { tty: true, answers: ["reset"] }), /lose the ability/);
  assert.deepEqual(state().retired, []);
  writeFileSync(file, "DO_NOT_PRINT");
  assert.doesNotMatch(run("status", { code: 1 }), /DO_NOT_PRINT/);
  const output = run(setup, { tty: true });
  assert.match(output, /No se pudieron verificar/);
  assert.doesNotMatch(output, /DO_NOT_PRINT|Compartir estadísticas/);
});

cliTest("legacy disable stays offline, and explicit deletion sends the key", ({run,state,file}) => {
  run("enable", { tty:true, answers:["1"] });
  const fixture = state();
  fixture.active.lastAttempt = fixture.active.acceptedAt;
  writeFileSync(file,JSON.stringify(fixture));
  run("disable");
  assert.equal(state().retired.length,1);
  assert.match(run("delete",{erase:204}), /confirmed.*suppression.*90 days.*30 more days/);
  assert.deepEqual(state().retired,[]);
});

cliTest("private access requires a live local key, an interactive request and an exact confirmation", ({run,state,file}) => {
  const yes = {tty:true, answers:["access"]};
  assert.match(run("access",yes),/No eligible local read keys/);
  assert.equal(existsSync(file),false);
  run("enable",{tty:true,answers:["1"]});
  assert.match(run("access",yes),/No eligible local read keys/);
  const saved = state();
  saved.active.lastAttempt = saved.active.acceptedAt;
  writeFileSync(file,JSON.stringify(saved));
  assert.match(run("access",{code:1}),/interactive/);
  assert.match(run("access",{...yes,redirected:true,code:1}),/interactive/);
  assert.match(run("access",{...yes,extra:{GSC_TELEMETRY:"0"},code:1}),/blocked/);
  assert.match(run("access",{tty:true,answers:[""]}),/Cancelled/);
  assert.match(run("access",{tty:true,answers:["1"]}),/Cancelled/);
  run("access --yes",{...yes,code:2});
  for (const access of ["injected","big","error"]) {
    const output = run("access",{...yes,access,code:1});
    assert.doesNotMatch(output,/PRIVATE_CANARY/);
    assert.match(output,/Could not retrieve/);
  }
  const output = run("access",{...yes,access:"ok"});
  assert.match(output,/active_day/);
  assert.doesNotMatch(output,/[0-9a-f]{64}|installation_id|deletion_secret|access_secret/);
  assert.deepEqual(state(),saved);
  run("disable");
  assert.match(run("access",{...yes,access:"ok",extra:{LC_ALL:"es_PE"}}),/clave de lectura/);
  assert.equal(state().active,null);
  run("delete",{erase:204});
  assert.match(run("access",yes),/No eligible local read keys/);
});

cliTest("withdraw requires no second prompt and never leaks keys in the receipt or repeats requests automatically", ({run,state,file}) => {
  assert.equal(JSON.parse(run("receipt")),null);
  assert.equal(existsSync(file),false);
  const consent = run("enable",{tty:true, answers:["1"]});
  assert.match(consent,/privately.*across versions/);
  assert.match(consent,/gsc telemetry withdraw.*deletion keys/);
  const fixture=state();
  fixture.active.lastAttempt=fixture.active.acceptedAt;
  writeFileSync(file,JSON.stringify(fixture));
  const active=JSON.parse(run("receipt"));
  assert.equal(active.endedAt,null);
  assert.match(run("withdraw",{extra:{DO_NOT_TRACK:"1"},code:1}),/pending/);
  assert.equal(state().active,null);
  assert.equal(state().retired[0].pending,true);
  assert.match(run("status"),/pending/);
  assert.match(run("withdraw",{erase:503,code:1}),/Requesting erasure.*telemetry\.gscmcp\.dev/);
  const result=run("withdraw",{erase:204});
  assert.match(result,/confirmed/);
  assert.deepEqual(state().retired,[]);
  const exported=run("receipt");
  assert.doesNotMatch(exported+result,/installation_id|secret|[0-9a-f]{64}/);
  const record=JSON.parse(exported);
  assert.ok(Date.parse(record.endedAt)>=fixture.active.acceptedAt);
  assert.deepEqual(record,{...active,endedAt:record.endedAt});
  assert.match(run("withdraw"),/No remote request/);
});

cliTest("pause is local, details explain rights offline and Enter still declines", ({run,state,file}) => {
  const extra={LC_ALL:"es_PE"};
  const details=run("enable",{tty:true,answers:["3",""],extra});
  assert.match(details,/uso personal/);
  assert.match(details,/gsc telemetry receipt/);
  assert.match(details,/Gmail personal/);
  assert.match(details,/gsc telemetry withdraw/);
  assert.doesNotMatch(details,/\{host\}/);
  assert.equal(state().active,null);
  run("enable",{tty:true,answers:["1"],extra});
  const fixture=state();
  fixture.active.lastAttempt=fixture.active.acceptedAt;
  writeFileSync(file,JSON.stringify(fixture));
  assert.match(run("pause",{extra}),/sin conexión ni borrado/);
  assert.equal(state().retired[0].pending,false);
  assert.equal(state().active,null);
  assert.match(run("withdraw",{extra,erase:204}),/Borrado remoto confirmado/);
});
