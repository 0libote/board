import { DatabaseSync } from "node:sqlite";
import { z } from "zod";

import { isDeepStrictEqual } from "node:util";
import {
  hasCycle,
  complete,
  doneLane,
  progressLane,
  cardTypes,
  builtinFields,
} from "./src/model.js";
const name = z.string().trim().min(1).max(200);
const fieldId = z.string().regex(/^f[a-z0-9-]{1,60}$/);
const short = name.max(40);
const color = z.string().regex(/^#[0-9a-f]{6}$/i);
const options = z.object({
  singular: short,
  plural: short,
  start: name,
  types: z
    .array(short)
    .min(1)
    .refine((values) => new Set(values).size === values.length),
  priority: z.enum(["None", "Low", "Medium", "High", "Urgent"]),
  hidden: z.array(z.enum(builtinFields)),
  template: z.string().max(10000),
  limits: z.record(name, z.int().min(1).max(9999)),
  colors: z.record(name, color),
  fields: z
    .array(
      z.object({
        id: fieldId,
        name: short,
        kind: z.enum(["Text", "Number", "Date", "Checkbox"]),
        show: z.boolean(),
      }),
    )
    .max(30)
    .refine(
      (fields) =>
        new Set(fields.map((f) => f.id)).size === fields.length &&
        new Set(fields.map((f) => f.name.toLowerCase())).size === fields.length,
    ),
});
const task = z.object({
  id: z.int().positive(),
  title: name,
  notes: z.string().max(50000),
  lane: name,
  type: name,
  values: z.record(fieldId, z.string().max(500)).optional(),
  priority: z.enum(["None", "Low", "Medium", "High", "Urgent"]),
  labels: z.array(name),
  module: z.string(),
  due: z.union([z.literal(""), z.iso.date()]),
  archived: z.boolean(),
  pinned: z.boolean().optional(),
  blockedBy: z
    .array(z.int().positive())
    .refine((ids) => new Set(ids).size === ids.length)
    .optional(),
});
const unique = (values) => new Set(values).size === values.length;
const names = z.array(name).refine(unique);
const project = z
  .object({
    name,
    key: z.string().regex(/^[A-Z0-9]{1,8}$/),
    archived: z.boolean().optional(),
    options: options.optional(),
    doneLane: name.optional(),
    progressLane: z.string().optional(),
    theme: z
      .object({
        mode: z.enum(["Light", "Dark", "System"]),
        accent: z.string().regex(/^#[0-9a-f]{6}$/i),
        gradient: z.enum([
          "Lilac",
          "Ocean",
          "Citrus",
          "Rose",
          "Forest",
          "Slate",
        ]),
        icon: z.string().max(20),
        glass: z.boolean(),
        density: z.enum(["Comfortable", "Compact"]),
        tint: z.number().min(0).max(100),
        grain: z.boolean(),
      })
      .optional(),
    labelColors: z
      .record(z.string(), z.string().regex(/^#[0-9a-f]{6}$/i))
      .optional(),
    next: z.int().positive(),
    labels: names,
    modules: names,
    lanes: names.min(1),
    items: z.array(task),
  })
  .refine(
    (p) =>
      (!p.options || p.lanes.includes(p.options.start)) &&
      (!p.doneLane || p.lanes.includes(p.doneLane)) &&
      (!p.progressLane || p.lanes.includes(p.progressLane)) &&
      !hasCycle(p.items) &&
      unique(p.items.map((i) => i.id)) &&
      p.items.every(
        (i) =>
          i.id < p.next &&
          cardTypes(p).includes(i.type) &&
          Object.keys(i.values || {}).every((id) =>
            p.options?.fields.some((f) => f.id === id),
          ) &&
          p.lanes.includes(i.lane) &&
          (!i.module || p.modules.includes(i.module)) &&
          i.labels.every((l) => p.labels.includes(l)),
      ),
  );
const schema = z
  .array(project)
  .length(1)
  .refine(([p]) => p && !p.archived);
const blank = {
  name: "My board",
  key: "TASK",
  next: 1,
  items: [],
  modules: [],
  labels: [],
  lanes: ["Backlog", "In progress", "In review", "Done"],
};

export function legacyExample(now = Date.now()) {
  const labels = [
    "Design",
    "Frontend",
    "Backend",
    "Research",
    "Content",
    "Bug",
  ];
  const modules = ["Website", "Dashboard", "Mobile app"];
  const lanes = ["Backlog", "In progress", "In review", "Done"];
  const rows = [
    [24, "Explore new onboarding flows", 0, "Feature", "Medium", [3], 2, 4],
    [23, "Build pricing page", 0, "Task", "High", [1, 4], 0],
    [22, "Add keyboard shortcuts", 0, "Improvement", "Low", [1], 1],
    [21, "Audit color contrast", 0, "Task", "Medium", [0], 0, 7],
    [20, "Redesign project overview", 1, "Feature", "High", [0], 1, 2],
    [19, "Fix sidebar on small screens", 1, "Bug", "Urgent", [5, 1], 2],
    [18, "Set up email notifications", 1, "Task", "Medium", [2], 1, 5],
    [17, "Create a new icon set", 2, "Task", "Medium", [0], 2, 3],
    [16, "Update API documentation", 2, "Improvement", "Low", [4, 2], 1],
    [15, "Design sign-in screen", 3, "Task", "High", [0], 2],
    [14, "Set up project repository", 3, "Task", "Medium", [2], 1],
    [13, "Write landing page copy", 3, "Task", "Low", [4], 0],
    [12, "Map the user journey", 3, "Feature", "Medium", [3], 0],
  ];
  return [
    {
      name: "Product Studio",
      key: "PRO",
      next: 25,
      labels,
      modules,
      lanes,
      items: rows.map(([id, title, lane, type, priority, tags, m, days]) => ({
        id,
        title,
        lane: lanes[lane],
        type,
        priority,
        labels: tags.map((i) => labels[i]),
        module: modules[m],
        due: days
          ? new Date(now + days * 86400000).toISOString().slice(0, 10)
          : "",
        notes: "",
        archived: false,
      })),
    },
  ];
}

function untouchedExample(p, db) {
  if (p.key !== "PRO" || p.name !== "Product Studio" || !p.items[0]?.due)
    return false;
  const start = Date.parse(p.items[0].due) - 4 * 86400000;
  if (!Number.isFinite(start)) return false;
  const [example] = legacyExample(start);
  return (
    isDeepStrictEqual({ ...p, next: 25 }, example) &&
    !db.prepare("SELECT 1 FROM history WHERE project=?").get(p.key)
  );
}

function consolidate(db) {
  const row = db.prepare("SELECT projects FROM workspace WHERE id=1").get();
  const projects = JSON.parse(row.projects);
  if (projects.length === 1) return projects[0].key;
  const board =
    projects.find((p) => !p.archived && !untouchedExample(p, db)) ||
    projects.find((p) => !p.archived);
  db.exec("BEGIN IMMEDIATE");
  try {
    db.exec(
      "CREATE TABLE IF NOT EXISTS before_single_board AS SELECT * FROM workspace",
    );
    for (const source of projects) {
      if (source === board || untouchedExample(source, db)) continue;
      const ids = new Map(source.items.map((i) => [i.id, board.next++]));
      const remap = (links) => links.map((id) => ids.get(id)).filter(Boolean);
      const lane = (name) =>
        name === doneLane(source)
          ? doneLane(board)
          : name === progressLane(source) && progressLane(board)
            ? progressLane(board)
            : name;
      for (const name of source.lanes)
        if (!board.lanes.includes(lane(name))) board.lanes.push(lane(name));
      for (const group of ["labels", "modules"])
        board[group] = [...new Set([...board[group], ...source[group]])];
      if (source.labelColors)
        board.labelColors = { ...source.labelColors, ...board.labelColors };
      for (const i of source.items) {
        const id = ids.get(i.id);
        board.items.push({
          ...i,
          id,
          lane: lane(i.lane),
          archived: i.archived || !!source.archived,
          blockedBy: i.blockedBy && remap(i.blockedBy),
        });
        const rows = db
          .prepare("SELECT * FROM history WHERE project=? AND item=?")
          .all(source.key, i.id);
        for (const event of rows) {
          const changes = JSON.parse(event.changes).map(([field, a, b]) =>
            field === "blockedBy"
              ? [field, remap(a), remap(b)]
              : field === "lane"
                ? [field, lane(a), lane(b)]
                : [field, a, b],
          );
          db.prepare("INSERT INTO history VALUES(?,?,?,?,?)").run(
            board.key,
            id,
            event.revision,
            event.at,
            JSON.stringify(changes),
          );
        }
      }
    }
    const json = JSON.stringify(schema.parse([board]));
    db.prepare(
      "UPDATE workspace SET projects=?,revision=revision+1 WHERE id=1",
    ).run(json);
    db.exec("COMMIT");
    return board.key;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

export function workspace(path) {
  const db = new DatabaseSync(path);
  db.exec(
    "CREATE TABLE IF NOT EXISTS workspace (id INTEGER PRIMARY KEY, revision INTEGER, projects TEXT)",
  );
  db.prepare("INSERT OR IGNORE INTO workspace VALUES (1,0,?)").run(
    JSON.stringify([blank]),
  );
  db.exec(
    "CREATE TABLE IF NOT EXISTS history (project TEXT, item INTEGER, revision INTEGER, at TEXT, changes TEXT, PRIMARY KEY(project,item,revision))",
  );
  const boardKey = consolidate(db);
  const record = db.prepare("INSERT INTO history VALUES(?,?,?,?,?)");
  function log(old, p, revision) {
    const at = new Date().toISOString();
    const previous = new Map(old.items.map((i) => [i.id, i]));
    for (const i of p.items) {
      const prior = previous.get(i.id);
      previous.delete(i.id);
      const changes = prior
        ? Object.entries(i)
            .filter(
              ([k, v]) =>
                k !== "id" && JSON.stringify(prior[k]) !== JSON.stringify(v),
            )
            .map(([k, v]) => [
              k,
              prior[k] ??
                (k === "blockedBy" ? [] : k === "values" ? {} : false),
              v,
            ])
        : [["created", null, i.title]];
      if (complete(p, i) !== Boolean(prior && complete(old, prior)))
        changes.push(["completed", !complete(p, i), complete(p, i)]);
      if (changes.length)
        record.run(p.key, i.id, revision, at, JSON.stringify(changes));
    }
    for (const id of previous.keys())
      db.prepare("DELETE FROM history WHERE project=? AND item=?").run(
        p.key,
        id,
      );
  }
  return {
    history(key, id) {
      if (key !== boardKey) return [];
      return db
        .prepare(
          "SELECT at,changes FROM history WHERE project=? AND item=? ORDER BY revision DESC",
        )
        .all(key, id)
        .map((row) => ({ ...row, changes: JSON.parse(row.changes) }));
    },
    read() {
      const { revision, projects } = db
        .prepare("SELECT revision,projects FROM workspace WHERE id=1")
        .get();
      return { revision, projects: JSON.parse(projects) };
    },
    save(input) {
      const result = z
        .object({ revision: z.int().nonnegative(), projects: schema })
        .safeParse(input);
      if (!result.success) return 422;
      const { revision, projects } = result.data;
      const json = JSON.stringify(projects);
      if (Buffer.byteLength(json) > 5000000) return 413;
      db.exec("BEGIN IMMEDIATE");
      try {
        const before = db
          .prepare("SELECT projects FROM workspace WHERE id=1 AND revision=?")
          .get(revision);
        if (!before) {
          db.exec("ROLLBACK");
          return 409;
        }
        const previous = JSON.parse(before.projects);
        if (previous[0].key !== projects[0].key) {
          db.exec("ROLLBACK");
          return 422;
        }
        log(previous[0], projects[0], revision + 1);
        db.prepare(
          "UPDATE workspace SET projects=?, revision=revision+1 WHERE id=1",
        ).run(json);
        db.exec("COMMIT");
        return 204;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
    close: () => db.close(),
  };
}
