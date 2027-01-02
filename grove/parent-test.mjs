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

const names = ["Rami", "Layla", "Rawi", "Heba", "Lana", "Maya", "Ali"];
const people = Object.fromEntries(
  names.map((name, i) => {
    const id = "p" + (i + 1);
    return [
      id,
      {
        id,
        name,
        gender: [0, 2, 6].includes(i) ? "male" : "female",
        generation: [0, 1, 1, 0, 1, 0, 2][i],
      },
    ];
  }),
);
const partnerships = [
  ["p1", null, ["p2", "p3"]],
  ["p1", "p4", ["p5"]],
  ["p1", "p6", []],
  ["p3", null, ["p7"]],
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
await db.close();
