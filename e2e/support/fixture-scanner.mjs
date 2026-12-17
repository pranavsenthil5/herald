// Replaces only the external scanner process. Herald still parses its stream,
// imports offers, persists history, and publishes SSE through the real bridge.
import { readFile } from "node:fs/promises";
const config = JSON.parse(await readFile(process.env.E2E_SCANNER_CONFIG, "utf8"));
console.error("Fixture scanner started");
for (const offer of config.offers || []) {
  console.error(JSON.stringify({ kind: "offer", ...offer }));
}
if (config.hold) await new Promise(() => { setInterval(() => {}, 1000); });
console.log(JSON.stringify({ found: config.offers?.length || 0, added: process.argv.includes("--dry-run") ? 0 : config.offers?.length || 0, errors: 0 }));
