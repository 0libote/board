import { Confirmation } from "./confirmation";
import type { Task, Board } from "./generated";
import type { Editor, InputField, Save, Update, View } from "./ui";
import type { LucideIcon } from "lucide-react";
import React, { useState } from "react";
import { Notes, History, Dependencies } from "./details";
import {
  removeItem,
  blocked,
  doneLane,
  day,
  enabled,
  tagColor,
  noun,
} from "./model";
import { Pin } from "lucide-react";
import {
  Archive,
  ArrowDown,
  ArrowUp,
  Box,
  CalendarDays,
  CircleDashed,
  CircleCheck,
  CircleDot,
  CircleFadingPlus,
  Trash2,
  Check,
  OctagonAlert,
  Minus,
} from "lucide-react";
const priorities: Record<string, LucideIcon> = {
  None: Minus,
  Low: ArrowDown,
  Medium: Minus,
  High: ArrowUp,
  Urgent: OctagonAlert,
};
const dateLabel = (date: string) =>
  new Date(date + "T12:00").toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
function IconButton({
  icon: Icon,
  label,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  onClick: React.MouseEventHandler<HTMLButtonElement>;
}) {
  return (
    <button
      type="button"
      className="icon"
      title={label}
      aria-label={label}
      onClick={onClick}
    >
      <Icon />
    </button>
  );
}
function Select({
  label,
  value,
  options,
  onChange,
  empty,
}: {
  label: string;
  value: string;
  options: string[];
  onChange: (v: string) => void;
  empty?: string;
}) {
  return (
    <label>
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {empty && <option value="">{empty}</option>}
        {options.map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
    </label>
  );
}
function Status({ index }: { index: number }) {
  const Icon =
    [CircleDashed, CircleDot, CircleFadingPlus, CircleCheck][index] ||
    CircleDashed;
  return <Icon className={"status s" + index} />;
}
function Card({
  item,
  project,
  open,
  drag,
  highlight,
  view,
  context,
  update,
}: {
  item: Task;
  project: Board;
  open: () => void;
  drag: (id: number | null) => void;
  highlight?: boolean | null;
  view: View;
  context: () => void;
  update: Update;
}) {
  const [rename, setRename] = useState(false);
  if (rename)
    return (
      <form
        className="quick"
        onSubmit={async (e) => {
          e.preventDefault();
          const title = String(
            new FormData(e.currentTarget).get("title"),
          ).trim();
          if (title && (await update({ ...item, title }))) setRename(false);
        }}
      >
        <input
          name="title"
          aria-label="Rename item"
          maxLength={200}
          autoFocus
          defaultValue={item.title}
          onKeyDown={(e) => {
            if (e.key === "Escape") setRename(false);
          }}
        />
        <div className="actions">
          <button>Save</button>
          <button type="button" onClick={() => setRename(false)}>
            Cancel
          </button>
        </div>
      </form>
    );
  const completed = doneLane(project) === item.lane;
  return (
    <button
      className={"card " + (highlight ? "target" : "")}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", String(item.id));
        drag(item.id);
      }}
      onDragEnd={() => drag(null)}
      onClick={open}
      onContextMenu={(e) => {
        e.preventDefault();
        context();
      }}
      onKeyDown={(e) => {
        if (e.key === "F2") {
          e.preventDefault();
          setRename(true);
        }
        if (!(e.ctrlKey || e.metaKey)) return;
        const index = project.lanes.indexOf(item.lane);
        const lane =
          e.key === "Enter"
            ? doneLane(project)
            : e.key === "]"
              ? project.lanes[index + 1]
              : e.key === "["
                ? project.lanes[index - 1]
                : null;
        if (lane) {
          e.preventDefault();
          update({ ...item, lane });
        }
      }}
      data-id={item.id}
      data-complete={completed}
    >
      <CardContent item={item} project={project} view={view} />
    </button>
  );
}

