import { db, login, call, uid } from "./fixture.mjs";
import assert from "node:assert/strict";
await db.exec("set role anon");
await assert.rejects(call("list"), /permission denied/);
await login(4);
await assert.rejects(call("list"), /Verified/);
await login(3);
await assert.rejects(call("list"), /Verified/);
await login(1);
await assert.rejects(
  db.exec("select * from grove.people"),
  /permission denied/,
);
const tree = await call("create", { name: "Family" });
const read = () => call("read", { tree });
let revision = 0;
const edit = async (a, p) => {
  await call(a, { ...p, tree, revision });
  revision++;
};
for (const name of ["A", "B", "C"]) await edit("add", { name });
const [a, b, c] = (await read()).people.map((x) => x.id);
await edit("link", { person: a, other: b });
await edit("link", { person: b, other: c });
await assert.rejects(edit("link", { person: c, other: a }), /loop/);
await assert.rejects(
  call("remove", { tree, revision: 0, person: a }),
  /changed/,
);
const email = "b@example.org";
await edit("invite", { email });
await login(2);
assert.equal((await call("list"))[0].role, "invited");
await assert.rejects(read(), /denied/);
await call("accept", { tree });
assert.equal((await read()).people.length, 3);
assert.deepEqual((await read()).shares, []);
await assert.rejects(edit("remove", { person: a }), /denied/);
const second = await call("create", { name: "Other" });
await call("add", { tree: second, revision: 0, name: "D" });
const stranger = (await call("read", { tree: second })).people[0].id;
await login(1);
await assert.rejects(
  edit("link", { person: a, other: stranger }),
  /foreign key/,
);
await edit("revoke", { email });
await login(2);
await assert.rejects(read(), /denied/);
await login(1);
await edit("remove", { person: b });
assert.deepEqual((await read()).links, []);
const id = await call("create", { name: "2" });
const chart = async (rev = null, doc = null) =>
  (
    await db.query("select public.grove_chart($1,$2,$3) as result", [
      id,
      rev,
      doc,
    ])
  ).rows[0].result;
const doc = {
  people: {
    p1: { id: "p1", name: "جمال", gender: "male", generation: 0 },
    p2: { id: "p2", name: "Mae", gender: "female", generation: 0 },
    p3: { id: "p3", name: "Leo", gender: "male", generation: 1 },
  },
  partnerships: [{ id: "pp1", partners: ["p1", "p2"], children: ["p3"] }],
};
assert.equal((await chart()).document, null);
await assert.rejects(chart(0, { ...doc, partnerships: [] }), /Invalid/);
await assert.rejects(
  chart(0, {
    ...doc,
    partnerships: [{ ...doc.partnerships[0], children: ["p1"] }],
  }),
  /Invalid/,
);
assert.equal((await chart(0, doc)).revision, 1);
await assert.rejects(chart(0, doc), /Conflict/);
await assert.rejects(
  call("add", { tree: id, revision: 1, name: "x" }),
  /chart editor/,
);
await call("invite", { tree: id, revision: 1, email });
await login(2);
await assert.rejects(chart(), /denied/);
await call("accept", { tree: id });
assert.deepEqual((await chart()).document, doc);
await assert.rejects(chart(2, doc), /denied/);
await login(1);
await call("revoke", { tree: id, revision: 2, email });
await login(2);
await assert.rejects(chart(), /denied/);
await db.exec("set role anon");
await assert.rejects(chart(), /permission denied/);
await login(1);
await call("create", { name: "3" });
await assert.rejects(call("create", { name: "4" }), /limit/);
const manage = async (action, tree, revision, name) =>
  (
    await db.query("select public.grove_manage($1,$2) as id", [
      action,
      JSON.stringify({ tree, revision, name }),
    ])
  ).rows[0].id;
await assert.rejects(manage("duplicate_tree", id, 3, "copy"), /limit/);
const third = (await call("list")).find((t) => t.title === "3");
await assert.rejects(manage("delete_tree", third.id, 0, "wrong"), /match/);
await manage("delete_tree", third.id, 0, "3");
await call("invite", { tree: id, revision: 3, email });
await login(2);
await call("accept", { tree: id });
for (const op of ["duplicate_tree", "rename_tree", "delete_tree"])
  await assert.rejects(manage(op, id, 4, "2"), /denied/);
await login(1);
const copy = await manage("duplicate_tree", id, 4, "copy");
assert.deepEqual((await call("read", { tree: copy })).shares, []);
assert.deepEqual(
  (await db.query("select public.grove_chart($1) as data", [copy])).rows[0].data
    .document,
  doc,
);
await manage("rename_tree", copy, 0, "backup");
await assert.rejects(manage("delete_tree", copy, 0, "backup"), /changed/);
await manage("delete_tree", copy, 1, "backup");
assert.deepEqual((await chart()).document, doc);
const legacy = await manage("duplicate_tree", tree, revision, "Legacy");
assert.deepEqual(
  (await call("read", { tree: legacy })).people,
  (await read()).people,
);
await manage("delete_tree", id, 4, "2");
await login(2);
await assert.rejects(chart(), /denied/);
await db.close();
console.log("Database checks passed");
