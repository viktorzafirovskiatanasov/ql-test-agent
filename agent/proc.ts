// Small async wrapper around child_process.spawn (no shell, output captured, optional timeout).
import { spawn } from "node:child_process";
import { redact } from "./config.js";

export interface ProcResult {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

export function runProc(
  cmd: string,
  args: string[],
  opts: { cwd?: string; input?: string; timeoutMs?: number; env?: NodeJS.ProcessEnv } = {},
): Promise<ProcResult> {
  return new Promise((resolvePromise) => {
    // On Windows, npm/npx shims are .cmd files; resolve them through the shell only for those.
    // (claude, git and sqlcmd are real executables and get their arguments exactly as given.)
    const useShell = process.platform === "win32" && /^(npm|npx)$/i.test(cmd);
    const child = spawn(cmd, useShell ? args.map(quoteForCmd) : args, {
      cwd: opts.cwd,
      env: opts.env ?? process.env,
      shell: useShell,
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const timer = opts.timeoutMs
      ? setTimeout(() => {
          timedOut = true;
          child.kill();
          if (process.platform === "win32" && child.pid) spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true });
        }, opts.timeoutMs)
      : undefined;
    child.stdout.on("data", (d: Buffer) => (stdout += d.toString("utf8")));
    child.stderr.on("data", (d: Buffer) => (stderr += d.toString("utf8")));
    child.on("error", (e) => {
      if (timer) clearTimeout(timer);
      resolvePromise({ code: -1, stdout, stderr: stderr + String(e), timedOut });
    });
    child.on("close", (code) => {
      if (timer) clearTimeout(timer);
      resolvePromise({ code, stdout: redact(stdout), stderr: redact(stderr), timedOut });
    });
    if (opts.input !== undefined) child.stdin.write(opts.input);
    child.stdin.end();
  });
}

function quoteForCmd(a: string): string {
  return /[\s"&|<>^]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a;
}
