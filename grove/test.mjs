import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const db = new PGlite();
const uid = (i) => "00000000-0000-0000-0000-00000000000" + i;
await db.exec(`create role anon;create role authenticated;create schema auth;
create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
create table auth.identities(user_id uuid,provider text,identity_data jsonb);
create function auth.uid() returns uuid language sql as $$ select current_setting('test.identity')::uuid $$;
insert into auth.users values ('${uid(1)}','a@example.org',now()),('${uid(2)}','b@example.org',now()),('${uid(3)}','c@example.org',null),('${uid(4)}','d@example.org',now());
insert into auth.identities select id,'google',jsonb_build_object('email',email,'email_verified',true) from auth.users where id<>'${uid(4)}';`);
await db.exec(readFileSync("schema.sql", "utf8"));
await db.exec(readFileSync("chart.sql", "utf8"));
const login = (i) =>
  db.exec(`set role authenticated;set test.identity='${uid(i)}'`);
const call = async (a, p = {}) =>
  (
    await db.query("select public.grove_api($1,$2) as result", [
      a,
      JSON.stringify(p),
    ])
  ).rows[0].result;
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
await db.close();
console.log("Database checks passed");
