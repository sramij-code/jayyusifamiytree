import { warnings } from "./review.js";
import { db } from "./client.js";
const $ = (id) => document.getElementById(id),
  main = $("main");
const esc = (x) =>
  String(x).replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
const button = (action, title, value = "", cls = "") =>
  `<button dir="auto" class="${cls}" data-act="${action}" value="${esc(value)}">${esc(title)}</button>`;
const form = (act, label, submit, type = "text", value = "") =>
  `<form data-act="${act}"><label>${label}<input dir="auto" type="${type}" name="${type === "email" ? "email" : "name"}" value="${esc(value)}" maxlength="${type === "email" ? 254 : 100}" required></label><button dir="auto" class="primary">${submit}</button></form>`;
let user,
  trees = [],
  tree,
  data,
  selected,
  busy = false,
  epoch = 0;
async function api(action, payload = {}) {
  const stamp = epoch;
  const r = await db.rpc(
    ["delete_tree", "rename_tree", "duplicate_tree"].includes(action)
      ? "grove_manage"
      : ["read", "undo_decision"].includes(action)
        ? "grove_decision"
        : action === "resend"
          ? "grove_mail"
          : ["approve", "restore"].includes(action)
            ? "grove_team"
            : ["list", "invite", "decline", "withdraw"].includes(action)
              ? "grove_family"
              : "grove_api",
    { action, payload },
  );
  if (stamp !== epoch) throw Error("Session changed");
  if (r.error)
    throw Error(
      r.error.code === "P0001"
        ? r.error.message
        : "Request failed. Check your connection and entries, then refresh.",
    );
  return r.data;
}
const destinationKey = "grove-email-destination";
const validDestination = (value) =>
  /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(value || "");
