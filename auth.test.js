import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { accounts, sessionCookie } from "./auth.js";
import { workspace } from "./workspace.js";

const owner = { username: "Taylor", password: "an example password" };
test("an upgrade protects existing work, keeps sessions across restarts and disables setup after registration", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "board-auth-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "board.sqlite");
  const store = workspace(path);
  t.after(() => store.close());
  const before = store.read();
  const first = accounts(path, "old password");
  assert.deepEqual(first.status(), { setup: true, protectedSetup: true });
  assert.equal((await first.authenticate("setup", owner, "lan")).code, 401);
  const created = await first.authenticate(
    "setup",
    { ...owner, setupKey: "old password" },
    "lan",
  );
  assert.equal(created.code, 204);
  first.close();
  const auth = accounts(path, "old password");
  t.after(() => auth.close());
  assert.deepEqual(auth.status(created.token), { username: owner.username });
  assert.equal((await auth.authenticate("setup", owner, "lan")).code, 409);
  auth.logout(created.token);
  assert.deepEqual(auth.status(created.token), { setup: false });
  assert.equal(
    (
      await auth.authenticate(
        "login",
        { ...owner, password: "wrong password" },
        "lan",
      )
    ).code,
    401,
  );
  const signedIn = await auth.authenticate("login", owner, "lan");
  assert.equal(signedIn.code, 204);
  assert.notEqual(signedIn.token, created.token);
  assert.match(
    sessionCookie(signedIn.token, true),
    /HttpOnly; SameSite=Strict; Max-Age=2592000; Secure/,
  );
  assert.deepEqual(store.read(), before);
});
test("only one concurrent first visitor can create an owner", async (t) => {
  const auth = accounts(":memory:");
  t.after(() => auth.close());
  assert.equal(
    (await auth.authenticate("setup", { ...owner, password: "short" }, "a"))
      .code,
    422,
  );
  const results = await Promise.all(
    ["a", "b"].map((username) =>
      auth.authenticate("setup", { ...owner, username }, username),
    ),
  );
  assert.deepEqual(results.map((x) => x.code).sort(), [204, 409]);
});
test("setup key attempts are limited", async (t) => {
  const auth = accounts(":memory:", "key");
  t.after(() => auth.close());
  for (let i = 0; i < 10; i++)
    assert.equal((await auth.authenticate("setup", owner, "a")).code, 401);
  assert.equal((await auth.authenticate("setup", owner, "a")).code, 429);
});
