// Prints the Cafe Beans earn/spend totals the server keeps per day and per source.
//   node scripts/economy-report.mjs [file] [YYYY-MM-DD | all]
// The file defaults to server/data.json.economy.json (or ECONOMY_LOG_FILE / DATA_FILE if set). "in" = beans credited to wallets, "out" = beans taken.
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const file = process.argv[2] && !/^\d{4}-\d{2}-\d{2}$|^all$/.test(process.argv[2]) ? process.argv[2]
  : process.env.ECONOMY_LOG_FILE ?? `${process.env.DATA_FILE ?? fileURLToPath(new URL("../server/data.json", import.meta.url))}.economy.json`;
const which = process.argv.find((a, i) => i >= 2 && /^\d{4}-\d{2}-\d{2}$|^all$/.test(a)) ?? "";
if (!existsSync(file)) { console.error(`No economy log at ${file}. Start the server and play a little first.`); process.exit(1); }
const { days = {} } = JSON.parse(readFileSync(file, "utf8"));
const keys = Object.keys(days).sort();
if (!keys.length) { console.log("The log is empty."); process.exit(0); }
const pick = which === "all" ? keys : [which || keys[keys.length - 1]];
const sum = {};
for (const d of pick) for (const [s, f] of Object.entries(days[d] ?? {})) { const t = (sum[s] ??= { in: 0, out: 0, n: 0 }); t.in += f.in; t.out += f.out; t.n += f.nIn + f.nOut; }
const rows = Object.entries(sum).sort((a, b) => b[1].in + b[1].out - (a[1].in + a[1].out));
const pad = (v, n) => String(v).padStart(n);
console.log(`Cafe Beans flow: ${which === "all" ? `${keys[0]} to ${keys[keys.length - 1]}` : pick[0]}  (days on file: ${keys.length})`);
console.log(`${"source".padEnd(18)}${pad("in", 12)}${pad("out", 12)}${pad("net", 12)}${pad("events", 9)}`);
let ti = 0, to = 0;
for (const [s, t] of rows) { ti += t.in; to += t.out; console.log(`${s.padEnd(18)}${pad(t.in, 12)}${pad(t.out, 12)}${pad(t.in - t.out, 12)}${pad(t.n, 9)}`); }
console.log(`${"TOTAL".padEnd(18)}${pad(ti, 12)}${pad(to, 12)}${pad(ti - to, 12)}`);
if (sum.unlabeled) console.log("\nNote: 'unlabeled' means a debit/credit with no source tag. It should stay at zero.");
