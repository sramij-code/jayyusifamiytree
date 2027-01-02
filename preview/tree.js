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
    cloud.save({
      language: treeDefault,
      people: state.people,
      partnerships: state.partnerships,
    });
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
  if (item.kind === "ancestry")
    return applyAncestors(familyData, item.person, item.additions, true);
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
  if (FTPropose.isOn() || cloud.contributor) enableParentChanges();
  installTreeDefault();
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
    "btn-full-tree": () => {
      if (!state.people.p1.generation) return showFullTree();
      expandAll();
      fitToNodes([...state.visibleNodes], true);
    },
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
        .filter((d) => preview.changed?.includes(d.id) || d.id === preview.id)
        .classed("pending-change", true)
        .select(".node-sub-text")
        .text(tr("Pending approval", "بانتظار الموافقة"));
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
  // The modal makes the rest of the page inert. Keep the same picker available inside it.
  const control = byId("menu-language").parentElement,
    error = byId("menu-error");
  byId("first").before(control, error);
  byId("start").showModal();
  byId("start").oncancel = () => location.replace("./index.html");
  byId("first").onsubmit = (e) => {
    e.preventDefault();
    const name = byId("ancestor").value.trim();
    if (!name) return;
    person("p1", name, 0);
    byId("start").close();
    byId("tree-language").parentElement.before(control, error);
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
    installMenuLanguage();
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
        here.dir = "auto";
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
    else
      byId("sync").textContent = tr(
        "No people added yet",
        "لم تتم إضافة أشخاص بعد",
      );
  });
} else if (location.search === "?new") {
  setTreeLanguage("en");
  installMenuLanguage();
  firstAncestor();
} else {
  setTreeLanguage("en");
  installMenuLanguage();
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
  if (!dest)
    throw Error(
      tr(
        "Parents changed. Reload the tree and try again.",
        "تغيّر الوالدان. أعد تحميل الشجرة وحاول مجددًا.",
      ),
    );
  source.children = source.children.filter((id) => id !== child);
  if (!source.children.length && !source.partners[1])
    chart.partnerships.splice(chart.partnerships.indexOf(source), 1);
  dest.children.push(child);
  return dest.partners;
}
// Ancestors are attached to the selected person. The original home ID never changes.
function parentSlots(chart, child) {
  return currentParents(chart, child)?.partners || [null, null];
}
function ancestorAction(id) {
  if (cloud && !cloud.ancestry) return "";
  const [father, mother] = parentSlots(state, id);
  if (father && mother) return "";
  if (FTPropose.isOn())
    return father
      ? tr("Add mother", "إضافة أم")
      : mother
        ? tr("Add father", "إضافة أب")
        : tr("Add parents", "إضافة الوالدين");
  return father
    ? tr("Suggest mother", "اقتراح أم")
    : mother
      ? tr("Suggest father", "اقتراح أب")
      : tr("Suggest parents", "اقتراح الوالدين");
}
function applyAncestors(chart, child, additions, preview = false) {
  const { people, partnerships } = chart;
  const source = currentParents(chart, child);
  const partners = [...parentSlots(chart, child)];
  if (!people[child].generation) {
    for (const p of Object.values(people)) p.generation++;
  }
  const changed = [];
  additions.forEach((part, i) => {
    if (!part) return;
    const id =
      part.id || (preview ? "pending-parent-" + i : state.generateId());
    if (!part.id)
      people[id] = {
        id,
        name: part.name,
        gender: i ? "female" : "male",
        generation: people[child].generation - 1,
      };
    changed.push(id);
    partners[i] = id;
  });
  if (source) {
    source.children = source.children.filter((id) => id !== child);
    if (!source.children.length)
      partnerships.splice(partnerships.indexOf(source), 1);
  }
  const dest = partnerships.find((p) =>
    partners.every((id, i) => id === p.partners[i]),
  );
  if (dest) dest.children.push(child);
  else
    partnerships.push({
      id: state.generatePPId(),
      partners,
      children: [child],
    });
  return { changed, frame: [child, ...partners.filter(Boolean)] };
}
function finishParentEdit(frame) {
  invalidateParentIndex();
  invalidateCoupleMap();
  invalidateChildIndex();
  hideNodePanel();
  for (const id of frame) state.visibleNodes.add(id);
  render(false);
  renderSearchResults(byId("search-input").value, byId("search-results"));
  fitToNodes(frame, true);
  FTChangeLog.record();
}
function ancestryDialog(child) {
  const slots = parentSlots(state, child);
  const person = state.people[child];
  const dialog = document.createElement("dialog");
  dialog.id = "suggestion";
  dialog.dir = treeDirection();
  dialog.setAttribute("aria-labelledby", "ancestor-title");
  dialog.innerHTML = `<form>
 <h2 id="ancestor-title"></h2><p>${tr("For", "للشخص")} <strong dir="auto"></strong></p>
 <p class="explain">${tr("Add one or both missing parents. Leave a name blank to skip it.", "أضف أحد الوالدين أو كليهما. اترك الاسم فارغًا لتخطيه.")}</p>
 <div class="parent-fields"></div>
 <p class="explain">${person.generation === 0 ? tr("This adds a generation above the tree. Everyone keeps their existing ID.", "سيُضاف جيل أعلى الشجرة مع الاحتفاظ بمعرّفات الجميع.") : tr("Existing parents must be one generation above this person.", "يجب أن يكون الوالد الموجود في الجيل السابق مباشرة.")}</p>
 ${FTPropose.isOn() ? "" : `<label>${tr("Note for the owner (optional)", "ملاحظة للمالك (اختياري)")}<input name="note" dir="auto" maxlength="300"></label>`}
 <p role="alert"></p>
 <button type="button">${tr("Cancel", "إلغاء")}</button>
 <button type="submit">${FTPropose.isOn() ? tr("Save parents", "حفظ الوالدين") : tr("Send for review", "إرسال للمراجعة")}</button></form>`;
  document.body.append(dialog);
  const form = dialog.querySelector("form"),
    fields = form.querySelector(".parent-fields"),
    labels = grovePersonLabels(state.people);
  form.querySelector("h2").textContent = ancestorAction(child);
  form.querySelector("strong").textContent = person.name;
  const readers = slots.map((id, i) => {
    const role = i ? "mother" : "father",
      title = i ? tr("Mother", "الأم") : tr("Father", "الأب");
    const row = document.createElement("div");
    fields.append(row);
    if (id) {
      row.textContent = title + " · " + state.people[id].name;
      return () => null;
    }
    const candidates = Object.values(state.people)
      .filter(
        (p) =>
          p.gender === (i ? "female" : "male") &&
          p.generation === person.generation - 1 &&
          eligibleParent(child, p.id),
      )
      .sort((a, b) => a.name.localeCompare(b.name));
    row.innerHTML = `<label>${title}<select name="${role}Choice"><option value="">${tr("New person", "شخص جديد")}</option></select></label><input placeholder="${tr("Enter name", "أدخل الاسم")}" name="${role}" aria-label="${title}" maxlength="100"><p class="explain" role="status"></p>`;
    const select = row.querySelector("select"),
      input = row.querySelector("input");
    prepareNameField(input);
    for (const p of candidates)
      select.add(new Option(p.name + " · " + labels.get(p.id), p.id));
    if (!candidates.length) select.hidden = true;
    const hint = row.querySelector("p");
    const check = () => {
      input.disabled = input.hidden = !!select.value;
      hint.textContent =
        !select.value &&
        candidates.some((p) =>
          cloud
            ? cloud.similar(p.name, input.value.trim())
            : p.name === input.value.trim(),
        )
          ? tr(
              "Similar name already in the tree. Check the list above.",
              "يوجد اسم مشابه في الشجرة. راجع القائمة أعلاه.",
            )
          : "";
    };
    input.addEventListener("input", check);
    select.onchange = check;
    return () =>
      select.value
        ? { id: select.value }
        : input.value.trim()
          ? { name: input.value.trim() }
          : null;
  });
  const [cancel, send] = form.querySelectorAll("button");
  const error = form.querySelector("[role=alert]");
  cancel.onclick = () => dialog.close();
  dialog.onclose = () => dialog.remove();
  dialog.onkeydown = (e) => e.stopPropagation();
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (send.disabled) return;
    const additions = readers.map((read) => read());
    if (!additions.some(Boolean)) {
      error.textContent = tr(
        "Enter a name or select an existing parent.",
        "أدخل اسمًا أو اختر والدًا موجودًا.",
      );
      return;
    }
    if (
      additions[0]?.id &&
      additions[1]?.id &&
      parentSlots(state, additions[0].id).some(
        (k) => k && parentSlots(state, additions[1].id).includes(k),
      )
    ) {
      error.textContent = tr(
        "These parents share a parent. Check the selected names.",
        "الوالدان المختاران شقيقان. تحقق من الاسمين.",
      );
      return;
    }
    const count = additions.filter((x) => x?.name).length;
    if (Object.keys(state.people).length + count > 1000) {
      error.textContent = tr(
        "Free people limit reached.",
        "تم بلوغ الحد المجاني للأشخاص.",
      );
      return;
    }
    send.disabled = cancel.disabled = true;
    dialog.oncancel = (e) => e.preventDefault();
    try {
      if (FTPropose.isOn()) {
        FTChangeLog.pushUndo();
        finishParentEdit(applyAncestors(state, child, additions).frame);
      } else {
        await cloud.suggest({
          kind: "ancestry",
          target: child,
          additions,
          note: form.elements.note.value,
        });
        hideNodePanel();
        byId("sync").textContent = tr(
          "Sent for owner review · See My suggestions. The tree changes after approval.",
          "أُرسل للمراجعة · راجع اقتراحاتي. تتغيّر الشجرة بعد الموافقة.",
        );
      }
      dialog.close();
    } catch (err) {
      error.textContent = err.message;
      send.disabled = cancel.disabled = false;
      dialog.oncancel = null;
    }
  };
  dialog.showModal();
}

