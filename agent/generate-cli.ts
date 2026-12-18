// `npm run generate <KEY> [--force]`
import { generateTests, ticketOutputDir } from "./generate.js";
import { getTicket } from "./store.js";
import { syncTickets } from "./sync.js";

const key = process.argv[2]?.toUpperCase();
if (!key || !/^[A-Z][A-Z0-9]+-\d+$/.test(key)) {
  console.error("usage: npm run generate <KEY> [--force]   e.g. npm run generate GEN-2667");
  process.exit(2);
}
if (!getTicket(key)) {
  console.log(`${key} is not in the local store yet: looking it up`);
  await syncTickets([key]);
}
const r = await generateTests(key, { force: process.argv.includes("--force") });
console.log(`${r.status}: ${r.message}`);
if (r.status !== "failed") console.log(`output: ${ticketOutputDir(key)}`);
process.exit(r.status === "failed" ? 1 : 0);
