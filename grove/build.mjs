import { build } from "esbuild";
import { mkdirSync, cpSync, writeFileSync } from "node:fs";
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
for (const file of ["index.html", "style.css"]) cpSync(file, "dist/" + file);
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