// A spouse may now connect two branches. Removing that person must not
// strand their family outside the component containing the home person.
const baseDeleteReason = deleteBlockedReason;
deleteBlockedReason = (id) => {
  const blocked = baseDeleteReason(id);
  if (blocked || !currentParents(state, id) || !partnersOf(id).length)
    return blocked;
  const edges = new Map(Object.keys(state.people).map((k) => [k, []]));
  for (const pair of state.partnerships) {
    const [head, ...rest] = [...pair.partners, ...pair.children].filter(
      (k) => k && k !== id,
    );
    for (const k of rest) {
      edges.get(head).push(k);
      edges.get(k).push(head);
    }
  }
  const reached = new Set(["p1"]);
  for (const k of reached) for (const next of edges.get(k)) reached.add(next);
  return reached.size === edges.size - 1
    ? null
    : tr("Connects branches", "يربط فرعين");
};
getAncestorPath = (id) => {
  const ids = new Set([id]);
  for (const child of ids)
    for (const parent of parentSlots(state, child)) if (parent) ids.add(parent);
  return ids;
};
function eligibleParent(child, id) {
  const ownParents = parentSlots(state, id);
  const [a, b] = parentSlots(state, child);
  const other = a || b;
  if (
    other &&
    parentSlots(state, other).some((k) => k && ownParents.includes(k))
  )
    return false;
  return !partnersOf(child).some((p) =>
    parentSlots(state, p.other).includes(id),
  );
}

