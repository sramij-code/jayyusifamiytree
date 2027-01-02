import { bindMenu, menuPreference } from "./preference.js";
import { existing, similar } from "./review.js";
import { db } from "./client.js";
const tid = new URLSearchParams(location.search).get("tree");
const proposal = new URLSearchParams(location.search).get("proposal");
if (tid) {
  const status = document.getElementById("sync"),
    retry = document.getElementById("retry"),
    back = document.getElementById("library");
  back.href = "./?manage=" + encodeURIComponent(tid);
  back.textContent = "← Tree & sharing";
  if (proposal !== null) {
    back.href += "#suggestions";
    back.textContent = "← Back to suggestions";
    document.body.classList.remove("propose-mode");
    document.getElementById("undo").hidden = true;
  }
  let revision,
    userId,
    pending,
    saving = false,
    stopped = false;
  const message = (text) => (status.textContent = text);
  function fitToolbar() {
    const bar = document.getElementById("propose-bar");
    new ResizeObserver(() => {
      document.getElementById("app").style.paddingTop = bar.offsetHeight + "px";
    }).observe(bar);
  }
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
  let lastCount = null;
  function showCount(count) {
    lastCount = count;
    const label = window.groveCloud.owner
      ? tr("Review suggestions", "مراجعة الاقتراحات")
      : tr("My suggestions", "اقتراحاتي");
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
    message(tr("Saving…", "جارٍ الحفظ…"));
    const doc = pending;
    try {
      const { data, error } = await rpc({ expected: revision, doc });
      if (error) throw error;
      revision = data.revision;
      if (pending === doc) pending = null;
      message(tr("Saved", "تم الحفظ"));
    } catch (error) {
      const conflict = error.message?.startsWith("Conflict");
      message(
        conflict
          ? tr(
              "Not saved · Newer version exists. Reload to discard edits.",
              "لم يتم الحفظ · توجد نسخة أحدث. أعد التحميل لتجاهل تعديلاتك.",
            )
          : error.code === "P0001"
            ? tr("Not saved · ", "لم يتم الحفظ · ") + error.message
            : tr(
                "Not saved · Check connection",
                "لم يتم الحفظ · تحقق من الاتصال",
              ),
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
    preview: proposal !== null,
    translateCount: () => showCount(lastCount),
    existing,
    similar,
    track(getTarget) {
      let last = null,
        next = 0,
        running = false,
        active = Date.now();
      const paint = (n) => {
        for (const el of document.querySelectorAll(".also-here")) {
          const label = n
            ? tr(
                n + (n === 1 ? " other person here" : " others here"),
                "آخرون هنا · " + n,
              )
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
            : tr(
                "Unable to send. Check your connection.",
                "تعذّر الإرسال. تحقق من الاتصال.",
              ),
        );
      refreshCount();
    },
    save(doc) {
      if (proposal === null && this.owner && !stopped) {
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
        this.bindMenu = (apply) => bindMenu(session.user, apply);
        const { data, error } = await family("open");
        if (error) throw error;
        if (stopped) return;
        revision = data.revision;
        document.getElementById("tree-mode").textContent = "> PRIVATE TREE";
        if (proposal !== null) {
          // Never enable owner editing, autosave or presence in an inspection view.
          const { data: details, error: readError } = await db.rpc(
            "grove_team",
            {
              action: "read",
              payload: { tree: tid },
            },
          );
          if (stopped) return;
          if (readError) throw readError;
          const item = details.suggestions.find((x) => x.id === proposal);
          if (
            !item ||
            item.status !== "Pending" ||
            item.stale ||
            !data.document ||
            details.revision !== revision
          ) {
            message(
              "This preview is no longer available. Return to suggestions for the latest status.",
            );
            return;
          }
          document.body.classList.add("review-preview");
          document.getElementById("tree-mode").textContent = "> PENDING CHANGE";
          configureLanguage(
            data.document.language,
            menuPreference(session.user),
          );
          this.translateStatus = () => {
            const description =
              item.kind === "ancestry"
                ? item.target +
                  " · " +
                  item.additions
                    .map((x, i) =>
                      x
                        ? (i ? tr("Mother", "الأم") : tr("Father", "الأب")) +
                          " · " +
                          x.name
                        : "",
                    )
                    .filter(Boolean)
                    .join(" + ")
                : item.kind === "parents"
                  ? item.target +
                    tr(" · Parents ", " · الوالدان ") +
                    item.other +
                    " + " +
                    item.name
                  : item.kind === "rename"
                    ? item.target + " → " + item.name
                    : item.name +
                      " · " +
                      tr(
                        item.kind,
                        { son: "ابن", daughter: "ابنة", wife: "زوجة" }[
                          item.kind
                        ],
                      ) +
                      tr(" of ", " ") +
                      item.target +
                      (item.other ? tr(" and ", " و") + item.other : "");
            message(
              tr("Pending · ", "قيد المراجعة · ") +
                description +
                tr(" · Read-only preview", " · معاينة فقط"),
            );
          };
          this.translateStatus();
          fitToolbar();
          ready(structuredClone(data.document), false, item);
          document.addEventListener("visibilitychange", () => {
            if (!document.hidden && !stopped) location.reload();
          });
          return;
        }
        this.ancestry = data.ancestry === true;
        this.owner = data.owner;
        if (data.owner) {
          back.textContent = "← Sharing & contributors";
          const note = document.createElement("p");
          note.id = "access-note";
          note.className = "modal-field";
          note.textContent =
            "Adding a relative doesn’t grant access. Use Sharing & contributors to invite them.";
          document.getElementById("modal-name").parentElement.after(note);
        }
        this.contributor = data.contributor;
        configureLanguage(
          data.document?.language,
          menuPreference(session.user),
        );
        this.translateStatus = () => {
          if (saving || pending || stopped) return;
          message(
            data.owner
              ? tr("Saved", "تم الحفظ")
              : data.contributor
                ? tr(
                    "Select a person to suggest changes",
                    "اختر شخصًا لاقتراح تعديل",
                  )
                : tr("View only", "للعرض فقط"),
          );
        };
        this.translateStatus();
        if (data.owner || data.contributor) {
          review.href = back.href + "#suggestions";
          back.after(review);
          showCount(null);
          refreshCount();
          document.addEventListener("visibilitychange", refreshCount);
          setInterval(refreshCount, 30000);
        }
        fitToolbar();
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
                message(
                  tr(
                    "Tree changed · Reload before sending",
                    "تغيّرت الشجرة · أعد التحميل قبل الإرسال",
                  ),
                );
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
