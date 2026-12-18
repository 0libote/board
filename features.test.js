import test from "node:test";
import assert from "node:assert/strict";
import { workspace } from "./workspace.js";
import {
  blocked,
  changeGroup,
  removeItem,
  dashboard,
  dependents,
} from "./src/model.js";

import { previousDatabase } from "./fixture.js";
function fixture(t) {
  const store = workspace(previousDatabase(t));
  t.after(() => store.close());

  return store;
}
test("task history records committed changes and completion only, including restore", (t) => {
  const store = fixture(t);
  const state = store.read();
  const p = state.projects[0],
    i = p.items[0];
  const previous = i.title;
  i.title = "Updated";
  i.lane = "Done";
  assert.equal(store.save(state), 204);
  assert.equal(store.save(state), 409);
  const events = store.history(p.key, i.id);
  assert.equal(events.length, 1);
  assert.ok(events[0].at);
  assert.deepEqual(events[0].changes, [
    ["title", previous, "Updated"],
    ["lane", "Backlog", "Done"],
    ["completed", false, true],
  ]);
  i.title = previous;
  state.revision++;
  assert.equal(store.save(state), 204);
  assert.deepEqual(store.history(p.key, i.id)[0].changes, [
    ["title", "Updated", previous],
  ]);
  state.projects = [removeItem(p, i.id)];
  state.revision++;
  assert.equal(store.save(state), 204);
  assert.deepEqual(store.history(p.key, i.id), []);
});
test("dependencies prevent cycles and dangling references, and resolve on completion or deletion", (t) => {
  const store = fixture(t),
    state = store.read(),
    p = state.projects[0];
  const [a, b, c] = p.items;
  a.blockedBy = [b.id];
  b.blockedBy = [c.id];
  assert.deepEqual([...dependents(p.items, c.id)], [c.id, b.id, a.id]);
  c.blockedBy = [a.id];
  assert.equal(store.save(state), 422);
  c.blockedBy = [999];
  assert.equal(store.save(state), 422);
  c.blockedBy = [];
  assert.ok(blocked(p, b));
  c.lane = "Done";
  assert.equal(blocked(p, b), false);
  state.projects = [removeItem(p, b.id)];
  assert.deepEqual(state.projects[0].items[0].blockedBy, []);
  assert.equal(store.save(state), 204);
});
test("label and module management preserves archived assignments and updates colors", (t) => {
  const store = fixture(t),
    state = store.read(),
    p = state.projects[0];
  const item = p.items[0];
  item.archived = true;
  const renamed = changeGroup(p, "labels", item.labels[0], "New", "#cccccc");
  const updated = changeGroup(renamed, "modules", item.module, "");
  state.projects = [updated];
  assert.equal(store.save(state), 204);
  const saved = store.read().projects[0];
  assert.deepEqual(saved.items[0].labels, ["New"]);
  assert.equal(saved.items[0].module, "");
  assert.equal(saved.labelColors.New, "#cccccc");
});
test("Home respects local week boundaries, column roles, and archived items", () => {
  const p = {
    lanes: ["Finished", "Next", "Active"],
    doneLane: "Finished",
    progressLane: "Active",
    items: [
      { id: 1, lane: "Active", due: "2026-12-18" },
      { id: 2, lane: "Next", due: "2026-12-20" },
      { id: 3, lane: "Next", due: "2026-12-21" },
      { id: 4, lane: "Finished", due: "2026-12-17" },
      { id: 5, lane: "Next", due: "2026-12-17", archived: true },
    ],
  };
  const groups = dashboard(p, new Date(2026, 11, 19, 23));
  assert.deepEqual(
    Object.values(groups).map((rows) => rows.map((i) => i.id)),
    [[1], [2], [1]],
  );
});

import {
  applyColumns,
  initialColumns,
  layoutMapping,
  defaultTypes,
} from "./src/model.js";
const settings = {
  singular: "book",
  plural: "Books",
  priority: "Low",
  types: ["Book", ...defaultTypes],
  template: "## Notes",
  hidden: ["Priority"],
  fields: [{ id: "fa", name: "Author", kind: "Text", show: true }],
};
test("column edits preserve card identity, archive state, defaults and limits", (t) => {
  const store = fixture(t);
  const state = store.read();
  const [p] = state.projects;
  p.items[0].archived = true;
  p.items[0].values = { fa: "Jane Austen" };
  p.items[0].type = "Book";
  const cols = initialColumns(p);
  cols[0].name = "Queue";
  cols[0].limit = "2";
  cols.reverse();
  const next = applyColumns({ ...p, options: settings }, cols, {
    start: 0,
    progress: 1,
    done: 3,
  });
  assert.equal(store.save({ ...state, projects: [next] }), 204);
  const [saved] = store.read().projects;
  assert.deepEqual(saved.items[0], { ...p.items[0], lane: "Queue" });
  assert.equal(saved.options.start, "Queue");
  assert.equal(saved.options.limits.Queue, 2);
  assert.equal(saved.doneLane, "Done");
  assert.equal(saved.progressLane, "In progress");
  assert.equal(saved.lanes.at(-1), "Queue");
  assert.equal(saved.options.fields[0].name, "Author");
  for (const patch of [
    { start: "Missing" },
    { types: ["Book"] },
    { fields: [] },
    { limits: { Queue: -1 } },
  ]) {
    const current = store.read();
    Object.assign(current.projects[0].options, patch);
    assert.equal(store.save(current), 422);
  }
});
test("presets map all existing cards and allow assigning old columns to a chosen destination", (t) => {
  const store = fixture(t),
    state = store.read(),
    [p] = state.projects;
  const columns = initialColumns({ lanes: ["Unread", "Reading", "Finished"] });
  const mapping = layoutMapping(p, columns);
  mapping.set("In review", 0);
  const next = applyColumns(
    { ...p, options: settings },
    columns,
    { start: 0, progress: 1, done: 2 },
    mapping,
  );
  assert.equal(store.save({ ...state, projects: [next] }), 204);
  assert.equal(next.items.length, p.items.length);
  assert.equal(next.items.find((i) => i.id === 17).lane, "Unread");
  assert.equal(next.items.find((i) => i.id === 15).lane, "Finished");
});
