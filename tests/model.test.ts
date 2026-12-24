import { expect, test } from "vitest";
import { board, task } from "./fixtures";
import type { Options } from "../src/generated";
import {
  applyColumns,
  blocked,
  changeGroup,
  dashboard,
  defaultTags,
  dependents,
  hasCycle,
  initialColumns,
  layoutMapping,
  removeItem,
  saveTag,
  validTags,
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

test("renaming tags and deleting modules also updates archived cards", () => {
  const p = board();
  p.items[0].archived = true;
  const renamed = changeGroup(p, "tags", "Design", "New", "#cccccc");
  const updated = changeGroup(renamed, "modules", "Website", "");
  expect(updated.items[0]).toMatchObject({
    tags: ["New"],
    module: "",
    archived: true,
  });
  expect(updated.tagColors?.New).toBe("#cccccc");
  expect(p.items[0].tags).toEqual(["Design"]);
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

  template: "## Notes",
  hidden: ["Priority"],
  colors: {},
  limits: {},
  start: "Backlog",
};

test("restore allows empty or combined tags but rejects missing and duplicate tags", () => {
  const p = { ...board(), tags: ["Book", ...defaultTags], options: settings };
  expect(validTags(p, [])).toBe(true);
  expect(validTags(p, ["Task", "Book"])).toBe(true);
  expect(validTags(p, ["Removed"])).toBe(false);
  expect(validTags(p, ["Book", "Book"])).toBe(false);
});
test("column edits preserve card identity, archive state, defaults and limits", () => {
  const p = board();
  p.items[0].archived = true;
  p.items[0].tags = ["Book"];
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

test("tag deletion drops only its shared answers, including on archived cards", () => {
  const p = board();
  const shared = {
    id: "f-a",
    label: "Notes",
    kind: "text",
    position: "above",
    tag: "Design",
    lane: "",
  } as const;
  p.fields = [shared];
  const item = p.items[0];
  item.archived = true;
  item.fields = [
    { ...shared, id: "f-b", tag: "", kind: "move", lane: "Backlog" },
  ];
  item.customValues = {
    "f-a": "Keep on rename",
    "f-b": "2030-01-01T12:00:00Z",
  };
  const renamed = changeGroup(p, "tags", "Design", "Review");
  expect(renamed.fields?.[0].tag).toBe("Review");
  expect(renamed.items[0].customValues).toEqual(item.customValues);
  const deleted = changeGroup(renamed, "tags", "Review", "");
  expect(deleted.fields).toEqual([]);
  expect(deleted.items[0].customValues).toEqual({
    "f-b": "2030-01-01T12:00:00Z",
  });
  const columns = initialColumns(deleted);
  columns[0].name = "Ready";
  const next = applyColumns({ ...deleted, options: settings }, columns, {
    start: 0,
    progress: 1,
    done: 3,
  });
  expect(next.items[0].fields?.[0].lane).toBe("Ready");
});

test("editing one tag preserves shared fields, order and answers on other tags", () => {
  const p = board();
  const field = {
    id: "f-a",
    tag: "Design",
    label: "Brief",
    position: "above",
    kind: "text",
    lane: "",
  } as const;
  const other = { ...field, id: "f-all", tag: "" };
  const second = { ...field, id: "f-b" };
  p.fields = [field, other, second];
  p.items[0].customValues = { "f-a": "one", "f-b": "two", "f-all": "three" };
  const next = saveTag(p, "Design", "Art", "#abcdef", [second, field]);
  expect(next.fields.map((f) => f.id)).toEqual(["f-b", "f-all", "f-a"]);
  expect(next.items[0].customValues).toEqual(p.items[0].customValues);
  const updated = saveTag(next, "Art", "Art", "#abcdef", [field]);
  expect(updated.items[0].customValues).toEqual({
    "f-a": "one",
    "f-all": "three",
  });
  expect(updated.fields.find((f) => f.id === "f-all")).toEqual(other);
});
