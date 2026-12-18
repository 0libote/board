import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { previousDatabase } from "./fixture.js";
import { workspace, legacyExample } from "./workspace.js";

test("edits and archive state persist after reopening, stale writes leave data intact", (t) => {
  const path = previousDatabase(t);
  const first = workspace(path);
  const state = first.read();

  const stale = first.read();
  const p = state.projects[0];
  Object.assign(p.items[0], {
    title: "New title",
    lane: p.lanes[2],
    archived: true,
  });
  assert.equal(first.save(state), 204);
  first.close();
  const reopened = workspace(path);
  t.after(() => reopened.close());
  assert.equal(reopened.save(stale), 409);
  assert.deepEqual(reopened.read(), { ...state, revision: 1 });
});

test("invalid references, duplicate IDs and oversized writes cannot corrupt a workspace", (t) => {
  const store = workspace(previousDatabase(t));
  t.after(() => store.close());
  const state = store.read();

  const p = state.projects[0];
  const item = p.items[0];
  for (const bad of [
    { id: p.items[1].id },
    { id: p.next },
    { labels: ["unknown"] },
    { module: "unknown" },
    { lane: "unknown" },
    { title: " " },
    { due: "2026-02-31" },
  ]) {
    p.items[0] = { ...item, ...bad };
    assert.equal(store.save(state), 422);
  }
  p.items = Array.from({ length: 101 }, (_, i) => ({
    ...item,
    id: i + 1,
    notes: "a".repeat(50000),
  }));
  p.next = 102;
  assert.equal(store.save(state), 413);
  assert.equal(store.read().revision, 0);
});

test("new installations have exactly one empty board with a stable key", (t) => {
  const store = workspace(":memory:");
  t.after(() => store.close());
  const state = store.read(),
    [board] = state.projects;
  assert.equal(state.projects.length, 1);
  assert.deepEqual(board.items, []);
  for (const projects of [
    [],
    [board, { ...board, key: "NEW" }],
    [{ ...board, archived: true }],
    [{ ...board, key: "NEW" }],
  ])
    assert.equal(store.save({ ...state, projects }), 422);
  assert.equal(store.read().revision, 0);
});

test("an untouched demo is backed up and the personal board remains empty", (t) => {
  const [demo] = legacyExample(1700000000000);
  demo.next++;
  const mine = {
    ...demo,
    name: "Personal",
    key: "ME",
    items: [],
    labels: [],
    modules: [],
    next: 1,
  };
  const path = previousDatabase(t, [demo, mine]);
  const store = workspace(path);
  assert.deepEqual(store.read(), { revision: 1, projects: [mine] });
  store.close();
  const db = new DatabaseSync(path);
  assert.deepEqual(
    JSON.parse(
      db.prepare("SELECT projects FROM before_single_board").get().projects,
    ),
    [demo, mine],
  );
  db.close();
  const again = workspace(path);
  assert.equal(again.read().revision, 1);
  again.close();
});

test("legacy items, archived tasks, links and history survive ID collisions", (t) => {
  const [a] = legacyExample();
  a.items[0].title = "Edited";
  const b = { ...structuredClone(a), key: "B", archived: true };
  b.items[0].blockedBy = [b.items[1].id];
  const path = previousDatabase(t, [a, b]);
  const db = new DatabaseSync(path);
  db.prepare("INSERT INTO history VALUES(?,?,?,?,?)").run(
    "B",
    24,
    0,
    "2026-01-01",
    JSON.stringify([["blockedBy", [], [23]]]),
  );
  db.close();
  const store = workspace(path);
  t.after(() => store.close());
  const state = store.read(),
    [board] = state.projects;
  assert.equal(board.items.length, 26);
  assert.equal(board.items[13].archived, true);
  assert.deepEqual(board.items[13].blockedBy, [26]);
  assert.deepEqual(store.history("PRO", 25)[0].changes, [
    ["blockedBy", [], [26]],
  ]);
  assert.equal(store.save(state), 204);
});
