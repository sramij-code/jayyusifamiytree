import assert from "node:assert/strict";
import { db, login, call } from "./fixture.mjs";
import { similar, warnings } from "./review.js";
assert.ok(similar("لَيْلَى", "ليلى"));
assert.ok(similar("Laila", "Layla"));
assert.ok(!similar("Omar", "Maya"));
await login(1);
const tree = await call("create", { name: "Shared" });
const rpc = async (f, action, p = {}) =>
  (
    await db.query("select public." + f + "($1,$2) as result", [
      action,
      JSON.stringify({ tree, ...p }),
    ])
  ).rows[0].result;
const team = (a, p) => rpc("grove_team", a, p);
const family = (a, p) => rpc("grove_family", a, p);
const save = (rev, name) =>
  db.query("select public.grove_chart($1,$2,$3)", [
    tree,
    rev,
    {
      people: { p1: { id: "p1", generation: 0, gender: "male", name } },
      partnerships: [],
    },
  ]);
await save(0, "A");
for (const [user, email, rev] of [
  [2, "b@example.org", 1],
  [5, "e@example.org", 2],
]) {
  await login(1);
  await family("invite", { revision: rev, email, role: "contributor" });
  await login(user);
  await call("accept", { tree });
}
const target = "p1";
const suggest = (name) =>
  family("suggest", { target, revision: 3, kind: "son", name });
await suggest("Khaled");
await team("presence", { target });
await login(2);
assert.equal(await team("presence", { target }), 1);
await suggest("Khalid");
const mine = await team("read");
assert.equal(mine.suggestions.length, 1);
for (const key of ["activity", "versions", "document"])
  assert.ok(!(key in mine));
await assert.rejects(
  team("restore", { version: 1, revision: 3 }),
  /Access denied/,
);
await assert.rejects(
  team("approve", { suggestion: mine.suggestions[0].id }),
  /Access denied/,
);
await assert.rejects(
  db.query("select * from grove.activity"),
  /permission denied/,
);
await login(1);
let r = await team("read");
const queue = r.suggestions.map((x) => x.id).sort();
assert.equal(queue.length, 2);
assert.ok(warnings(r.document, r.suggestions, r.suggestions[0]).length);
const approval = { queue, revision: 3, suggestion: queue[0] };
await assert.rejects(
  team("approve", { ...approval, queue: queue.slice(1) }),
  /Refresh/,
);
await team("approve", approval);
await assert.rejects(team("approve", approval), /Tree changed/);
r = await team("read");
assert.equal(r.versions.length, 1);
assert.ok(
  r.activity.some(
    (x) => x.actor === "e@example.org" && x.details.includes("Khaled"),
  ),
);
assert.ok(
  r.activity.some(
    (x) => x.actor === "a@example.org" && x.details.includes("Approved"),
  ),
);
await assert.rejects(
  team("restore", { revision: 3, version: 3 }),
  /Tree changed/,
);
const decisions = (action, p) => rpc("grove_decision", action, p);
const approved = (await decisions("read")).suggestions.find(
  (x) => x.id === queue[0],
);
assert.ok(approved.undo);
const undo = { revision: 4, suggestion: approved.id, decision: approved.undo };
await login(2);
assert.ok((await decisions("read")).suggestions.every((x) => !x.undo));
await assert.rejects(decisions("undo_decision", undo), /Access denied/);
await login(1);
await assert.rejects(
  decisions("undo_decision", { ...undo, revision: 3 }),
  /Tree changed/,
);
await team("restore", { revision: 4, version: 3 });
await assert.rejects(
  decisions("undo_decision", { ...undo, revision: 5 }),
  /later changes/,
);
assert.equal(
  (await decisions("read")).suggestions.find((x) => x.id === queue[0]).undo,
  null,
);
assert.equal(Object.keys((await family("open")).document.people).length, 1);
r = await team("read");
assert.equal(r.shares.length, 2);
assert.equal(r.suggestions.find((x) => x.id === queue[1]).stale, true);
await assert.rejects(
  family("approve", { revision: 5, suggestion: queue[1] }),
  /Tree restored/,
);
await team("restore", { revision: 5, version: 4 });
assert.equal(Object.keys((await family("open")).document.people).length, 2);
await call("revoke", { tree, email: "e@example.org", revision: 6 });
assert.equal(await team("presence", { target }), 1);
await login(5);
await assert.rejects(team("presence", { target }), /Access denied/);
await login(1);
for (let i = 7; i < 210; i++) await save(i, "Name " + i);
r = await team("read");
assert.equal(r.versions.length, 10);
assert.equal(r.activity.length, 200);
await assert.rejects(team("restore", { version: 3, revision: 210 }), /expired/);
await rpc("grove_manage", "delete_tree", { revision: 210, name: "Shared" });
await db.exec("reset role");
for (const table of ["versions", "activity", "presence"])
  assert.equal((await db.query("select * from grove." + table)).rows.length, 0);
await db.exec("set role anon");
await assert.rejects(team("read"), /permission denied/);
await db.close();
console.log(
  "Collaboration privacy, review races, reversible restore, retention and cascade checks passed",
);
