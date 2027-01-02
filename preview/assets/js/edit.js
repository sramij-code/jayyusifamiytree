/* ============================================================================
   edit.js — Structural editing UI. Loaded by BOTH pages.

   Moved out of assets/js/admin/ when visitors gained the ability to propose
   changes. The security boundary is no longer "who has the editing code" but
   "who has a write credential": this file only ever mutates the local draft in
   the visitor's own browser. github.js — the only thing that can write to the
   repo — stays admin-only, so a proposer can edit their copy of the tree and
   submit a suggestion, and still cannot touch the site.

   Classic script (no ES modules) so the site still works over file://.
============================================================================ */


// =============================================================================
// 9. MODAL — ADD RELATIVE
// =============================================================================

// True while admin.html is showing a proposal preview.
//
// Editing during a preview corrupted both: dismiss() restores by popping the
// undo stack, so an edit made on top of a preview put a newer snapshot there and
// dismiss undid the EDIT, leaving the unapproved proposal applied — and already
// written into the draft by that edit's saveDraft. Refusing keeps a preview a
// pure inspection, which is what makes dismiss correct.
function previewIsLive() {
  return typeof FTReview !== 'undefined' && !!FTReview.previewing();
}

function initModal() {
  document.getElementById('modal-overlay').addEventListener('click', (e) => {
    if (e.target === document.getElementById('modal-overlay')) closeModal();
  });
  document.getElementById('btn-close-modal').addEventListener('click', closeModal);
  document.getElementById('btn-save-relative').addEventListener('click', saveRelative);

  // Escape closed the admin gate and the inline name editor but not this one.
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!document.getElementById('modal-overlay').classList.contains('visible')) return;
    closeModal();
  });

  // On a phone the name field is the whole point of the dialog, and the
  // on-screen keyboard's Go/Enter key is the natural way to commit.
  document.getElementById('modal-name').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); saveRelative(); }
  });
}

function openModal(personId) {
  // Same guard as startEditName: the add button is CSS-hidden outside propose
  // mode, but nothing should depend on CSS to stay read-only.
  if (typeof FTPropose !== 'undefined' && !FTPropose.isOn()) return;
  if (previewIsLive()) return;

  // Layer 2 of the guard: even if the button were somehow clickable.
  if (isTerminal(personId)) return;

  state._modalTargetId = personId;
  document.getElementById('modal-name').value = ''; prepareNameField(document.getElementById('modal-name'));

  // Only offer relations that are legal for this person. A father can only be
  // added to someone who does not already have one; polygyny means a wife is
  // always offerable.
  const sel = document.getElementById('modal-relation');
  const allowFather = !hasFather(personId);
  for (const opt of sel.options) {
    const legal = opt.value !== 'father' || allowFather;
    opt.disabled = !legal;
    opt.hidden = !legal;
  }
  sel.value = 'son';

  document.getElementById('modal-overlay').classList.add('visible');

  // Autofocus summons the on-screen keyboard, which on a short phone viewport
  // covers the dialog it was opened for. Let the user tap the field.
  if (!window.matchMedia('(max-width: 640px)').matches) {
    setTimeout(() => document.getElementById('modal-name').focus(), 300);
  }
}

function closeModal() {
  document.getElementById('modal-overlay').classList.remove('visible');
  state._modalTargetId = null;
}

// Relation -> (structural op, gender). Gender is implied, never chosen, so a
// combination like "wife, male" cannot be expressed.
const RELATIONS = {
  son:      { kind: 'child',   gender: 'male',   dGen:  1 },
  daughter: { kind: 'child',   gender: 'female', dGen:  1 },
  wife:     { kind: 'partner', gender: 'female', dGen:  0 },
  father:   { kind: 'parent',  gender: 'male',   dGen: -1 },
};

// Small helper so the guard below reads as a rule rather than an index lookup.
function targetPersonGeneration(id) {
  const p = state.people[id];
  return p ? p.generation : 0;
}

