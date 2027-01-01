import { db, call, login } from "./fixture.mjs";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
// Simulate network responses in private local tables. Never contact a provider.
await db.exec(`create schema net;create schema vault;
create table vault.decrypted_secrets(name text,decrypted_secret text);
insert into vault.decrypted_secrets values ('grove_brevo_key','fake'),('grove_sender','sender@example.org');
create table net.http_request_queue(id bigint generated always as identity,url text,body jsonb);
create table net._http_response(id bigint,status_code int,content text,error_msg text,timed_out boolean);
create function net.http_post(url text,headers jsonb,body jsonb,timeout_milliseconds int) returns bigint language sql as $$
insert into net.http_request_queue(url,body) values($1,$3) returning id $$;
create function net.http_get(url text,headers jsonb,params jsonb,timeout_milliseconds int) returns bigint language sql as $$
insert into net.http_request_queue(url,body) values($1,$3) returning id $$;`);
await db.exec(readFileSync("brevo.sql", "utf8"));
await login(1);
const tree = await call("create", { name: "Private family name" });
const email = "b@example.org";
const rpc = async (a, p = {}) =>
  (
    await db.query("select public.grove_mail($1,$2) as r", [
      a,
      { tree, email, ...p },
    ])
  ).rows[0].r;
const worker = async () => db.exec("reset role;select grove.process_mail()");
await call("invite", { tree, email, revision: 0 });
assert.equal((await rpc("read")).shares[0].delivery, "Not sent");
await assert.rejects(rpc("resend"), /Cannot queue/);
await db.exec("reset role;update grove.mail_settings set enabled=true");
await login(2);
await assert.rejects(rpc("resend"), /Access denied/);
await login(1);
await rpc("resend");
await assert.rejects(rpc("resend"), /10 minutes/);
await worker();
const row = (await db.query("select * from net.http_request_queue")).rows[0];
assert.ok(row.body.textContent.includes("?grove=" + tree));
assert.ok(!row.body.textContent.includes("Private family name"));
assert.equal(row.body.to[0].email, email);
await db.exec(`insert into net._http_response values(1,201,'{"messageId":"one"}',null,false); select grove.process_mail();
update grove.outbox set checked=now()-interval '3 minutes';select grove.process_mail();
insert into net._http_response values(2,200,'{"events":[{"messageId":"one","event":"delivered"}]}',null,false);select grove.process_mail();`);
await login(1);
assert.equal((await rpc("read")).shares[0].delivery, "Delivered");
await call("invite", { tree, email: "e@example.org", revision: 1 });
await call("revoke", { tree, email: "e@example.org", revision: 2 });
await worker();
assert.equal(
  (await db.query("select * from net.http_request_queue")).rows.length,
  2,
);
await login(2);
await call("accept", { tree });
assert.equal((await rpc("read")).shares.length, 0);
await login(1);
await assert.rejects(rpc("resend"), /no longer pending/);
await db.query("select public.grove_chart($1,3,$2)", [
  tree,
  {
    people: {
      p1: { id: "p1", name: "Private", generation: 0, gender: "male" },
    },
    partnerships: [],
  },
]);
const family = (action, p) =>
  db.query("select public.grove_family($1,$2)", [action, { tree, ...p }]);
await family("invite", {
  email: "new@example.org",
  revision: 4,
  role: "contributor",
});
await worker();
assert.match(
  (await db.query("select body from net.http_request_queue where id=3")).rows[0]
    .body.textContent,
  /contributor/,
);
await db.exec(
  "insert into net._http_response values(3,400,'{}',null,false); select grove.process_mail()",
);
await login(1);
assert.equal(
  (await rpc("read")).shares.find((x) => x.email === "new@example.org")
    .delivery,
  "Failed",
);
await family("invite", {
  email: "e@example.org",
  revision: 5,
  role: "contributor",
});
await login(5);
await call("accept", { tree });
for (const name of ["AA", "BB"])
  await family("suggest", { revision: 6, target: "p1", kind: "son", name });
await worker();
const alerts = (
  await db.query(
    "select body from net.http_request_queue where body->>'subject' like '%suggestions%'",
  )
).rows;
assert.equal(alerts.length, 1);
assert.equal(alerts[0].body.to[0].email, "a@example.org");
assert.ok(!alerts[0].body.textContent.includes("AA"));
await db.exec(
  "insert into grove.mail_usage(owner_id,recipient,invitation) select gen_random_uuid(),'test@example.org',true from generate_series(1,80)",
);
await login(1);
await call("invite", { tree, email: "cap@example.org", revision: 6 });
await assert.rejects(
  rpc("resend", { email: "cap@example.org" }),
  /Free email limit/,
);
await db.exec("set role anon");
await assert.rejects(rpc("read"), /permission denied/);
await db.close();
console.log(
  "Mail disabled, access checks, cooldown, provider receipt and cancellation passed",
);
