import { isoWeek } from "../../src/telemetry/contract";
import { date } from "./storage";
import { css } from "./style";

type Row = { metric: string; period: string; series: string; label: string; n: number };
type Result = Partial<Row> & { day?: string; cutoff?: string; used?: number };
const DAY = 86400000;
const fmt = new Intl.NumberFormat("es-PE");
const short = new Intl.DateTimeFormat("es", { day: "numeric", month: "short", timeZone: "UTC" });
const regions = new Intl.DisplayNames("es", { type: "region" });
const names = new Map(Object.entries({
  claude_desktop: "Claude Desktop", claude_code: "Claude Code", cursor: "Cursor", codex: "Codex",
  vscode: "VS Code", opencode: "OpenCode", other: "Otros", unknown: "Desconocido",
}));
const value = (n?: number) => n !== undefined && n >= 10 ? fmt.format(n) : "—";
const gap = '<p class="gap">Sin cobertura suficiente o grupo pequeño</p>';

function bars(title: string, rows: Row[], allowed: boolean, total?: number) {
  const hidden = !allowed || !rows.length || (rows[0]?.series==="country" && rows.reduce((sum,row)=>sum+row.n,0)!==total) || rows.some(r => r.n < 10 ||
    (total !== undefined && (r.n > total || (total > r.n && total - r.n < 10))));
  const peak = Math.max(1, ...rows.map(r => r.n));
  const chart = hidden ? gap : rows.sort((a,b) => b.n - a.n).slice(0,8).map(({ label, n }) => {
    const name = names.get(label) ?? (/^[A-Z]{2}$/.test(label) ? regions.of(label) :
      /^[0-9.]{1,32}$/.test(label) ? "v" + label : "Otros");
    const share = label === "unknown" && total ? " · "+Math.round(100*n/total)+"%" : "";
    return `<div class="row"><span>${name}${share}</span><b>${fmt.format(n)}</b></div>
      <div class="meter"><i style="width:${100*n/peak}%"></i></div>`;
  }).join("");
  return `<article><h3>${title}</h3>${chart}</article>`;
}

