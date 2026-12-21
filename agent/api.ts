// Local HTTP API for the desktop app. Listens on 127.0.0.1 only; holds all tokens and the DB connection itself.
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { extname, resolve, sep } from "node:path";
import { apiPort, postToJira, redact, repos, settings, sqlConfig, OUTPUT_DIR, ROOT } from "./config.js";
import { autoState, startAuto } from "./auto.js";
import { canGenerate, deployedStatuses, isDeployed, isWaiting, waitingStatuses } from "./deploy.js";
import { generateTests, ticketOutputDir } from "./generate.js";
import type { ManualFile } from "./manual.js";
import { runProc } from "./proc.js";
import { runTicketTests } from "./run-tests.js";
import { getPrs, getTest, getTests, getTicket, lastGeneration, listTickets, runHistory } from "./store.js";
import { forgetSession, sessionInfo, signIn } from "./site-session.js";
import { syncState, syncTickets } from "./sync.js";

interface Job {
  id: number;
  kind: "sync" | "generate" | "run" | "signin";
  key: string;
  status: "running" | "done" | "failed";
  message: string;
  startedAt: string;
  finishedAt?: string;
}
const jobs = new Map<number, Job>();
let nextJob = 1;

function startJob(kind: Job["kind"], key: string, work: (setMessage: (m: string) => void) => Promise<string>): Job {
  return launchJob(kind, key, work).job;
}

function launchJob(kind: Job["kind"], key: string, work: (setMessage: (m: string) => void) => Promise<string>): { job: Job; done: Promise<unknown> } {
  const job: Job = { id: nextJob++, kind, key, status: "running", message: "started", startedAt: new Date().toISOString() };
  jobs.set(job.id, job);
  const done = work((m) => (job.message = m)).then(
    (m) => Object.assign(job, { status: "done", message: m, finishedAt: new Date().toISOString() }),
    (e: Error) => Object.assign(job, { status: "failed", message: redact(e.message), finishedAt: new Date().toISOString() }),
  );
  return { job, done };
}

const launchGeneration = (key: string, force: boolean) =>
  launchJob("generate", key, async (setMessage) => {
    const r = await generateTests(key, { force, log: setMessage });
    if (r.status === "failed") throw new Error(r.message);
    return r.message;
  });

const activeJob = (kind: Job["kind"], key: string) => [...jobs.values()].find((j) => j.kind === kind && j.key === key && j.status === "running");

function send(res: ServerResponse, code: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(text);
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > 1_000_000) throw new Error("body too large");
    chunks.push(c as Buffer);
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
}

const MIME: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".sql": "text/plain; charset=utf-8", ".cjs": "text/plain; charset=utf-8", ".md": "text/plain; charset=utf-8", ".json": "application/json", ".txt": "text/plain; charset=utf-8", ".zip": "application/zip" };

function statusInfo() {
  const sql = sqlConfig();
  return {
    ok: true,
    port: apiPort(),
    outputDir: OUTPUT_DIR,
    jira: { error: syncState.jiraError, lastSync: syncState.lastSync, syncing: syncState.syncing },
    sql: { server: sql.server, login: sql.user ? "SQL login" : "Windows login", database: sql.database, allowedDatabases: settings().allowedSqlDatabases },
    testSite: { configured: Boolean(process.env.TEST_SITE_URL?.trim()), allowedHosts: settings().allowedTestSiteHosts ?? [], login: settings().testSiteLogin ?? "session", session: sessionInfo(), signingIn: Boolean(activeJob("signin", "-")) },
    deployedStatuses: deployedStatuses(),
    waitingStatuses: waitingStatuses(),
    auto: autoState,
    postToJira: postToJira(),
    anthropicApiKeySet: Boolean(process.env.ANTHROPIC_API_KEY),
    repos: repos().map((r) => ({ slug: r.slug, type: r.type })),
    jobs: [...jobs.values()].slice(-10),
  };
}

function ticketDetail(key: string) {
  const ticket = getTicket(key);
  if (!ticket) return null;
  const dir = ticketOutputDir(key);
  const notesFile = resolve(dir, "notes.md");
  const manualFile = resolve(dir, "manual.json");
  return {
    ticket,
    deployed: isDeployed(ticket.status),
    waiting: isWaiting(ticket.status),
    canGenerate: canGenerate(ticket.status),
    needsSignIn: (settings().testSiteLogin ?? "session") === "session" && !sessionInfo().valid && getTests(key).some((t) => t.type === "playwright"),
    prs: getPrs(key),
    tests: getTests(key),
    notes: existsSync(notesFile) ? readFileSync(notesFile, "utf8") : "",
    manual: existsSync(manualFile) ? (JSON.parse(readFileSync(manualFile, "utf8")) as ManualFile) : null,
    generation: lastGeneration(key) ?? null,
    progress: activeJob("generate", key)?.message ?? "",
    outputDir: dir,
    generating: Boolean(activeJob("generate", key)),
    running: Boolean(activeJob("run", key)),
  };
}

