/**
 * WEB-INVITE-FALLBACK-1: the app-link files over real HTTP.
 *
 * iOS and Android fetch these two files themselves and give up on a redirect,
 * a wrong content type or a wrong body, so reading them from disk
 * (`src/lib/appLinkFiles.test.ts`) is not enough. This starts the built site
 * with `next start` on a free port and asks for them like a phone would.
 *
 *   npm run build && npm run test:http
 *
 * It proves what the Next.js server sends. Firebase Hosting's own headers
 * (`firebase.json`) can only be seen on the live site, after a deploy.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const AASA = "/.well-known/apple-app-site-association";
const ASSET_LINKS = "/.well-known/assetlinks.json";

let server;
let base;
let log = "";

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

before(async () => {
  assert.ok(existsSync(join(root, ".next", "BUILD_ID")), "No build found: run `npm run build` first");
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  server = spawn(
    process.execPath,
    [join(root, "node_modules/next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", String(port)],
    { cwd: root, stdio: ["ignore", "pipe", "pipe"] },
  );
  for (const stream of [server.stdout, server.stderr]) stream.on("data", (chunk) => (log += chunk));

  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    assert.equal(server.exitCode, null, `next start exited early:\n${log}`);
    try {
      await fetch(base + ASSET_LINKS, { redirect: "manual" });
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
  assert.fail(`next start did not answer within 60 seconds:\n${log}`);
});

after(async () => {
  if (!server || server.exitCode !== null) return;
  const exited = new Promise((resolve) => server.once("exit", resolve));
  server.kill();
  await exited;
});

for (const path of [AASA, ASSET_LINKS]) {
  test(`${path}: 200, application/json, no redirect, the exact file`, async () => {
    const response = await fetch(base + path, { redirect: "manual" });
    assert.equal(response.status, 200);
    assert.equal(response.redirected, false);
    assert.equal(response.headers.get("location"), null);
    assert.match(response.headers.get("content-type") ?? "", /^application\/json(;\s*charset=utf-8)?$/i);

    const served = Buffer.from(await response.arrayBuffer());
    const onDisk = readFileSync(join(root, "public", path));
    assert.ok(served.equals(onDisk), "the served body differs from the file in public/");
    JSON.parse(served.toString("utf8"));
  });
}

test("the served AASA opens the app for /invite/* and nothing else", async () => {
  const body = await (await fetch(base + AASA, { redirect: "manual" })).json();
  assert.deepEqual(Object.keys(body), ["applinks"]);
  assert.equal(body.applinks.details.length, 1);
  const [detail] = body.applinks.details;
  assert.equal(detail.appID, "3MRWRJHK77.com.ileadit.app");
  assert.equal(detail.paths, undefined);
  assert.deepEqual(
    detail.components.map((rule) => ({ ...rule, comment: undefined })),
    [{ "/": "/invite/*", comment: undefined }],
  );
});
