import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
import { build } from "esbuild";
const site = "https://grove.test/";
const backend = "https://grove-auth-test.supabase.co";
const bundle = await build({
  entryPoints: ["app.js"],
  bundle: true,
  write: false,
  define: {
    GROVE_URL: JSON.stringify(backend),
    GROVE_KEY: JSON.stringify("sb_publishable_test"),
  },
});
const browser = await chromium.launch({ executablePath: process.env.CHROME });
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(4000);
  let exchanges = 0,
    reads = 0,
    logouts = 0;
  const failures = [];
  page.on("pageerror", (e) => failures.push(e.message));
  const user = {
    id: "fake-account",
    email: "demo@example.org",
    app_metadata: { provider: "google" },
    user_metadata: {},
    aud: "authenticated",
  };
  await page.route("**/*", async (route) => {
    const request = route.request(),
      u = new URL(request.url());
    if (u.origin === new URL(site).origin) {
      if (u.pathname === "/app.js")
        return route.fulfill({
          contentType: "text/javascript",
          body: bundle.outputFiles[0].text,
        });
      if (u.pathname === "/style.css")
        return route.fulfill({ contentType: "text/css", body: "" });
      return route.fulfill({
        contentType: "text/html",
        body: readFileSync("index.html", "utf8"),
      });
    }
    if (u.origin !== backend) return route.abort();
    if (u.pathname === "/auth/v1/settings")
      return route.fulfill({ json: { external: { google: true } } });
    if (u.pathname === "/auth/v1/authorize") {
      assert.equal(u.searchParams.get("provider"), "google");
      assert.equal(u.searchParams.get("redirect_to"), site);
      assert.ok(u.searchParams.get("code_challenge"));
      return route.fulfill({
        contentType: "text/html",
        body: `<script>location.replace("${site}?code=simulated")</script>`,
      });
    }
    if (u.pathname === "/auth/v1/token") {
      exchanges++;
      assert.ok(request.postDataJSON().code_verifier);
      return route.fulfill({
        json: {
          user,
          access_token: "test-token",
          refresh_token: "test-refresh",
          expires_in: 3600,
          token_type: "bearer",
        },
      });
    }
    if (u.pathname === "/rest/v1/rpc/grove_family") {
      assert.equal(request.headers().authorization, "Bearer test-token");
      assert.equal(request.postDataJSON().action, "list");
      reads++;
      return route.fulfill({ json: [] });
    }
    if (u.pathname === "/auth/v1/logout") {
      logouts++;
      return route.fulfill({ status: 204 });
    }
    return route.abort();
  });
  await page.goto(site + "?error=access_denied");
  await page.getByText(/was cancelled/).waitFor();
  assert.equal(page.url(), site);
  await page.getByText("Continue with Google").click();
  await page.getByText("Your library", { exact: false }).waitFor();
  assert.equal(page.url(), site);
  await page.reload();
  await page.getByText("Your library", { exact: false }).waitFor();
  await page.getByText("Sign out").click();
  await page.getByText("Continue with Google").waitFor();
  await page.reload();
  await page.getByText("Continue with Google").waitFor();
  assert.deepEqual([exchanges, reads, logouts], [1, 2, 1]);
  assert.deepEqual(failures, []);
  console.log(
    "Simulated PKCE, cancellation, session restore and logout passed",
  );
} finally {
  await browser.close();
}
