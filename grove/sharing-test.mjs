import { chromium } from "playwright-core";
import { db, login, call, uid } from "./fixture.mjs";
import assert from "node:assert/strict";
import { url } from "./config.js";
const browser = await chromium.launch({ executablePath: process.env.CHROME });
let requests = Promise.resolve();
const site = "https://grove.test/preview/";
async function account(i, entry = site) {
  const page = await browser.newPage({
    viewport: { width: Number(process.env.WIDTH) || 1280, height: 840 },
  });
  page.setDefaultTimeout(4500);
  await page.route("**/*", async (route) => {
    const req = route.request(),
      u = new URL(req.url());
    if (u.href.startsWith(site)) {
      const file = u.pathname.slice(9) || "index.html";
      return route.fulfill({ path: "dist/" + file });
    }
    if (u.origin !== url) return route.abort();
    if (u.pathname === "/auth/v1/settings")
      return route.fulfill({ json: { external: { google: true } } });
    if (u.pathname === "/auth/v1/authorize")
      return route.fulfill({
        contentType: "text/html",
        body: '<script>location.replace("' + site + '?code=test")</script>',
      });
    if (u.pathname === "/auth/v1/token")
      return route.fulfill({
        json: {
          user: {
            id: uid(i),
            email:
              i === 1
                ? "a@example.org"
                : i === 5
                  ? "e@example.org"
                  : "b@example.org",
          },
          access_token: "test" + i,
          refresh_token: "test",
          expires_in: 3600,
          token_type: "bearer",
        },
      });
    if (!u.pathname.includes("/rpc/")) return route.abort();
    assert.equal(req.headers().authorization, "Bearer test" + i);
    const p = req.postDataJSON();
    // PGlite uses a single session. Keep each test identity bound to its own query.
    const previous = requests;
    let release;
    requests = new Promise((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      await login(i);
      const result = u.pathname.endsWith("/grove_decision")
        ? (
            await db.query("select public.grove_decision($1,$2) as data", [
              p.action,
              p.payload,
            ])
          ).rows[0].data
        : u.pathname.endsWith("/grove_mail")
          ? (
              await db.query("select public.grove_mail($1,$2) as data", [
                p.action,
                p.payload,
              ])
            ).rows[0].data
          : u.pathname.endsWith("/grove_team")
            ? (
                await db.query("select public.grove_team($1,$2) as data", [
                  p.action,
                  p.payload,
                ])
              ).rows[0].data
            : u.pathname.endsWith("/grove_family")
              ? (
                  await db.query("select public.grove_family($1,$2) as data", [
                    p.action,
                    p.payload,
                  ])
                ).rows[0].data
              : u.pathname.endsWith("/grove_manage")
                ? (
                    await db.query(
                      "select public.grove_manage($1,$2) as data",
                      [p.action, JSON.stringify(p.payload)],
                    )
                  ).rows[0].data
                : p.action
                  ? await call(p.action, p.payload)
                  : (
                      await db.query(
                        "select public.grove_chart($1,$2,$3) as data",
                        [p.tree_id_arg, p.expected ?? null, p.doc ?? null],
                      )
                    ).rows[0].data;
      return route.fulfill({ json: result });
    } catch (e) {
      return route.fulfill({
        status: 400,
        json: { code: e.code, message: e.message },
      });
    } finally {
      release();
    }
  });
  await page.goto(entry);
  await page.getByText("Continue with Google").click();
  if (entry === site) await page.getByText("Your library").waitFor();
  return page;
}
async function inspectProposal(page, label, spouse = false) {
  const card = page
    .locator(".review .change")
    .filter({ has: page.locator("h3").filter({ hasText: label }) });
  await card.getByRole("link", { name: "Preview change" }).click();
  const proposed = page.locator(".node-group.pending-change");
  await proposed.filter({ hasText: label }).waitFor();
  await proposed.getByText("Pending approval").waitFor();
  await page.getByText(/Read-only preview/).waitFor();
  for (const selector of ["#undo", "#suggest", "#btn-add-relative"])
    assert.equal(await page.locator(selector).isVisible(), false);
  if (spouse) {
    const original = page
      .locator(".node-group")
      .filter({ hasText: "Corrected" });
    const wife = await proposed.boundingBox(),
      husband = await original.boundingBox();
    assert.ok(
      Math.abs(wife.y - husband.y) < 2 &&
        Math.abs(wife.x - husband.x) > wife.width - 2,
    );
    for (const box of [wife, husband])
      assert.ok(
        box.x >= 0 && box.x + box.width <= page.viewportSize().width + 1,
      );
  }
  await page.getByRole("button", { name: "Fit tree" }).click();
  const previewUrl = page.url();
  await page.getByText("← Back to suggestions").click();
  await card.getByRole("link", { name: "Preview change" }).waitFor();
  return previewUrl;
}
try {
  const a = await account(1);
  await a.getByLabel("New tree name").fill("Cedar");
  await a.getByText("Create tree").click();
  await a.locator("#ancestor").fill("سامي");
  await a.locator("#first button").click();
  await a.locator("#sync").getByText("تم الحفظ").waitFor();
  await a.locator("#tree-language").selectOption("en");
  await a.locator("#sync").getByText("Saved").waitFor();
  await a.locator("#btn-add-relative").click();
  await a.locator("#modal-name").fill("Adam");
  await a.locator("#btn-save-relative").click();
  await a.locator("#sync").getByText("Saved").waitFor();
  await a.reload();
  await a.locator(".node-group").nth(1).waitFor();
  await a.locator("#library").click();
  await a.getByText(/Only you have access/).waitFor();
  await a.getByText("← All trees").click();
  await a.getByRole("button", { name: "Contributors & viewers" }).click();
  await a.getByText(/Only you have access/).waitFor();
  await a.getByLabel("Google email").fill("b@example.org");
  await a.getByText("Invite", { exact: true }).click();
  await a.locator("#members .pending").waitFor();
  const url = await a.locator(".sharing a[href^=https]").getAttribute("href");
  const draft = await a
    .getByRole("link", { name: "Compose email" })
    .getAttribute("href");
  assert.ok(decodeURIComponent(draft).includes(url));
  const b = await account(2, url);
  await b.getByText(/FAMILY TREE INVITATION/i).waitFor();
  await b.getByText(/Accept invitation/).click();
  await b.getByText("Open interactive tree").click();
  await b.locator(".node-group").nth(1).waitFor();
  assert.equal(await b.locator("#btn-add-relative").isVisible(), false);
  assert.equal(await b.locator("#review-link").isVisible(), false);
  assert.equal(await b.locator("#tree-language").isVisible(), false);
  assert.equal(await b.locator("html").getAttribute("lang"), "en");
  await a.getByText("Revoke", { exact: true }).click();
  await a.getByText("Revoke", { exact: true }).waitFor({ state: "detached" });
  await b.reload();
  await b.getByText(/Unable to open tree/).waitFor();
  await a.getByLabel("Google email").fill("b@example.org");
  await a.locator("select[name=role]").selectOption("contributor");
  await a.getByText("Invite", { exact: true }).click();
  await a
    .locator("#members .member-role")
    .getByText(/Contributor/)
    .waitFor();
  await a.locator("#members .pending").waitFor();
  await a.getByLabel("Google email").fill("B@example.org");
  await a.getByText("Invite", { exact: true }).click();
  await a.getByText(/already listed/).waitFor();
  await b.goto(site);
  await b.getByText(/Accept invitation/).click();
  await b.getByText("Open interactive tree").click();
  await b.locator(".node-group").first().click();
  await a.getByText("Refresh access").click();
  await a.locator(".members .accepted").waitFor();
  assert.equal(
    await a.getByLabel("Google email").inputValue(),
    "B@example.org",
  );
  assert.match(
    await a.locator(".access-count").innerText(),
    /1 contributor · 0 viewers · 0 pending/,
  );
  await b.locator("#suggest").click();
  await b.locator("#suggestion select[name=kind]").selectOption("rename");
  await b.locator("#suggestion input[name=name]").fill("Corrected");
  await b.getByText("Send for review").click();
  await b.getByText("Sent for owner review").waitFor();
  await b.locator("#library").click();
  await b.getByText("My suggestions (1)").waitFor();
  assert.equal(await b.locator("#members").count(), 0);
  await a.getByText("Refresh", { exact: true }).click();
  await a.getByText("Review suggestions (1)").waitFor();
  await inspectProposal(a, "Corrected");
  await a.getByText("Approve", { exact: true }).click();
  await a.getByText("Approved and added to the tree.").waitFor();
  await b.getByText("Refresh", { exact: true }).click();
  await b.getByText("Recent decisions", { exact: true }).click();
  await b.getByText("Approved", { exact: true }).waitFor();
  await b.getByText("Open interactive tree").click();
  await b.locator(".node-group").filter({ hasText: "Corrected" }).waitFor();
  await b.locator(".node-group").filter({ hasText: "Corrected" }).click();
  await b.locator("#suggest").click();
  await b.locator("#suggestion select[name=kind]").selectOption("wife");
  await b.locator("#suggestion input[name=name]").fill("Heba");
  await b.getByText("Send for review").click();
  await b.getByText("Sent for owner review").waitFor();
  await b.getByRole("link", { name: "My suggestions (1)" }).waitFor();
  await b.reload();
  await b.getByRole("link", { name: "My suggestions (1)" }).click();
  await b
    .locator(".review .change")
    .filter({ hasText: "Add Heba as wife of Corrected" })
    .waitFor();
  assert.equal(await b.getByText("Approve", { exact: true }).count(), 0);
  await inspectProposal(b, "Heba", true);
  await a.getByText("Refresh access").click();
  await a.getByText("Review suggestions (1)").waitFor();
  await a.getByText("Open interactive tree").click();
  await a.getByRole("link", { name: "Review suggestions (1)" }).click();
  await a
    .locator(".review .change")
    .filter({ hasText: "Add Heba as wife of Corrected" })
    .waitFor();
  const oldPreview = await inspectProposal(a, "Heba", true);
  await b.getByText("Open interactive tree").click();
  await b.locator(".node-group").nth(1).waitFor();
  assert.equal(await b.locator(".node-group").count(), 2);
  await a.getByText("Decline", { exact: true }).click();
  await a.getByText("Suggestion declined.").waitFor();
  await a.reload();
  await a.getByText("Recent decisions", { exact: true }).click();
  await a.getByText("Undo decline", { exact: true }).click();
  await a
    .getByText("Decision undone. The suggestion is pending again.")
    .waitFor();
  await inspectProposal(a, "Heba", true);
  await a.getByText("Decline", { exact: true }).click();
  await a.getByText("Suggestion declined.").waitFor();
  const chartUrl = b.url();
  await b.goto(oldPreview);
  await b.getByText(/preview is no longer available/).waitFor();
  assert.equal(await b.locator(".node-group").count(), 0);
  await b.goto(chartUrl);
  await b.reload();
  await b.locator(".node-group").nth(1).waitFor();
  assert.equal(await b.locator(".node-group").count(), 2);
  await checkCollaboration(a, b);
  await checkLibrary(a);
  console.log(
    "Owner save, reload, invite, viewer read, revocation and contributor review passed",
  );
} finally {
  await browser.close();
  await db.close();
}

async function checkLibrary(page) {
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).first().click();
  await click("← All trees");
  await click("Duplicate");
  await click("Duplicate tree");
  await page.getByText(/2 of 3 trees used/).waitFor();
  await click("Duplicate");
  const field = page.locator("dialog input");
  await field.fill("Private copy");
  await click("Duplicate tree");
  await page.getByText(/3 of 3 trees used/).waitFor();
  assert.ok(
    await page.getByRole("button", { name: "Duplicate" }).first().isDisabled(),
  );
  const copy = page
    .locator(".tree-card")
    .filter({ hasText: /Private copy|Renamed/ });
  await copy.getByText("Rename").click();
  await field.fill("Renamed");
  await click("Rename tree");
  await copy.getByText("Renamed").waitFor();
  await copy.getByText("Delete").click();
  await field.fill("Wrong");
  assert.ok(
    await page.getByRole("button", { name: "Delete tree" }).isDisabled(),
  );
  await field.fill("Renamed");
  await click("Delete tree");
  await page.getByText(/2 of 3 trees used/).waitFor();
}

