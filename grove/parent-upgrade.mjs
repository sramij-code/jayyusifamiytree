// Generate the upgrade for projects that already have family.sql and
// collaboration.sql installed, without replaying their table creation.
import { readFileSync } from "node:fs";
function functions(file, marker) {
  const text = readFileSync(new URL(file, import.meta.url), "utf8");
  const start = text.indexOf("create or replace function " + marker);
  if (start < 0 || !text.trimEnd().endsWith("commit;"))
    throw Error("Missing migration boundary");
  return text.slice(start, text.lastIndexOf("commit;"));
}
export const upgrade = `begin;
alter table grove.suggestions add column if not exists parent_move jsonb;
alter table grove.suggestions drop constraint suggestions_kind_check;
alter table grove.suggestions add constraint suggestions_kind_check check(kind in ('rename','son','daughter','wife','parents','ancestry'));
${functions("chart.sql", "public.grove_chart")}
${functions("family.sql", "grove.parent_move")}
${functions("collaboration.sql", "public.grove_team")}
commit;`;
if (process.argv[1]?.endsWith("parent-upgrade.mjs")) console.log(upgrade);
