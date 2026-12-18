import { DatabaseSync } from "node:sqlite";
import { z } from "zod";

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
});
const unique = (values) => new Set(values).size === values.length;
const names = z.array(name).refine(unique);
const project = z
  .object({
    name,
    key: z.string().regex(/^[A-Z0-9]{1,8}$/),
    next: z.int().positive(),
    labels: names,
    modules: names,
    lanes: names.min(1),
    items: z.array(task),
  })
  .refine(
    (p) =>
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
  .refine((ps) => unique(ps.map((p) => p.key)));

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
  return {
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
      return db
        .prepare(
          "UPDATE workspace SET projects=?, revision=revision+1 WHERE id=1 AND revision=?",
        )
        .run(json, revision).changes
        ? 204
        : 409;
    },
    close: () => db.close(),
  };
}