export function CardContent({
  item,
  project,
  view,
}: {
  item: Task;
  project: Board;
  view: View;
}) {
  const visible = (name: string) =>
    enabled(project, name) && !view.fields.includes(name);
  const Priority = priorities[item.priority];
  return (
    <>
      <span className="meta">
        {visible("Tags") &&
          item.tags.map((tag) => (
            <span
              className="card-tag"
              key={tag}
              style={
                { "--tag-color": tagColor(project, tag) } as React.CSSProperties
              }
            >
              {tag}
            </span>
          ))}
        {visible("ID") && project.key + "-" + item.id}
        {item.pinned && <Pin />}
        {enabled(project, "Dependencies") && blocked(project, item) && (
          <span className="blocked">Blocked</span>
        )}
      </span>
      <strong>{item.title}</strong>
      <span className="tags">
        {visible("Due date") && item.due && (
          <span className="date" title={item.due}>
            <CalendarDays />
            {dateLabel(item.due)}
          </span>
        )}
        {visible("Priority") && item.priority !== "None" && (
          <span
            className="priority"
            title={item.priority + " priority"}
            aria-label={item.priority + " priority"}
          >
            <Priority className={item.priority} />
            {item.priority}
          </span>
        )}
        {visible("Module") && item.module && (
          <span className="chip">
            <Box />
            {item.module}
          </span>
        )}
        {project.options?.fields.map(
          (f) =>
            f.show &&
            item.values?.[f.id] && (
              <span className="chip" key={f.id}>
                {f.name} {f.kind === "Checkbox" ? "✓" : item.values[f.id]}
              </span>
            ),
        )}
      </span>
    </>
  );
}