function landing() {
  epoch++;
  user = tree = data = selected = null;
  trees = [];
  $("session").innerHTML = "";
  $("account").textContent = "";
  main.innerHTML = `<section class="hero"><article><small>FAMILY TREES</small><h1>A place for every generation.</h1><p>Build a connected family tree. Search in Arabic or English, zoom in and explore each branch.</p>
 ${db && sessionStorage.getItem(destinationKey) ? "<p>Sign in with the Google account that received your Grove email.</p>" : ""}
 ${db ? button("login", "Continue with Google", "", "primary") + "<p>Sign in to save your interactive trees and invite family.</p>" : ""}<p>Interactive preview · Changes disappear on exit or reload.</p> ${button("build", db ? "Try without saving" : "Build a free tree", "", "primary")} ${button("explore", "Explore a sample tree")}</article>
 <div class="illustration" role="img" aria-label="Sample family tree. Yousef and Layla have three children, Omar, Sami and Maryam. Omar’s children are Khaled and Sara. Sami’s son is Adam. Khaled’s daughter is Nour.">
   <div class="branches">
     <svg aria-hidden="true" viewBox="0 0 400 400" preserveAspectRatio="none">
       <path d="M150 50H250 M200 50V100 M100 150V100H350V150 M250 100V250 M100 150V200 M50 350V200H150V250"/>
       <circle cx="200" cy="50" r="4"/>
     </svg>
     <span>Yousef<b lang="ar">يوسف</b></span>
     <span>Layla<b lang="ar">ليلى</b></span>
     <span>Omar<b lang="ar">عمر</b></span>
     <span>Sami<b lang="ar">سامي</b></span>
     <span>Maryam<b lang="ar">مريم</b></span>
     <span>Khaled<b lang="ar">خالد</b></span>
     <span>Sara<b lang="ar">سارة</b></span>
     <span>Adam<b lang="ar">آدم</b></span>
     <span>Nour<b lang="ar">نور</b></span>
   </div>
 </div></section>`;
}
async function home(id) {
  tree = data = null;
  main.innerHTML = "<p>Loading…</p>";
  $("account").textContent = user.email + " · Free";
  $("session").innerHTML = button("exit", "Sign out");
  trees = await api("list");
  const destination = sessionStorage.getItem(destinationKey);
  if (validDestination(destination)) {
    sessionStorage.removeItem(destinationKey);
    const entry = trees.find((t) => t.id === destination);
    if (entry?.role === "invited") {
      main.innerHTML = `<section><small>FAMILY TREE INVITATION</small><h1 dir="auto">${esc(entry.title)}</h1>
        <p>Signed in as ${esc(user.email)}. ${entry.contributor ? "As a contributor, you can suggest changes for the owner to approve." : "As a viewer, you can explore this tree."}</p>
        <div class="cards">${button("accept", "Accept invitation", entry.id, "primary")} ${button("home", "Back to my trees")}</div></section>`;
      return;
    }
    if (entry) id = entry.id;
    else
      $("error").textContent =
        "This link is unavailable for this account. Check the invited Google address or ask the owner for a new invitation.";
  }
  if (id && trees.some((t) => t.id === id)) {
    tree = trees.find((t) => t.id === id);
    data = await api("read", { tree: id });
    render();
    if (location.hash === "#suggestions") $("suggestions")?.focus();
    return;
  }
  if (location.search.includes("manage="))
    history.replaceState(null, "", location.pathname);
  const mine = trees.filter((t) => t.role === "owner");
  const shared = trees.filter((t) => t.role !== "owner");
  const full = mine.length >= 3;
  main.innerHTML = `<small>YOUR LIBRARY</small><h1>My trees</h1>
  <p>Free plan · ${mine.length} of 3 trees used. Shared trees don’t count.</p>
  <div class="tree-grid">${mine
    .map(
      (t) => `<section class="tree-card"><h3 dir="auto">${esc(t.title)}</h3>
  ${t.pending ? button("open", "Review suggestions (" + t.pending + ")", t.id, "primary") : ""}
  <div class="cards">${button("open", "Open & manage", t.id, "primary")} ${button("access", "Contributors & viewers", t.id)}</div>
  <div>${button("rename_tree", "Rename", t.id)} ${full ? "<button disabled>Duplicate</button>" : button("duplicate_tree", "Duplicate", t.id)} ${button("delete_tree", "Delete", t.id, "danger")}</div></section>`,
    )
    .join("")}</div>
  <section>${full ? "You’ve reached the free limit. Remove a tree to create or duplicate another." : form("create", "New tree name", "Create tree")}</section>
  ${shared.length ? `<h3>Shared with me</h3><div class="cards">${shared.map((t) => button(t.role === "invited" ? "accept" : "open", t.title + " · " + (t.contributor ? "Contributor" : "View only") + (t.role === "invited" ? " · Accept invitation" : ""), t.id)).join("")}</div>` : ""}
  <p id="notice" role="status"></p>`;
}
async function manage(action, id) {
  const target = trees.find((t) => t.id === id && t.role === "owner");
  if (!target) return;
  const details = await api("read", { tree: id });
  const deleting = action === "delete_tree",
    copy = action === "duplicate_tree";
  const title = deleting
    ? "Delete tree"
    : copy
      ? "Duplicate tree"
      : "Rename tree";
  const dialog = document.createElement("dialog");
  dialog.setAttribute("aria-labelledby", "manage-title");
  dialog.innerHTML = `<h3 id="manage-title">${title}</h3><p><bdi>${esc(target.title)}</bdi></p>
 <p>${deleting ? "This permanently deletes everyone and every relationship in this tree, including all viewer access. This cannot be undone." : copy ? "The copy is private. It includes saved people and relationships, without any invitations or viewers." : "Viewers will see the new name."}</p>
 <form><label>${deleting ? "Type the exact tree name to confirm" : copy ? "Name for the copy" : "New tree name"}<input required maxlength="100" dir="auto"></label>
 <p role="alert"></p><div><button type="button">Cancel</button> <button class="${deleting ? "danger" : "primary"}">${title}</button></div></form>`;
  main.append(dialog);
  const input = dialog.querySelector("input");
  input.value = deleting
    ? ""
    : copy
      ? "Copy of " + Array.from(target.title).slice(0, 42).join("")
      : target.title;
  const submit = dialog.querySelector("button:last-child");
  const validate = () =>
    (submit.disabled = deleting
      ? input.value !== target.title
      : !input.value.trim());
  input.oninput = validate;
  validate();
  const cancel = dialog.querySelector("button");
  cancel.onclick = () => dialog.close();
  dialog.onclose = () => dialog.remove();
  dialog.onsubmit = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (submit.disabled || busy) return;
    busy = true;
    cancel.disabled = submit.disabled = input.disabled = true;
    dialog.oncancel = (e) => e.preventDefault();
    try {
      await api(action, {
        tree: id,
        revision: details.revision,
        name: deleting ? input.value : input.value.trim(),
      });
      dialog.close();
      await home();
      $("notice").textContent = deleting
        ? "Tree deleted."
        : copy
          ? "Private copy created."
          : "Tree renamed.";
    } catch (err) {
      if (dialog.isConnected) {
        dialog.querySelector("[role=alert]").textContent = err.message;
        cancel.disabled = input.disabled = false;
        dialog.oncancel = null;
        validate();
      } else $("error").textContent = err.message;
    } finally {
      busy = false;
    }
  };
  dialog.showModal();
  input.select();
}
const when = (time) => esc(new Date(time).toLocaleString());
function historyPanel() {
  const { versions, activity } = data;
  return `<section class="timeline">
 <h3>History & recovery</h3>
 <details id="versions"><summary>Previous versions (${versions.length})</summary>
 <p>Up to 10 previous charts are kept. Restoring changes people and relationships for everyone. Tree access and the tree name stay the same.</p>
 ${versions.map((v) => `<div class="change cards"><div>Version ${v.revision} · ${v.size === 1 ? "1 person" : v.size + " people"}<br>Before <bdi>${esc(v.change)}</bdi><br><small>Replaced ${when(v.time)}</small></div>${button("restore", "Restore", v.revision)}</div>`).join("") || "Previous versions will appear after your next edit."}</details>
 <details><summary>Recent activity (${activity.length})</summary>
 <p>Last 200 events · Visible only to you</p>
 ${activity.map((e) => `<div class="change"><small>${when(e.time)} · ${esc(e.actor)}</small><p dir="auto">${esc(e.details)}</p></div>`).join("")}</details></section>`;
}
function suggestions() {
  const { suggestions: items, owner } = data;
  const pending = items.filter((x) => x.status === "Pending");
  function undoButton(x) {
    if (!owner) return "";
    if (x.undo)
      return button(
        "undo_decision",
        x.status === "Approved" ? "Undo approval" : "Undo decline",
        x.id,
      );
    return x.status === "Approved"
      ? "<p>Undo unavailable. Only the latest chart change can be reversed here, and it needs a saved approval version.</p>"
      : "";
  }
  function card(x) {
    const target = `<bdi>${esc(x.target)}</bdi>`;
    const name = `<bdi>${esc(x.name)}</bdi>`;
    const change =
      x.kind === "parents"
        ? `Change parents of ${target} from <bdi>${esc(x.other)}</bdi> + <bdi>${esc(x.previous || "Unknown")}</bdi> to <bdi>${esc(x.other)}</bdi> + ${name}`
        : x.kind === "rename"
          ? `Rename ${target} to ${name}`
          : `Add ${name} as ${x.kind} of ${target}${x.other ? " and <bdi>" + esc(x.other) + "</bdi>" : ""}`;
    const alerts =
      x.status === "Pending" ? warnings(data.document, pending, x) : [];
    return `<div class="change"><small>${x.status}${owner ? " · " + esc(x.email) : ""}</small>
   <div class="stamp">${x.decided ? "Decision · " + when(x.decided) : "Submitted · " + when(x.created)}</div>
   <h3>${change}</h3>${alerts.map((w) => `<p class="caution" dir="auto">${esc(w)}</p>`).join("")}${x.note ? "<p dir='auto'>" + esc(x.note) + "</p>" : ""}
   ${
     x.status !== "Pending"
       ? undoButton(x)
       : `<div class="cards">
     ${x.stale ? "" : `<a href="tree.html?tree=${encodeURIComponent(tree.id)}&proposal=${encodeURIComponent(x.id)}">Preview change</a>`}
     ${owner ? (x.stale ? "" : button("approve", "Approve", x.id, "primary")) + button("decline", "Decline", x.id) : button("withdraw", "Withdraw", x.id)}
   </div>`
   }</div>`;
  }
  const history = items
    .filter((x) => x.status !== "Pending")
    .sort(
      (a, b) =>
        Date.parse(b.decided || b.created) - Date.parse(a.decided || a.created),
    );
  return `<section class="review" id="suggestions" tabindex="-1"><div class="cards"><h3>${owner ? "Review suggestions" : "My suggestions"} (${pending.length})</h3>${button("open", "Refresh", tree.id)}</div>
 <p>${owner ? "Approval updates the tree for everyone. Open Recent decisions to undo a decline or the latest eligible approval." : "Select a person in the interactive tree and choose Suggest change. You can have up to 10 pending suggestions. Pending changes appear here until approved. Only approved changes appear on the tree."}</p>
 ${pending.map(card).join("")}
 ${history.length ? `<details><summary>Recent decisions</summary>${history.map(card).join("")}</details>` : ""}</section>`;
}
function sendOptions(x) {
  if (x.status !== "Pending") return "";
  const link = new URL("./?grove=" + tree.id, location.href).href;
  const body =
    "You’ve been invited to join a family tree on Grove as a " +
    x.role.toLowerCase() +
    ". Sign in with the invited Google account and choose Accept invitation.\n\n" +
    link +
    "\n\nThis invitation expires " +
    new Date(x.expires).toLocaleString() +
    ".";
  const compose = /^[^@,;:?%\s]+@[^@,;:?%\s]+$/.test(x.email)
    ? `<a href="mailto:${esc(encodeURIComponent(x.email).replace("%40", "@"))}?subject=Grove%20family%20tree%20invitation&amp;body=${esc(encodeURIComponent(body))}">Compose email</a>`
    : "";
  const resend =
    data.mailEnabled && !["Queued", "Sending"].includes(x.delivery)
      ? button(
          "resend",
          x.delivery === "Not sent" ? "Send email" : "Resend invitation",
          x.email,
        )
      : "";
  return `<div class="mail-state">Email · ${esc(x.delivery)}<br>Expires ${when(x.expires)}</div><div class="cards">${resend} ${compose}</div>`;
}
function roster(shares) {
  const count = (n, word) => n + " " + word + (n === 1 ? "" : "s");
  const active = shares.filter((x) => x.status === "Accepted");
  const contributors = active.filter((x) => x.role === "Contributor").length;
  const waiting = shares.filter((x) => x.status === "Pending").length;
  const expired = shares.length - active.length - waiting;
  return `<p class="access-count">${count(contributors, "contributor")} · ${count(active.length - contributors, "viewer")} · ${waiting} pending${expired ? " · " + expired + " expired" : ""}</p>
 ${
   shares.length
     ? `<ul class="members">${shares
         .map(
           (x) => `<li class="cards">
 <div><bdi>${esc(x.email)}</bdi><div class="member-role">${esc(x.role)} · <span class="badge ${x.status.toLowerCase()}">${esc(x.status)}</span></div>${sendOptions(x)}</div>
 ${button("revoke", "Revoke", x.email)}</li>`,
         )
         .join("")}</ul>`
     : "<p>Only you have access. Adding someone to the family tree doesn’t invite them to contribute.</p>"
 }
 ${waiting ? "<p>Pending invitations don’t grant access until the recipient accepts.</p>" : ""}
 ${expired ? "<p>Revoke an expired invitation to invite that email again.</p>" : ""}`;
}
function sharing(shares) {
  const link = new URL("./?grove=" + tree.id, location.href).href;
  return `<section class="sharing" id="access" tabindex="-1" aria-labelledby="access-title">
 <div class="cards"><h3 id="access-title">Contributors & viewers</h3>${button("refresh-access", "Refresh access")}</div>
 <div id="members" aria-live="polite">${roster(shares)}</div>
 <div class="change"><h4>Invite a family member</h4>
 <p>Both roles can see the entire tree. Contributors can suggest changes for your approval. Viewers can only browse.</p>
 <form data-act="invite"><label>Google email<input name="email" type="email" maxlength="254" required></label>
 <label>Access<select name="role"><option value="viewer">Viewer</option><option value="contributor">Contributor</option></select></label>
 <button class="primary">Invite</button></form>
 <p id="access-message" role="status"></p>
 <p>${data.mailEnabled ? "Grove queues invitation emails automatically. Use Refresh access to check delivery." : "Automatic email is off. Choose Compose email and send it from your mail app, or copy the link."} Your relative has seven days to sign in with the invited Google account and accept.</p>
 <div class="cards"><a href="${esc(link)}">${esc(link)}</a> ${button("copy", "Copy link")}</div></div></section>`;
}
function render() {
  const { owner, people, links, shares } = data;
  if (!people.length) {
    main.innerHTML = `${button("home", "← All trees")}
    <h1 dir="auto">${esc(tree.title)}</h1>
    <p>${owner ? "Owner · You’re the admin for this tree. You manage access and review changes." : data.contributor ? "Contributor · Owner approval required" : "Shared with you · View only"}</p>
    ${button("chart", "Open interactive tree", tree.id, "primary")}
    <p id="notice" role="status"></p>
    ${owner || data.contributor ? suggestions() : ""}${owner ? sharing(shares) : ""}${owner ? historyPanel() : ""}`;
    return;
  }
  const person = people.find((x) => x.id === selected) || people[0];
  selected = person?.id;
  const name = (id) => people.find((x) => x.id === id)?.name;
  const node = (id) => button("select", name(id), id, "person");
  function row(parent) {
    const ids = links
      .filter((l) => l[parent ? 1 : 0] === selected)
      .map((l) => l[parent ? 0 : 1]);
    const options = people.filter(
      (x) => x.id !== selected && !ids.includes(x.id),
    );
    return `<div class="row"><small>${parent ? "PARENTS" : "CHILDREN"}</small><div>${ids.map((id) => "<span>" + node(id) + (owner ? button(parent ? "detach" : "unlink", "Unlink", id) : "") + "</span>").join("") || "<p>None linked yet</p>"}</div>
 ${owner && options.length ? `<form data-act="${parent ? "parent" : "link"}"><select aria-label="Choose a ${parent ? "parent" : "child"}" name="other" required><option value="">Choose a person</option>${options.map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join("")}</select><button>Link ${parent ? "parent" : "child"}</button></form>` : ""}</div>`;
  }
  main.innerHTML = `${button("home", "← All trees")} ${button("open", "Refresh", tree.id)}
 <h1 dir="auto">${esc(tree.title)}</h1><p>${people.length} people · ${owner ? "Owner" : "View only"}</p>
 <div class="workspace"><aside>${owner ? form("add", "Person’s name", "Add") : ""}
 <label>Find a person<input id="search" type="search" dir="auto"></label>
 <div id="list">${people.map((x) => button("select", x.name, x.id, x.id === selected ? "active" : "")).join("")}</div></aside>
 <section class="chart">${person ? row(true) + '<h2 dir="auto">' + esc(person.name) + "</h2>" + row(false) : "<h2>Start with yourself</h2><p>Add a person, then add a relative and link them.</p>"}</section></div>
 ${owner && person ? `<details><summary>Edit selected person</summary>${form("rename", "Name", "Save", "text", person.name)}${button("remove", "Remove person")}</details>` : ""}
 ${owner ? `<details id="access"><summary>Viewers (${shares.length})</summary><p>Invite a viewer by their Google email. Send them this site address yourself. They have seven days to sign in and accept. Viewers can see everyone in this tree.</p>${form("invite", "Google email", "Invite", "email")}${shares.map((x) => "<p>" + esc(x.email) + " · " + x.status + " " + button("revoke", "Revoke", x.email) + "</p>").join("")}</details>` : ""}`;
  if ($("search"))
    $("search").oninput = (e) => {
      for (const item of $("list").children)
        item.hidden = !item.textContent
          .toLowerCase()
          .includes(e.target.value.toLowerCase());
    };
}
async function run(a, v, p = {}) {
  if (busy) return;
  busy = true;
  $("error").textContent = "";
  try {
    if (a === "access") {
      await home(v);
      const section = $("access");
      if (section) {
        if (section.tagName === "DETAILS") section.open = true;
        section.focus();
        section.scrollIntoView();
      }
      return;
    }
    if (a === "refresh-access") {
      const latest = await api("read", { tree: tree.id });
      if (!latest.owner) return await home();
      data.shares = latest.shares;
      updateReview(latest);
      data.mailEnabled = latest.mailEnabled;
      $("members").innerHTML = roster(latest.shares);
      $("access-message").textContent = "Access list refreshed.";
      return;
    }
    if (a === "invite" && $("access-message")) {
      const entry = data.shares.find(
        (x) => x.email === p.email.trim().toLowerCase(),
      );
      if (entry) {
        $("access-message").textContent =
          entry.email +
          " is already listed as " +
          entry.role +
          " · " +
          entry.status +
          ".";
        $("members").scrollIntoView({ block: "nearest" });
        return;
      }
    }
    if (a === "copy") {
      await navigator.clipboard.writeText(
        new URL("./?grove=" + tree.id, location.href).href,
      );
      $("access-message").textContent = "Link copied.";
      return;
    }
    if (a === "chart")
      return location.assign("tree.html?tree=" + encodeURIComponent(v));
    if (a === "login") {
      const settings = await fetch(GROVE_URL + "/auth/v1/settings", {
        headers: { apikey: GROVE_KEY },
      });
      if (!settings.ok || !(await settings.json()).external?.google)
        throw Error(
          "Google sign-in is unavailable. You can still explore a temporary tree.",
        );
      const { error } = await db.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: new URL("./", location.href).href },
      });
      if (error) throw error;
      return;
    }
    if (a === "exit") {
      const { error } = await db.auth.signOut({ scope: "local" });
      if (error) throw error;
      return landing();
    }
    if (a === "build" || a === "explore")
      return location.assign(a === "build" ? "tree.html?new" : "tree.html");
    if (["delete_tree", "rename_tree", "duplicate_tree"].includes(a))
      return await manage(a, v);
    if (a === "home" || a === "open") return await home(v);
    if (a === "select") {
      selected = v;
      render();
      return;
    }
    if (
      a === "remove" &&
      !confirm("Remove this person and all their connections?")
    )
      return;
    if (p.name !== undefined && !(p.name = p.name.trim()))
      throw Error("Enter a name");
    const args = {
      tree: tree?.id,
      revision: data?.revision,
      person: selected,
      ...p,
    };
    if (a === "undo_decision") {
      const item = data.suggestions.find((x) => x.id === v);
      if (!item?.undo || !data.owner) return;
      if (
        item.status === "Approved" &&
        !confirm(
          "Undo approval for " +
            item.name +
            "? This reverses the approved change for everyone and returns the suggestion to Pending.",
        )
      )
        return;
      args.suggestion = v;
      args.decision = item.undo;
    }
    if (a === "restore") {
      if (
        !confirm(
          "Restore chart version " +
            v +
            " for everyone? Your current chart will be saved as a previous version. Pending suggestions will need to be resubmitted.",
        )
      )
        return;
      args.version = Number(v);
    }
    if (a === "approve") {
      const items = data.suggestions.filter((x) => x.status === "Pending");
      const item = items.find((x) => x.id === v);
      if (!item || item.stale) return;
      const alerts = warnings(data.document, items, item);
      if (
        alerts.length &&
        !confirm(alerts.join("\n") + "\nApprove this change anyway?")
      )
        return;
      args.queue = items.map((x) => x.id).sort();
    }
    if (a === "resend") {
      if (
        !confirm(
          "Email the pending invitation to " +
            v +
            "? Its expiry date stays the same.",
        )
      )
        return;
      args.email = v;
    }
    if (a === "accept") args.tree = v;
    if (["approve", "decline", "withdraw"].includes(a)) args.suggestion = v;
    if (a === "revoke") {
      if (
        data.shares.find((x) => x.email === v)?.role === "Contributor" &&
        !confirm(
          "Remove access for " +
            v +
            " and clear their suggestions? Approved changes and owner activity logs will stay.",
        )
      )
        return;
      args.email = v;
    }
    if (a === "unlink") args.other = v;
    if (a === "parent" || a === "detach") {
      args.person = v || p.other;
      args.other = selected;
      a = a === "parent" ? "link" : "unlink";
    }
    const id = await api(a, args);
    if (a === "create")
      return location.assign("tree.html?tree=" + encodeURIComponent(id));
    await home(id);
    if (a === "invite" && $("access-message")) {
      const entry = data.shares.find(
        (x) => x.email === p.email.trim().toLowerCase(),
      );
      $("access-message").textContent = entry
        ? "Invitation saved for " +
          entry.email +
          " · " +
          entry.role +
          " · " +
          entry.status +
          (entry.delivery === "Queued"
            ? ". Email queued."
            : ". Email not sent. Use Compose email or copy the link.")
        : "Refresh access to verify the invitation.";
      $("members").scrollIntoView({ block: "nearest" });
      return;
    }
    if ($("notice"))
      $("notice").textContent =
        {
          invite: "Invitation saved. Check access for the status.",
          resend: "Invitation email queued. Refresh access to check delivery.",
          restore: "Chart restored. Refresh any other open charts.",
          approve: "Approved and added to the tree.",
          decline: "Suggestion declined.",
          undo_decision: "Decision undone. The suggestion is pending again.",
          withdraw: "Suggestion withdrawn.",
          revoke: "Access removed.",
        }[a] || "";
    if (["approve", "decline"].includes(a) && $("notice")) {
      const item = data.suggestions.find((x) => x.id === v);
      if (item?.undo)
        $("notice").insertAdjacentHTML(
          "afterend",
          button("undo_decision", "Undo", v),
        );
    }
    if (["approve", "decline", "undo_decision"].includes(a))
      $("notice")?.scrollIntoView({ block: "nearest" });
  } catch (e) {
    if (
      ["invite", "resend", "refresh-access", "copy"].includes(a) &&
      $("access-message")
    )
      $("access-message").textContent = e.message;
    else $("error").textContent = e.message;
    if (!data && user)
      main.innerHTML =
        button("home", "Retry loading trees") + " " + button("exit", "Exit");
  } finally {
    busy = false;
  }
}
document.onclick = (e) => {
  const b = e.target.closest("button[data-act]");
  if (b) run(b.dataset.act, b.value);
};
document.onsubmit = (e) => {
  e.preventDefault();
  run(e.target.dataset.act, "", Object.fromEntries(new FormData(e.target)));
};
function updateReview(latest) {
  const panel = $("suggestions");
  if (!panel || !latest.owner) return;
  if (data.revision !== latest.revision) {
    $("notice").textContent =
      "The tree changed. Refresh suggestions before reviewing.";
    return;
  }
  if (JSON.stringify(data.suggestions) === JSON.stringify(latest.suggestions))
    return;
  const expanded = panel.querySelector("details")?.open;
  data.suggestions = latest.suggestions;
  data.document = latest.document;
  panel.outerHTML = suggestions();
  const history = $("suggestions").querySelector("details");
  if (history && expanded) history.open = true;
}
async function refreshReview() {
  if (document.hidden || !user || !tree || !data || busy || !$("suggestions"))
    return;
  if (!data.owner) return run("open", tree.id);
  // Keep unfinished invites intact when returning to the owner dashboard.
  const current = data;
  try {
    const latest = await api("read", { tree: tree.id });
    if (current === data && !busy) updateReview(latest);
  } catch {
    if (current === data && !busy)
      $("notice").textContent = "Unable to refresh suggestions. Try Refresh.";
  }
}
document.addEventListener("visibilitychange", () => {
  if (data?.owner) refreshReview();
  else if (!document.hidden && user && tree && data && !busy)
    run("open", tree.id);
});
if (db) {
  db.auth.onAuthStateChange((event, s) => {
    if (event === "SIGNED_OUT" || (user && user.id !== s?.user.id)) landing();
  });
  restoreSession();
} else landing();

async function restoreSession() {
  main.innerHTML = "<p>Checking your session…</p>";
  const params = new URLSearchParams(location.search);
  const hash = new URLSearchParams(location.hash.slice(1));
  const code = params.get("code");
  const destination = params.get("grove");
  if (validDestination(destination)) {
    sessionStorage.setItem(destinationKey, destination);
    history.replaceState(null, "", location.pathname);
  } else if (!code && !params.has("error") && !hash.has("error")) {
    sessionStorage.removeItem(destinationKey);
  }
  const cancelled = params.has("error") || hash.has("error");
  if (code || cancelled) history.replaceState(null, "", location.pathname);
  try {
    if (cancelled) throw Error();
    const {
      data: { session },
      error,
    } = code
      ? await db.auth.exchangeCodeForSession(code)
      : await db.auth.getSession();
    if (error || (!session && code)) throw Error();

    if (session) {
      user = session.user;
      run("home", params.get("manage"));
    } else {
      landing();
    }
  } catch {
    landing();
    $("error").textContent = cancelled
      ? "Google sign-in was cancelled. You can try again."
      : "Sign-in failed. Start again in this tab.";
  }
}
