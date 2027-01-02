import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";

const db = new PGlite();
const uid = (i) => "00000000-0000-0000-0000-00000000000" + i;
await db.exec(`create role anon;create role authenticated;create schema auth;
create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
create table auth.identities(user_id uuid,provider text,identity_data jsonb);
create function auth.uid() returns uuid language sql as $$ select current_setting('test.identity')::uuid $$;
insert into auth.users values ('${uid(1)}','a@example.org',now()),('${uid(2)}','b@example.org',now()),('${uid(5)}','e@example.org',now()),('${uid(6)}','f@example.org',now()),('${uid(3)}','c@example.org',null),('${uid(4)}','d@example.org',now());
insert into auth.identities select id,'google',jsonb_build_object('email',email,'email_verified',true) from auth.users where id<>'${uid(4)}';`);
await db.exec(readFileSync("schema.sql", "utf8"));
await db.exec(readFileSync("chart.sql", "utf8"));
await db.exec(readFileSync("manage.sql", "utf8"));
await db.exec(readFileSync("family.sql", "utf8"));
await db.exec(readFileSync("collaboration.sql", "utf8"));
await db.exec(readFileSync("mail.sql", "utf8"));
await db.exec(readFileSync("decisions.sql", "utf8"));
const login = (i) =>
  db.exec(`set role authenticated;set test.identity='${uid(i)}'`);
const call = async (a, p = {}) =>
  (
    await db.query("select public.grove_api($1,$2) as result", [
      a,
      JSON.stringify(p),
    ])
  ).rows[0].result;
export { db, login, call, uid };
