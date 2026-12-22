import { formats } from "./formats.mjs";
import assert from "node:assert/strict";
import { request } from "playwright";
export async function privacy(url, page, browser) {
  const client = () =>
    request.newContext({ baseURL: url, ignoreHTTPSErrors: true });
  const b = await client();
  const a = page.request;
  const token = async (r) =>
    (await (await r.get(url + "/session")).json()).token;
  const post = async (r, path, data, headers = {}) =>
    r.post(url + path, {
      data,
      headers: { "X-Thread": await token(r), ...headers },
    });
  const get = async (r) => (await (await r.get(url + "/api")).json()).board;
  const person = {
    email: "separate@example.test",
    password: "Secure!123456",
    confirm: "Secure!123456",
    remember: true,
  };
  assert.equal((await b.get("/api")).status(), 401);
  assert.equal(
    (await post(b, "/register", { ...person, confirm: "bad" })).status(),
    400,
  );
  assert.equal((await post(b, "/register", person)).status(), 200);
  assert.equal((await b.post("/api", { data: {} })).status(), 403);
  const state = await b.storageState();
  const cookie = state.cookies.find((c) => c.name === "__Host-Thread");
  assert(
    cookie.secure &&
      cookie.httpOnly &&
      cookie.sameSite === "Strict" &&
      cookie.expires > Date.now() / 1000,
  );
  const board = await get(a),
    empty = await get(b);
  assert.equal(empty.notes.length + empty.tasks.length, 0);
  assert(!JSON.stringify(empty).includes("Atlas"));
  const draft = await (
    await post(a, "/api/analyse", {
      text: "Send report to Mulalo tomorrow.",
      date: "2026-12-20",
      sample: null,
    })
  ).json();
  for (const cmd of [
    { action: "toggle", id: board.tasks[0].id },
    { action: "removeNote", id: board.notes[0].id },
    { action: "approve", id: draft.note.id, rows: [], summary: "stolen" },
    { action: "save", id: board.tasks[0].id, task: board.tasks[0].task },
    {
      action: "save",
      id: "",
      task: { ...board.tasks[0].task, needs: [board.tasks[0].id] },
    },
  ]) {
    assert.equal(
      (await post(b, "/api", { ...cmd, revision: 0 })).status(),
      400,
    );
  }
  assert.deepEqual(await get(a), board);
  assert.deepEqual(await get(b), empty);
  assert.equal((await post(b, "/logout", {})).status(), 200);
  const replay = await request.newContext({
    baseURL: url,
    ignoreHTTPSErrors: true,
    storageState: state,
  });
  assert.equal((await replay.get("/api")).status(), 401);
  assert.equal((await post(b, "/login", person)).status(), 200);
  await post(b, "/logout", {});
  for (let i = 0; i < 5; i++)
    assert.equal(
      (await post(b, "/login", { ...person, password: "incorrect" })).status(),
      401,
    );
  assert.equal((await post(b, "/login", person)).status(), 401);
  await b.dispose();
  await replay.dispose();
  console.log("Account isolation, cookie revocation, CSRF and lockout passed");
  await page.setViewportSize({ width: 1200, height: 900 });
  const click = async (name) =>
    page.getByRole("button", { name, exact: true }).first().click();
  await page.locator("aside").getByTitle("Capture", { exact: true }).click();
  await click("Record");
  await page.evaluate(() => {
    window.original = window.navigator.mediaDevices.getUserMedia.bind(
      navigator.mediaDevices,
    );
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException("Denied", "NotAllowedError");
    };
  });
  await click("Start recording");
  await page.getByText(/permission denied/).waitFor();
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = window.original;
  });
  await click("Start recording");
  await page.waitForTimeout(1300);
  await click("Pause");
  await click("Resume");
  await page.waitForTimeout(1100);
  await page.screenshot({ path: "docs/record.png" });
  await click("Stop");
  await page.locator("audio").waitFor();
  assert(await page.getByText("Transcribe", { exact: true }).isDisabled());
  await page.locator(".voice input[type=checkbox]").check();
  let calls = 0;
  page.on("request", (r) => {
    if (r.url().endsWith("/transcribe")) calls++;
  });
  await click("Transcribe");
  await page
    .getByLabel("Transcript", { exact: true })
    .waitFor({ timeout: 20000 });
  assert.equal(calls, 1);
  await page
    .getByLabel("Transcript", { exact: true })
    .fill("Send report to Mulalo tomorrow.");
  await click("Analyse notes");
  await page.getByText("Approve & save").click();
  await page.locator("input[type=search]").waitFor();
  const next = await get(a);
  assert.equal(next.notes[0].text, "Send report to Mulalo tomorrow.");
  assert.equal(next.tasks.at(-1).sources[0].quote, next.notes[0].text);
  await page.locator("aside").getByTitle("Note History").click();
  page.once("dialog", (d) => d.accept());
  await click("Delete note");
  await page.getByText("Report delivery").waitFor({ state: "hidden" });
  assert.deepEqual((await get(a)).notes, board.notes);
  await page.locator("aside").getByTitle("Capture", { exact: true }).click();
  await click("Upload");
  await page
    .locator("[type=file]")
    .setInputFiles({
      name: "invalid.mp3",
      mimeType: "audio/mpeg",
      buffer: Buffer.alloc(100),
    });
  await page.locator(".voice input[type=checkbox]").check();
  await click("Transcribe");
  await page.getByText(/Choose MP3/).waitFor();
  await click("Delete recording");
  await page.setViewportSize({ width: 390, height: 840 });
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.screenshot({ path: "docs/upload.png" });
  await formats(a, url, token);
  console.log(
    "Voice denial, synthetic microphone, simulated transcription, editing, evidence, deletion and invalid upload passed",
  );
}
