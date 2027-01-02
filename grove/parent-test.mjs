import { upgrade } from "./parent-upgrade.mjs";
import assert from "node:assert/strict";
import { db, login, call } from "./fixture.mjs";
await db.exec(upgrade);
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

const names = ["Rami", "Layla", "Rawi", "Heba", "Lana", "Maya", "Ali", "Sarah"];
const people = Object.fromEntries(
  names.map((name, i) => {
    const id = "p" + (i + 1);
    return [
      id,
      {
        id,
        name,
        gender: [0, 2, 6].includes(i) ? "male" : "female",
        generation: [0, 1, 1, 0, 1, 0, 2, 1][i],
      },
    ];
  }),
);
const partnerships = [
  ["p1", null, ["p2", "p3"]],
  ["p1", "p4", ["p5"]],
  ["p1", "p6", []],
  ["p3", null, ["p7"]],
  ["p3", "p8", []],
].map(([a, b, children], i) => ({
  id: "pp" + (i + 1),
  partners: [a, b],
  children,
}));
await db.query("select public.grove_chart($1,0,$2)", [
  tree,
  { people, partnerships },
]);
for (const [user, email, rev] of [
  [2, "b@example.org", 1],
  [5, "e@example.org", 2],
]) {
  await login(1);
  await family("invite", { revision: rev, email, role: "contributor" });
  await login(user);
  await call("accept", { tree });
}

const propose = (target, pair) =>
  family("suggest", { target, pair, kind: "parents", revision: 3 });
await assert.rejects(propose("p2", "pp4"), /existing couple/);
await assert.rejects(propose("p5", "pp2"), /existing couple/);
await propose("p2", "pp2");
await login(2);
await propose("p2", "pp3");
await propose("p3", "pp2");
await login(1);
async function approve(target, pair, revision, stale = false) {
  const r = await team("read");
  const pending = r.suggestions.filter((s) => s.status === "Pending");
  const item = pending.find((s) => s.person === target && s.pair === pair);
  assert.equal(item.stale, stale);
  return team("approve", {
    queue: pending.map((s) => s.id).sort(),
    revision,
    suggestion: item.id,
  });
}
await approve("p2", "pp2", 3);
await assert.rejects(approve("p2", "pp3", 4, true), /Parents changed/);
await approve("p3", "pp2", 4);
const doc = (await team("read")).document;
assert.deepEqual(doc.people, people);
assert.deepEqual(doc.partnerships, [
  { ...partnerships[1], children: ["p5", "p2", "p3"] },
  ...partnerships.slice(2),
]);
console.log("Parent corrections, conflicting proposals and descendants passed");
const readDoc = async () => (await family("open")).document;
const parentsOf = (d, id) =>
  d.partnerships.find((p) => p.children.includes(id)).partners;
async function ancestry(user, target, father, mother) {
  await login(user);
  return family("suggest", {
    revision: (await family("open")).revision,
    target,
    kind: "ancestry",
    additions: [father, mother],
  });
}
async function decide(name, stale = false) {
  await login(1);
  const { revision, suggestions } = await team("read");
  const queue = suggestions.filter((x) => x.status === "Pending");
  const item = queue.find((x) => x.name === name);
  assert.equal(item.stale, stale);
  await team("approve", {
    revision,
    suggestion: item.id,
    queue: queue.map((x) => x.id).sort(),
  });
}
for (const args of [
  ["p1", { id: "p1" }, null],
  ["p2", { name: "Wrong" }, null],
  ["p1", null, null],
  ["p1", null, { id: "p4" }],
  ["p1", null, { name: " " }],
  ["p7", null, { id: "p1" }],
  ["p7", null, { id: "p2" }],
]) {
  await assert.rejects(ancestry(2, ...args), /missing parents/);
}
await ancestry(2, "p1", null, { name: "Nadia" });
await ancestry(5, "p1", null, { name: "Nora" });
await ancestry(5, "p4", { name: "Tariq" }, { name: "Hala" });
assert.deepEqual(await readDoc(), doc);
await decide("Nadia");
const raised = await readDoc();
const [blank, mom] = parentsOf(raised, "p1");
assert.equal(blank, null);
assert.equal(raised.people[mom].name, "Nadia");
for (const [id, p] of Object.entries(doc.people))
  assert.deepEqual(raised.people[id], { ...p, generation: p.generation + 1 });
await assert.rejects(decide("Nora", true), /Parents changed/);
await decide("Tariq + Hala");
const maternal = await readDoc();
assert.deepEqual(
  parentsOf(maternal, "p4").map((id) => maternal.people[id].name),
  ["Tariq", "Hala"],
);
await ancestry(2, "p1", { name: "Salim" }, null);
await decide("Salim");
const expanded = await readDoc();
const [dad, stillMom] = parentsOf(expanded, "p1");
assert.equal(stillMom, mom);
assert.equal(expanded.people[dad].name, "Salim");
await ancestry(5, dad, { name: "Zaid" }, null);
await decide("Zaid");
const beforeUndo = await readDoc();
assert.equal(beforeUndo.people.p1.generation, 2);
const q = await rpc("grove_decision", "read");
const latest = q.suggestions.find((x) => x.name === "Zaid");
await rpc("grove_decision", "undo_decision", {
  revision: q.revision,
  suggestion: latest.id,
  decision: latest.undo,
});
assert.deepEqual(await readDoc(), expanded);
await ancestry(2, "p7", null, { id: "p8" });
await decide("Sarah");
const linked = await readDoc();
assert.deepEqual(parentsOf(linked, "p7"), ["p3", "p8"]);
assert.equal(
  Object.keys(linked.people).length,
  Object.keys(expanded.people).length,
);
console.log(
  "New ancestors, independent branches, existing IDs, conflicts, generation shifts and undo passed",
);
await db.close();
