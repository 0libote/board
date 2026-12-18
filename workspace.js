import { DatabaseSync } from "node:sqlite";
import { z } from "zod";

import { hasCycle, complete } from "./src/model.js";
const name = z.string().trim().min(1).max(200);
const task = z.object({
  id: z.int().positive(),
  title: name,
  notes: z.string().max(50000),
  lane: name,
  type: z.enum(["Task", "Bug", "Feature", "Improvement"]),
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
      (!p.doneLane || p.lanes.includes(p.doneLane)) &&
      (!p.progressLane || p.lanes.includes(p.progressLane)) &&
      !hasCycle(p.items) &&
      unique(p.items.map((i) => i.id)) &&
      p.items.every(
        (i) =>
          i.id < p.next &&
          p.lanes.includes(i.lane) &&
          (!i.module || p.modules.includes(i.module)) &&
          i.labels.every((l) => p.labels.includes(l)),
      ),
  );
const schema = z
  .array(project)
  .min(1)
  .refine((ps) => ps.some((p) => !p.archived) && unique(ps.map((p) => p.key)));

function example() {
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
          ? new Date(Date.now() + days * 86400000).toISOString().slice(0, 10)
          : "",
        notes: "",
        archived: false,
      })),
    },
  ];
}

export function workspace(path) {
  const db = new DatabaseSync(path);
  db.exec(
    "CREATE TABLE IF NOT EXISTS workspace (id INTEGER PRIMARY KEY, revision INTEGER, projects TEXT)",
  );
  db.prepare("INSERT OR IGNORE INTO workspace VALUES (1,0,?)").run(
    JSON.stringify(example()),
  );
  db.exec(
    "CREATE TABLE IF NOT EXISTS history (project TEXT, item INTEGER, revision INTEGER, at TEXT, changes TEXT, PRIMARY KEY(project,item,revision))",
  );
  const record = db.prepare("INSERT INTO history VALUES(?,?,?,?,?)");
  function log(before, projects, revision) {
    const at = new Date().toISOString();
    for (const old of before)
      if (!projects.some((p) => p.key === old.key))
        db.prepare("DELETE FROM history WHERE project=?").run(old.key);
    for (const p of projects) {
      const old = before.find((x) => x.key === p.key);
      const previous = new Map(old?.items.map((i) => [i.id, i]));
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
                prior[k] ?? (k === "blockedBy" ? [] : false),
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
  }
  return {
    history(key, id) {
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
        log(JSON.parse(before.projects), projects, revision + 1);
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