export async function dashboard(db: D1Database, now: number, limit: number, pilot = false) {
  const today = Date.parse(date(now));
  const yesterday = today - DAY;
  const monday = today - ((new Date(today).getUTCDay()+6)%7 + 7)*DAY;
  const cohort = monday - 7*DAY;
  const week = isoWeek(monday);
  const lastMonth = date(Date.parse(date(today).slice(0,7)+"-01")-DAY).slice(0,7);
  const dates = Array.from({length:28}, (_,i) => today - (28-i)*DAY);
  const [daily, data, observed, npm, spend] = await db.batch<Result>([
    db.prepare("SELECT day FROM coverage WHERE verified=1 AND day>=date(?,'-63 days') AND day<?").bind(date(today), date(today)),
    db.prepare(`SELECT metric,period,series,label,n FROM totals
      WHERE (period IN (?,?,?) OR (metric='active_day' AND period BETWEEN ? AND ?))
      AND (series<>'country' OR metric='first_seen') LIMIT 1024`)
      .bind(week, isoWeek(cohort), lastMonth, date(dates[0]), date(yesterday)),
    // Avoid scanning a month of installation keys for a card we must hide.
    // Evaluate coverage and the distinct count in the same D1 snapshot.
    db.prepare(`SELECT CASE WHEN (SELECT count(*) FROM coverage
      WHERE verified=1 AND day BETWEEN ?1 AND ?2)=28 THEN
      (SELECT count(DISTINCT k) FROM seen WHERE metric='connected_day' AND day BETWEEN ?1 AND ?2)
      END AS n`).bind(date(dates[0]), date(yesterday)),
    db.prepare(`SELECT cutoff,version AS label,downloads AS n FROM npm_windows
      WHERE cutoff IN (SELECT DISTINCT cutoff FROM npm_windows WHERE cutoff<? ORDER BY cutoff DESC LIMIT 3)
      ORDER BY cutoff DESC,downloads DESC LIMIT 192`).bind(date(today)),
    db.prepare("SELECT used FROM budget WHERE day=?").bind(date(today)),
  ]);
  const verified = new Set(daily.results.map(r => r.day));
  function covered(from: number, until: number) {
    for (let t=from; t<until; t+=DAY) if (!verified.has(date(t))) return false;
    return true;
  }
  const rows = data.results.filter((r): r is Row => typeof r.n === "number" && typeof r.metric === "string" &&
    typeof r.period === "string" && typeof r.series === "string" && typeof r.label === "string");
  const group = (metric:string, series="base", period=week) =>
    rows.filter(r => r.metric===metric && r.period===period && r.series===series);
  const get = (metric:string, period:string) => group(metric,"base",period)[0]?.n;
  const weekOK = covered(monday, monday+7*DAY);
  const monthOK = covered(Date.parse(lastMonth+"-01"),Date.parse(date(today).slice(0,7)+"-01"));
  const active = get("active_week",week);
  const first = get("first_seen",week);
  const weekly = short.format(monday)+" – "+short.format(monday+6*DAY);
  const enrolled = group("first_seen","origin",isoWeek(cohort)).find(r=>r.label==="new")?.n ?? 0;
  const activated = get("activated_7d",isoWeek(cohort)) ?? 0;
  const showRate = covered(cohort,cohort+13*DAY) && activated>=10 && enrolled-activated>=10;
  const series = dates.map(t=>verified.has(date(t)) ? get("active_day",date(t)) : undefined);
  const peak = Math.max(10,...series.map(n=>n??0));
  const plot = series.map((n,i) => `<div class="column" tabindex="0" aria-label="${short.format(dates[i])} · ${value(n)}">
    <span style="height:${n && n>=10 ? 100*n/peak : 0}%"></span></div>`).join("");
  const kpi = (label:string, n:number|undefined, period:string) =>
    `<article><small>${label}</small><strong>${value(n)}</strong><p>${period}</p></article>`;
  const used = Number(spend.results[0]?.used ?? 0);
  const pct = limit>0 ? Math.round(used*100/limit) : 0;
  const operational = limit>0 ? "Cupo diario · "+pct+"%" : "Ingesta desactivada";
  const days = dates.filter(t => verified.has(date(t))).length;
  const notice = pilot ? `<aside class="pilot"><b>Piloto · Solo datos sintéticos</b>
    <p>Las pruebas de conexión y borrado no representan instalaciones reales. El país se mantiene sin identificar.</p>
    <p>Hoy · ${fmt.format(used)} incrementos${limit > 0 ? " de " + fmt.format(limit) : ""} · Reinicio a las 00:00 UTC</p>
    <p>Cobertura · ${days} de 28 días verificados. El guion indica que falta cobertura o que la muestra es demasiado pequeña.</p></aside>`
    : "<p>Solo instalaciones que aceptaron compartir estadísticas. Cada directorio compartido cuenta una vez por periodo.</p>";
  const cutoffs = [...new Set(npm.results.map(r => r.cutoff))];
  const windows = cutoffs.filter(c => c && /^\d{4}-\d{2}-\d{2}$/.test(c)).map(c =>
    bars("Corte " + c, npm.results.filter(r => r.cutoff === c).map(r => ({
      label:String(r.label), n:Number(r.n), metric:"", series:"", period:"",
    })), true));
  return `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Adopción · GSC MCP</title><style>${css}</style>
  <header><div><b><svg viewBox="0 0 32 32" width="30" height="30" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#234bd6"/><path stroke="white" stroke-width="3.5" d="M9 23v-7m7 7V8m7 15V12"/></svg> GSC MCP</b>
  <small>Panel privado</small><span class="state ${pct>=80?"high":pct>=50?"mid":""}">${operational}</span></div></header>
  <main><div class="title"><h1>Adopción del MCP</h1><p>Corte · ${date(yesterday)} UTC</p></div>
  ${notice}
  <section class="stats">
  ${kpi("Observadas", covered(dates[0],today) ? Number(observed.results[0].n) : undefined,"Últimos 28 días")}
  ${kpi("Activas diarias",series.at(-1),short.format(yesterday))}
  ${kpi("Activas semanales",weekOK?active:undefined,weekly)}
  ${kpi("Activas mensuales",monthOK?get("active_month",lastMonth):undefined,lastMonth)}
  </section>
  <article class="trend"><h2>Instalaciones activas por día</h2><p>Últimos 28 días · Máximo visible ${value(Math.max(...series.map(n=>n??0)))}</p>
  <div class="plot">${plot}</div><div class="axis">${[0,7,14,21,27].map(i=>"<span>"+short.format(dates[i])+"</span>").join("")}</div></article>
  <h2>Uso semanal <small>${weekly}</small></h2><p>Una instalación puede usar varios clientes o versiones. El país se estima solo en la primera observación de cada directorio.</p>
  <section>${bars("Plataformas",group("active_client_week"),weekOK,active)}
  ${bars("Versiones activas",group("active_version_week"),weekOK,active)}
  ${bars("Actualizaciones observadas",group("updated_week"),weekOK,active)}
  ${bars("País de primera conexión",group("first_seen","country"),weekOK,first)}
  <article><h3>Activación en 7 días</h3><strong>${showRate ? fmt.format(Math.round(100*activated/enrolled))+"%" : "—"}</strong>
    <p>Altas nuevas confirmadas del ${short.format(cohort)} al ${short.format(cohort+6*DAY)} que completaron una consulta.</p></article></section>
  <h2>Descargas de npm</h2><p>Serie independiente de las instalaciones. Cada versión muestra una ventana de siete días.</p>
  <section>${windows.join("") || bars("Por versión",[],false)}</section>
  <footer>— Sin datos verificados suficientes. Los desgloses con grupos menores de 10 se ocultan. Se muestran hasta ocho categorías por serie.</footer>
  </main></html>`;
}
