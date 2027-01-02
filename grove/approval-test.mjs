// Exercise the production UI with four independent browser contexts and local SQL.
import assert from "node:assert/strict";
import { account, browser, site } from "./sharing-browser.mjs";
import { db, login, call } from "./fixture.mjs";

async function setup() {
  await login(1);
  const tree = await call("create", { name: "Approval checks" });
  await db.query("select public.grove_chart($1,0,$2)", [
    tree,
    {
      language: "en",
      people: {
        p1: { id: "p1", name: "Rami", gender: "male", generation: 0 },
        p2: { id: "p2", name: "Heba", gender: "female", generation: 0 },
      },
      partnerships: [{ id: "pp1", partners: ["p1", "p2"], children: [] }],
    },
  ]);
  let revision = 1;
  for (const [id, email] of [
    [2, "b@example.org"],
    [5, "e@example.org"],
    [6, "f@example.org"],
  ]) {
    await login(1);
    await db.query("select public.grove_family('invite',$1)", [
      {
        tree,
        revision: revision++,
        email,
        role: id === 6 ? "viewer" : "contributor",
      },
    ]);
    await login(id);
    await call("accept", { tree });
  }
  return tree;
}
try {
  const tree = await setup();
  const chart = site + "tree.html?tree=" + tree,
    dashboard = site + "?manage=" + tree;
  const pages = await Promise.all([1, 2, 5, 6].map((id) => account(id)));
  const [admin, b, c, viewer] = pages;
  await viewer.clock.install();
  const errors = [];
  pages.forEach((p) => p.on("pageerror", (e) => errors.push(e.message)));
  const change = (p, name) =>
    p
      .locator(".review .change")
      .filter({ has: p.locator("h3").getByText(name, { exact: true }) });
  const review = async (p, n) => {
    await p.goto(dashboard);
    await p
      .getByText(
        (p === admin ? "Review suggestions" : "My suggestions") +
          " (" +
          n +
          ")",
        { exact: true },
      )
      .waitFor();
  };
  const decide = async (name, action, n) => {
    await change(admin, name)
      .getByRole("button", { name: action, exact: true })
      .click();
    await admin
      .getByText("Review suggestions (" + n + ")", { exact: true })
      .waitFor();
    await admin
      .getByText(
        action === "Approve"
          ? "Approved and added to the tree."
          : "Suggestion declined.",
      )
      .waitFor();
  };
  const ids = new Map();
  async function published(children) {
    const names = ["Rami", "Heba", ...children].sort();
    const snapshots = await Promise.all(
      pages.map(async (p) => {
        await p.goto(chart);
        await p.locator(".node-group").first().waitFor();
        assert.deepEqual(
          (await p.locator(".node-group .node-text").allTextContents()).sort(),
          names,
        );
        return p.evaluate(() => ({
          people: state.people,
          pairs: state.partnerships,
        }));
      }),
    );
    const { people, pairs } = snapshots[0];
    for (const data of snapshots) assert.deepEqual(data, snapshots[0]);
    assert.deepEqual(
      Object.values(people)
        .map((x) => x.name)
        .sort(),
      names,
    );
    assert.equal(pairs.length, 1);
    assert.deepEqual(pairs[0].partners, ["p1", "p2"]);
    assert.deepEqual(
      pairs[0].children.map((id) => people[id].name).sort(),
      [...children].sort(),
    );
    for (const child of pairs[0].children) {
      const { name, generation } = people[child];
      assert.equal(generation, 1);
      if (ids.has(name)) assert.equal(child, ids.get(name));
      ids.set(name, child);
    }
    assert.equal(
      await viewer.locator("#review-link,#suggest,#parents").count(),
      0,
    );
    assert.equal(await viewer.locator("#btn-add-relative").isVisible(), false);
  }
  async function propose(p, kind, name, target = "Rami") {
    await p.locator(".node-group").filter({ hasText: target }).click();
    await p.locator("#suggest").click();
    const form = p.locator("#suggestion");
    await form.locator("[name=kind]").selectOption(kind);
    if (kind !== "rename")
      await form.locator("[name=pair]").selectOption({ label: "Heba" });
    await form.locator("input[name=name]").fill(name);
    await form.getByText("Send for review").click();
    await form.waitFor({ state: "detached" });
    await p.getByText("Sent for owner review").waitFor();
  }
  async function history(p, approved, declined, privateName) {
    await review(p, 0);
    await p.getByText("Recent decisions", { exact: true }).click();
    for (const name of approved)
      await change(p, name).getByText("Approved", { exact: true }).waitFor();
    for (const name of declined)
      await change(p, name).getByText("Declined", { exact: true }).waitFor();
    assert.equal(await change(p, privateName).count(), 0);
  }
  await published([]);
  await Promise.all([
    propose(b, "daughter", "Layla"),
    propose(c, "son", "Rawi"),
  ]);
  await published([]);
  await Promise.all([review(admin, 2), review(b, 1), review(c, 1)]);
  assert.equal(await change(b, "Rawi").count(), 0);
  assert.equal(await change(c, "Layla").count(), 0);
  await decide("Rawi", "Approve", 1);
  // Trigger the real one-minute refresh interval without a manual navigation.
  await viewer.clock.fastForward(61000);
  await viewer.locator(".node-text").filter({ hasText: "Rawi" }).waitFor();
  assert.deepEqual(
    (await viewer.locator(".node-group .node-text").allTextContents()).sort(),
    ["Heba", "Rami", "Rawi"],
  );
  console.log(
    "Open viewer automatically refreshed with only approved changes.",
  );
  await published(["Rawi"]);
  await review(admin, 1);
  await decide("Layla", "Approve", 0);
  await published(["Rawi", "Layla"]);
  console.log(
    "Both approved in sequence. Only the first appeared while the second was pending.",
  );
  await Promise.all([
    propose(b, "son", "Omar"),
    propose(c, "daughter", "Nour"),
  ]);
  await review(admin, 2);
  await decide("Nour", "Decline", 1);
  await published(["Rawi", "Layla"]);
  await review(admin, 1);
  await decide("Omar", "Approve", 0);
  await published(["Rawi", "Layla", "Omar"]);
  await Promise.all([
    history(b, ["Layla", "Omar"], [], "Nour"),
    history(c, ["Rawi"], ["Nour"], "Omar"),
  ]);
  console.log(
    "Mixed decisions, contributor history and viewer privacy passed.",
  );
  await published(["Rawi", "Layla", "Omar"]);
  await Promise.all([
    propose(b, "rename", "Omer", "Omar"),
    propose(c, "rename", "Umar", "Omar"),
  ]);
  await review(admin, 2);
  assert.equal(await admin.getByText(/Competing name corrections/).count(), 2);
  admin.once("dialog", (d) => d.accept());
  await decide("Umar", "Approve", 1);
  await change(admin, "Omer")
    .getByText(/out of date/)
    .waitFor();
  assert.equal(
    await change(admin, "Omer").getByText("Approve", { exact: true }).count(),
    0,
  );
  await decide("Omer", "Decline", 0);
  await published(["Rawi", "Layla", "Umar"]);
  assert.equal(ids.get("Omar"), ids.get("Umar"));
  // Four queued changes. Keep the same review page for all four decisions.
  await Promise.all([
    propose(b, "daughter", "Dana"),
    propose(c, "son", "Karim"),
  ]);
  await Promise.all([
    propose(b, "son", "Fares"),
    propose(c, "daughter", "Mira"),
  ]);
  await review(admin, 4);
  await decide("Karim", "Approve", 3);
  await decide("Fares", "Decline", 2);
  await decide("Dana", "Approve", 1);
  await decide("Mira", "Decline", 0);
  await published(["Rawi", "Layla", "Umar", "Karim", "Dana"]);
  await Promise.all([
    history(b, ["Dana"], ["Fares"], "Mira"),
    history(c, ["Karim"], ["Mira"], "Fares"),
  ]);
  console.log(
    "Four decisions in one review session retained both approved siblings and excluded both declines.",
  );
  async function choose(page, choice, lang) {
    const select = page.locator("#menu-language");
    await select.selectOption(choice);
    await page
      .locator('html[lang="' + lang + '"] #menu-language:enabled')
      .waitFor();
    assert.equal(await select.inputValue(), choice);
    assert.equal(await page.locator("#menu-error").textContent(), "");
  }
  const direction = (input) =>
    input.evaluate((el) => getComputedStyle(el).direction);
  await choose(b, "ar", "ar");
  await b.getByText("فتح الشجرة التفاعلية").click();
  await b.locator(".node-group").filter({ hasText: "Rami" }).click();
  await b.getByText("اقتراح تعديل", { exact: true }).click();
  const input = b.locator("#suggestion input[name=name]");
  assert.equal(await input.getAttribute("lang"), "ar");
  assert.equal(await direction(input), "rtl");
  await input.fill("Sofia");
  assert.equal(await direction(input), "ltr");
  await input.fill("صوفيا");
  assert.equal(await direction(input), "rtl");
  await input.fill("Sofia");
  await b.locator("select[name=pair]").selectOption({ label: "Heba" });
  await b.getByText("إرسال للمراجعة").click();
  await b.getByText(/أُرسل للمراجعة/).waitFor();
  await b.reload();
  await b.getByText("اقتراحاتي (1)").waitFor();
  assert.equal(await b.locator("#menu-language").inputValue(), "ar");
  await review(admin, 1);
  await decide("Sofia", "Approve", 0);
  await published(["Rawi", "Layla", "Umar", "Karim", "Dana", "Sofia"]);
  assert.equal(await c.locator("html").getAttribute("lang"), "en");
  await choose(viewer, "ar", "ar");
  assert.equal(await viewer.locator("#tree-language").isVisible(), false);
  await choose(admin, "ar", "ar");
  assert.equal(await admin.locator("#tree-language").inputValue(), "en");
  await choose(admin, "en", "en");
  await admin.locator(".node-group").filter({ hasText: "Rami" }).click();
  await admin.locator("#btn-add-relative").click();
  const name = admin.locator("#modal-name");
  assert.equal(await direction(name), "ltr");
  await name.fill("سلمى");
  assert.equal(await direction(name), "rtl");
  await admin.locator("#btn-save-relative").click();
  await admin.locator("#sync").getByText("Saved").waitFor();
  await choose(admin, "ar", "ar");
  // Adding a child leaves the parent's actions open, including on mobile.
  assert.equal(await admin.locator("#panel-name").textContent(), "Rami");

  await admin.locator("#btn-add-relative").click();
  assert.equal(await direction(name), "rtl");
  await name.fill("東京");
  assert.equal(await direction(name), "ltr");
  await admin.locator("#btn-save-relative").click();
  await admin.locator("#sync").getByText("تم الحفظ").waitFor();
  await c.reload();
  await c.locator(".node-text-ar").filter({ hasText: "東京" }).waitFor();
  await c.locator(".node-text-ar").filter({ hasText: "سلمى" }).waitFor();
  assert.equal(await c.locator("html").getAttribute("lang"), "en");
  await choose(b, "auto", "en");
  await b.reload();
  await b.locator("#menu-language").waitFor();
  assert.equal(await b.locator("html").getAttribute("lang"), "en");
  console.log(
    "Personal choices, independent tree default and multilingual names passed.",
  );
  assert.deepEqual(errors, []);
  console.log(
    "Competing edits blocked after approval. Original person ID and both parent links preserved.",
  );
} finally {
  await browser.close();
  await db.close();
}
