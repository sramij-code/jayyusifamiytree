import { chromium } from "playwright-core";
import { db, login, call, uid } from "./fixture.mjs";
import assert from "node:assert/strict";
import { url } from "./config.js";
const browser = await chromium.launch({ executablePath: process.env.CHROME });
const site = "https://grove.test/preview/";
async function account(i) {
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
            email: i === 1 ? "a@example.org" : "b@example.org",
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
    try {
      await login(i);
      const result = u.pathname.endsWith("/grove_family")
        ? (
            await db.query("select public.grove_family($1,$2) as data", [
              p.action,
              p.payload,
            ])
          ).rows[0].data
        : u.pathname.endsWith("/grove_manage")
          ? (
              await db.query("select public.grove_manage($1,$2) as data", [
                p.action,
                JSON.stringify(p.payload),
              ])
            ).rows[0].data
          : p.action
            ? await call(p.action, p.payload)
            : (
                await db.query("select public.grove_chart($1,$2,$3) as data", [
                  p.tree_id_arg,
                  p.expected ?? null,
                  p.doc ?? null,
                ])
              ).rows[0].data;
      return route.fulfill({ json: result });
    } catch (e) {
      return route.fulfill({
        status: 400,
        json: { code: e.code, message: e.message },
      });
    }
  });
  await page.goto(site);
  await page.getByText("Continue with Google").click();
  await page.getByText("Your library").waitFor();
  return page;
}
try {
  const a = await account(1);
  await a.getByLabel("New tree name").fill("Cedar");
  await a.getByText("Create tree").click();
  await a.locator("#ancestor").fill("سامي");
  await a.getByText("Start tree").click();
  await a.locator("#sync").getByText("Saved").waitFor();
  await a.locator("#btn-add-relative").click();
  await a.locator("#modal-name").fill("Adam");
  await a.locator("#btn-save-relative").click();
  await a.locator("#sync").getByText("Saved").waitFor();
  await a.reload();
  await a.locator(".node-group").nth(1).waitFor();
  await a.locator("#library").click();
  await a.getByLabel("Google email").fill("b@example.org");
  await a.getByText("Invite", { exact: true }).click();
  await a.getByText(/Pending/).waitFor();
  const b = await account(2);
  await b.getByText(/Accept invitation/).click();
  await b.getByText("Open interactive tree").click();
  await b.locator(".node-group").nth(1).waitFor();
  assert.equal(await b.locator("#btn-add-relative").isVisible(), false);
  await a.getByText("Revoke").click();
  await a.getByText("Revoke").waitFor({ state: "detached" });
  await b.reload();
  await b.getByText(/Unable to open tree/).waitFor();
  await a.getByLabel("Google email").fill("b@example.org");
  await a.locator("select[name=role]").selectOption("contributor");
  await a.getByText("Invite", { exact: true }).click();
  await a.getByText(/Contributor · Pending/).waitFor();
  await b.goto(site);
  await b.getByText(/Accept invitation/).click();
  await b.getByText("Open interactive tree").click();
  await b.locator(".node-group").first().click();
  await b.locator("#suggest").click();
  await b.locator("#suggestion select[name=kind]").selectOption("rename");
  await b.locator("#suggestion input[name=name]").fill("Corrected");
  await b.getByText("Send for review").click();
  await b.getByText("Sent for owner review").waitFor();
  await b.locator("#library").click();
  await b.getByText("My suggestions (1)").waitFor();
  await a.getByText("Refresh", { exact: true }).click();
  await a.getByText("Review suggestions (1)").waitFor();
  await a.getByText("Approve", { exact: true }).click();
  await a.getByText("Approved and added to the tree.").waitFor();
  await b.getByText("Refresh", { exact: true }).click();
  await b.getByText("Recent decisions").click();
  await b.getByText("Approved", { exact: true }).waitFor();
  await b.getByText("Open interactive tree").click();
  await b.locator(".node-group").filter({ hasText: "Corrected" }).waitFor();
  await b.locator(".node-group").filter({ hasText: "Corrected" }).click();
  await b.locator("#suggest").click();
  await b.locator("#suggestion select[name=kind]").selectOption("daughter");
  await b.locator("#suggestion input[name=name]").fill("ليلى");
  await b.getByText("Send for review").click();
  await b.getByText("Sent for owner review").waitFor();
  await a.getByText("Refresh", { exact: true }).click();
  await a.getByText("Decline", { exact: true }).click();
  await a.getByText("Suggestion declined.").waitFor();
  await b.reload();
  await b.locator(".node-group").nth(1).waitFor();
  assert.equal(await b.locator(".node-group").count(), 2);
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
