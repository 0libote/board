import { afterEach, expect, test, vi } from "vitest";
import {
  persist,
  loadWorkspace,
  watchWorkspace,
  type Mutation,
} from "../src/api";
import { board, task } from "./fixtures";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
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

test("the live connection reconnects and ignores messages from closed sockets", async () => {
  vi.useFakeTimers();
  const tab = Object.assign(new EventTarget(), { hidden: false });
  vi.stubGlobal("document", tab);
  vi.stubGlobal("window", Object.assign(new EventTarget(), { setTimeout }));
  class Socket {
    onmessage?: (event: MessageEvent) => void;
    onclose?: () => void;
    constructor() {
      sockets.push(this);
    }
    close() {}
  }
  const sockets: Socket[] = [];
  vi.stubGlobal("WebSocket", Socket);
  const receive = vi.fn();
  const stop = watchWorkspace(receive);
  sockets[0].onmessage!(new MessageEvent("message", { data: "7" }));
  expect(receive).toHaveBeenCalledWith(7);
  sockets[0].onclose!();
  await vi.advanceTimersByTimeAsync(1000);
  expect(sockets).toHaveLength(2);
  tab.hidden = true;
  tab.dispatchEvent(new Event("visibilitychange"));
  sockets[1].onmessage!(new MessageEvent("message", { data: "8" }));
  expect(receive).toHaveBeenCalledOnce();
  tab.hidden = false;
  tab.dispatchEvent(new Event("visibilitychange"));
  expect(sockets).toHaveLength(3);
  stop();
  sockets[2].onclose!();
  await vi.advanceTimersByTimeAsync(30000);
  expect(sockets).toHaveLength(3);
});

test("failed snapshot downloads retry and cleanup ignores late responses", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("window", { setTimeout });
  const late = Promise.withResolvers<Response>();
  const send = vi
    .fn<typeof fetch>()
    .mockRejectedValueOnce(new Error("offline"))
    .mockReturnValueOnce(late.promise);
  vi.stubGlobal("fetch", send);
  const receive = vi.fn();
  const stop = loadWorkspace(receive);
  await vi.advanceTimersByTimeAsync(5000);
  expect(send).toHaveBeenCalledTimes(2);
  stop();
  late.resolve(Response.json({ revision: 8, projects: [board()] }));
  await vi.advanceTimersByTimeAsync(5000);
  expect(receive).not.toHaveBeenCalled();
});
