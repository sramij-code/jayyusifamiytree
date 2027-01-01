import { db, login, call } from "./fixture.mjs";
import assert from "node:assert/strict";
const family = async (action, p = {}) =>
  (
    await db.query("select public.grove_family($1,$2) as result", [
      action,
      JSON.stringify({ tree, ...p }),
    ])
  ).rows[0].result;
await login(1);
const tree = await call("create", { name: "Test" });
const email = "b@example.org";
const chart = async (expected, doc) =>
  db.query("select public.grove_chart($1,$2,$3)", [tree, expected, doc]);
await chart(0, {
  people: { p1: { id: "p1", generation: 0, gender: "male", name: "A" } },
  partnerships: [],
});
await family("invite", { email, revision: 1, role: "contributor" });
const suggest = (kind, name, revision, pair) =>
  family("suggest", { kind, name, revision, pair, target: "p1" });
const read = () => family("read");
const decision = async (action, i = 0) => {
  const { revision, suggestions } = await read();
  return family(action, { revision, suggestion: suggestions[i].id });
};
await login(2);
assert.equal((await family("list"))[0].contributor, true);
await assert.rejects(suggest("son", "B", 2), /Access denied/);
await call("accept", { tree });
await assert.rejects(chart(2, {}), /Access denied/);
await assert.rejects(
  family("invite", { email, role: "contributor", revision: 2 }),
  /Access denied/,
);
await assert.rejects(suggest("son", "B", 2, "bad"), /Parents changed/);
await suggest("wife", "C", 2);
await assert.rejects(suggest("wife", "C", 2), /already/);
await assert.rejects(decision("approve"), /Access denied/);
await assert.rejects(decision("decline"), /Access denied/);
await login(1);
await decision("approve");
const { document } = await family("open");
const pair = document.partnerships[0].id;
await login(2);
await suggest("daughter", "D", 3, pair);
await suggest("rename", "New", 3);
await family("withdraw", {
  suggestion: (await read()).suggestions.find((x) => x.name === "New").id,
});
await login(1);
await decision("approve");
const saved = (await family("open")).document;
assert.equal(saved.people[saved.partnerships[0].children[0]].name, "D");
await login(2);
await suggest("rename", "Changed", 4);
await suggest("rename", "First", 4);
await login(1);
await decision("approve");
await assert.rejects(decision("approve"), /Person changed/);
await decision("decline");
await login(2);
for (let i = 0; i < 10; i++) await suggest("son", "Child " + i, 5);
await assert.rejects(suggest("son", "Extra", 5), /wait/);
await login(1);
await call("revoke", { tree, revision: 5, email });
assert.deepEqual((await read()).suggestions, []);
await family("invite", { email, revision: 6 });
await login(2);
await call("accept", { tree });
await assert.rejects(suggest("son", "B", 7), /Access denied/);
assert.equal((await read()).contributor, false);
await db.exec("set role anon");
await assert.rejects(read(), /permission denied/);
await db.close();
console.log(
  "Contributor access, approvals, stale suggestions, limits and revocation passed",
);
