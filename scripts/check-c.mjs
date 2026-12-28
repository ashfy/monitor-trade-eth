// node scripts/check-c.mjs   Periksa data/setup-c.json sebelum dikirim.
import { readFileSync } from "node:fs";
import { checkSetupC } from "../assets/versic.js";
const j = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url)));
const err = checkSetupC(j("setup-c.json"), j("market.json").date);
console.log(err ? `DITOLAK: ${err}` : "SAH");
process.exit(err ? 1 : 0);
