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
