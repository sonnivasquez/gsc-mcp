import { mkdirSync, writeFileSync } from "node:fs";
import { runtime } from "./runtime.mjs";
import { sample } from "./sample.mjs";

const {db, mf, panel} = await runtime();
try {
  await sample(db);
  const result = await panel();
  if (!result.ok) throw Error("Demo failed");
  const html = (await result.text()).replace("Panel privado","Demo · Datos ficticios")
    .replace("Adopción del MCP</h1>","Adopción del MCP · Demo</h1>")
    .replace("Solo instalaciones","Datos ficticios. Solo instalaciones");
  mkdirSync(".local",{recursive:true});
  writeFileSync(".local/demo.html", html);
  console.log("Synthetic preview in .local/demo.html");
} finally { await mf.dispose(); }
