import type { Board, Task } from "../src/generated";

export function task(id: number, lane: string, due = ""): Task {
  return {
    id,
    title: `Card ${id}`,
    lane,
    type: "Task",
    priority: "Medium",
    labels: ["Design"],
    module: "Website",
    notes: "",
    archived: false,
    due,
  };
}

export function board(): Board {
  return {
    key: "TEST",
    name: "Test",
    labels: ["Design"],
    modules: ["Website"],
    next: 5,
    lanes: ["Backlog", "In progress", "In review", "Done"],
    items: [
      task(1, "Backlog"),
      task(2, "In progress"),
      task(3, "In review"),
      task(4, "Done"),
    ],
  };
}