async function zipTicket(key: string): Promise<string> {
  const dir = ticketOutputDir(key);
  mkdirSync(resolve(ROOT, "data", "downloads"), { recursive: true });
  const zip = resolve(ROOT, "data", "downloads", `${key}-tests.zip`);
  const entries = ["tests.json", "notes.md", "manual-steps.md", "tests"].filter((e) => existsSync(resolve(dir, e)));
  if (entries.length === 0) throw new Error("nothing generated yet");
  // Windows' own bsdtar writes zip with -a; a GNU tar earlier on PATH (Git Bash) would not.
  const winTar = resolve(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe");
  const r = await runProc(existsSync(winTar) ? winTar : "tar", ["-a", "-c", "-f", zip, "-C", dir, ...entries], { timeoutMs: 60_000 });
  if (r.code !== 0) throw new Error(`could not create the zip: ${r.stderr.trim()}`);
  return zip;
}

function serveFile(res: ServerResponse, file: string, downloadName?: string): void {
  const st = statSync(file);
  res.writeHead(200, {
    "Content-Type": MIME[extname(file).toLowerCase()] ?? "application/octet-stream",
    "Content-Length": st.size,
    "Cache-Control": "no-store",
    ...(downloadName ? { "Content-Disposition": `attachment; filename="${downloadName}"` } : {}),
  });
  createReadStream(file).pipe(res);
}

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  const path = decodeURIComponent(url.pathname);
  const method = req.method ?? "GET";

  if (method === "GET" && path === "/api/status") return send(res, 200, statusInfo());
  if (method === "GET" && path === "/api/tickets") return send(res, 200, listTickets().map((t) => ({ ...t, deployed: isDeployed(t.status), waiting: isWaiting(t.status), generating: Boolean(activeJob("generate", t.key)), running: Boolean(activeJob("run", t.key)) })));
  if (method === "GET" && path === "/api/jobs") return send(res, 200, [...jobs.values()].slice(-30));

  if (method === "POST" && path === "/api/sync") {
    const existing = [...jobs.values()].find((j) => j.kind === "sync" && j.status === "running");
    if (existing) return send(res, 202, existing);
    const body = await readBody(req);
    const keys = Array.isArray(body.keys) ? body.keys.map(String).filter((k) => /^[A-Z][A-Z0-9]+-\d+$/i.test(k)).map((k) => k.toUpperCase()) : [];
    return send(res, 202, startJob("sync", "-", async () => {
      const r = await syncTickets(keys);
      return `${r.count} ticket(s)${r.jiraError ? `; Jira: ${r.jiraError}` : ""}`;
    }));
  }

  // The sign-in is made by the person in a browser window on this PC; the answer never contains cookies.
  if (method === "POST" && path === "/api/site-session/sign-in") {
    const open = activeJob("signin", "-");
    return send(res, 202, open ?? startJob("signin", "-", () => signIn()));
  }
  if (method === "POST" && path === "/api/site-session/forget") {
    forgetSession();
    return send(res, 200, sessionInfo());
  }

  const m = /^\/api\/tickets\/([A-Za-z][A-Za-z0-9]*-\d+)(?:\/([a-z]+))?$/.exec(path);
  if (m) {
    const key = (m[1] ?? "").toUpperCase();
    const action = m[2];
    if (method === "GET" && !action) {
      const d = ticketDetail(key);
      return d ? send(res, 200, d) : send(res, 404, { error: "unknown ticket" });
    }
    if (method === "GET" && action === "runs") return send(res, 200, runHistory(key));
    if (method === "GET" && action === "download") {
      const zip = await zipTicket(key);
      return serveFile(res, zip, `${key}-tests.zip`);
    }
    if (method === "POST" && action === "generate") {
      if (!getTicket(key)) return send(res, 404, { error: "unknown ticket" });
      if (activeJob("generate", key)) return send(res, 409, { error: "generation already running" });
      const body = await readBody(req);
      return send(res, 202, launchGeneration(key, Boolean(body.force)).job);
    }
    if (method === "POST" && action === "run") {
      if (activeJob("run", key)) return send(res, 409, { error: "a run is already in progress" });
      const body = await readBody(req);
      const ids = Array.isArray(body.testIds) ? body.testIds.map(String) : undefined;
      if (ids?.some((id) => getTest(id)?.ticketKey !== key)) return send(res, 400, { error: "unknown test id" });
      return send(res, 202, startJob("run", key, async () => {
        const s = await runTicketTests(key, { testIds: ids, triggeredBy: "app" });
        return `${s.passed}/${s.total} passed${s.inconclusive ? `, ${s.inconclusive} inconclusive` : ""}${s.dataUnchanged === false ? " (WARNING: row counts differ)" : ""}`;
      }));
    }
  }

  // Files of a ticket: /api/files/<KEY>/<relative path>, only inside output\<KEY>\.
  const f = /^\/api\/files\/([A-Za-z][A-Za-z0-9]*-\d+)\/(.+)$/.exec(path);
  if (method === "GET" && f) {
    const base = ticketOutputDir((f[1] ?? "").toUpperCase());
    const target = resolve(base, f[2] ?? "");
    if (!target.startsWith(base + sep) || !existsSync(target) || !statSync(target).isFile()) return send(res, 404, { error: "no such file" });
    return serveFile(res, target);
  }
  return send(res, 404, { error: "not found" });
}

export function startApi(): ReturnType<typeof createServer> {
  const port = apiPort();
  const server = createServer((req, res) => {
    // Only the local app may call this: right Host (anti DNS-rebinding), no foreign Origin, custom header on writes.
    const host = (req.headers.host ?? "").toLowerCase();
    if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return send(res, 403, { error: "bad host" });
    const origin = req.headers.origin;
    if (origin && origin !== "null" && !/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)) return send(res, 403, { error: "bad origin" });
    if (origin) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Access-Control-Allow-Headers", "content-type, x-ql-agent");
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    }
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      return void res.end();
    }
    if (req.method !== "GET" && req.headers["x-ql-agent"] !== "1") return send(res, 403, { error: "missing X-QL-Agent header" });
    handle(req, res).catch((e: Error) => send(res, 500, { error: redact(e.message) }));
  });
  server.listen(port, "127.0.0.1", () => {
    console.log(`QL Test Agent API on http://127.0.0.1:${port}`);
    // Only after the port is ours: a second copy of the API must not generate too.
    startAuto(async (key) => {
      if (!activeJob("generate", key)) await launchGeneration(key, false).done;
    });
  });
  return server;
}
