// A personal preference overrides the chart default only for this user.
let language = "en",
  treeDefault = "ar",
  personalMenu = "auto";
function prepareNameField(input) {
  input.lang = language;
  const align = () => {
    input.dir = input.value.trim() ? "auto" : treeDirection();
  };
  align();
  input.oninput = align;
}
function configureLanguage(value, preference) {
  treeDefault = value === "en" ? "en" : "ar";
  personalMenu = preference;
  setTreeLanguage(personalMenu === "auto" ? treeDefault : personalMenu);
}
function refreshLanguage() {
  setTreeLanguage(personalMenu === "auto" ? treeDefault : personalMenu);
  if (byId("start").open) return;
  if (byId("node-panel").classList.contains("visible"))
    showNodePanel(state.selectedNodeId);
  renderSearchResults(byId("search-input").value, byId("search-results"));
  render(false);
}
function tr(en, ar) {
  return language === "ar" ? ar : en;
}
function treeDirection() {
  return tr("ltr", "rtl");
}
function setTreeLanguage(value) {
  language = value === "en" ? "en" : "ar";
  const root = document.documentElement;
  root.lang = language;
  root.dir = treeDirection();
  document.title = tr("Grove · Family tree", "Grove · شجرة العائلة");
  const text = (selector, en, ar) => {
    const el = document.querySelector(selector);
    if (el) el.textContent = tr(en, ar);
  };
  byId("sidebar-title").firstChild.nodeValue = tr(
    "FAMILY_TREE.EXE",
    "شجرة العائلة",
  );
  byId("sidebar-subtitle").textContent = "Grove";
  text("#btn-expand-all", "▶▶ Expand all", "▶▶ توسيع الكل");
  text("#btn-collapse-all", "◀◀ Collapse all", "◀◀ طي الكل");
  text("#search-label", "Search", "بحث");
  byId("search-input").placeholder = tr(
    "Arabic or English…",
    "بالعربية أو الإنجليزية…",
  );
  text("#reset-label", "Opening view", "العرض الأولي");
  text("#full-label", "Whole tree", "الشجرة كاملة");
  for (const id of ["reset", "full"])
    byId(id + "-label").parentElement.title = byId(id + "-label").textContent;
  text(
    ".canvas-hint",
    "Scroll to zoom · Drag to pan · Click to expand",
    "مرّر للتكبير والتصغير · اسحب للتحريك · انقر للتوسيع",
  );
  text("#btn-expand-level", "One level", "مستوى واحد");
  text("#modal-title span", "Add relative", "إضافة قريب");
  text("label[for=modal-relation]", "Relationship", "العلاقة");
  text("label[for=modal-name]", "Name", "الاسم");
  byId("modal-name").placeholder = tr("Enter name…", "أدخل الاسم…");
  text(
    "#modal-terminal-hint",
    "Daughters and wives cannot have relatives added from their cards.",
    "لا يمكن إضافة أقارب من بطاقة الابنة أو الزوجة.",
  );
  text("#modal-gender-field .modal-label", "Gender", "الجنس");
  text("input[value=male] + span", "Male", "ذكر");
  text("input[value=female] + span", "Female", "أنثى");
  text("#btn-save-relative", "Save", "حفظ");
  for (const [value, en, ar] of [
    ["son", "Son", "ابن"],
    ["daughter", "Daughter", "ابنة"],
    ["wife", "Wife", "زوجة"],
    ["father", "Father", "أب"],
  ])
    text("#modal-relation option[value=" + value + "]", en, ar);
  for (const [id, en, ar] of [
    ["zoom-in", "Zoom in", "تكبير"],
    ["zoom-out", "Zoom out", "تصغير"],
    ["fit", "Fit tree", "ملاءمة الشجرة"],
    ["btn-close-panel", "Close", "إغلاق"],
    ["btn-close-modal", "Close", "إغلاق"],
  ])
    byId(id).setAttribute("aria-label", tr(en, ar));
  text("#tree-default", "Tree default", "لغة الشجرة");
  text("#menu-language option[value=auto]", "Use tree default", "حسب الشجرة");
  prepareNameField(byId("modal-name"));
  prepareNameField(byId("ancestor"));
  text("#undo", "Undo", "تراجع");
  text("#retry", "Retry save", "إعادة محاولة الحفظ");
  text("#suggest", "Suggest change", "اقتراح تعديل");
  text(
    "#parents",
    FTPropose.isOn() ? "Edit parents" : "Suggest parents",
    FTPropose.isOn() ? "تعديل الوالدين" : "اقتراح تعديل الوالدين",
  );
  if (!cloud)
    text(
      "#sync",
      "Preview · Reload clears edits",
      "معاينة مؤقتة · إعادة التحميل تمسح التعديلات",
    );
  if (cloud) {
    text(
      "#library",
      cloud.owner
        ? "← Sharing & contributors"
        : cloud.preview
          ? "← Back to suggestions"
          : "← Tree & sharing",
      cloud.owner
        ? "← المشاركة والمساهمون"
        : cloud.preview
          ? "← العودة إلى الاقتراحات"
          : "← الشجرة والمشاركة",
    );
    text(
      "#access-note",
      "Adding a relative doesn’t grant access. Use Sharing & contributors to invite them.",
      "إضافة قريب لا تمنحه صلاحية الوصول. لدعوته استخدم المشاركة والمساهمون.",
    );
    text(
      "#tree-mode",
      cloud.preview ? "> PENDING CHANGE" : "> PRIVATE TREE",
      cloud.preview ? "تعديل قيد المراجعة" : "شجرة خاصة",
    );
    cloud.translateCount();
  }
  byId("start").dir = treeDirection();
  byId("first").querySelector("label").firstChild.nodeValue = tr(
    "First ancestor",
    "اسم الجد",
  );
  text("#first button", "Start tree", "بدء الشجرة");
  text("#first a", "Cancel", "إلغاء");
  byId("boot-seq")
    .querySelectorAll("div:not(#tree-mode)")
    .forEach((el) => (el.hidden = language === "ar"));
  byId("status-bar")
    .querySelectorAll("span:not(#status-nodes)")
    .forEach((el) => (el.hidden = language === "ar"));
}
function installMenuLanguage() {
  if (!cloud) {
    const menu = byId("menu-language");
    menu.querySelector('[value="auto"]').remove();
    menu.parentElement.hidden = false;
    menu.value = language;
    menu.onchange = () => {
      personalMenu = menu.value;
      refreshLanguage();
    };
    const bar = byId("propose-bar");
    new ResizeObserver(() => {
      byId("app").style.paddingTop = bar.offsetHeight + "px";
    }).observe(bar);
    return;
  }
  cloud.bindMenu((choice) => {
    personalMenu = choice;
    refreshLanguage();
    cloud.translateStatus();
  });
}
function installTreeDefault() {
  if (!cloud?.owner) return;
  const picker = byId("tree-language");
  picker.parentElement.hidden = false;
  picker.value = treeDefault;
  picker.onchange = () => {
    treeDefault = picker.value;
    refreshLanguage();
    saveChart();
  };
}
// Shared viewer regenerates the person panel on every selection.
const basePanel = showNodePanel;
showNodePanel = (id) => {
  basePanel(id);
  if (language !== "en") return;
  const add = byId("btn-add-relative"),
    del = byId("btn-delete-person"),
    sub = byId("btn-expand-subtree");
  const n = descendantCount(id);
  add.textContent = add.disabled ? "End of branch" : "Add relative";
  add.title = add.disabled ? "Cannot add relatives here" : "";
  sub.textContent = n ? "Expand branch (" + n + ")" : "No branches";
  sub.title = n ? "Expand descendants" : "No descendants";
  del.textContent = del.disabled
    ? id === familyData.root || id === state.loggedInUser
      ? "Tree root"
      : "Has children"
    : "Delete ✕";
  del.title = del.disabled
    ? "Only childless relatives can be deleted"
    : "Delete person";
};
