"use strict";
// Thin client of the local agent API. No tokens, no database access here.
const API = new URLSearchParams(location.search).get("api") || "http://127.0.0.1:4310";
const view = document.getElementById("view");
const apiState = document.getElementById("apistate");
let timer = null;
const openScripts = new Set();

// ---------- helpers ----------
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v == null) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "text") el.textContent = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return el;
}

async function call(path, body) {
  const opts = body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json", "X-QL-Agent": "1" }, body: JSON.stringify(body) };
  const res = await fetch(API + path, opts);
  const ct = res.headers.get("content-type") || "";
  const data = ct.includes("json") ? await res.json() : await res.text();
  if (!res.ok) throw new Error((data && data.error) || `HTTP ${res.status}`);
  return data;
}

function toast(msg, ms = 5000) {
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (t.hidden = true), ms);
}

const fmt = (iso) => (iso ? new Date(iso).toLocaleString() : "");
const badge = (r) => h("span", { class: "badge " + (r === "green" ? "green" : r === "red" ? "red" : "") }, r === "green" ? "Green" : r === "red" ? "Red" : "Not run");

function md(text) {
  const root = h("div", { class: "notes" });
  const lines = String(text || "").split(/\r?\n/);
  let list = null;
  let code = null;
  const inline = (s) => {
    const frag = document.createDocumentFragment();
    s.split(/(`[^`]+`|\*\*[^*]+\*\*)/).forEach((part) => {
      if (part.startsWith("`") && part.endsWith("`") && part.length > 2) frag.append(h("code", {}, part.slice(1, -1)));
      else if (part.startsWith("**") && part.endsWith("**") && part.length > 4) frag.append(h("strong", {}, part.slice(2, -2)));
      else frag.append(part);
    });
    return frag;
  };
  for (const line of lines) {
    if (line.trim().startsWith("```")) {
      if (code) { root.append(h("pre", {}, code.join("\n"))); code = null; } else { code = []; list = null; }
      continue;
    }
    if (code) { code.push(line); continue; }
    const hd = /^(#{1,4})\s+(.*)$/.exec(line);
    const li = /^\s*[-*]\s+(.*)$/.exec(line);
    if (hd) { list = null; root.append(h(hd[1].length <= 2 ? "h3" : "h4", {}, inline(hd[2]))); }
    else if (li) { if (!list) { list = h("ul"); root.append(list); } list.append(h("li", {}, inline(li[1]))); }
    else if (line.trim() === "") list = null;
    else { list = null; root.append(h("p", {}, inline(line))); }
  }
  if (code) root.append(h("pre", {}, code.join("\n")));
  return root;
}

function setNav(name) {
  document.querySelectorAll("[data-nav]").forEach((a) => a.classList.toggle("on", a.dataset.nav === name));
}

async function refreshStatus() {
  try {
    const s = await call("/api/status");
    apiState.textContent = "API online: 127.0.0.1:" + s.port;
    apiState.className = "pill ok";
    return s;
  } catch {
    apiState.textContent = "API offline: run npm run serve";
    apiState.className = "pill bad";
    return null;
  }
}

function schedule(fn, ms) {
  clearTimeout(timer);
  timer = setTimeout(fn, ms);
}

async function waitJob(job, onDone) {
  const poll = async () => {
    const jobs = await call("/api/jobs").catch(() => []);
    const j = jobs.find((x) => x.id === job.id);
    if (!j || j.status === "running") return setTimeout(poll, 1500);
    onDone(j);
  };
  poll();
}

// ---------- views ----------
async function renderList() {
  setNav("list");
  const status = await refreshStatus();
  if (!status) return view.replaceChildren(h("div", { class: "empty" }, "The agent API is not running. Start it with ", h("code", {}, "npm run serve"), " and this page will refresh."), schedule(renderList, 3000) || "");
  const tickets = await call("/api/tickets");
  const keyInput = h("input", { type: "text", placeholder: "Add a ticket key, e.g. GEN-2667", size: "26", id: "addkey", style: "padding:6px 8px;border:1px solid var(--line);border-radius:6px;background:var(--panel);color:var(--text)" });
  const syncBtn = h("button", { class: "primary", id: "syncbtn", onclick: async () => {
    const k = keyInput.value.trim().toUpperCase();
    syncBtn.disabled = true;
    syncBtn.textContent = "Refreshing...";
    try {
      const job = await call("/api/sync", { keys: k ? [k] : [] });
      waitJob(job, (j) => { toast(j.status === "done" ? "Tickets refreshed: " + j.message : "Refresh failed: " + j.message, 8000); renderList(); });
    } catch (e) { toast(e.message); syncBtn.disabled = false; syncBtn.textContent = "Refresh tickets"; }
  } }, "Refresh tickets");

  const rows = tickets.map((t) => h("tr", { class: "click", onclick: () => (location.hash = "#/t/" + t.key) },
    h("td", {}, h("strong", {}, t.key)),
    h("td", {}, t.summary, t.source === "local" ? h("div", { class: "muted small" }, "entered locally") : null),
    h("td", {}, t.status),
    h("td", {}, t.changeTypes.length ? t.changeTypes.map((c) => h("span", { class: "chip" }, c)) : h("span", { class: "muted" }, t.prCount ? "other" : "no PR")),
    h("td", {}, String(t.testCount)),
    h("td", {}, t.generating ? h("span", {}, h("span", { class: "spin" }), "generating") : t.running ? h("span", {}, h("span", { class: "spin" }), "running") : badge(t.lastResult)),
  ));
  const jiraWarn = status.jira.error ? h("div", { class: "warnbox" }, h("strong", {}, "Jira is not reachable: "), status.jira.error, h("div", { class: "small" }, "Tickets can still be added by key; they are read from their Bitbucket pull requests.")) : null;
  view.replaceChildren(
    h("div", { class: "row between" }, h("div", {}, h("h1", {}, "Tickets in \"Deploy to testing\""), h("div", { class: "muted small" }, status.jira.lastSync ? "Last refresh " + fmt(status.jira.lastSync) : "Not refreshed yet")), h("div", { class: "row" }, keyInput, syncBtn)),
    h("div", { style: "height:14px" }),
    jiraWarn,
    tickets.length
      ? h("table", {}, h("thead", {}, h("tr", {}, ["Key", "Summary", "Status", "Change type", "Tests", "Last result"].map((c) => h("th", {}, c)))), h("tbody", {}, rows))
      : h("div", { class: "card empty" }, "No tickets yet. Press ", h("strong", {}, "Refresh tickets"), " or add a key."),
  );
  if (tickets.some((t) => t.generating || t.running)) schedule(renderList, 2500);
}

function resultBlock(r, key, outputDir) {
  if (!r) return h("span", { class: "muted" }, "not run");
  const shot = r.screenshot ? String(r.screenshot).replace(/\\/g, "/").replace(String(outputDir).replace(/\\/g, "/") + "/", "") : "";
  return h("div", {},
    h("span", { class: "badge " + (r.passed === 1 ? "green" : "red") }, r.passed === 1 ? "Pass" : "Fail"), " ",
    h("span", { class: "muted small" }, `${r.duration_ms ?? 0} ms`),
    r.detail ? h("div", { class: "detail" }, r.detail) : null,
    r.error ? h("div", { class: "err" }, r.error) : null,
    shot ? h("img", { class: "shot", src: `${API}/api/files/${key}/${shot.split("/").map(encodeURIComponent).join("/")}`, alt: "screenshot" }) : null,
  );
}

async function renderTicket(key) {
  setNav("list");
  let d;
  try { d = await call("/api/tickets/" + key); } catch (e) { return view.replaceChildren(h("div", { class: "empty" }, e.message)); }
  const t = d.ticket;
  const busy = d.generating || d.running;
  const act = async (fn) => { try { const job = await fn(); waitJob(job, (j) => { toast(j.status === "done" ? j.message : "Failed: " + j.message, 9000); renderTicket(key); }); renderTicket(key); } catch (e) { toast(e.message); } };

  const header = h("div", { class: "card" },
    h("div", { class: "row between" },
      h("div", {}, h("a", { href: "#/" }, "< Tickets"), h("h1", {}, `${t.key}: ${t.summary}`),
        h("div", { class: "muted small" }, `Status: ${t.status} | ${t.source === "local" ? "entered locally (Jira not used)" : "from Jira"}`, t.url ? [" | ", h("a", { href: t.url, onclick: (e) => { e.preventDefault(); qlApp.openExternal(t.url); } }, "open in Jira")] : null)),
      h("div", { class: "row" },
        h("button", { class: "primary", disabled: busy || d.tests.length === 0, onclick: () => act(() => call(`/api/tickets/${key}/run`, {})) }, d.running ? "Running..." : "Run all"),
        h("button", { disabled: busy, onclick: () => act(() => call(`/api/tickets/${key}/generate`, { force: true })) }, d.generating ? "Generating..." : d.tests.length ? "Regenerate" : "Generate tests"),
        h("button", { disabled: d.tests.length === 0, onclick: async () => { const r = await qlApp.downloadZip(key); toast(r.saved ? "Saved " + r.saved : r.error || "Cancelled"); } }, "Download all"),
        h("button", { onclick: () => qlApp.openFolder(key).then((m) => m && toast(m)) }, "Open folder"))),
    t.description ? h("details", { style: "margin-top:10px" }, h("summary", {}, "Ticket text"), h("div", { class: "detail", style: "color:var(--text)" }, t.description + (t.acceptanceCriteria ? "\n\nAcceptance criteria:\n" + t.acceptanceCriteria : ""))) : null,
  );

  const prs = h("div", { class: "card" }, h("strong", {}, "Pull requests"), d.prs.length ? d.prs.map((p) => h("div", { style: "margin-top:6px" },
    h("span", { class: "chip" }, p.repoType), h("a", { href: p.url, onclick: (e) => { e.preventDefault(); qlApp.openExternal(p.url); } }, `${p.repoSlug}#${p.prId}`), ` [${p.state}] ${p.sourceBranch} -> ${p.destBranch}: ${p.title}`,
    h("details", {}, h("summary", { class: "small" }, `${p.files.length} changed file(s)`), h("pre", {}, p.files.join("\n"))))) : h("div", { class: "muted" }, "No pull request found. The source branch name must contain the ticket key."));

  const gen = d.generation;
  const genNote = gen && gen.status === "failed" ? h("div", { class: "warnbox" }, h("strong", {}, "Last generation failed: "), gen.error) : d.generating ? h("div", { class: "warnbox" }, h("span", { class: "spin" }), "Claude is reading the change and writing tests. This takes a few minutes.") : null;

  const tests = d.tests.length ? h("table", {},
    h("thead", {}, h("tr", {}, ["Test", "Why", "Expected", "Latest result", ""].map((c) => h("th", {}, c)))),
    h("tbody", {}, d.tests.flatMap((x) => {
      const open = openScripts.has(x.id);
      const pre = h("pre", {}, "loading...");
      if (open) call(`/api/files/${key}/${x.file}`).then((txt) => (pre.textContent = txt)).catch((e) => (pre.textContent = e.message));
      return [h("tr", {},
        h("td", {}, h("div", {}, h("strong", {}, x.title)), h("div", { class: "muted small" }, `${x.id.split("/")[1]} | ${x.type} | ${x.file}`)),
        h("td", {}, x.why),
        h("td", {}, x.expects),
        h("td", {}, resultBlock(x.latest, key, d.outputDir)),
        h("td", {}, h("div", { class: "row", style: "flex-direction:column;align-items:stretch" },
          h("button", { disabled: busy, onclick: () => act(() => call(`/api/tickets/${key}/run`, { testIds: [x.id] })) }, "Run"),
          h("button", { onclick: () => { open ? openScripts.delete(x.id) : openScripts.add(x.id); renderTicket(key); } }, open ? "Hide script" : "View script"),
          h("button", { onclick: () => qlApp.openFile(key, x.file).then((m) => m && toast(m)) }, "Open file")))),
      ...(open ? [h("tr", {}, h("td", { colspan: "5" }, pre))] : [])];
    }))) : h("div", { class: "card empty" }, d.generating ? "" : "No tests yet. Press Generate tests.");

  const notes = d.notes ? h("div", { class: "card" }, h("strong", {}, "Claude's notes"), md(d.notes)) : null;

  const runsBox = h("div", { id: "runs" });
  view.replaceChildren(header, genNote, prs, h("h2", {}, "Tests ", h("span", { class: "muted small" }, "(AI-generated, review before relying on them)")), tests, notes, h("h2", {}, "Run history"), runsBox);
  call(`/api/tickets/${key}/runs`).then((runs) => {
    runsBox.replaceChildren(...(runs.length ? runs.map((r) => {
      const pass = r.results.filter((x) => x.passed === 1).length;
      return h("div", { class: "card" },
        h("div", { class: "runhead", style: "margin-top:0" }, h("strong", {}, `Run #${r.id}`), h("span", { class: "muted small" }, `${fmt(r.started_at)} | by ${r.triggered_by} | database ${r.database_name}`), h("span", { class: "badge " + (pass === r.results.length ? "green" : "red") }, `${pass}/${r.results.length} passed`)),
        h("table", {}, h("tbody", {}, r.results.map((x) => h("tr", {}, h("td", { style: "width:34%" }, x.title || x.test_id), h("td", {}, resultBlock(x, key, d.outputDir)))))));
    }) : [h("div", { class: "muted" }, "Nothing has been run yet.")]));
  }).catch(() => {});
  if (busy) schedule(() => renderTicket(key), 2500);
}

async function renderSettings() {
  setNav("settings");
  const s = await refreshStatus();
  if (!s) return view.replaceChildren(h("div", { class: "empty" }, "The agent API is not running."), schedule(renderSettings, 3000) || "");
  const kv = (k, v) => [h("div", {}, k), h("div", {}, v)];
  view.replaceChildren(
    h("h1", {}, "Settings"),
    h("p", { class: "muted" }, "Read only. Tokens and passwords live in the agent's .env file and are never shown or edited here."),
    h("div", { class: "card kv" },
      kv("API address", API), kv("API status", "online"),
      kv("Jira", s.jira.error ? h("span", { class: "badge red" }, s.jira.error) : s.jira.lastSync ? h("span", { class: "badge green" }, "reachable") : "not checked yet"),
      kv("Post comments to Jira", s.postToJira ? h("span", { class: "badge amber" }, "ON") : "off (read only)"),
      kv("SQL server", s.sql.server), kv("SQL test database", s.sql.database), kv("Allowed databases", s.sql.allowedDatabases.join(", ")),
      kv("Test site", s.testSite.configured ? (s.testSite.allowedHosts.length ? "configured" : h("span", { class: "badge amber" }, "set, but no host is allowed yet (settings.json allowedTestSiteHosts)")) : "not set (website tests will not run)"),
      kv("Claude billing", s.anthropicApiKeySet ? h("span", { class: "badge red" }, "ANTHROPIC_API_KEY is set: unset it") : "subscription (no API key set)"),
      kv("Repositories", s.repos.map((r) => `${r.slug} (${r.type})`).join(", ")),
      kv("Output folder", s.outputDir)),
  );
}

function route() {
  clearTimeout(timer);
  const hash = location.hash || "#/";
  const m = /^#\/t\/([A-Za-z0-9-]+)$/.exec(hash);
  if (m) return renderTicket(m[1].toUpperCase());
  if (hash === "#/settings") return renderSettings();
  return renderList();
}

window.addEventListener("hashchange", route);
route();
setInterval(refreshStatus, 10000);