function saveRelative() {
  const targetId = state._modalTargetId;
  if (!targetId) return;
  // The modal may already have been open when the preview started.
  if (previewIsLive()) { closeModal(); return; }

  // Layer 3 of the guard.
  if (isTerminal(targetId)) { closeModal(); return; }

  const name = document.getElementById('modal-name').value.trim();
  if (!name) { document.getElementById('modal-name').focus(); return; }

  const rel = RELATIONS[document.getElementById('modal-relation').value];
  if (!rel) return;
  if (rel.kind === 'parent' && hasFather(targetId)) { closeModal(); return; }
  // Above the root there is no row: generation would be -1, which layout.js
  // turns into an off-screen row and an undefined generation colour.
  if (rel.kind === 'parent' && targetPersonGeneration(targetId) <= 0) { closeModal(); return; }

  const targetPerson = state.people[targetId];
  const newId  = state.generateId();
  const newGen = targetPerson.generation + rel.dGen;

  // Before the first mutation, so undo restores the exact prior tree.
  FTChangeLog.pushUndo('add ' + name);

  state.people[newId] = { id: newId, name, gender: rel.gender, generation: newGen };

  if (rel.kind === 'child') {
    // Prefer a partnership the target already fathers, so new children join
    // their existing siblings under the same couple.
    let pp = state.partnerships.find(p => p.partners[0] === targetId || p.partners[1] === targetId);
    if (pp) {
      pp.children.push(newId);
    } else {
      state.partnerships.push({ id: state.generatePPId(), partners: [targetId, null], children: [newId] });
    }

  } else if (rel.kind === 'partner') {
    // A marriage is always its own partnership, never a fill of an existing
    // empty slot.
    //
    // Filling the slot looked tidier — it re-hung the man's children from the
    // couple's midpoint — but it declared the new wife the mother of every
    // child he already had. All 659 partnerships imported from the 1999 source
    // are [father, null], so that fired on the FIRST wife added to anyone.
    // Two people adding a wife to the same man then produced different trees
    // depending on which write landed first: on p11 (16 sons) whichever wife
    // was saved first became mother of all 16, and reverting her silently
    // rewrote the other person's edit.
    //
    // Adding a partnership instead is commutative — any order gives the same
    // tree — and reverting one drops a childless partnership that orphans
    // nothing. The cost is that children stay hung off the father rather than
    // the midpoint, which is a deliberate departure from the midpoint rule:
    // the source records no mothers, so the midpoint was asserting a fact we
    // do not have.
    state.partnerships.push({
      id: state.generatePPId(), partners: [targetId, newId], children: [],
    });

  } else if (rel.kind === 'parent') {
    state.partnerships.push({ id: state.generatePPId(), partners: [newId, null], children: [targetId] });
  }

  state.visibleNodes.add(newId);
  invalidateParentIndex();
  invalidateCoupleMap();
  invalidateChildIndex();
  expandNode(targetId, true);
  recomputeVisibleNodes();
  state.visibleNodes.add(newId);

  // Record before rendering: `describe` needs the tree as it is now, and a
  // later edit could rename the target or move it.
  const OP = { child: 'add_child', partner: 'add_wife', parent: 'add_father' };
  const REL_AR = { son: 'ابن', daughter: 'ابنة', wife: 'زوجة', father: 'أب' };
  const relKey = document.getElementById('modal-relation').value;
  FTChangeLog.record({
    op: OP[rel.kind],
    target: targetId,
    targetName: targetPerson.name,
    id: newId,
    name: name,
    gender: rel.gender,
    generation: newGen,
    describe: `+ ${name} · ${REL_AR[relKey]} of ${targetPerson.name} (${targetId})`,
  });

  closeModal();
  render(true);

  const input = document.getElementById('search-input');
  renderSearchResults(input.value, document.getElementById('search-results'));
}

// =============================================================================
// DELETE — leaves only
// =============================================================================

// Two-click confirm rather than window.confirm(), which Safari can suppress
// silently — a suppressed confirm returns false, so the button would look dead
// exactly as CONNECT GITHUB did.
let _deleteArmedFor = null;
let _deleteTimer = null;

function resetDeleteArm() {
  _deleteArmedFor = null;
  if (_deleteTimer) { clearTimeout(_deleteTimer); _deleteTimer = null; }
  const btn = document.getElementById('btn-delete-person');
  if (btn) btn.classList.remove('danger');
  // showNodePanel relabels it, so ask for a refresh rather than guessing here.
  if (state.selectedNodeId) showNodePanel(state.selectedNodeId);
}

