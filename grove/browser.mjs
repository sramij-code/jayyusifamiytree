import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const browser = await chromium.launch({ executablePath: process.env.CHROME });
try {
  for (const width of [375, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 820 } });
    page.setDefaultTimeout(3000);
    const errors = [];
    page.on(
      "pageerror",
      (e) => errors.push(e.message) && console.log(e.message),
    );
    await page.goto(
      process.env.PREVIEW_URL ||
        new URL("dist/index.html", import.meta.url).href,
    );
    const click = (name) =>
      page.getByRole("button", { name, exact: true }).first().click();
    const family = page.locator(".branches span");
    await family.first().waitFor();
    const levels = await family.evaluateAll((nodes) =>
      nodes.map((node) => Math.round(node.getBoundingClientRect().top)),
    );
    assert.equal(levels.length, 9);
    assert.equal(new Set(levels).size, 4);
    await click("Explore a sample tree");
    const nodes = page.locator(".node-group");

    await nodes.first().waitFor();
    assert.equal(await nodes.count(), 9);
    const size = (await nodes.first().boundingBox()).width;
    await click("Zoom in");
    assert.ok((await nodes.first().boundingBox()).width > size);
    await click("Zoom out");
    await page.locator("#search-input").fill("Yousef");
    await page
      .locator(".search-result-item")
      .first()
      .waitFor({ state: "attached" });
    await page.locator("#search-input").fill("عمر");
    await page
      .locator(".search-result-item")
      .first()
      .waitFor({ state: "attached" });
    await page.locator("#propose-bar a").click();
    await page
      .getByRole("button", { name: /Build a free tree|Try without saving/ })
      .click();
    await page.locator("#ancestor").fill("جد");
    await click("Start tree");
    await page.locator("#btn-add-relative").click();
    await page.locator("#modal-name").fill("ابن");
    await page.locator("#btn-save-relative").click();
    await nodes.nth(1).waitFor();
    await click("Undo");
    await nodes.nth(1).waitFor({ state: "detached" });
    await page.locator("#propose-bar a").click();
    await click("Simple list demo");
    await page.locator(".person").first().click();
    await page.getByLabel("Person’s name").fill("اختبار");
    await click("Add");
    await page.locator("#search").fill("اختبار");
    await click("اختبار");
    assert.equal(await page.locator("h2").textContent(), "اختبار");
    await page.locator('[data-act="parent"] select').selectOption("0");
    await click("Link parent");
    assert.equal(await page.locator(".person").first().textContent(), "Nour");
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    await click("← All trees");
    await page.getByLabel("New tree name").fill("Test");
    await click("Create tree");
    await page.getByText("Start with yourself").waitFor();
    await click("← All trees");
    await click("Duplicate");
    const field = page.locator("dialog input");
    await field.fill("Private copy");
    await click("Duplicate tree");
    await page.getByText(/3 of 3 trees used/).waitFor();
    assert.ok(await page.getByRole("button", { name: "Duplicate" }).first().isDisabled());
    const copy = page.locator(".tree-card").last();
    await copy.getByText("Rename").click();
    await field.fill("Renamed");
    await click("Rename tree");
    await copy.getByText("Renamed").waitFor();
    await copy.getByText("Delete").click();
    await field.fill("Wrong");
    assert.ok(await page.getByRole("button", { name: "Delete tree" }).isDisabled());
    await field.fill("Renamed");
    await click("Delete tree");
    await page.getByText(/2 of 3 trees used/).waitFor();
    await click("Exit preview");
    assert.deepEqual(errors, []);
    console.log(width, "passed");
  }
} finally {
  await browser.close();
}
