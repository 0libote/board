import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { workspace } from "./workspace.js";

test("edits and archive state persist after reopening, stale writes leave data intact", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "board-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "board.sqlite");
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
  const store = workspace(":memory:");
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
