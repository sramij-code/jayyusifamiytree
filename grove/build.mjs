import { build } from "esbuild";
import { createHash } from "node:crypto";
import { mkdirSync, cpSync, writeFileSync, readFileSync } from "node:fs";
import { url, key } from "./config.js";
const live = process.argv.includes("--production");
const endpoint = (process.env.GROVE_SUPABASE_URL ?? url)
  .trim()
  .replace(/\/$/, "");
const publishable = (process.env.GROVE_SUPABASE_PUBLISHABLE_KEY ?? key).trim();
if (
  live &&
  (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(endpoint) ||
    endpoint !== url ||
    !/^sb_publishable_[A-Za-z0-9_-]+$/.test(publishable))
) {
  throw Error(
    "Set GROVE_SUPABASE_URL for the approved shared project and GROVE_SUPABASE_PUBLISHABLE_KEY (sb_publishable_…).",
  );
}
mkdirSync("dist", { recursive: true });
cpSync("index.html", "dist/index.html");
cpSync("style.css", "dist/style.css");
await build({
  entryPoints: ["app.js", "cloud.js"],
  bundle: true,
  minify: true,
  outdir: "dist",
  define: {
    GROVE_URL: JSON.stringify(live ? endpoint : ""),
    GROVE_KEY: JSON.stringify(live ? publishable : ""),
  },
});
await import("./viewer-build.mjs");
for (const page of ["dist/index.html", "dist/tree.html"]) {
  const html = readFileSync(page, "utf8").replace(
    /"(app\.js|style\.css|cloud\.js|language\.js|tree\.js|assets\/js\/(?:edit|core\/(?:render|search))\.js)"/g,
    (_, file) => {
      const version = createHash("sha256")
        .update(readFileSync("dist/" + file))
        .digest("hex")
        .slice(0, 12);
      return `"${file}?v=${version}"`;
    },
  );
  writeFileSync(page, html);
}
writeFileSync(
  "dist/_headers",
  `/*
  Referrer-Policy: no-referrer
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Cache-Control: no-store
  Content-Security-Policy: default-src 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; connect-src 'self' ${live ? endpoint : ""}; form-action 'self'
`,
);
