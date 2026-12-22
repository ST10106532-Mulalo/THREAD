import { privacy } from "./privacy.mjs";
import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  channel: "chrome",
  args: [
    "--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream",
  ],
});
const page = await browser.newPage({
  ignoreHTTPSErrors: true,
  viewport: { width: 1360, height: 1080 },
});
page.setDefaultTimeout(7000);
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const click = (name) =>
  page.getByRole("button", { name, exact: true }).first().click();
const nav = (name) =>
  page.locator("aside").getByTitle(name, { exact: true }).click();
const see = (text) => page.getByText(text, { exact: false }).first().waitFor();
const url = "https://localhost:5188";
const read = async () =>
  (await (await page.request.get(url + "/api")).json()).board;
try {
  await page.goto(url);
  await click("Create account");
  await page.locator("[name=email]").fill("review@example.test");
  await page.locator("[name=password]").fill("Review!12345");
  await page.locator("[name=confirm]").fill("Review!12345");
  await click("Register");
  await see("Daily focus");
  assert.equal(
    (await read()).tasks.length,
    0,
    "Start a fresh THREAD_TEST server",
  );
  for (const i of [0, 1, 2, 4]) {
    await nav("Capture");
    await page.locator("select").first().selectOption(String(i));
    await click("Preview demo");
    await see("Review before saving");
    await page.getByText("Approve & save").click();

    await page.locator("input[type=search]").waitFor();
  }
  await page.reload();
  await see("Daily focus");
  assert.equal((await read()).tasks.length, 6);
  assert.equal((await read()).tasks[1].task.owner, "");
  await page.waitForTimeout(450);
  await page.screenshot({ path: "docs/dashboard.png", fullPage: true });
  await click("Complete");
  await see("1 of 6");
  await nav("Capture");
  await page.locator("select").first().selectOption("3");
  await click("Preview demo");
  await see("Owner differs");
  const targets = page.getByLabel("On approval");
  for (let i = 0; i < 2; i++)
    await targets.nth(i).selectOption({ index: i + 1 });
  await page.getByText("Approve & save").click();
  await page.locator("input[type=search]").waitFor();
  const board = await read();
  assert.equal(board.tasks.length, 6);
  assert.equal(board.tasks[0].task.owner, "Mulalo");
  assert.equal(board.tasks[1].task.owner, "Mulalo");
  assert.equal(board.tasks[0].sources.length, 2);
  assert.equal(board.tasks[0].done, true);
  await page.getByText("Review API contract", { exact: true }).first().click();
  await see("Mulalo will review");
  await click("Close");
  await click("Reopen");
  await page
    .getByRole("button", { name: "Reopen", exact: true })
    .waitFor({ state: "hidden" });
  await click("New task");
  await page
    .getByLabel("Commitment", { exact: true })
    .filter({ visible: true })
    .last()
    .fill("Manual check");
  await click("Save commitment");
  await see("Manual check");
  await page.getByText("Manual check").click();
  page.once("dialog", (d) => d.accept());
  await click("Delete");
  await page.getByText("Manual check").waitFor({ state: "hidden" });
  for (const n of [
    "Projects",
    "Intelligence",
    "Note History",
    "Settings",
    "Dashboard",
  ])
    await nav(n);
  await nav("Settings");
  await see("Voice transcription available");
  const policy = await page.request.get(url + "/privacy.html");
  assert.match(await policy.text(), /Google[^<]*Gemini\s+API/);
  await page.route("**/api/voice-status", (route) =>
    route.fulfill({ json: { available: false } }),
  );
  await nav("Capture");
  await click("Upload");
  await see("Voice transcription temporarily unavailable");
  await see("Up to 5 minutes");
  await see(
    "Please obtain consent from everyone before recording. Audio is shared with an external AI service for transcription only after your confirmation. THREAD does not retain recordings after processing.",
  );
  await page.unroute("**/api/voice-status");
  await click("Check again");
  await see("Voice transcription available");
  await click("Write");
  await page.route("**/api/analyse", (route) =>
    route.fulfill({
      status: 502,
      body: "Google Gemini API error: internal model configuration",
    }),
  );
  await page.getByLabel("Notes", { exact: true }).fill("Test service failure");
  await click("Analyse notes");
  await see("AI analysis is temporarily unavailable");
  await page.unroute("**/api/analyse");
  for (const name of [
    "Dashboard",
    "Capture",
    "Commitments",
    "Projects",
    "Intelligence",
    "Note History",
    "Settings",
    "Dashboard",
  ]) {
    await nav(name);
    assert.doesNotMatch(
      await page.locator("body").innerText(),
      /Google|Gemini|API key|model name|model configuration|300 seconds/i,
    );
  }
  console.log(
    "Branding, privacy, service failure and voice availability checks passed",
  );
  await click("Theme");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: "docs/mobile.png", fullPage: true });
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await privacy(url, page, browser);
  assert.deepEqual(errors, []);
  console.log("Review flow passed");
} catch (e) {
  console.log((await page.locator("body").innerText()).slice(-500), errors);
  throw e;
} finally {
  await browser.close();
}
