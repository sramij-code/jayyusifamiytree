import { readFileSync, writeFileSync, cpSync } from "node:fs";
const source = readFileSync("../index.html", "utf8");
const end = source.indexOf("<!-- Propose bar.");
if (end < 0) throw Error("Viewer template changed");
const scripts = [
  "assets/vendor/d3.min",
  "data/names",
  "data/theme",
  "assets/js/theme",
  "assets/js/sidebar-resize",
  ...["state", "layout", "links", "render", "interactions", "search"].map(
    (n) => "assets/js/core/" + n,
  ),
  "assets/js/edit",
];
for (const path of ["assets/css", ...scripts.map((s) => s + ".js")])
  cpSync("../" + path, "dist/" + path, { recursive: true });
for (const name of ["state", "interactions"]) {
  const path = "dist/assets/js/core/" + name + ".js";
  writeFileSync(
    path,
    readFileSync(path, "utf8").replaceAll("ftHomeNode", "grovePreviewHome"),
  );
}
cpSync("tree.js", "dist/tree.js");
let html = source
  .slice(0, end)
  .replace(/<!--[^]*?-->/g, "")
  .replace(/<title>.*?<\/title>/, "<title>Grove · شجرة العائلة</title>")
  .replace("آل الجيوسي · Archive 1999", "Grove · شجرة العائلة")
  .replace("1747 RECORDS FOUND", "TEMPORARY PREVIEW")
  .replace("آل الجيوسي · JAYYOUSI FAMILY", "GROVE")
  .replace("<body>", '<body class="propose-mode">');
html = html.replace(
  '<div id="canvas-controls">',
  '<div id="canvas-controls"><button class="canvas-btn" id="zoom-in" aria-label="Zoom in">＋</button><button class="canvas-btn" id="zoom-out" aria-label="Zoom out">−</button><button class="canvas-btn" id="fit" aria-label="Fit tree">⛶</button>',
);
html += `
<div id="propose-bar" style="direction:ltr;justify-content:space-between">
<a id="library" href="./index.html" style="color:inherit">← Grove</a>
<span id="sync" role="status">Preview · Reload clears edits</span><button class="pb-btn" id="retry" hidden>Retry save</button>
<button class="pb-btn" id="undo" disabled>Undo</button>
</div>
<dialog id="start" dir="ltr" style="margin:auto;padding:24px;border:0;border-radius:16px;max-width:94vw">
<form id="first"><label>First ancestor · اسم الجد<br><input id="ancestor" required maxlength="80" dir="auto" autofocus style="font-size:16px;padding:10px;margin:12px 0"></label>
<br><button style="padding:10px">Start tree</button> <a href="./index.html">Cancel</a></form>
</dialog>
${scripts.map((s) => '<script src="' + s + '.js"></script>').join("\n")}
<script src="cloud.js"></script><script src="tree.js"></script></body></html>`;
writeFileSync("dist/tree.html", html);
