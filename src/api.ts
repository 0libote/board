import type { Task, TaskEdit, Workspace } from "./generated";
export type Mutation = { item: Task; before?: number } | { remove: number };
export const endpoint = "/api/workspace";
export function persist(
  current: Workspace,
  next: Workspace,
  mutation?: Mutation,
) {
  const { revision } = current;
  const headers = { "Content-Type": "application/json" };
  if (!mutation)
    return fetch(endpoint, {
      method: "PUT",
      headers,
      body: JSON.stringify({ ...next, revision }),
    });
  if ("remove" in mutation)
    return fetch("/api/tasks/" + mutation.remove, {
      method: "DELETE",
      headers,
      body: JSON.stringify({ revision }),
    });
  const { item, before } = mutation;
  const create = item.id === current.projects[0].next;
  const position = before === undefined ? "" : "?before=" + before;
  const payload: TaskEdit = { revision, item };
  return fetch(create ? "/api/tasks" : "/api/tasks/" + item.id + position, {
    method: create ? "POST" : "PATCH",
    headers,
    body: JSON.stringify(payload),
  });
}

export function watchWorkspace(receive: (revision: number) => void) {
  let socket: WebSocket | undefined;
  let timer: number | undefined;
  let delay = 1000;

  function stop() {
    clearTimeout(timer);
    socket?.close();
    socket = undefined;
  }

  function connect() {
    stop();
    if (document.hidden) return;
    const current = new WebSocket(endpoint + "/live");
    socket = current;
    current.onmessage = ({ data }) => {
      if (current !== socket) return;
      delay = 1000;
      receive(Number(data));
    };
    current.onclose = () => {
      if (current !== socket) return;
      timer = window.setTimeout(connect, delay);
      delay = Math.min(delay * 2, 30000);
    };
  }

  connect();
  document.addEventListener("visibilitychange", connect);
  window.addEventListener("online", connect);
  return () => {
    stop();
    document.removeEventListener("visibilitychange", connect);
    window.removeEventListener("online", connect);
  };
}

export function loadWorkspace(receive: (workspace: Workspace) => void) {
  const controller = new AbortController();
  let timer: number | undefined;
  async function load() {
    try {
      const response = await fetch(endpoint, {
        signal: AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(15000),
        ]),
      });
      if (!response.ok) throw Error();
      const next: Workspace = await response.json();
      if (!controller.signal.aborted) receive(next);
    } catch {
      if (!controller.signal.aborted) timer = window.setTimeout(load, 5000);
    }
  }
  void load();
  return () => {
    controller.abort();
    clearTimeout(timer);
  };
}
