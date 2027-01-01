// Only an authenticated URL with a tree ID connects the chart to its cloud record.
const cloud = window.groveCloud;
const FTPropose = { isOn: () => !cloud || cloud.owner };
function saveChart() {
  if (cloud?.owner)
    cloud.save({ people: state.people, partnerships: state.partnerships });
}
const byId = (id) => document.getElementById(id);
const familyData = {
  people: {},
  partnerships: [],
  loggedInUser: "p1",
  root: "p1",
};
const historyStack = [];
const FTChangeLog = {
  pushUndo() {
    if (historyStack.length >= 40) historyStack.shift();
    historyStack.push(
      structuredClone({
        people: state.people,
        partnerships: state.partnerships,
        expandedNodes: state.expandedNodes,
        visibleNodes: state.visibleNodes,
      }),
    );
  },
  record() {
    byId("undo").disabled = false;
    saveChart();
  },
};
function undoPreview() {
  const snapshot = historyStack.pop();
  if (!snapshot) return;
  hideNodePanel();
  Object.assign(state, snapshot, { highlightedNodeId: null });
  invalidateParentIndex();
  invalidateCoupleMap();
  invalidateChildIndex();
  render(false);
  renderSearchResults(byId("search-input").value, byId("search-results"));
  byId("undo").disabled = !historyStack.length;
  saveChart();
}
function person(id, name, generation, gender = "male") {
  familyData.people[id] = { id, name, generation, gender };
}
function start(sample) {
  initState();
  if (sample) {
    state.visibleNodes = new Set(Object.keys(state.people));
    state.expandedNodes = new Set(state.visibleNodes);
  }
  initSVG();
  initViewportWatch();
  initSearch();
  initKeyboardShortcuts();
  initModal();
  const selected = (fn) => () => {
    if (state.selectedNodeId) fn(state.selectedNodeId);
  };
  for (const [id, fn] of Object.entries({
    "zoom-in": () => svg.call(zoomBehavior.scaleBy, 1.5),
    "zoom-out": () => svg.call(zoomBehavior.scaleBy, 1 / 1.5),
    fit: () => fitToNodes([...state.visibleNodes], true),
    "tree-svg": hideNodePanel,
    "btn-close-panel": hideNodePanel,
    "btn-expand-subtree": selected(expandSubtree),
    "btn-expand-level": selected(expandOneLevelFromPanel),
    "btn-expand-all": () => {
      expandAll();
      fitToNodes([...state.visibleNodes], true);
    },
    "btn-collapse-all": collapseAll,
    "btn-reset-view": resetView,
    "btn-full-tree": showFullTree,
    "btn-add-relative": selected(openModal),
    "btn-delete-person": selected(requestDeletePerson),
    undo: undoPreview,
  }))
    byId(id).addEventListener("click", fn);
  render(false);
  renderSearchResults("", byId("search-results"));
  requestAnimationFrame(() => fitToNodes([...state.visibleNodes], false));
  if (!sample) {
    state.selectedNodeId = "p1";
    showNodePanel("p1");
  }
}
function firstAncestor() {
  byId("start").showModal();
  byId("start").oncancel = () => location.replace("./index.html");
  byId("first").onsubmit = (e) => {
    e.preventDefault();
    const name = byId("ancestor").value.trim();
    if (!name) return;
    person("p1", name, 0);
    byId("start").close();
    start(false);
    saveChart();
  };
}
if (cloud) {
  document.body.classList.remove("propose-mode");
  byId("modal-name").maxLength = 100;
  cloud.open((documentData, owner) => {
    if (owner) document.body.classList.add("propose-mode");
    byId("undo").hidden = !owner;
    if (documentData) {
      familyData.people = documentData.people;
      familyData.partnerships = documentData.partnerships;
      start(true);
    } else if (owner) firstAncestor();
    else byId("sync").textContent = "No people added yet";
  });
} else if (location.search === "?new") firstAncestor();
else {
  person("p1", "يوسف", 0);
  person("p2", "ليلى", 0, "female");
  person("p3", "عمر", 1);
  person("p4", "سامي", 1);
  person("p5", "مريم", 1, "female");
  person("p6", "خالد", 2);
  person("p7", "سارة", 2, "female");
  person("p8", "آدم", 2);
  person("p9", "نور", 3, "female");
  familyData.partnerships = [
    { id: "pp1", partners: ["p1", "p2"], children: ["p3", "p4", "p5"] },
    { id: "pp2", partners: ["p3", null], children: ["p6", "p7"] },
    { id: "pp3", partners: ["p4", null], children: ["p8"] },
    { id: "pp4", partners: ["p6", null], children: ["p9"] },
  ];
  start(true);
}