async function checkCollaboration(owner, b) {
  await owner.getByLabel("Google email").fill("e@example.org");
  await owner.locator("select[name=role]").selectOption("contributor");
  await owner.getByText("Invite", { exact: true }).click();
  await owner
    .locator(".members li")
    .filter({ hasText: "e@example.org" })
    .locator(".pending")
    .waitFor();
  const c = await account(5);
  await c.getByText(/Accept invitation/).click();
  await c.getByText("Open interactive tree").click();
  await b.reload();
  async function propose(page, kind, name) {
    await page.locator(".node-group").first().click();
    await page.locator("#suggest").click();
    await page.locator("#suggestion select[name=kind]").selectOption(kind);
    if (kind === "daughter")
      await page
        .locator("#suggestion select[name=pair]")
        .selectOption({ label: "Heba" });
    await page.locator("#suggestion input[name=name]").fill(name);
  }
  async function submit(page) {
    await page.getByText("Send for review").click();
    await page.locator("#suggestion").waitFor({ state: "detached" });
    await page.getByText("Sent for owner review").waitFor();
  }
  // A pending spouse is private to its author and the owner.
  await propose(b, "wife", "Heba");
  await submit(b);
  await b.getByRole("link", { name: "My suggestions (1)" }).click();
  await b.getByText("Withdraw", { exact: true }).click();
  await b.getByText("Suggestion withdrawn.").waitFor();
  await b.getByText("Open interactive tree").click();
  await b.getByRole("link", { name: "My suggestions (0)" }).waitFor();
  await propose(b, "wife", "Heba");
  await submit(b);
  await c.reload();
  await c.getByRole("link", { name: "My suggestions (0)" }).click();
  await c.getByText("My suggestions (0)").waitFor();
  assert.equal(await c.getByText(/Heba/).count(), 0);
  await owner.getByText("← All trees").click();
  await owner.getByRole("button", { name: "Review suggestions (1)" }).click();
  const wife = owner
    .locator(".review .change")
    .filter({ hasText: "Add Heba as wife of Corrected" });
  const privateLink = await wife
    .getByRole("link", { name: "Preview change" })
    .getAttribute("href");
  const otherUrl = c.url();
  await c.goto(new URL(privateLink, site).href);
  await c.getByText(/preview is no longer available/).waitFor();
  assert.equal(await c.getByText(/Heba/).count(), 0);
  await c.goto(otherUrl);
  await wife.getByText("Approve", { exact: true }).click();
  await owner.getByText("Approved and added to the tree.").waitFor();
  owner.once("dialog", (d) => d.accept());
  await owner.getByText("Undo", { exact: true }).click();
  await owner
    .getByText("Decision undone. The suggestion is pending again.")
    .waitFor();
  await b.reload();
  await b.getByRole("link", { name: "My suggestions (1)" }).waitFor();
  assert.equal(
    await b.locator(".node-group").filter({ hasText: "Heba" }).count(),
    0,
  );
  await wife.getByText("Approve", { exact: true }).click();
  await owner.getByText("Approved and added to the tree.").waitFor();
  await b.reload();
  await c.getByText("Open interactive tree").click();
  await owner.getByText("Open interactive tree").click();
  for (const p of [owner, b, c]) {
    await p.locator(".node-group").filter({ hasText: "Heba" }).waitFor();
    assert.equal(await p.locator(".node-group").count(), 3);
    const spouse = p.locator(".node-group").filter({ hasText: "Heba" });
    const label = (await spouse.locator(".node-sub-text").textContent()).split(
      " · ",
    )[0];
    assert.match(label, /^p[a-f0-9]{8}$/);
    const fullId = await spouse.evaluate((el) => el.__data__.id);
    assert.match(fullId, /^p[a-f0-9]{32}$/);
    for (const id of [label, fullId]) {
      await p.locator("#search-input").fill(id + " ");
      const result = p
        .locator(".search-result-item")
        .filter({ hasText: "Heba" });
      await result.waitFor({ state: "attached" });
      assert.equal(await result.locator(".result-gen").textContent(), label);
    }
    await p.locator("#search-input").fill("");
    const labels = await p.evaluate(() => [
      ...grovePersonLabels({
        p12345678: {},
        p12345678aaa: {},
        p12345678bbb: {},
      }).values(),
    ]);
    assert.deepEqual(labels, ["p12345678", "p12345678-2", "p12345678-3"]);
    assert.ok(
      await p
        .locator("#review-link")
        .evaluate((el) => el.getBoundingClientRect().right <= innerWidth),
    );
  }
  const adam = (p) => p.locator(".node-group").filter({ hasText: "Adam" });
  const mother = async (p) => {
    await adam(p).waitFor();
    return adam(p).evaluate((el) => {
      const pair = state.partnerships.find((x) =>
        x.children.includes(el.__data__.id),
      );
      return state.people[pair.partners[1]]?.name || null;
    });
  };
  const correct = async (p) => {
    await adam(p).click();
    await p.locator("#parents").click();
    await p
      .locator("#suggestion select[name=parents]")
      .selectOption({ index: 1 });
  };
  const picker = owner.locator("#tree-language");
  assert.equal(await picker.inputValue(), "en");
  await picker.selectOption("ar");
  await owner.locator("#sync").getByText("تم الحفظ").waitFor();
  await owner.reload();
  await b.reload();
  for (const p of [owner, b]) {
    await adam(p).click();
    assert.equal(await p.locator("html").getAttribute("lang"), "ar");
    assert.equal(await p.locator("#tree-language").isVisible(), p === owner);
    const parents = p.locator("#parents");
    assert.equal(
      await parents.textContent(),
      p === owner ? "تعديل الوالدين" : "اقتراح تعديل الوالدين",
    );
    await parents.click();
    const dialog = p.locator("#suggestion");
    assert.equal(await dialog.getAttribute("dir"), "rtl");
    assert.equal(
      await dialog.locator("button[type=submit]").textContent(),
      p === owner ? "حفظ الوالدين" : "إرسال للمراجعة",
    );
    assert.ok((await dialog.innerText()).includes("Adam"));
    await dialog.getByText("إلغاء").click();
    await p.locator("#btn-close-panel").click();
    assert.ok(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  }
  await picker.selectOption("en");
  await owner.locator("#sync").getByText("Saved").waitFor();
  await c.reload();
  await adam(c).waitFor();
  assert.equal(await c.locator("html").getAttribute("lang"), "en");
  console.log(
    "Shared language, Arabic parent dialogs and owner-only controls passed",
  );
  await correct(owner);
  await owner.getByText("Save parents").click();
  await owner.locator("#sync").getByText("Saved").waitFor();
  assert.equal(await mother(owner), "Heba");
  await owner.locator("#undo").click();
  await owner.locator("#sync").getByText("Saved").waitFor();
  assert.equal(await mother(owner), null);
  await b.reload();
  await correct(b);
  await submit(b);
  assert.equal(await mother(b), null);
  await owner.locator("#review-link").click();
  const correction = owner
    .locator(".review .change")
    .filter({ hasText: "Change parents of Adam" });
  await correction.getByRole("link", { name: "Preview change" }).click();
  assert.equal(await mother(owner), "Heba");
  await owner.getByText("← Back to suggestions").click();
  await correction.getByText("Approve", { exact: true }).click();
  await owner.getByText("Approved and added to the tree.").waitFor();
  await owner.getByText("Open interactive tree").click();
  await b.reload();
  await c.reload();
  for (const p of [owner, b, c]) assert.equal(await mother(p), "Heba");
  console.log(
    "Owner parent edit, undo, contribution, preview and approval passed",
  );
  await owner.getByRole("link", { name: "Review suggestions (0)" }).click();
  await owner.getByText("Recent decisions", { exact: true }).click();
  await wife.getByText(/Approved/).waitFor();
  console.log(
    "Spouse proposal withdrawal, privacy, approval and publication to three accounts passed",
  );
  await Promise.all([
    propose(b, "rename", "Name B"),
    propose(c, "rename", "Name C"),
  ]);
  await Promise.race(
    [b, c].map((p) =>
      p.locator("#suggestion .also-here").waitFor({ timeout: 14000 }),
    ),
  );
  await Promise.all([submit(b), submit(c)]);
  await Promise.all([
    propose(b, "daughter", "Layla"),
    propose(c, "daughter", "Laila"),
  ]);
  await Promise.all([submit(b), submit(c)]);
  await owner.getByText("Refresh", { exact: true }).click();
  await owner.getByText("Review suggestions (4)").waitFor();
  assert.equal(await owner.getByText(/Competing name corrections/).count(), 2);
  assert.equal(
    await owner.getByText(/Possible duplicate suggestion/).count(),
    2,
  );
  await inspectProposal(owner, "Layla");
  for (const p of [b, c]) {
    await p.locator("#library").click();
    await p.getByText("My suggestions (2)").waitFor();
    assert.equal(await p.locator(".timeline").count(), 0);
  }
  owner.once("dialog", (d) => d.accept());
  await owner
    .locator(".review .change")
    .filter({ hasText: "Add Layla" })
    .getByText("Approve", { exact: true })
    .click();
  await owner.getByText("Approved and added to the tree.").waitFor();
  await owner
    .getByText(/Similar name already in this branch/)
    .first()
    .waitFor();
  await owner.getByText(/Recent activity/).click();
  await owner
    .locator(".timeline")
    .getByText(/Suggested · daughter/)
    .first()
    .waitFor();
  await owner.getByText(/Previous versions/).click();
  owner.once("dialog", (d) => d.accept());
  await owner.getByText("Restore", { exact: true }).first().click();
  await owner.getByText(/Chart restored/).waitFor();
  assert.equal(await owner.getByText("Approve", { exact: true }).count(), 0);
  await b.getByText("Open interactive tree").click();
  await b.locator(".node-group").nth(1).waitFor();
  assert.equal(await b.locator(".node-group").count(), 3);
  console.log(
    "Two simultaneous contributors, presence, conflicts, duplicates, activity and restore passed",
  );
}
