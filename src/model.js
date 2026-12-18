export const doneLane = (p) =>
  p.doneLane ??
  (p.lanes.includes("Done") ? "Done" : (p.lanes[3] ?? p.lanes.at(-1)));
export const progressLane = (p) =>
  p.progressLane ??
  (p.lanes.includes("In progress") ? "In progress" : (p.lanes[1] ?? ""));
export const complete = (p, item) => item.lane === doneLane(p);
export const activeItems = (p) => p.items.filter((i) => !i.archived);
export function blocked(p, item) {
  return (item.blockedBy || []).some((id) =>
    p.items.some((t) => t.id === id && !t.archived && !complete(p, t)),
  );
}
function reverseLinks(items) {
  const edges = new Map();
  for (const item of items)
    for (const blocker of item.blockedBy || []) {
      if (!edges.has(blocker)) edges.set(blocker, []);
      edges.get(blocker).push(item.id);
    }
  return edges;
}
export function hasCycle(items) {
  const graph = new Map(items.map((t) => [t.id, t.blockedBy || []]));
  const ready = [...graph.keys()].filter((id) => !graph.get(id).length);
  const dependents = reverseLinks(items);
  const counts = new Map(items.map((i) => [i.id, i.blockedBy?.length || 0]));
  for (const id of ready)
    for (const child of dependents.get(id) || []) {
      counts.set(child, counts.get(child) - 1);
      if (!counts.get(child)) ready.push(child);
    }
  return ready.length !== items.length;
}
export function removeItem(p, id) {
  return {
    ...p,
    items: p.items
      .filter((i) => i.id !== id)
      .map((i) =>
        i.blockedBy?.includes(id)
          ? { ...i, blockedBy: i.blockedBy.filter((x) => x !== id) }
          : i,
      ),
  };
}
export function changeGroup(p, group, old, name, color) {
  const names = p[group].flatMap((v) => (v !== old ? [v] : name ? [name] : []));
  if (group === "modules")
    return {
      ...p,
      modules: names,
      items: p.items.map((i) =>
        i.module === old ? { ...i, module: name } : i,
      ),
    };
  const labelColors = { ...p.labelColors };
  delete labelColors[old];
  if (name)
    Object.defineProperty(labelColors, name, {
      value: color,
      enumerable: true,
      configurable: true,
    });
  return {
    ...p,
    labels: names,
    labelColors,
    items: p.items.map((i) => ({
      ...i,
      labels: i.labels.flatMap((l) => (l !== old ? [l] : name ? [name] : [])),
    })),
  };
}
export function day(date = new Date()) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}
export function dashboard(projects, now = new Date()) {
  const end = new Date(now);
  end.setDate(now.getDate() + ((7 - now.getDay()) % 7));
  const rows = projects
    .filter((p) => !p.archived)
    .flatMap((p) =>
      activeItems(p)
        .filter((i) => !complete(p, i))
        .map((i) => ({ p, i })),
    )
    .sort((a, b) => (a.i.due || "z").localeCompare(b.i.due || "z"));
  return {
    Overdue: rows.filter(({ i }) => i.due && i.due < day(now)),
    "Due this week": rows.filter(
      ({ i }) => i.due >= day(now) && i.due <= day(end),
    ),
    "In progress": rows.filter(({ p, i }) => i.lane === progressLane(p)),
  };
}

export function dependents(items, id) {
  const edges = reverseLinks(items);
  const connected = new Set([id]);
  for (const key of connected)
    for (const child of edges.get(key) || []) connected.add(child);
  return connected;
}
