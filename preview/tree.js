// Only an authenticated URL with a tree ID connects the chart to its cloud record.
const cloud = window.groveCloud;
const FTPropose = { isOn: () => !cloud || cloud.owner };
// Display only. Keep canonical keys on people, links, selection and saves.
function grovePersonLabels(people) {
  const labels = new Map();
  const used = new Set(Object.keys(people));
  for (const id of [...used].sort()) {
    if (id.startsWith("pending-")) {
      labels.set(id, "Pending");
      continue;
    }
    const prefix = id.slice(0, 9);
    let label = prefix;
    for (let n = 2; label !== id && used.has(label); n++)
      label = prefix + "-" + n;
    labels.set(id, label);
    used.add(label);
  }
  return labels;
}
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
// Mirror family.sql on the in-memory copy only. Adding a spouse does not
// assign parentage to children of a different partnership.
function previewChange(item) {
  if (item.kind === "parents") {
    const parents = moveChild(familyData, item.person, item.pair);
    return { id: item.person, frame: [item.person, ...parents] };
  }
  const { people, partnerships } = familyData;
  const target = people[item.person];
  const id = item.kind === "rename" ? item.person : "pending-" + item.id;
  const frame = new Set([item.person, id]);
  if (item.kind === "rename") target.name = item.name;
  else {
    const wife = item.kind === "wife";
    person(
      id,
      item.name,
      target.generation + (wife ? 0 : 1),
      item.kind === "son" ? "male" : "female",
    );
    if (item.pair) {
      const pair = partnerships.find((p) => p.id === item.pair);
      pair.children.push(id);
      for (const parent of pair.partners) if (parent) frame.add(parent);
    } else {
      partnerships.push({
        id: "pair-" + item.id,
        partners: [item.person, wife ? id : null],
        children: wife ? [] : [id],
      });
    }
  }
  return { id, frame: [...frame] };
}
function start(sample, preview) {
  initState();
  if (cloud?.owner || cloud?.contributor) enableParentChanges();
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
  if (preview) {
    // Reapply the marker whenever expand/collapse redraws the chart.
    const draw = renderNodes;
    renderNodes = (...args) => {
      draw(...args);
      d3.select("#nodes-layer")
        .selectAll(".node-group")
        .filter((d) => d.id === preview.id)
        .classed("pending-change", true)
        .select(".node-sub-text")
        .text("Pending approval");
    };
  }
  render(false);
  renderSearchResults("", byId("search-results"));
  requestAnimationFrame(() =>
    fitToNodes(
      preview?.frame ?? [...state.visibleNodes],
      false,
      preview ? 18 : 48,
    ),
  );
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
  cloud.open((documentData, owner, suggestion) => {
    if (owner) document.body.classList.add("propose-mode");
    byId("undo").hidden = !owner;
    if (documentData) {
      familyData.people = documentData.people;
      familyData.partnerships = documentData.partnerships;
      if (suggestion) return start(true, previewChange(suggestion));
      start(true);
      if (cloud.contributor) enableSuggestions();
      if (owner || cloud.contributor) {
        const here = document.createElement("span");
        here.className = "also-here";
        here.hidden = true;
        here.dir = "ltr";
        byId("panel-name").after(here);
        cloud.track(
          () =>
            byId("inline-name-editor")?.dataset.person ||
            state._modalTargetId ||
            state.selectedNodeId ||
            null,
        );
      }
      const focus = new URLSearchParams(location.search).get("focus");
      if (focus && Object.hasOwn(state.people, focus)) {
        state.selectedNodeId = focus;
        showNodePanel(focus);
        requestAnimationFrame(() => centerOnNode(focus));
      }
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

function currentParents(chart, child) {
  return chart.partnerships.find((p) => p.children.includes(child));
}
function parentChoices(chart, child) {
  const source = currentParents(chart, child);
  return source
    ? chart.partnerships.filter(
        (p) =>
          p.partners[0] === source.partners[0] &&
          p.partners[1] &&
          p.partners[1] !== source.partners[1],
      )
    : [];
}
function moveChild(chart, child, pairId) {
  const source = currentParents(chart, child);
  const dest = parentChoices(chart, child).find((p) => p.id === pairId);
  if (!dest) throw Error("Parents changed. Reload the tree and try again.");
  source.children = source.children.filter((id) => id !== child);
  if (!source.children.length && !source.partners[1])
    chart.partnerships.splice(chart.partnerships.indexOf(source), 1);
  dest.children.push(child);
  return dest.partners;
}
function enableParentChanges() {
  const button = document.createElement("button");
  button.id = "parents";
  button.dir = "ltr";
  button.hidden = true;
  button.className = "panel-btn";
  button.textContent = cloud.owner ? "Edit parents" : "Suggest parents";
  byId("panel-divider").after(button);
  const show = showNodePanel;
  showNodePanel = (id) => {
    button.hidden = !currentParents(state, id);
    show(id);
  };
  button.onclick = () => parentDialog(state.selectedNodeId);
}
function parentDialog(child) {
  const source = currentParents(state, child);
  if (!source) return;
  const choices = parentChoices(state, child);
  const dialog = document.createElement("dialog");
  dialog.id = "suggestion";
  dialog.dir = "ltr";
  dialog.setAttribute("aria-labelledby", "parent-title");
  dialog.innerHTML = `<form>
    <h2 id="parent-title">${cloud.owner ? "Edit parents" : "Suggest parents"}</h2>
    <p>Child · <strong dir="auto"></strong></p>
    <p>Current parents · <bdi></bdi></p>
    <label>New parents<select name="parents" required></select></label>
    <p class="explain"></p>
    ${cloud.owner ? "" : '<label>Note for the owner (optional)<input dir="auto" maxlength="300" name="note"></label>'}
    <p role="alert"></p><button type="button">Cancel</button>
    <button type="submit">${cloud.owner ? "Save parents" : "Send for review"}</button></form>`;
  document.body.append(dialog);
  const form = dialog.querySelector("form");
  const select = form.elements.parents;
  const labels = grovePersonLabels(state.people);
  const names = (p) =>
    p.partners
      .map((id) => (id ? state.people[id].name : "Unknown"))
      .join(" + ");
  dialog.querySelector("strong").textContent = state.people[child].name;
  dialog.querySelector("bdi").textContent = names(source);
  select.add(new Option("Choose a couple", ""));
  for (const p of choices)
    select.add(new Option(names(p) + " · " + labels.get(p.partners[1]), p.id));
  const [cancel, send] = form.querySelectorAll("button");
  dialog.querySelector(".explain").textContent = choices.length
    ? cloud.owner
      ? "This updates only this child for everyone."
      : "Only this child will move, after owner approval."
    : "No other couple is recorded for this father. Add or suggest the missing spouse first.";
  if (!choices.length) {
    select.disabled = select.parentElement.hidden = send.hidden = true;
    if (form.elements.note) form.elements.note.parentElement.hidden = true;
    cancel.textContent = "Close";
  }
  cancel.onclick = () => dialog.close();
  dialog.onclose = () => dialog.remove();
  dialog.onkeydown = (e) => e.stopPropagation();
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (!select.value || send.disabled) return;
    send.disabled = cancel.disabled = true;
    dialog.oncancel = (e) => e.preventDefault();
    try {
      if (cloud.owner) {
        FTChangeLog.pushUndo();
        const parents = moveChild(state, child, select.value);
        invalidateParentIndex();
        invalidateCoupleMap();
        invalidateChildIndex();
        hideNodePanel();
        for (const id of parents) state.visibleNodes.add(id);
        state.visibleNodes.add(child);
        render(false);
        renderSearchResults(byId("search-input").value, byId("search-results"));
        fitToNodes([...parents, child], true);
        FTChangeLog.record();
      } else {
        await cloud.suggest({
          kind: "parents",
          target: child,
          pair: select.value,
          note: form.elements.note.value,
        });
        hideNodePanel();
        byId("sync").textContent =
          "Sent for owner review · See My suggestions. The tree changes after approval.";
      }
      dialog.close();
    } catch (error) {
      dialog.querySelector("[role=alert]").textContent = error.message;
      send.disabled = cancel.disabled = false;
      dialog.oncancel = null;
    }
  };
  dialog.showModal();
}

function enableSuggestions() {
  const button = document.createElement("button");
  button.id = "suggest";
  button.textContent = "Suggest change";
  button.className = "panel-btn";
  button.dir = "ltr";
  byId("panel-divider").after(button);
  button.onclick = () => {
    const target = state.selectedNodeId;
    const person = state.people[target];
    if (!person) return;
    const dialog = document.createElement("dialog");
    dialog.id = "suggestion";
    dialog.dir = "ltr";
    dialog.setAttribute("aria-labelledby", "suggest-title");
    dialog.innerHTML = `<form>
  <h2 id="suggest-title">Suggest a change</h2>
  <p>For <bdi></bdi> · Only the owner can approve changes.</p>
  <p class="also-here" hidden></p>
  <label>Change<select name="kind">
  <option value="son">Add son</option><option value="daughter">Add daughter</option>
  <option value="rename">Correct name</option></select></label>
  <label>Other parent<select name="pair" required></select></label>
  <label>Name<input dir="auto" required maxlength="100" name="name"></label>
  <p id="existing" role="status" hidden></p>
  <label>Note for the owner (optional)<input dir="auto" maxlength="300" name="note"></label>
  <p role="alert"></p><button type="button">Cancel</button> <button type="submit">Send for review</button></form>`;
    document.body.append(dialog);
    dialog.querySelector("bdi").textContent = person.name;
    const form = dialog.querySelector("form");
    const { kind, pair } = form.elements;
    if (person.gender === "male") kind.add(new Option("Add wife", "wife"));
    if (currentParents(state, target))
      kind.add(new Option("Correct parents", "parents"));
    let unknown = false;
    for (const pp of state.partnerships) {
      if (!pp.partners.includes(target)) continue;
      const other = pp.partners.find((x) => x && x !== target);
      if (!other) unknown = true;
      pair.add(new Option(other ? state.people[other].name : "Unknown", pp.id));
    }
    if (person.gender === "male" && !unknown)
      pair.add(new Option("Unknown", "none"));
    if (pair.length > 1)
      pair.add(new Option("Choose a parent", "", true, true), 0);
    if (!pair.length) kind.value = "rename";
    kind.onchange = () => {
      if (kind.value === "parents") {
        dialog.close();
        dialog.remove();
        parentDialog(target);
        return;
      }
      pair.disabled = pair.parentElement.hidden = ["rename", "wife"].includes(
        kind.value,
      );
    };
    kind.onchange();
    form.oninput = () => {
      const names = cloud.existing(state, {
        person: target,
        name: form.elements.namedItem("name").value,
        kind: kind.value,
      });
      byId("existing").hidden = !names.length;
      byId("existing").textContent = names.length
        ? "Similar name in this branch · " +
          names.join(", ") +
          ". Check before sending."
        : "";
    };
    const [cancel, send] = form.querySelectorAll("button");
    cancel.onclick = () => dialog.close();
    dialog.onclose = () => dialog.remove();
    dialog.onkeydown = (e) => e.stopPropagation();
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (send.disabled) return;
      const payload = Object.fromEntries(new FormData(form));
      if (payload.pair === "none") delete payload.pair;
      cancel.disabled = send.disabled = true;
      dialog.oncancel = (e) => e.preventDefault();
      try {
        await cloud.suggest({ ...payload, target });
        dialog.close();
        hideNodePanel();
        byId("sync").textContent =
          "Sent for owner review · See My suggestions. The tree changes after approval.";
      } catch (error) {
        dialog.querySelector("[role=alert]").textContent = error.message;
        cancel.disabled = send.disabled = false;
        dialog.oncancel = null;
      }
    };
    if (byId("sync").textContent.startsWith("Sent for owner review"))
      byId("sync").textContent = "Select a person to suggest changes";
    dialog.showModal();
  };
}
