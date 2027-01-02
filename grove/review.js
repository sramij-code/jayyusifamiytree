// Treat close spellings as hints only. Relatives can legitimately share a name.
function normalized(name) {
  return name
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[\p{M}\p{P}\sـ]/gu, "")
    .replace(/ى/g, "ي");
}
export function similar(a, b) {
  const x = normalized(a),
    y = normalized(b);
  if (!x || !y) return false;
  if (x === y) return true;
  if (Math.min(x.length, y.length) < 4 || Math.abs(x.length - y.length) > 1)
    return false;
  let i = 0;
  while (x[i] === y[i]) i++;
  if (x.length !== y.length)
    return x.length > y.length
      ? x.slice(i + 1) === y.slice(i)
      : y.slice(i + 1) === x.slice(i);
  return (
    x.slice(i + 1) === y.slice(i + 1) ||
    (x[i] === y[i + 1] &&
      x[i + 1] === y[i] &&
      x.slice(i + 2) === y.slice(i + 2))
  );
}
export function existing(doc, item) {
  if (!doc) return [];
  const ids = new Set();
  for (const p of doc.partnerships) {
    const parents = p.partners;
    if (item.kind === "rename" && p.children.includes(item.person))
      p.children.forEach((id) => ids.add(id));
    if (!parents.includes(item.person)) continue;
    if (item.kind === "wife") ids.add(parents[1]);
    else if (item.kind !== "rename") p.children.forEach((id) => ids.add(id));
    else if (parents[1] === item.person)
      for (const other of doc.partnerships)
        if (other.partners[0] === parents[0]) ids.add(other.partners[1]);
  }
  return [...ids]
    .filter((id) => id && id !== item.person)
    .map((id) => doc.people[id].name)
    .filter((name) => similar(name, item.name));
}
export function warnings(doc, items, x) {
  if (x.stale)
    return [
      "This suggestion is out of date. Check the current tree and resubmit.",
    ];
  const out = [];
  const others = items.filter(
    (y) =>
      x.id !== y.id &&
      !y.stale &&
      y.status === "Pending" &&
      y.person === x.person,
  );
  if (
    x.kind === "rename" &&
    others.some((y) => y.kind === "rename" && y.name !== x.name)
  )
    out.push(
      "Competing name corrections. Approving one makes the others out of date.",
    );
  if (x.kind === "rename" && others.some((y) => y.kind !== "rename"))
    out.push(
      "Review additions to this person first. Renaming will invalidate them.",
    );
  if (x.kind === "ancestry") {
    if (others.some((y) => ["ancestry", "parents"].includes(y.kind)))
      out.push(
        "Competing parent changes. Approving one makes the others out of date.",
      );
    for (const part of x.additions)
      if (
        part &&
        !part.id &&
        doc &&
        Object.values(doc.people).some((p) => similar(p.name, part.name))
      )
        out.push("Similar name already in this tree · " + part.name);
    return out;
  }
  if (x.kind === "parents") {
    const moves = others.filter((y) => y.kind === "parents");
    if (moves.some((y) => y.pair === x.pair))
      out.push("Another contributor suggested the same parents.");
    if (moves.some((y) => y.pair !== x.pair))
      out.push(
        "Competing parent changes. Approving one makes the others out of date.",
      );
    return out;
  }
  const related = items
    .filter(
      (y) =>
        y.status === "Pending" &&
        !y.stale &&
        x.id !== y.id &&
        (y.person === x.person || (x.pair && x.pair === y.pair)),
    )
    .filter(
      (y) =>
        (x.kind !== "rename" || x.name === y.name) &&
        (y.kind === x.kind ||
          (["son", "daughter"].includes(y.kind) &&
            ["son", "daughter"].includes(x.kind))) &&
        similar(y.name, x.name),
    );
  if (related.length)
    out.push(
      "Possible duplicate suggestion · " +
        related.map((y) => y.name).join(", "),
    );
  const matches = existing(doc, x);
  if (matches.length)
    out.push("Similar name already in this branch · " + matches.join(", "));
  return out;
}