export function ItemEditor({
  p,
  draft,
  edit,
  existing,
  field,
  setError,
  update,
  save,
  dirty,
  busy,
  close,
}: Editor<Task> & {
  p: Board;
  existing: boolean;
  field: InputField;
  setError: (e: string) => void;
  update: Update;
  save: Save;
  dirty: boolean;
  busy: boolean;
  close: () => void;
}) {
  const [history, tab] = useState(false);
  const selected = draft.tags;
  const [tagQuery, setTagQuery] = useState("");
  const available = [...new Set([...p.tags, ...selected])];
  const query = tagQuery.trim().toLowerCase();
  const match = available.find((tag) => tag.toLowerCase() === query);
  function addTag() {
    if (!query) return;
    const tag = match ?? tagQuery.trim();
    if (!selected.includes(tag)) edit({ ...draft, tags: [...selected, tag] });
    setTagQuery("");
  }
  const dueId = React.useId();
  const [deleting, setDeleting] = useState(false);

  function choice(
    label: string,
    name: "lane" | "priority" | "module",
    options: string[],
    empty?: string,
  ) {
    return (
      <Select
        label={label}
        options={options}
        empty={empty}
        value={draft[name]}
        onChange={(v) => edit({ ...draft, [name]: v })}
      />
    );
  }
  return (
    <form
      className={history ? "inspector browsing-history" : "inspector"}
      onSubmit={(e) => {
        e.preventDefault();
        if (!draft.title.trim()) return setError("Enter a title.");
        update({ ...draft, title: draft.title.trim() });
      }}
    >
      {existing && (
        <div className="actions">
          <button
            type="button"
            className={!history ? "active" : ""}
            onClick={() => tab(false)}
          >
            Details
          </button>
          <button
            type="button"
            className={history ? "active" : ""}
            onClick={() => tab(true)}
          >
            History
          </button>
          <em />
          <small>{busy ? "Saving…" : dirty ? "Unsaved" : "Saved"}</small>
        </div>
      )}
      {history ? (
        <History
          p={p}
          draft={draft}
          restore={async (item) => {
            if (await update(item, true)) {
              edit(item);
              tab(false);
            }
          }}
        />
      ) : (
        <>
          <input
            autoFocus={!existing}
            required
            maxLength={200}
            aria-label="Title"
            placeholder={noun(p) + " title"}
            {...field("title")}
          />
          <div className="item-body">
            <div className="item-content">
              {enabled(p, "Notes") && (
                <Notes
                  existing={existing}
                  draft={draft}
                  edit={edit}
                  field={field}
                />
              )}
              {p.items.some((i) => i.id !== draft.id) &&
                enabled(p, "Dependencies") && (
                  <Dependencies p={p} draft={draft} edit={edit} />
                )}
            </div>
            <div className="item-fields">
              <div className="properties">
                {choice("Status", "lane", p.lanes)}
                {enabled(p, "Priority") &&
                  choice("Priority", "priority", Object.keys(priorities))}
                {p.modules.length > 0 &&
                  enabled(p, "Module") &&
                  choice("Module", "module", p.modules, "No module")}
                {p.options?.fields.map((f) => {
                  const value = draft.values?.[f.id] || "";
                  const checkbox = f.kind === "Checkbox";
                  return (
                    <label key={f.id} className={checkbox ? "tick" : ""}>
                      {f.name}
                      <input
                        placeholder={checkbox ? undefined : "Add value"}
                        type={f.kind.toLowerCase()}
                        maxLength={500}
                        step={f.kind === "Number" ? "any" : undefined}
                        {...(checkbox ? { checked: !!value } : { value })}
                        onChange={(e) => {
                          const next = checkbox
                            ? e.target.checked
                              ? "yes"
                              : ""
                            : e.target.value;
                          const values = { ...draft.values, [f.id]: next };
                          if (!next) delete values[f.id];
                          edit({ ...draft, values });
                        }}
                      />
                    </label>
                  );
                })}
                {enabled(p, "Due date") && (
                  <div className="due-field">
                    <label htmlFor={dueId}>Due date</label>
                    <div>
                      <input id={dueId} type="date" {...field("due")} />
                      <button
                        type="button"
                        onClick={() =>
                          edit({ ...draft, due: draft.due ? "" : day() })
                        }
                      >
                        {draft.due ? "Clear" : "Today"}
                      </button>
                    </div>
                  </div>
                )}
              </div>
              {enabled(p, "Tags") && (
                <>
                  Tags
                  <div className="choices" role="group" aria-label="Tags">
                    <div className="tag-search">
                      <input
                        aria-label="Find or create tag"
                        placeholder="Find or create…"
                        maxLength={200}
                        value={tagQuery}
                        onChange={(e) => setTagQuery(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                            e.preventDefault();
                            addTag();
                          }
                        }}
                      />
                      {query && !match && (
                        <button type="button" onClick={addTag}>
                          + Create
                        </button>
                      )}
                    </div>
                    {available
                      .filter((tag) => tag.toLowerCase().includes(query))
                      .map((tag) => {
                        const active = selected.includes(tag);
                        return (
                          <button
                            type="button"
                            key={tag}
                            aria-pressed={active}
                            className={active ? "active" : ""}
                            onClick={() =>
                              edit({
                                ...draft,
                                tags: active
                                  ? selected.filter((t) => t !== tag)
                                  : [...selected, tag],
                              })
                            }
                          >
                            <i style={{ background: tagColor(p, tag) }} />
                            {tag}
                            {active && <Check />}
                          </button>
                        );
                      })}
                  </div>
                </>
              )}
            </div>
          </div>
          <div className="actions editor-actions">
            <button
              type="button"
              className={draft.pinned ? "active" : ""}
              title={draft.pinned ? "Unpin" : "Pin to sidebar"}
              aria-label="Pin to sidebar"
              aria-pressed={!!draft.pinned}
              onClick={() => edit({ ...draft, pinned: !draft.pinned })}
            >
              <Pin />
            </button>
            {existing && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    update({ ...draft, archived: !draft.archived })
                  }
                >
                  <Archive />
                  {draft.archived ? "Restore" : "Archive"}
                </button>
                <IconButton
                  icon={Trash2}
                  label="Delete item"
                  onClick={() => setDeleting(true)}
                />
                {deleting && (
                  <Confirmation
                    title={"Delete " + p.key + "-" + draft.id + "?"}
                    description={
                      "“" +
                      (draft.title.trim() || "Untitled") +
                      "” and its history will be permanently deleted."
                    }
                    action="Delete permanently"
                    busy={busy}
                    onCancel={() => setDeleting(false)}
                    onConfirm={() => {
                      setDeleting(false);
                      save(removeItem(p, draft.id), { remove: draft.id });
                    }}
                  />
                )}
              </>
            )}
            <em />
            {existing ? (
              <button
                type="button"
                className="primary"
                disabled={busy}
                onClick={close}
              >
                Done
              </button>
            ) : (
              <button className="primary">Create {noun(p)}</button>
            )}
          </div>
        </>
      )}
    </form>
  );
}
export { IconButton, Select, Status, Card, priorities };