function requestDeletePerson(personId) {
  if (typeof FTPropose !== 'undefined' && !FTPropose.isOn()) return;
  if (previewIsLive()) return;
  if (!personId || !canDelete(personId)) return;

  const btn = document.getElementById('btn-delete-person');

  if (_deleteArmedFor !== personId) {
    _deleteArmedFor = personId;
    if (btn) { btn.textContent = tr('Confirm delete ✕','تأكيد الحذف ✕'); btn.classList.add('danger'); }
    if (_deleteTimer) clearTimeout(_deleteTimer);
    _deleteTimer = setTimeout(resetDeleteArm, 4000);
    return;
  }

  const person = state.people[personId];
  const name = person.name;

  FTChangeLog.pushUndo('delete ' + name);
  if (!deletePerson(personId)) { resetDeleteArm(); return; }

  FTChangeLog.record({
    op: 'delete_person',
    target: personId,
    name: name,
    describe: '− ' + name + ' (' + personId + ')',
  });

  _deleteArmedFor = null;
  if (_deleteTimer) { clearTimeout(_deleteTimer); _deleteTimer = null; }

  hideNodePanel();
  render(true);
  renderSearchResults(
    document.getElementById('search-input').value,
    document.getElementById('search-results'));
}

function startEditName(personId) {
  // render.js calls this on every name click, and index.html now loads this
  // file — so without this guard the public read-only view would let anyone
  // rename by clicking. Harmless to the site (edits are local) but wrong:
  // read-only must read as read-only. admin.html has no FTPropose, and there
  // editing is always on.
  if (typeof FTPropose !== 'undefined' && !FTPropose.isOn()) return;
  if (previewIsLive()) return;

  const person = state.people[personId];
  if (!person) return;

  // Find the node-group DOM element for this person
  const nodeEl = d3.select('#nodes-layer').selectAll('.node-group')
    .filter(d => d.id === personId)
    .node();
  if (!nodeEl) return;

  // Get screen position of the node
  const rect = nodeEl.getBoundingClientRect();
  const svgRect = document.getElementById('tree-svg').getBoundingClientRect();

  // Remove any existing editor
  const existing = document.getElementById('inline-name-editor');
  if (existing) existing.remove();

  const input = document.createElement('input');
  input.id = 'inline-name-editor'; input.dataset.person = personId;
  input.type = 'text';
  input.value = person.name; prepareNameField(input);
  input.style.left   = (rect.left - svgRect.left) + 'px';
  input.style.top    = (rect.top  - svgRect.top)  + 'px';
  input.style.width  = rect.width  + 'px';
  input.style.height = rect.height + 'px';

  document.getElementById('canvas-container').appendChild(input);
  input.focus();
  input.select();

  function commit() {
    const newName = input.value.trim();
    // A blur with the name unchanged is the common case — closing the editor
    // by clicking away. Only an actual change is worth a changelog line.
    //
    // The previewIsLive check removes a dependency on event ordering rather than
    // closing a live hole. Today the hazard is unreachable: starting a preview
    // requires a click, which blurs the input first, so commit() always lands
    // before the preview exists. But this closure pushes an undo snapshot, and a
    // snapshot pushed while a preview is live is exactly what made dismiss() pop
    // the wrong one — so it should not be safe by accident of timing. A keyboard
    // shortcut or an auto-preview would reopen it.
    if (newName && newName !== person.name && !previewIsLive()) {
      const oldName = person.name;
      FTChangeLog.pushUndo('rename ' + oldName);
      state.people[personId].name = newName;
      FTChangeLog.record({
        op: 'rename',
        target: personId,
        from: oldName,
        to: newName,
        describe: `~ ${personId}: ${oldName} → ${newName}`,
      });
      d3.select('#nodes-layer').selectAll('.node-group')
        .filter(d => d.id === personId)
        .select('.node-text')
        .call(setNodeLabel);
      // Refresh search list to reflect new name
      const searchInput = document.getElementById('search-input');
      renderSearchResults(searchInput.value.trim(), document.getElementById('search-results'));
    }
    input.remove();
  }

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter')  { e.preventDefault(); commit(); }
    if (e.key === 'Escape') { input.remove(); }
  });
  input.addEventListener('blur', commit);
}
