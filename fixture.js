import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { workspace, legacyExample } from "./workspace.js";

export function previousDatabase(t, projects = legacyExample()) {
  const dir = mkdtempSync(join(tmpdir(), "board-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "board.sqlite");
  workspace(path).close();
  const db = new DatabaseSync(path);
  db.prepare("UPDATE workspace SET projects=?").run(JSON.stringify(projects));
  db.close();
  return path;
}
