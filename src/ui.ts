import type { Board, Task } from "./generated";
export type Group = "tags" | "modules";
export type Filters = Partial<
  Record<Group | "priority" | "lane" | "additionalTag", string>
>;
export type View = {
  group: string;
  collapsed: string[];
  fields: string[];
  list: boolean;
  sort: string;
  filter: Filters;
  hideDone?: boolean;
  openAfterQuickAdd?: boolean;
};
export type DisplayProps = {
  view: View;
  change: (patch: Partial<View>) => void;
};
export type Save = (
  board: Board,
  mutation?: import("./api").Mutation,
) => Promise<boolean | undefined>;
export type Update = (
  task: Task,
  stay?: boolean,
) => Promise<boolean | undefined>;
export type Navigate = (page: string, filter?: Filters) => void;
export type Editor<T> = { draft: T; edit: (draft: T) => void };
export type InputField = (key: "title" | "notes" | "due") => {
  value: string;
  onChange: (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
  ) => void;
};
