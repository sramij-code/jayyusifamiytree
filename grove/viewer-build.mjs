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
// Keep these display changes scoped to Grove's copies of the shared viewer.
for (const name of ["render", "search"]) {
  const path = "dist/assets/js/core/" + name + ".js";
  const source = readFileSync(path, "utf8");
  const start =
    name === "render"
      ? "function renderNodes(layout, animate) {"
      : "function renderSearchResults(query, container) {";
  const output = source
    .replace("NODES: ${total}", "${tr('Nodes','الأشخاص')}: ${total}")
    .replace(
      "اكتب اسماً للبحث...",
      "' + tr('Type a name to search…','اكتب اسماً للبحث…') + '",
    )
    .replace("لا توجد نتائج", "' + tr('No results','لا توجد نتائج') + '")
    .replace(
      "`... و${filtered.length - 50} آخرين`",
      "tr(`… ${filtered.length - 50} more`,`… و${filtered.length - 50} آخرين`)",
    )
    .replace(
      start,
      start + "\n  const personLabels = grovePersonLabels(state.people);",
    )
    .replaceAll("${d.id} · G", "${personLabels.get(d.id)} · G")
    .replace(
      "idSpan.textContent = person.id;",
      "idSpan.textContent = personLabels.get(person.id);",
    )
    .replace(
      "return p.id.toLowerCase() === q;",
      "return p.id.toLowerCase() === q || personLabels.get(p.id).toLowerCase() === q;",
    )
    .replace(
      "if (p.id.toLowerCase().includes(q))",
      "if (p.id.toLowerCase().includes(q) || personLabels.get(p.id).toLowerCase().includes(q))",
    );
  if (
    !output.includes("const personLabels =") ||
    !output.includes("personLabels.get(")
  )
    throw Error("Unexpected Grove viewer template: " + name);
  writeFileSync(path, output);
}
// Track the selected person while the shared inline editor has focus.
const editPath = "dist/assets/js/edit.js";
writeFileSync(
  editPath,
  readFileSync(editPath, "utf8")
    .replace(
      "input.id = 'inline-name-editor';",
      "$& input.dataset.person = personId;",
    )
    .replace("input.value = person.name;", "$& prepareNameField(input);")
    .replace(
      "document.getElementById('modal-name').value = '';",
      "$& prepareNameField(document.getElementById('modal-name'));",
    )
    .replace("'تأكيد الحذف ✕'", "tr('Confirm delete ✕','تأكيد الحذف ✕')"),
);
cpSync("language.js", "dist/language.js");
cpSync("tree.js", "dist/tree.js");
let html = source
  .slice(0, end)
  .replace(/<!--[^]*?-->/g, "")
  .replace(/<title>.*?<\/title>/, "<title>Grove · شجرة العائلة</title>")
  .replace("آل الجيوسي · Archive 1999", "Grove · شجرة العائلة")
  .replace(
    "<div>&gt; 1747 RECORDS FOUND</div>",
    '<div id="tree-mode">&gt; TEMPORARY PREVIEW</div>',
  )
  .replace("آل الجيوسي · JAYYOUSI FAMILY", "GROVE")
  .replace(/<option value="father">.*?<\/option>/, "")
  .replace("<body>", '<body class="propose-mode">');
