import { chromium } from "playwright-core";
import { db, login, call, uid } from "./fixture.mjs";
import assert from "node:assert/strict";
import { url } from "./config.js";
const browser = await chromium.launch({ executablePath: process.env.CHROME });
let requests = Promise.resolve();
const metadata = new Map();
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
    if (u.pathname === "/auth/v1/user" && req.method() === "PUT") {
      assert.equal(req.headers().authorization, "Bearer test" + i);
      const { data } = req.postDataJSON();
      assert.deepEqual(Object.keys(data), ["grove_menu_language"]);
      metadata.set(i, data);
      return route.fulfill({
        json: {
          id: uid(i),
          email: String.fromCharCode(96 + i) + "@example.org",
          user_metadata: data,
        },
      });
    }
    if (u.pathname === "/auth/v1/token")
      return route.fulfill({
        json: {
          user: {
            id: uid(i),
            user_metadata: metadata.get(i) || {},
            email:
              i === 1
                ? "a@example.org"
                : i === 6
                  ? "f@example.org"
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
export { account, browser, site };

export async function sharedTree(document) {
  await login(1);
  const tree = await call("create", { name: "Approval checks" });
  await db.query("select public.grove_chart($1,0,$2)", [
    tree,
    document ?? {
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
