import { afterEach, expect, test, vi } from "vitest";
import { persist, type Mutation } from "../src/api";
import { board, task } from "./fixtures";

afterEach(() => {
  vi.unstubAllGlobals();
});

async function request(mutation?: Mutation) {
  const current = { revision: 7, projects: [board()] };
  const next = { revision: 8, projects: [{ ...board(), name: "Edited" }] };
  const send = vi
    .fn<typeof fetch>()
    .mockResolvedValue(new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", send);
  await persist(current, next, mutation);
  expect(send).toHaveBeenCalledOnce();
  const [path, init] = send.mock.calls[0];
  expect(init?.headers).toEqual({ "Content-Type": "application/json" });
  return { path, method: init?.method, body: JSON.parse(String(init?.body)) };
}

test.each([
  [undefined, "/api/tasks/2"],
  [3, "/api/tasks/2?before=3"],
  [0, "/api/tasks/2?before=0"],
] as const)(
  "editing or moving one card sends only that card (before %s)",
  async (before, path) => {
    const item = task(2, "Done");
    expect(await request({ item, before })).toEqual({
      method: "PATCH",
      path,
      body: { revision: 7, item },
    });
  },
);

test("creation and deletion use the last confirmed revision", async () => {
  const item = task(5, "Backlog");
  expect(await request({ item })).toEqual({
    method: "POST",
    path: "/api/tasks",
    body: { revision: 7, item },
  });
  expect(await request({ remove: 2 })).toEqual({
    method: "DELETE",
    path: "/api/tasks/2",
    body: { revision: 7 },
  });
});

test("board-wide edits send the new project with the previous revision", async () => {
  expect(await request()).toEqual({
    method: "PUT",
    path: "/api/workspace",
    body: { revision: 7, projects: [{ ...board(), name: "Edited" }] },
  });
});
