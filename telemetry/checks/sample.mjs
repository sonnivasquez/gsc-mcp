import { day } from "./runtime.mjs";

// Only for disposable databases. Never certify actual coverage here.
export async function sample(db) {
  const statements = [];
  for (let age=1; age<=63; age++) {
    const date=new Date(Date.parse(day)-age*86400000).toISOString().slice(0,10);
    statements.push(db.prepare("INSERT INTO coverage VALUES(?,1)").bind(date));
    const n=[246,267,220,284,301,175,159,282,329,308,370,347,214,180,328,409,373,420,388,261,237,415,445,491,430,507,477,306][28-age];
    if (n) statements.push(db.prepare("INSERT INTO totals VALUES('active_day',?,'base','',?,?)").bind(date,n,date));
  }
  function group(metric, counts, series="base", period="2026-W50") {
    for (const [label,n] of Object.entries(counts))
      statements.push(db.prepare("INSERT INTO totals VALUES(?,?,?,?,?,'2026-12-07')").bind(metric,period,series,label,n));
  }
  group("active_week",{"":945});
  group("active_month",{"":1214},"base","2026-11");
  group("active_client_week",{codex:470,claude_code:315,cursor:214,vscode:126,other:57});
  group("active_version_week",{"1.4.0":801,"1.3.2":188,"1.3.1":52});
  group("updated_week",{"1.4.0":215,"1.3.2":47});
  group("active_week",{PE:336,ES:251,MX:221,CO:110,unknown:27},"country");
  group("first_seen",{"":141});
  group("first_seen",{PE:65,ES:41,MX:35},"country");
  group("first_seen",{new:100},"origin","2026-W49");
  group("activated_7d",{"":68},"base","2026-W49");
  statements.push(db.prepare("INSERT INTO npm_windows VALUES('2026-12-19','1.4.0',4321),('2026-12-19','1.3.2',1730),('2026-12-12','1.4.0',3411),('2026-12-12','1.3.2',2192),('2026-12-05','1.4.0',2145),('2026-12-05','1.3.2',2920)"));
  statements.push(db.prepare("INSERT INTO budget VALUES(?,2870)").bind(day));
  statements.push(db.prepare(`WITH RECURSIVE ids(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM ids WHERE i<1537)
    INSERT INTO seen SELECT 'synthetic-'||i,'connected_day','2026-12-14','','2026-12-14',0 FROM ids`));
  for(let i=0; i<statements.length; i+=40) await db.batch(statements.slice(i,i+40));
}