html = html.replace(
  '<div id="canvas-controls">',
  '<div id="canvas-controls"><button class="canvas-btn" id="zoom-in" aria-label="Zoom in">＋</button><button class="canvas-btn" id="zoom-out" aria-label="Zoom out">−</button><button class="canvas-btn" id="fit" aria-label="Fit tree">⛶</button>',
);
html += `
<div id="propose-bar" style="direction:ltr;justify-content:space-between">
<a id="library" href="./index.html" style="color:inherit">← Grove</a>
<span id="sync" role="status">Preview · Reload clears edits</span><button class="pb-btn" id="retry" hidden>Retry save</button>
<label class="language-control" hidden><bdi dir="ltr" lang="en">Language / <span lang="ar" dir="rtl">اللغة</span></bdi><select id="menu-language"><option value="auto">Auto</option><option value="ar">العربية</option><option value="en">English</option></select></label><span role="alert" id="menu-error"></span>
<label class="language-control" hidden><span id="tree-default"></span><select id="tree-language" aria-label="Tree language · لغة الشجرة" title="Tree language for everyone · لغة الشجرة للجميع"><option value="ar">العربية</option><option value="en">English</option></select></label>
<button class="pb-btn" id="undo" disabled>Undo</button>
</div>
<style>
.also-here:not([hidden]),#existing:not([hidden]) {display:block;background:#e6eee4;color:#154e41;border-radius:8px;padding:5px 9px;font:14px system-ui}
#existing:not([hidden]) {background:#fff2d5;color:#714715}
#search-results .result-gen {width:auto;min-width:9ch;direction:ltr;text-align:left}
#search-results .result-main {flex-wrap:wrap;overflow-wrap:anywhere}
#review-link {color:inherit;border:1px solid currentColor;border-radius:18px;padding:7px 11px;font:600 13px/1.3 system-ui;text-decoration:none}
#review-link.waiting {background:#ffe5a4;color:#503809;border-color:#d6b362}
#review-link:hover {text-decoration:underline}
#propose-bar #library {font:600 13px/1.3 system-ui}
#propose-bar #sync {overflow-wrap:anywhere;min-width:0}
@media(max-width:600px) {
  #propose-bar:has(#review-link:not([hidden])) {padding-inline:8px;gap:4px}
  #propose-bar #library,#review-link {font-size:12px}
  #review-link {padding-inline:7px}
  #propose-bar:has(#review-link:not([hidden])) #sync {order:5;flex-basis:100%}
}
.review-preview #propose-bar {background:#fff2d5;color:#563b09;font:600 14px/1.4 system-ui;min-height:48px}
.review-preview #sync {max-height:22vh;overflow:auto}
.review-preview .pending-change .node-rect {fill:#fff2d5!important;stroke:#a56709!important;stroke-width:2px!important;stroke-dasharray:5 3}
.review-preview .pending-change .node-sub-text {fill:#754409!important;font:bold 10px system-ui}
html[lang=en] :is(#node-panel,#modal,.modal-select) {direction:ltr}
html[lang=ar] :is(#suggestion,#suggestion h2,#sync,#sidebar-actions button,#search-label,#tree-mode,#status-nodes) {font-family:var(--arabic),system-ui;letter-spacing:normal}
html[lang=ar] #sync {direction:rtl;font-size:13px}
html[lang=ar] #sidebar-title {font:600 19px var(--arabic),system-ui;letter-spacing:normal}
#modal-name:dir(rtl) {direction:rtl}
#modal-name:dir(ltr) {direction:ltr}
#start .language-control {display:flex;justify-content:space-between;gap:16px;font-size:15px;margin-bottom:18px}
#start input {max-width:100%;box-sizing:border-box}
.language-control:not([hidden]) {display:inline-flex;align-items:center;gap:5px;font:600 12px system-ui}
.language-control[hidden],#menu-error:empty {display:none}
#menu-error {color:#a33;font:14px system-ui}
.language-control select {font:600 14px system-ui;color:inherit;background:var(--sidebar-bg);border:1px solid currentColor;border-radius:12px;padding:5px 8px}
#tree-language[hidden],#add-parents[hidden],#parents[hidden] {display:none}
#parents {background:#e0eee6;color:#154e41}
#node-panel {max-width:calc(100vw - 20px);flex-wrap:wrap;justify-content:center}
#add-parents {background:#154e41;color:white}
#suggestion .parent-fields input[hidden],#suggestion .parent-fields select[hidden] {display:none}
#suggestion .parent-fields input {margin-top:6px}
#suggestion .parent-fields div {margin-top:10px}
#suggestion .explain {font-size:14px;color:#476359}
#suggest {background:#154e41;color:white}
#suggestion {margin:auto;padding:22px;border:0;border-radius:18px;width:min(94vw,410px);color:#193c35;background:#fffefa;font:16px/1.5 system-ui;overflow-wrap:anywhere}
#suggestion::backdrop {background:#102c2870}
#suggestion h2 {font:26px Georgia,serif}
#suggestion p {margin:10px 0}
#suggestion label:not([hidden]) {display:block;margin-top:12px}
#suggestion input,#suggestion select,#suggestion button {font:inherit;padding:10px;border:1px solid #ccd5ca;border-radius:10px;color:inherit;background:white}
#suggestion input,#suggestion select {width:100%;display:block}
#suggestion button[type=submit] {background:#154e41;color:white}
#suggestion [role=alert] {color:#932e21}
</style>
<dialog id="start" dir="ltr" style="margin:auto;padding:24px;border:0;border-radius:16px;max-width:94vw">
<form id="first"><label>First ancestor · اسم الجد<br><input id="ancestor" required maxlength="80" dir="auto" autofocus style="font-size:16px;padding:10px;margin:12px 0"></label>
<br><button style="padding:10px">Start tree</button> <a href="./index.html">Cancel</a></form>
</dialog>
${scripts.map((s) => '<script src="' + s + '.js"></script>').join("\n")}
<script src="language.js"></script><script src="cloud.js"></script><script src="tree.js"></script></body></html>`;
writeFileSync("dist/tree.html", html);
