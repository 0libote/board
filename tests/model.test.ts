import { expect, test } from "vitest";
import { board, task } from "./fixtures";
import type { Options } from "../src/generated";
import {
  applyColumns,
  blocked,
  changeGroup,
  dashboard,
  defaultTypes,
  dependents,
  hasCycle,
  initialColumns,
  layoutMapping,
  removeItem,
  taskTypes,
  validTypes,
  withTypes,
} from "../src/model";

test("dependencies detect cycles and missing cards, and resolve on completion or deletion", () => {
  const p = board();
  const [a, b, c] = p.items;
  a.blockedBy = [b.id];
  b.blockedBy = [c.id];
  expect([...dependents(p.items, c.id)]).toEqual([c.id, b.id, a.id]);
  expect(hasCycle(p.items)).toBe(false);
  c.blockedBy = [a.id];
  expect(hasCycle(p.items)).toBe(true);
  c.blockedBy = [999];
  expect(hasCycle(p.items)).toBe(true);
  c.blockedBy = [];
  expect(blocked(p, b)).toBe(true);
  c.lane = "Done";
  expect(blocked(p, b)).toBe(false);
  expect(removeItem(p, b.id).items[0].blockedBy).toEqual([]);
});

test("renaming labels and deleting modules also updates archived cards", () => {
  const p = board();
  p.items[0].archived = true;
  const renamed = changeGroup(p, "labels", "Design", "New", "#cccccc");
  const updated = changeGroup(renamed, "modules", "Website", "");
  expect(updated.items[0]).toMatchObject({
    labels: ["New"],
    module: "",
    archived: true,
  });
  expect(updated.labelColors?.New).toBe("#cccccc");
  expect(p.items[0].labels).toEqual(["Design"]);
});

test("Home respects local week boundaries, column roles, and archived items", () => {
  const p = {
    ...board(),
    lanes: ["Finished", "Next", "Active"],
    doneLane: "Finished",
    progressLane: "Active",
    next: 6,
    items: [
      task(1, "Active", "2026-12-18"),
      task(2, "Next", "2026-12-20"),
      task(3, "Next", "2026-12-21"),
      task(4, "Finished", "2026-12-17"),
      { ...task(5, "Next", "2026-12-17"), archived: true },
    ],
  };
  const groups = dashboard(p, new Date(2026, 11, 19, 23));
  expect(Object.values(groups).map((rows) => rows.map((i) => i.id))).toEqual([
    [1],
    [2],
    [1],
  ]);
});

const settings: Options = {
  singular: "book",
  plural: "Books",
  priority: "Low",
  types: ["Book", ...defaultTypes],
  template: "## Notes",
  hidden: ["Priority"],
  fields: [{ id: "fa", name: "Author", kind: "Text", show: true }],
  colors: {},
  limits: {},
  start: "Backlog",
};

test("single-type cards round-trip through multiple selections", () => {
  const item = task(1, "Backlog");
  expect(taskTypes(item)).toEqual(["Task"]);
  const combined = withTypes(item, ["Task", "Book"]);
  expect(taskTypes(combined)).toEqual(["Task", "Book"]);
  const single = withTypes(combined, ["Book"]);
  expect(single.type).toBe("Book");
  expect(single.extraTypes).toBeUndefined();
});

test("restorable card types must still be compatible with board rules", () => {
  const p = { ...board(), options: { ...settings, exclusiveTypes: ["Bug"] } };
  expect(validTypes(p, ["Bug"])).toBe(true);
  expect(validTypes(p, ["Task", "Book"])).toBe(true);
  for (const kinds of [
    [],
    ["Removed"],
    ["Book", "Book"],
    ["Task", "Bug"],
    ["Bug", "Task"],
  ]) {
    expect(validTypes(p, kinds)).toBe(false);
  }
});

test("column edits preserve card identity, archive state, defaults and limits", () => {
  const p = board();
  p.items[0].archived = true;
  p.items[0].values = { fa: "Jane Austen" };
  p.items[0].type = "Book";
  const cols = initialColumns(p);
  cols[0].name = "Queue";
  cols[0].limit = "2";
  cols.reverse();
  const saved = applyColumns({ ...p, options: settings }, cols, {
    start: 0,
    progress: 1,
    done: 3,
  });
  expect(saved.items[0]).toEqual({ ...p.items[0], lane: "Queue" });
  expect(saved.options).toMatchObject({
    start: "Queue",
    limits: { Queue: 2 },
    fields: settings.fields,
  });
  expect(saved.doneLane).toBe("Done");
  expect(saved.progressLane).toBe("In progress");
  expect(saved.lanes.at(-1)).toBe("Queue");
});

test("presets assign old columns to chosen destinations", () => {
  const p = board();
  const columns = initialColumns({
    ...p,
    lanes: ["Unread", "Reading", "Finished"],
  });
  const mapping = layoutMapping(p, columns);
  mapping.set("In review", 0);
  const next = applyColumns(
    { ...p, options: settings },
    columns,
    { start: 0, progress: 1, done: 2 },
    mapping,
  );
  expect(next.items.map((i) => i.lane)).toEqual([
    "Unread",
    "Reading",
    "Unread",
    "Finished",
  ]);
});
