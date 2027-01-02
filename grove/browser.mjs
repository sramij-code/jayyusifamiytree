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
    const language = page.getByRole("combobox", {
      name: "Language / اللغة",
      exact: true,
    });
    await language.selectOption("ar");
    assert.equal(await page.locator("#ancestor").inputValue(), "جد");
    await click("بدء الشجرة");
    assert.equal(await language.inputValue(), "ar");
    await page.locator("#btn-add-relative").getByText("إضافة قريب").waitFor();
    await language.selectOption("en");
    await page
      .getByRole("button", { name: "Add relative", exact: true })
      .waitFor();
    await page.locator("#btn-add-relative").click();
    await page.locator("#modal-name").fill("ابن");
    await page.locator("#btn-save-relative").click();
    await nodes.nth(1).waitFor();
    await click("Undo");
    await nodes.nth(1).waitFor({ state: "detached" });
    await nodes.first().click();
    await page.locator("#add-parents").click();
    await page.locator("[name=father]").fill("نبيل");
    await page.locator("[name=mother]").fill("سعاد");
    await click("Save parents");
    await nodes.nth(2).waitFor();
    assert.equal(await page.evaluate(() => state.people.p1.generation), 1);
    await click("Undo");
    await nodes.nth(1).waitFor({ state: "detached" });
    await page.locator("#propose-bar a").click();
    await page.locator(".branches").waitFor();
    assert.equal(await page.locator('[data-act="demo"]').count(), 0);
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    assert.deepEqual(errors, []);
    console.log(width, "passed");
  }
} finally {
  await browser.close();
}
