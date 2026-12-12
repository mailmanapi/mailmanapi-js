// Writes src/version.ts from package.json so the User-Agent always carries the published version.
import { readFileSync, writeFileSync } from "node:fs";
const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
writeFileSync(new URL("../src/version.ts", import.meta.url), `export const VERSION = ${JSON.stringify(version)};\n`);
