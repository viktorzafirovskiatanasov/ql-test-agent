// `npm run selftest:web`: runs a generated Playwright test through the real web runner against the local mock site.
// Proves the runner, the Edge launch, env passing and screenshots. It says nothing about the real test site.
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { runWebTest } from "./run-web.js";

const require = createRequire(import.meta.url);
const mock = require("../tools/mock-site.cjs") as { createServer: () => import("node:http").Server; PORT: number; USER: string; PASS: string };

const test = process.argv[2] ?? "demo-saved/GEN-2667/tests/T7_retests_dashboard.cjs";
const server = mock.createServer();
await new Promise<void>((ok) => server.listen(mock.PORT, "127.0.0.1", ok));
process.env.TEST_SITE_URL = `http://127.0.0.1:${mock.PORT}/?did=1`;
process.env.TEST_SITE_LOGIN = "password";
process.env.TEST_SITE_USER = mock.USER;
process.env.TEST_SITE_PASSWORD = mock.PASS;
try {
  const r = await runWebTest(resolve(test), resolve("data/selftest-shots"));
  console.log(r.passed ? "PASS" : "FAIL", `${r.durationMs} ms`, r.error || r.detail, r.screenshot ? `\nscreenshot: ${r.screenshot}` : "");
  process.exitCode = r.passed ? 0 : 1;
} finally {
  server.close();
}
