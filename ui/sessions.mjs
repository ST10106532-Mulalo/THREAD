import { chromium, request } from "playwright";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { writeFileSync, renameSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

const id = randomUUID().replaceAll("-", "");
const path = ".local/" + id + ".clock";
const baseURL = "https://localhost:5192";
const options = { baseURL, ignoreHTTPSErrors: true };
const env = {
  ...process.env,
  THREAD_TEST: "1",
  THREAD_FAKE: "1",
  THREAD_CLOCK: id,
};
const fourHours = 14400000;
const message =
  "Your session has expired due to inactivity. Please sign in again.";
let now = Date.now(),
  server;
function advance(ms) {
  now += ms;
  writeFileSync(path + ".tmp", String(now));
  renameSync(path + ".tmp", path);
}
const client = () => request.newContext(options);
const monitor = await client();
async function start() {
  server = spawn(
    resolve("api/bin/Debug/net8.0/ThreadApi.exe"),
    ["--urls", baseURL],
    { cwd: resolve("api"), env, windowsHide: true, stdio: "ignore" },
  );
  for (let n = 0; n < 100; n++) {
    if (server.exitCode !== null) throw Error("Isolated server exited");
    try {
      if ((await monitor.get("/session", { timeout: 1000 })).ok()) {
        await delay(100);
        assert.equal(server.exitCode, null);
        return;
      }
    } catch {}
    await delay(200);
  }
  throw Error("Isolated server not ready");
}
async function stop() {
  if (server?.exitCode === null && server.signalCode === null) {
    const done = once(server, "exit");
    server.kill();
    await done;
  }
}
const session = async (c) => (await c.get("/session")).json();
const post = async (c, p, data = {}) =>
  c.post(p, { data, headers: { "X-Thread": (await session(c)).token } });
const form = {
  email: "   First@Example.test  ",
  password: "FourHours!123",
  confirm: "FourHours!123",
  remember: true,
};
const browser = await chromium.launch({ channel: "chrome" });
try {
  advance(0);
  await start();
  const a = await client(),
    b = await client();
  assert.equal((await post(a, "/register", form)).status(), 200);
  const first = await session(a);
  assert.equal(first.email, "First@Example.test");
  assert.equal(first.expiresAt, now + fourHours);
  assert.equal(
    (
      await post(a, "/api", { revision: 0, action: "theme", id: "dark" })
    ).status(),
    200,
  );
  for (const email of [
    "First@Example.test",
    "FIRST@example.TEST",
    "   first@example.test   ",
  ]) {
    const response = await post(b, "/register", { ...form, email });
    assert.equal(response.status(), 400);
    assert.match((await response.json()).userMessage, /Sign in/);
  }
  const c = await client();
  const race = await Promise.all([
    post(b, "/register", {
      ...form,
      email: "race@example.test",
      remember: false,
    }),
    post(c, "/register", {
      ...form,
      email: " RACE@example.test ",
      remember: false,
    }),
  ]);
  assert.deepEqual(race.map((r) => r.status()).sort(), [200, 400]);
  const ordinary = race[0].ok() ? b : c;
  const guest = race[0].ok() ? c : b;
  assert.equal((await session(guest)).signedIn, false);
  const normalCookies = (await ordinary.storageState()).cookies;
  assert.equal(
    normalCookies.find((c) => c.name === "__Host-Thread").expires,
    -1,
  );
  const state = await a.storageState();
  assert(state.cookies.find((c) => c.name === "__Host-Thread").expires > 0);
  console.log(
    "Email normalization, duplicate handling and concurrent registration passed",
  );
  advance(7200000);
  await stop();
  await start();
  const restored = await request.newContext({
    ...options,
    storageState: state,
  });
  assert.equal((await session(restored)).expiresAt, first.expiresAt);
  assert.equal((await (await restored.get("/api")).json()).board.dark, true);
  advance(7200000 - 1);
  for (const route of ["/api", "/api/voice-status", "/session", "/"])
    assert.equal((await restored.get(route)).status(), 200);
  assert.equal((await restored.post("/activity", { data: {} })).status(), 403);
  assert.equal((await session(restored)).expiresAt, first.expiresAt);
  advance(1);
  for (const user of [restored, ordinary]) {
    assert.equal((await user.get("/api")).status(), 401);
    assert.equal((await post(user, "/activity")).status(), 401);
    assert.equal((await session(user)).expired, true);
  }
  assert.equal((await a.get("/api")).status(), 401);
  console.log(
    "Cookie restoration, server restart, polling, CSRF, strict boundary and replay rejection passed",
  );
  const context = await browser.newContext(options);
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  await page.goto("/");
  const button = (p, name) =>
    p.getByRole("button", { name, exact: true }).first();
  await button(page, "Create account").click();
  await page.locator("[name=email]").fill(" FIRST@example.test ");
  await page.locator("[name=password]").fill(form.password);
  await page.locator("[name=confirm]").fill(form.password);
  await button(page, "Register").click();
  await page.getByText(/An account already uses/).waitFor();
  await button(page, "Back to sign in").click();
  await page.locator("[name=password]").fill(form.password);
  await button(page, "Sign in").click();
  await page.getByText("Daily focus").waitFor();
  const other = await context.newPage();
  await other.goto("/");
  await other.getByText("Daily focus").waitFor();
  const refresh = (p) =>
    p.evaluate(() => window.dispatchEvent(new Event("focus")));
  const warn = (p) => p.getByText("Still working?");
  advance(fourHours - 300000);
  await refresh(page);
  await refresh(other);
  await Promise.all([warn(page).waitFor(), warn(other).waitFor()]);
  await button(other, "Continue session").click();
  await Promise.all([
    warn(page).waitFor({ state: "hidden" }),
    warn(other).waitFor({ state: "hidden" }),
  ]);
  assert.equal((await session(context.request)).expiresAt, now + fourHours);
  advance(600000);
  await page.reload();
  await page.getByText("Daily focus").waitFor();
  await page.evaluate(() =>
    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "a", bubbles: true }),
    ),
  );
  assert.equal(
    (await session(context.request)).expiresAt,
    now + fourHours - 600000,
  );
  await page.bringToFront();
  const activity = page.waitForResponse((r) => r.url().endsWith("/activity"));
  await button(page, "New task").click();
  assert.equal((await activity).status(), 200);
  assert.equal((await session(context.request)).expiresAt, now + fourHours);
  advance(fourHours);
  await refresh(page);
  await Promise.all([
    page.getByText(message, { exact: true }).waitFor(),
    other.getByText(message, { exact: true }).waitFor(),
  ]);
  assert.equal((await context.request.get("/api")).status(), 401);
  await page.locator("[name=email]").fill("first@example.test");
  await page.locator("[name=password]").fill(form.password);
  await button(page, "Sign in").click();
  await page.getByText("Daily focus").waitFor();
  assert.equal(
    (await (await context.request.get("/api")).json()).board.dark,
    true,
  );
  console.log(
    "Trusted interaction, reload, warning, continuation and synchronized two-tab expiration passed",
  );
} finally {
  await browser.close();
  await monitor.dispose();
  await stop();
  rmSync(path, { force: true });
}
