import { existing } from "./review.js";
import { db } from "./client.js";
const tid = new URLSearchParams(location.search).get("tree");
if (tid) {
  const status = document.getElementById("sync"),
    retry = document.getElementById("retry"),
    back = document.getElementById("library");
  back.href = "./?manage=" + encodeURIComponent(tid);
  back.textContent = "← Tree & sharing";
  let revision,
    userId,
    pending,
    saving = false,
    stopped = false;
  const message = (text) => (status.textContent = text);
  function leave() {
    stopped = true;
    document.body.replaceChildren(back);
    location.replace("./");
  }
  function unsaved() {
    return !stopped && (pending || saving);
  }
  window.addEventListener("beforeunload", (e) => {
    if (unsaved()) {
      e.preventDefault();
      e.returnValue = true;
    }
  });
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) location.reload();
  });
  const rpc = (payload = {}) =>
    db.rpc("grove_chart", { tree_id_arg: tid, ...payload });
  const family = (action, payload = {}) =>
    db.rpc("grove_family", { action, payload: { ...payload, tree: tid } });
  const review = document.createElement("a");
  review.id = "review-link";
  review.setAttribute("aria-live", "polite");
  let reviewVersion = 0;
  function showCount(count) {
    const label = window.groveCloud.owner
      ? "Review suggestions"
      : "My suggestions";
    review.textContent = label + (count == null ? "" : " (" + count + ")");
    review.classList.toggle("waiting", count > 0);
  }
  async function refreshCount() {
    if (stopped || document.hidden || !review.isConnected) return;
    const version = ++reviewVersion;
    // This endpoint filters suggestions to the requesting contributor.
    const { data, error } = await family("read");
    if (stopped || version !== reviewVersion) return;
    showCount(
      error
        ? null
        : data.suggestions.filter((x) => x.status === "Pending").length,
    );
  }
  async function flush() {
    if (saving || !pending || stopped) return;
    saving = true;
    retry.hidden = true;
    message("Saving…");
    const doc = pending;
    try {
      const { data, error } = await rpc({ expected: revision, doc });
      if (error) throw error;
      revision = data.revision;
      if (pending === doc) pending = null;
      message("Saved");
    } catch (error) {
      const conflict = error.message?.startsWith("Conflict");
      message(
        conflict
          ? "Not saved · Newer version exists. Reload to discard edits."
          : error.code === "P0001"
            ? "Not saved · " + error.message
            : "Not saved · Check connection",
      );
      retry.hidden = conflict;
      saving = false;
      return;
    }
    saving = false;
    if (pending) flush();
  }
  retry.onclick = flush;
  window.groveCloud = {
    owner: false,
    existing,
    track(getTarget) {
      let last = null,
        next = 0,
        running = false,
        active = Date.now();
      const paint = (n) => {
        for (const el of document.querySelectorAll(".also-here")) {
          const label = n
            ? n + (n === 1 ? " other person here" : " others here")
            : "";
          if (el.textContent !== label) el.textContent = label;
          el.hidden = !n;
        }
      };
      let count = 0;
      const target = () =>
        document.hidden || Date.now() - active > 120000 ? null : getTarget();
      async function tick() {
        if (stopped || running) return;
        const id = target();
        if (id === last && (!id || Date.now() < next)) {
          paint(count);
          return;
        }
        running = true;
        if (id !== last) paint(0);
        try {
          const { data, error } = await db.rpc("grove_team", {
            action: "presence",
            payload: { tree: tid, target: id },
          });
          last = id;
          next = Date.now() + 8000;
          count = error ? 0 : data;
          if (!stopped) paint(target() === id ? count : 0);
        } catch {
          paint(0);
        } finally {
          running = false;
        }
      }
      for (const name of ["pointerdown", "keydown", "input"])
        document.addEventListener(name, () => {
          active = Date.now();
        });
      document.addEventListener("visibilitychange", () => {
        active = Date.now();
        next = 0;
        tick();
      });
      setInterval(tick, 800);
      tick();
    },
    async suggest(payload) {
      if (!this.contributor || stopped)
        throw Error("Contributor access required");
      const { error } = await family("suggest", { ...payload, revision });
      if (error)
        throw Error(
          error.code === "P0001"
            ? error.message
            : "Unable to send. Check your connection.",
        );
      refreshCount();
    },
    save(doc) {
      if (this.owner && !stopped) {
        pending = structuredClone(doc);
        flush();
      }
    },
    async open(ready) {
      message("Loading…");
      if (!db) {
        message("Sign in to open a saved tree");
        return;
      }
      db.auth.onAuthStateChange((event, s) => {
        if (event === "SIGNED_OUT" || (userId && s?.user.id !== userId))
          leave();
      });
      try {
        const {
          data: { session },
        } = await db.auth.getSession();
        if (!session) return leave();
        userId = session.user.id;
        const { data, error } = await family("open");
        if (error) throw error;
        if (stopped) return;
        revision = data.revision;
        this.owner = data.owner;
        if (data.owner) {
          back.textContent = "← Sharing & contributors";
          const note = document.createElement("p");
          note.dir = "ltr";
          note.className = "modal-field";
          note.textContent =
            "Adding a relative doesn’t grant access. Use Sharing & contributors to invite them.";
          document.getElementById("modal-name").parentElement.after(note);
        }
        this.contributor = data.contributor;
        message(
          data.owner
            ? "Saved"
            : data.contributor
              ? "Select a person to suggest changes"
              : "View only",
        );
        if (data.owner || data.contributor) {
          review.href = back.href + "#suggestions";
          back.after(review);
          showCount(null);
          refreshCount();
          document.addEventListener("visibilitychange", refreshCount);
          setInterval(refreshCount, 30000);
          const bar = document.getElementById("propose-bar");
          new ResizeObserver(() => {
            document.getElementById("app").style.paddingTop =
              bar.offsetHeight + "px";
          }).observe(bar);
        }
        ready(data.document, data.owner);
        if (!data.owner) {
          const refresh = async () => {
            if (document.hidden || stopped) return;
            const { data, error } = await family("open");
            if (error) return leave();
            if (
              data.revision !== revision ||
              data.contributor !== this.contributor
            ) {
              if (document.querySelector("#suggestion[open]"))
                message("Tree changed · Reload before sending");
              else location.reload();
            }
          };
          document.addEventListener("visibilitychange", refresh);
          setInterval(refresh, 60000);
        }
      } catch {
        message("Unable to open tree · Check access or reload");
      }
    },
  };
}