function enableParentChanges() {
  if (FTPropose.isOn()) {
    const menu = byId("modal-relation");
    const original = openModal;
    openModal = (id) => {
      menu.querySelector('[value="ancestry"]')?.remove();
      original(id);
      if (ancestorAction(id))
        menu.add(new Option(ancestorAction(id), "ancestry"));
    };
    menu.onchange = () => {
      if (menu.value !== "ancestry") return;
      const child = state._modalTargetId;
      closeModal();
      ancestryDialog(child);
    };
  }
  const add = document.createElement("button");
  add.id = "add-parents";
  add.className = "panel-btn";
  add.hidden = true;
  byId("panel-divider").after(add);
  add.onclick = () => ancestryDialog(state.selectedNodeId);
  const button = document.createElement("button");
  button.id = "parents";
  button.dir = "auto";
  button.hidden = true;
  button.className = "panel-btn";
  button.textContent = FTPropose.isOn()
    ? tr("Edit parents", "تعديل الوالدين")
    : tr("Suggest parents", "اقتراح تعديل الوالدين");
  byId("panel-divider").after(button);
  const show = showNodePanel;
  showNodePanel = (id) => {
    add.textContent = ancestorAction(id);
    add.hidden = !add.textContent;
    button.hidden =
      !parentSlots(state, id)[0] ||
      (!parentSlots(state, id)[1] && !parentChoices(state, id).length);
    show(id);
    if (
      FTPropose.isOn() &&
      language === "en" &&
      byId("btn-delete-person").disabled &&
      id !== "p1" &&
      !descendantCount(id)
    ) {
      byId("btn-delete-person").textContent = byId("btn-delete-person").title =
        deleteBlockedReason(id);
    }
  };
  button.onclick = () => parentDialog(state.selectedNodeId);
}
function parentDialog(child) {
  const source = currentParents(state, child);
  if (!source) return;
  const choices = parentChoices(state, child);
  const dialog = document.createElement("dialog");
  dialog.id = "suggestion";
  dialog.dir = treeDirection();
  dialog.setAttribute("aria-labelledby", "parent-title");
  dialog.innerHTML = `<form>
    <h2 id="parent-title">${FTPropose.isOn() ? tr("Edit parents", "تعديل الوالدين") : tr("Suggest parents", "اقتراح تعديل الوالدين")}</h2>
    <p>${tr("Child ·", "الابن أو الابنة ·")} <strong dir="auto"></strong></p>
    <p>${tr("Current parents ·", "الوالدان الحاليان ·")} <bdi></bdi></p>
    <label>${tr("New parents", "الوالدان بعد التعديل")}<select name="parents" required></select></label>
    <p class="explain"></p>
    ${FTPropose.isOn() ? "" : `<label>${tr("Note for the owner (optional)", "ملاحظة للمالك (اختياري)")}<input dir="auto" maxlength="300" name="note"></label>`}
    <p role="alert"></p><button type="button">${tr("Cancel", "إلغاء")}</button>
    <button type="submit">${FTPropose.isOn() ? tr("Save parents", "حفظ الوالدين") : tr("Send for review", "إرسال للمراجعة")}</button></form>`;
  document.body.append(dialog);
  const form = dialog.querySelector("form");
  const select = form.elements.parents;
  const labels = grovePersonLabels(state.people);
  const names = (p) =>
    p.partners
      .map((id) => (id ? state.people[id].name : tr("Unknown", "غير معروف")))
      .join(" + ");
  dialog.querySelector("strong").textContent = state.people[child].name;
  dialog.querySelector("bdi").textContent = names(source);
  select.add(new Option(tr("Choose a couple", "اختر الوالدين"), ""));
  for (const p of choices)
    select.add(new Option(names(p) + " · " + labels.get(p.partners[1]), p.id));
  const [cancel, send] = form.querySelectorAll("button");
  dialog.querySelector(".explain").textContent = choices.length
    ? FTPropose.isOn()
      ? tr(
          "This updates only this child for everyone.",
          "سيظهر التعديل للجميع ويخص هذا الشخص فقط.",
        )
      : tr(
          "Only this child will move, after owner approval.",
          "يتغيّر والدا هذا الشخص فقط بعد موافقة المالك.",
        )
    : tr(
        "No other couple is recorded for this father. Add or suggest the missing spouse first.",
        "لا توجد زوجة أخرى مسجّلة لهذا الأب. أضف الزوجة أو اقترح إضافتها أولًا.",
      );
  if (!choices.length) {
    select.disabled = select.parentElement.hidden = send.hidden = true;
    if (form.elements.note) form.elements.note.parentElement.hidden = true;
    cancel.textContent = tr("Close", "إغلاق");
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
      if (FTPropose.isOn()) {
        FTChangeLog.pushUndo();
        const parents = moveChild(state, child, select.value);
        finishParentEdit([...parents, child]);
      } else {
        await cloud.suggest({
          kind: "parents",
          target: child,
          pair: select.value,
          note: form.elements.note.value,
        });
        hideNodePanel();
        byId("sync").textContent = tr(
          "Sent for owner review · See My suggestions. The tree changes after approval.",
          "أُرسل للمراجعة · راجع اقتراحاتي. تتغيّر الشجرة بعد الموافقة.",
        );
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
  button.textContent = tr("Suggest change", "اقتراح تعديل");
  button.className = "panel-btn";
  button.dir = "auto";
  byId("panel-divider").after(button);
  button.onclick = () => {
    const target = state.selectedNodeId;
    const person = state.people[target];
    if (!person) return;
    const dialog = document.createElement("dialog");
    dialog.id = "suggestion";
    dialog.dir = treeDirection();
    dialog.setAttribute("aria-labelledby", "suggest-title");
    dialog.innerHTML = `<form>
  <h2 id="suggest-title">${tr("Suggest a change", "اقتراح تعديل")}</h2>
  <p>${tr("For", "للشخص")} <bdi></bdi> · ${tr("Only the owner can approve changes.", "المالك وحده يستطيع اعتماد التعديلات.")}</p>
  <p class="also-here" hidden></p>
  <label>${tr("Change", "التعديل")}<select name="kind">
  <option value="son">${tr("Add son", "إضافة ابن")}</option><option value="daughter">${tr("Add daughter", "إضافة ابنة")}</option>
  <option value="rename">${tr("Correct name", "تصحيح الاسم")}</option></select></label>
  <label>${tr("Other parent", "الوالد الآخر")}<select name="pair" required></select></label>
  <label>${tr("Name", "الاسم")}<input dir="auto" required maxlength="100" name="name"></label>
  <p id="existing" role="status" hidden></p>
  <label>${tr("Note for the owner (optional)", "ملاحظة للمالك (اختياري)")}<input dir="auto" maxlength="300" name="note"></label>
  <p role="alert"></p><button type="button">${tr("Cancel", "إلغاء")}</button> <button type="submit">${tr("Send for review", "إرسال للمراجعة")}</button></form>`;
    document.body.append(dialog);
    dialog.querySelector("bdi").textContent = person.name;
    const form = dialog.querySelector("form");
    prepareNameField(form.elements.namedItem("name"));
    const { kind, pair } = form.elements;
    if (person.gender === "male")
      kind.add(new Option(tr("Add wife", "إضافة زوجة"), "wife"));
    if (ancestorAction(target))
      kind.add(new Option(ancestorAction(target), "ancestry"));
    if (parentSlots(state, target)[0] && parentChoices(state, target).length)
      kind.add(new Option(tr("Correct parents", "تصحيح الوالدين"), "parents"));
    let unknown = false;
    for (const pp of state.partnerships) {
      if (!pp.partners.includes(target)) continue;
      const other = pp.partners.find((x) => x && x !== target);
      if (!other) unknown = true;
      pair.add(
        new Option(
          other ? state.people[other].name : tr("Unknown", "غير معروف"),
          pp.id,
        ),
      );
    }
    if (person.gender === "male" && !unknown)
      pair.add(new Option(tr("Unknown", "غير معروف"), "none"));
    if (pair.length > 1)
      pair.add(
        new Option(tr("Choose a parent", "اختر أحد الوالدين"), "", true, true),
        0,
      );
    if (!pair.length) kind.value = "rename";
    kind.onchange = () => {
      if (["parents", "ancestry"].includes(kind.value)) {
        dialog.close();
        dialog.remove();
        if (kind.value === "ancestry") ancestryDialog(target);
        else parentDialog(target);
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
        ? tr("Similar name in this branch · ", "اسم مشابه في هذا الفرع · ") +
          names.join(", ") +
          tr(". Check before sending.", ". تحقّق قبل الإرسال.")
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
        byId("sync").textContent = tr(
          "Sent for owner review · See My suggestions. The tree changes after approval.",
          "أُرسل للمراجعة · راجع اقتراحاتي. تتغيّر الشجرة بعد الموافقة.",
        );
      } catch (error) {
        dialog.querySelector("[role=alert]").textContent = error.message;
        cancel.disabled = send.disabled = false;
        dialog.oncancel = null;
      }
    };
    if (
      byId("sync").textContent.startsWith(
        tr("Sent for owner review", "أُرسل للمراجعة"),
      )
    )
      byId("sync").textContent = tr(
        "Select a person to suggest changes",
        "اختر شخصًا لاقتراح تعديل",
      );
    dialog.showModal();
  };
}
