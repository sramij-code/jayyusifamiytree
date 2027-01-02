import assert from "node:assert/strict";
import { account, browser, site, sharedTree } from "./sharing-browser.mjs";
import { db } from "./fixture.mjs";
try {
  const tree = await sharedTree({
    language: "en",
    people: {
      p1: { id: "p1", gender: "male", name: "Rami", generation: 0 },
      p2: { id: "p2", gender: "female", name: "Heba", generation: 0 },
      p3: { id: "p3", gender: "female", name: "Layla", generation: 1 },
      p4: { id: "p4", gender: "male", name: "Rawi", generation: 1 },
    },
    partnerships: [
      { id: "pp1", partners: ["p1", "p2"], children: ["p3"] },
      { id: "pp2", partners: ["p1", null], children: ["p4"] },
    ],
  });
  const pages = await Promise.all([1, 2, 5, 6].map((x) => account(x)));
  const [admin, b, c, viewer] = pages;
  const errors = [];
  for (const p of pages) p.on("pageerror", (e) => errors.push(e.message));
  const chart = site + "tree.html?tree=" + tree;
  const node = (p, name) => p.locator(".node-group").filter({ hasText: name });
  async function load(p) {
    await p.goto(chart);
    await node(p, "Rami").waitFor();
  }
  async function open(p, name, viaSuggest = false) {
    await node(p, name).click();
    if (viaSuggest) {
      await p.locator("#suggest").click();
      await p.locator("select[name=kind]").selectOption("ancestry");
    } else await p.locator("#add-parents").click();
    await p.locator("#ancestor-title").waitFor();
  }
  async function save(p) {
    await p.locator("#suggestion [type=submit]").click();
    await p.locator("#suggestion").waitFor({ state: "detached" });
    await p
      .locator("#sync")
      .getByText(p === admin ? "Saved" : "Sent for owner review")
      .waitFor();
  }
  const parents = (p, id) =>
    p.evaluate(
      (id) =>
        state.partnerships
          .find((q) => q.children.includes(id))
          ?.partners.map((k) => state.people[k]?.name ?? null) ?? [],
      id,
    );
  await Promise.all(pages.map(load));
  assert.equal(await viewer.locator("#add-parents").count(), 0);
  await open(admin, "Rami");
  await admin.locator("[name=mother]").fill("Nadia");
  await save(admin);
  assert.deepEqual(await parents(admin, "p1"), [null, "Nadia"]);
  await admin.locator("#undo").click();
  await admin.locator("#sync").getByText("Saved").waitFor();
  assert.deepEqual(await parents(admin, "p1"), []);
  await Promise.all([load(b), load(c)]);
  await Promise.all([open(b, "Rami", true), open(c, "Heba")]);
  await b.locator("[name=father]").fill("Salim");
  await b.locator("[name=mother]").fill("Nadia");
  await c.locator("[name=father]").fill("Tariq");
  await Promise.all([save(b), save(c)]);
  await load(viewer);
  assert.equal(await viewer.locator(".node-group").count(), 4);
  await admin.locator("#review-link").click();
  const card = (name) =>
    admin.locator(".review .change").filter({ hasText: name });
  await card("Salim").getByText("Preview change").click();
  await node(admin, "Salim").waitFor();
  assert.equal(await admin.locator(".node-group.pending-change").count(), 2);
  assert.deepEqual(await parents(admin, "p1"), ["Salim", "Nadia"]);
  await admin.locator("#library").click();
  await card("Salim").getByText("Approve", { exact: true }).click();
  await admin.getByText("Review suggestions (1)").waitFor();
  await card("Tariq").getByText("Approve", { exact: true }).click();
  await admin.getByText("Review suggestions (0)").waitFor();
  for (const p of pages) {
    await load(p);
    assert.deepEqual(await parents(p, "p1"), ["Salim", "Nadia"]);
    assert.deepEqual(await parents(p, "p2"), ["Tariq", null]);
    assert.deepEqual(await parents(p, "p3"), ["Rami", "Heba"]);
    assert.deepEqual(await parents(p, "p4"), ["Rami", null]);
    assert.deepEqual(
      await p.evaluate(() =>
        ["p1", "p2", "p3", "p4"].map((k) => state.people[k].generation),
      ),
      [1, 1, 2, 2],
    );
    assert.equal(await p.locator(".node-group").count(), 7);
  }
  console.log(
    "Ancestor proposals on both sides, preview, approval and existing descendants passed",
  );
  await open(b, "Rawi");
  await b.locator("[name=motherChoice]").selectOption("p2");
  await save(b);
  await admin.locator("#review-link").click();
  await card("Rawi").getByText("Approve", { exact: true }).click();
  await admin.getByText("Review suggestions (0)").waitFor();
  await load(admin);
  assert.deepEqual(await parents(admin, "p4"), ["Rami", "Heba"]);
  assert.equal(await admin.locator(".node-group").count(), 7);
  await open(admin, "Nadia");
  await admin.locator("[name=mother]").fill("سارة");
  await save(admin);
  await load(viewer);
  await node(viewer, "سارة").waitFor();
  assert.equal(await viewer.evaluate(() => state.people.p1.generation), 2);
  assert.deepEqual(errors, []);
  console.log(
    "Existing mother reused by ID, maternal grandparent saved and viewer verified",
  );
} finally {
  await browser.close();
  await db.close();
}
