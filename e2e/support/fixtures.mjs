import { test as base, expect, chromium } from "@playwright/test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm, mkdir, readdir, symlink, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { preview } from "vite";

const repo = fileURLToPath(new URL("../../", import.meta.url));
const origin = (server) => `http://127.0.0.1:${server.address().port}`;

// The tests supply responses only at the external provider boundary.
// Unexpected requests fail the test even if the app catches the provider error.
export const test = base.extend({
  liveCatalogue: [false, { option: true }],
  onboardingComplete: [true, { option: true }],
  fixtureScanners: [false, { option: true }],

  provider: async ({}, use) => {
    const routes = new Map();
    const requests = [];
    const errors = [];
    const server = createServer(async (req, res) => {
      const url = new URL(req.url, origin(server));
      const key = req.method + " " + url.pathname;
      try {
        const route = routes.get(key);
        if (!route) throw new Error("Unexpected provider request: " + key);
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const request = {
          key, query: Object.fromEntries(url.searchParams), headers: req.headers,
          body: chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : undefined,
        };
        requests.push(request);
        const { status = 200, raw, contentType = "application/json", ...body } = await route(request);
        res.writeHead(status, { "Content-Type": contentType }).end(raw ?? JSON.stringify(body));
      } catch (err) {
        errors.push(String(err));
        res.writeHead(500).end(JSON.stringify({ error: String(err) }));
      }
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    try {
      await use({
        url: origin(server), requests,
        on(method, path, handler) { routes.set(`${method} /api/v1${path}`, handler); },
        route(method, path, handler) { routes.set(`${method} ${path}`, handler); },
      });
      expect(errors).toEqual([]);
    } finally {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  },

  app: async ({ provider, liveCatalogue, onboardingComplete, fixtureScanners }, use, testInfo) => {
    const root = await mkdtemp(join(tmpdir(), "herald-playwright-"));
    const code = join(root, "code");
    if (fixtureScanners) {
      await mkdir(code);
      const replacements = new Set(["scan.mjs", "scan-ats-full.mjs", "scan-hn.mjs", "scan-dayforce.mjs", "fetch-jd.mjs"]);
      for (const entry of await readdir(join(repo, "vendor/career-ops"))) {
        if (!replacements.has(entry)) await symlink(join(repo, "vendor/career-ops", entry), join(code, entry));
      }
      for (const entry of replacements) {
        await symlink(join(repo, "e2e/support", entry === "fetch-jd.mjs" ? "fixture-jd.mjs" : "fixture-scanner.mjs"), join(code, entry));
      }
    }
    // Exercise the production CDP browser path without opening a desktop window.
    const browserBin = join(root, "chromium");
    await writeFile(browserBin, `#!/bin/sh\nexec '${chromium.executablePath().replaceAll("'", "'\\''")}' --headless=new --no-sandbox "$@"\n`, { mode: 0o755 });
    const bridge = spawn(process.execPath, ["--import", "./e2e/support/provider-fetch.mjs", "bridge/server.mjs"], {
      cwd: repo,
      env: {
        PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: tmpdir(),
        HERALD_DATA: root, CAREER_OPS_ROOT: root, HERALD_DB: join(root, "herald.sqlite"),
        HERALD_BRIDGE_PORT: "0", HERALD_BROWSER_BIN: browserBin,
        ...(fixtureScanners ? { CAREER_OPS_CODE_ROOT: code } : {}),
        NODE_OPTIONS: `--import=${new URL("./provider-fetch.mjs", import.meta.url).href}`,
        E2E_SCANNER_CONFIG: join(root, "scanner.json"),
        E2E_PROVIDER_URL: liveCatalogue ? "" : provider.url,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    const closed = once(bridge, "close");
    let stderr = "";
    bridge.stderr.on("data", (chunk) => { stderr += chunk; });
    let frontend;
    try {
      let bridgeURL;
      const lines = createInterface({ input: bridge.stdout, signal: AbortSignal.timeout(15_000) });
      for await (const line of lines) {
        const match = /^Herald bridge on (http:\/\/127\.0\.0\.1:\d+)$/.exec(line);
        if (match) { bridgeURL = match[1]; break; }
      }
      if (!bridgeURL) throw new Error("Test bridge did not start. " + stderr);

      const health = await (await fetch(bridgeURL + "/api/health")).json();
      expect(health.dataRoot).toBe(root);
      if (onboardingComplete) {
        const setup = await fetch(bridgeURL + "/api/onboarding/complete", { method: "POST" });
        expect(setup.ok).toBe(true);
      }

      frontend = await preview({
        root: repo, configFile: false, logLevel: "error",
        preview: { host: "127.0.0.1", port: 0, proxy: { "/api": bridgeURL } },
      });
      await use({
        url: origin(frontend.httpServer), bridgeURL, root,
        async scanner(config) { await writeFile(join(root, "scanner.json"), JSON.stringify(config)); },
      });
    } finally {
      // Closing the bridge also ends the open SSE streams on the proxy.
      bridge.kill("SIGTERM");
      await closed;
      if (frontend) await frontend.close();
      if (stderr && testInfo.status !== testInfo.expectedStatus) {
        await testInfo.attach("bridge.stderr", { body: stderr, contentType: "text/plain" });
      }
      await rm(root, { recursive: true, force: true });
    }
  },

  baseURL: async ({ app }, use) => { await use(app.url); },

  mcp: async ({ app }, use) => {
    const client = new Client({ name: "herald-playwright", version: "1" });
    const transport = new StdioClientTransport({
      command: process.execPath, args: [join(repo, "mcp/server.mjs")],
      env: { HERALD_BRIDGE_URL: app.bridgeURL },
    });
    try {
      await client.connect(transport);
      await use({
        client,
        async call(name, args = {}) {
          const result = await client.callTool({ name, arguments: args });
          expect(result.isError, result.content[0]?.text).toBeFalsy();
          return JSON.parse(result.content[0].text);
        },
      });
    } finally {
      await client.close();
    }
  },
});

export { expect };

// Fresh first-run uses the same isolated process, without the setup shortcut.
export const freshTest = test.extend({ onboardingComplete: false });
