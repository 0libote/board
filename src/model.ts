import type { Board, Task, Options, CardField } from "./generated";
import type { Group } from "./ui";
export type Column = {
  id: number;
  name: string;
  original?: string;
  limit: string | number;
  color: string;
};

export const doneLane = (p: Board) =>
  p.doneLane ??
  (p.lanes.includes("Done") ? "Done" : (p.lanes[3] ?? p.lanes.at(-1)!));
export const progressLane = (p: Board) =>
  p.progressLane ??
  (p.lanes.includes("In progress") ? "In progress" : (p.lanes[1] ?? ""));
export const complete = (p: Board, item: Task) => item.lane === doneLane(p);
export const activeItems = (p: Board) => p.items.filter((i) => !i.archived);
export function blocked(p: Board, item: Task) {
  return (item.blockedBy || []).some((id) =>
    p.items.some((t) => t.id === id && !t.archived && !complete(p, t)),
  );
}
function reverseLinks(items: Task[]) {
  const edges = new Map<number, number[]>();
  for (const item of items)
    for (const blocker of item.blockedBy || []) {
      if (!edges.has(blocker)) edges.set(blocker, []);
      edges.get(blocker)!.push(item.id);
    }
  return edges;
}
export function hasCycle(items: Task[]) {
  const graph = new Map(items.map((t) => [t.id, t.blockedBy || []]));
  const ready = [...graph.keys()].filter((id) => !graph.get(id)!.length);
  const dependents = reverseLinks(items);
  const counts = new Map(items.map((i) => [i.id, i.blockedBy?.length || 0]));
  for (const id of ready)
    for (const child of dependents.get(id) || []) {
      counts.set(child, counts.get(child)! - 1);
      if (!counts.get(child)) ready.push(child);
    }
  return ready.length !== items.length;
}
export function removeItem(p: Board, id: number) {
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
export function newFieldId() {
  return "f-" + crypto.getRandomValues(new Uint32Array(4)).join("-");
}
export function withValue(item: Task, id: string, value: string) {
  const customValues = { ...item.customValues };
  if (value) customValues[id] = value;
  else delete customValues[id];
  return { ...item, customValues };
}
export function keepValues(item: Task, shared: CardField[]) {
  if (!item.customValues) return item;
  const ids = new Set([...shared, ...(item.fields ?? [])].map((f) => f.id));
  return {
    ...item,
    customValues: Object.fromEntries(
      Object.entries(item.customValues).filter(([id]) => ids.has(id)),
    ),
  };
}
export function changeGroup(
  p: Board,
  group: Group,
  old: string,
  name: string,
  color?: string,
) {
  const names = p[group].flatMap((v) => (v !== old ? [v] : name ? [name] : []));
  if (group === "modules")
    return {
      ...p,
      modules: names,
      items: p.items.map((i) =>
        i.module === old ? { ...i, module: name } : i,
      ),
    };
  const tagColors = { ...p.tagColors };
  delete tagColors[old];
  if (name)
    Object.defineProperty(tagColors, name, {
      value: color,
      enumerable: true,
      configurable: true,
    });
  const fields = p.fields?.flatMap((f) =>
    f.tag !== old ? [f] : name ? [{ ...f, tag: name }] : [],
  );
  return {
    ...p,
    fields,
    tags: names,
    tagColors,
    items: p.items.map((i) => ({
      ...keepValues(i, fields ?? []),
      tags: i.tags.flatMap((l) => (l !== old ? [l] : name ? [name] : [])),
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
export function dashboard(p: Board, now = new Date()) {
  const end = new Date(now);
  end.setDate(now.getDate() + ((7 - now.getDay()) % 7));
  const rows = activeItems(p)
    .filter((i) => !complete(p, i))
    .sort((a, b) => (a.due || "z").localeCompare(b.due || "z"));
  return {
    Overdue: rows.filter((i) => i.due && i.due < day(now)),
    "Due this week": rows.filter((i) => i.due >= day(now) && i.due <= day(end)),
    "In progress": rows.filter((i) => i.lane === progressLane(p)),
  };
}

export function dependents(items: Task[], id: number) {
  const edges = reverseLinks(items);
  const connected = new Set([id]);
  for (const key of connected)
    for (const child of edges.get(key) || []) connected.add(child);
  return connected;
}

export const builtinFields = [
  "Tags",
  "Priority",
  "Module",
  "Due date",
  "Dependencies",
  "Notes",
];
export const defaultTags = ["Task", "Bug", "Feature", "Improvement"];

export const noun = (p: Board) => p.options?.singular || "card";
export const plural = (p: Board) => p.options?.plural || "Cards";
export const enabled = (p: Board, k: string) => !p.options?.hidden.includes(k);
export function initialColumns(p: Board): Column[] {
  return p.lanes.map((name, id) => ({
    id,
    name,
    original: name,
    limit: p.options?.limits[name] || "",
    color:
      p.options?.colors[name] ||
      ["#9893ae", "#edaa30", "#976ae7", "#36b581"][id % 4],
  }));
}
export function layoutMapping(p: Board, columns: Column[]) {
  return new Map(
    p.lanes.map((lane, index) => [
      lane,
      columns[
        lane === doneLane(p)
          ? columns.length - 1
          : lane === progressLane(p)
            ? 1
            : Math.min(index, columns.length - 2)
      ].id,
    ]),
  );
}
export function applyColumns(
  p: Board & { options: Options },
  columns: Column[],
  roles: { done: number; start: number; progress: number },
  mapping?: Map<string, number> | null,
): Board {
  const lanes = columns.map((c) => c.name.trim());
  const mapped = new Map(columns.map((c, j) => [c.original, lanes[j]]));
  const role = (id: number) => lanes[columns.findIndex((c) => c.id === id)];
  if (mapping) for (const [lane, id] of mapping) mapped.set(lane, role(id));
  const colors = Object.fromEntries(columns.map((c, j) => [lanes[j], c.color]));
  const limits = Object.fromEntries(
    columns.flatMap((c, j) => (c.limit ? [[lanes[j], Number(c.limit)]] : [])),
  );
  return {
    ...p,
    lanes,
    doneLane: role(roles.done),
    progressLane: role(roles.progress) || "",
    options: { ...p.options, colors, limits, start: role(roles.start) },
    items: p.items.map((i) => ({
      ...i,
      fields: i.fields?.map((f) => ({
        ...f,
        lane: mapped.get(f.lane) ?? f.lane,
      })),
      lane: mapped.get(i.lane) ?? i.lane,
    })),
  };
}

export function validTags(p: Board, tags: string[]) {
  return (
    new Set(tags).size === tags.length &&
    tags.every((tag) => p.tags.includes(tag))
  );
}

export const tagPalette = [
  "#498cf2",
  "#ec5966",
  "#9362e8",
  "#0db498",
  "#ed9a31",
  "#ee75af",
];
export function tagColor(p: Board, tag: string) {
  const colors = p.tagColors;
  if (colors && Object.hasOwn(colors, tag)) return colors[tag]!;
  const index = defaultTags.indexOf(tag);
  return tagPalette[
    (index < 0
      ? Array.from(tag).reduce((n, c) => n + c.charCodeAt(0), 0)
      : index) % tagPalette.length
  ];
}

export const boardOptions = (p: Board): Options =>
  p.options ?? {
    start: p.lanes[0],
    limits: {},
    colors: {},
    singular: noun(p),
    plural: plural(p),
    hidden: [],
    template: "",
    priority: "Medium",
  };

export function saveTag(
  p: Board,
  original: string,
  name: string,
  color: string,
  edited: CardField[],
) {
  const next = original
    ? changeGroup(p, "tags", original, name, color)
    : {
        ...p,
        tags: [...p.tags, name],
        tagColors: { ...p.tagColors, [name]: color },
      };
  // Preserve the slots occupied by other tags when reordering one tag's fields.
  const pending = edited.map((field) => ({
    ...field,
    tag: name,
    label: field.label.trim(),
    lane: field.kind === "move" ? field.lane : "",
  }));
  const ids = new Set(pending.map((f) => f.id));
  let index = 0;
  const fields = (next.fields ?? []).flatMap((f) =>
    f.tag !== name ? [f] : ids.has(f.id) ? [pending[index++]] : [],
  );
  fields.push(...pending.slice(index));
  return {
    ...next,
    fields,
    items: next.items.map((item) => keepValues(item, fields)),
  };
}
