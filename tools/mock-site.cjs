"use strict";
// A tiny stand-in for the WordPress test site, ONLY to self-test the web runner and the Playwright plumbing
// (`npm run selftest:web`). It is not the real site and checks nothing about QualityLine's website.
const http = require("node:http");

const PORT = Number(process.env.MOCK_SITE_PORT || 4399);
const USER = "mockuser";
const PASS = "mockpass";

const page = (body) => `<!doctype html><html><head><meta charset="utf-8"><title>Mock site</title></head><body>${body}</body></html>`;

const login = page(`<form method="post" action="/wp-login.php"><input id="user_login" name="log"><input id="user_pass" name="pwd" type="password"><input id="wp-submit" type="submit" value="Log In"></form>`);

const home = (opened) => page(`
<div class="sidebar"><nav><ul class="nav">
  <li><a href="#">My Dashboards</a>
    <ul class="nav-sub"><li><a href="/?retests=1">Retests</a></li><li><a href="#">Assemblies</a></li></ul></li>
</ul></nav></div>
<main>${opened ? `<h2>Quantity and Rate of Retests</h2><h2>Retests: by Testing Station / Assembly</h2><h2>Retests: by Assembly</h2><h2>Retests: by Testing Station</h2>` : "<p>Welcome</p>"}</main>`);

function createServer() {
  return http.createServer((req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (url.pathname === "/wp-login.php" && req.method === "POST") {
      let body = "";
      req.on("data", (d) => (body += d));
      req.on("end", () => {
        const p = new URLSearchParams(body);
        if (p.get("log") === USER && p.get("pwd") === PASS) {
          res.writeHead(302, { "Set-Cookie": "mock=1; Path=/", Location: "/" });
        } else res.writeHead(302, { Location: "/wp-login.php?failed=1" });
        res.end();
      });
      return;
    }
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    if (url.pathname === "/wp-login.php") return void res.end(login);
    if (!(req.headers.cookie || "").includes("mock=1")) return void res.end(login);
    res.end(home(url.searchParams.has("retests")));
  });
}

module.exports = { createServer, PORT, USER, PASS };

if (require.main === module) createServer().listen(PORT, "127.0.0.1", () => console.log(`mock site on http://127.0.0.1:${PORT}`));
