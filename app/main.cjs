// Electron main process. The app is a thin client of the local API: it holds no tokens and no database connection.
const { app, BrowserWindow, ipcMain, dialog, shell } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

const API = process.env.QL_API_URL || "http://127.0.0.1:4310";
const smokeIdx = process.argv.indexOf("--smoke");
const smokeOut = smokeIdx > -1 ? process.argv[smokeIdx + 1] : null;
const smokeHash = smokeIdx > -1 ? process.argv[smokeIdx + 2] || "" : "";

async function api(pathname) {
  const res = await fetch(API + pathname, { headers: { "X-QL-Agent": "1" } });
  return res;
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 900,
    minHeight: 600,
    title: "QL Test Agent",
    backgroundColor: "#f6f7f9",
    webPreferences: { preload: path.join(__dirname, "preload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, "renderer", "index.html"), { query: { api: API }, hash: smokeHash });
  // Links open in the system browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (!url.startsWith("file://")) e.preventDefault();
  });
  if (smokeOut) {
    setTimeout(async () => {
      const img = await win.webContents.capturePage();
      fs.writeFileSync(smokeOut, img.toPNG());
      app.quit();
    }, 3500);
  }
}

// Open a generated file (inside output\) with the default program, or show it in its folder.
ipcMain.handle("open-file", async (_e, ticketKey, relPath) => {
  const status = await (await api("/api/status")).json();
  const base = path.resolve(status.outputDir, String(ticketKey));
  const target = path.resolve(base, String(relPath));
  if (!target.startsWith(base + path.sep) || !fs.existsSync(target)) return "file not found";
  return shell.openPath(target);
});

ipcMain.handle("open-folder", async (_e, ticketKey) => {
  const status = await (await api("/api/status")).json();
  const base = path.resolve(status.outputDir, String(ticketKey));
  if (!fs.existsSync(base)) return "nothing generated yet";
  return shell.openPath(base);
});

ipcMain.handle("download-zip", async (e, ticketKey) => {
  const res = await api(`/api/tickets/${encodeURIComponent(ticketKey)}/download`);
  if (!res.ok) return { error: (await res.json().catch(() => ({}))).error || `HTTP ${res.status}` };
  const win = BrowserWindow.fromWebContents(e.sender);
  const { filePath, canceled } = await dialog.showSaveDialog(win, { defaultPath: `${ticketKey}-tests.zip`, filters: [{ name: "Zip", extensions: ["zip"] }] });
  if (canceled || !filePath) return { canceled: true };
  fs.writeFileSync(filePath, Buffer.from(await res.arrayBuffer()));
  return { saved: filePath };
});

ipcMain.handle("open-external", (_e, url) => (/^https:\/\//.test(String(url)) ? shell.openExternal(String(url)) : undefined));

app.whenReady().then(createWindow);
app.on("window-all-closed", () => app.quit());
