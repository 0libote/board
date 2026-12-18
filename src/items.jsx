import React, { useState } from "react";
import { Notes, History, Dependencies } from "./details";
import {
  removeItem,
  blocked,
  doneLane,
  enabled,
  cardTypes,
  noun,
} from "./model";
import { Pin } from "lucide-react";
import {
  Archive,
  SquareCheck,
  Bug,
  Diamond,
  Zap,
  CalendarDays,
  CircleDashed,
  CircleCheck,
  CircleDot,
  CircleFadingPlus,
  Trash2,
  Check,
  SignalLow,
  SignalMedium,
  SignalHigh,
  OctagonAlert,
  Minus,
} from "lucide-react";
const types = { Task: SquareCheck, Bug, Feature: Diamond, Improvement: Zap };
const priorities = {
  None: Minus,
  Low: SignalLow,
  Medium: SignalMedium,
  High: SignalHigh,
  Urgent: OctagonAlert,
};
const colors = [
  "#9865eb",
  "#3595f6",
  "#13b697",
  "#ed9a31",
  "#ee75af",
  "#ef6065",
  "#839139",
];

const dateLabel = (date) =>
  new Date(date + "T12:00").toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
function IconButton({ icon: Icon, label, onClick }) {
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
function Select({ label, value, options, onChange, empty }) {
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
function Status({ index }) {
  const Icon =
    [CircleDashed, CircleDot, CircleFadingPlus, CircleCheck][index] ||
    CircleDashed;
  return <Icon className={"status s" + index} />;
}
function Card({ item, project, open, drag, highlight, view, context, update }) {
  const [rename, setRename] = useState(false);
  const visible = (name) =>
    enabled(project, name) && !view.fields.includes(name);
  if (rename)
    return (
      <form
        className="quick"
        onSubmit={async (e) => {
          e.preventDefault();
          const title = e.target.elements.title.value.trim();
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
  const Type = Object.hasOwn(types, item.type) ? types[item.type] : Diamond,
    Priority = priorities[item.priority];
  return (
    <button
      className={"card " + (highlight ? "target" : "")}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", item.id);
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
    >
      <span className="meta">
        {visible("Type") && (
          <span title={item.type}>
            <Type
              className={
                Object.hasOwn(types, item.type) ? item.type : "Feature"
              }
            />
            {!Object.hasOwn(types, item.type) && item.type}
          </span>
        )}
        {visible("ID") && project.key + "-" + item.id}
        {item.pinned && <Pin />}
        {enabled(project, "Dependencies") && blocked(project, item) && (
          <span className="blocked">Blocked</span>
        )}
        {visible("Priority") && (
          <span className="push" title={item.priority + " priority"}>
            <Priority className={item.priority} />
          </span>
        )}
      </span>
      <strong>{item.title}</strong>
      <span className="tags">
        {visible("Module") && item.module && (
          <span className="chip">{item.module}</span>
        )}
        {visible("Labels") &&
          item.labels.map((l) => (
            <span className="chip" key={l}>
              <i
                style={{
                  background:
                    project.labelColors?.[l] ||
                    colors[project.labels.indexOf(l) % colors.length],
                }}
              />
              {l}
            </span>
          ))}
        {project.options?.fields.map(
          (f) =>
            f.show &&
            item.values?.[f.id] && (
              <span className="chip" key={f.id}>
                {f.name} {f.kind === "Checkbox" ? "✓" : item.values[f.id]}
              </span>
            ),
        )}
        {visible("Due date") && item.due && (
          <span className="date">
            <CalendarDays />
            {dateLabel(item.due)}
          </span>
        )}
      </span>
    </button>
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
}) {
  const [history, tab] = useState(false);

  function choice(label, name, options, empty) {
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
            autoFocus
            required
            maxLength={200}
            aria-label="Title"
            placeholder={noun(p) + " title"}
            {...field("title")}
          />
          {enabled(p, "Notes") && (
            <Notes draft={draft} edit={edit} field={field} />
          )}
          {enabled(p, "Dependencies") && (
            <Dependencies p={p} draft={draft} edit={edit} />
          )}
          <label className="tick">
            <input
              type="checkbox"
              checked={!!draft.pinned}
              onChange={(e) => edit({ ...draft, pinned: e.target.checked })}
            />
            Pin to sidebar
          </label>
          <div className="grid">
            {choice("Status", "lane", p.lanes)}
            {enabled(p, "Priority") &&
              choice("Priority", "priority", Object.keys(priorities))}
            {enabled(p, "Type") && choice("Type", "type", cardTypes(p))}
            {enabled(p, "Module") &&
              choice("Module", "module", p.modules, "No module")}
          </div>
          {p.options?.fields.map((f) => {
            const value = draft.values?.[f.id] || "";
            const checkbox = f.kind === "Checkbox";
            return (
              <label key={f.id} className={checkbox ? "tick" : ""}>
                {f.name}
                <input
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
            <label>
              Due date
              <input type="date" {...field("due")} />
            </label>
          )}
          {enabled(p, "Labels") && (
            <>
              Labels
              <div className="choices">
                {p.labels.map((l) => (
                  <button
                    key={l}
                    type="button"
                    className={draft.labels.includes(l) ? "active" : ""}
                    onClick={() =>
                      edit({
                        ...draft,
                        labels: draft.labels.includes(l)
                          ? draft.labels.filter((x) => x !== l)
                          : [...draft.labels, l],
                      })
                    }
                  >
                    {draft.labels.includes(l) && <Check />}
                    {l}
                  </button>
                ))}
              </div>
            </>
          )}
          <div className="actions">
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
                  onClick={() =>
                    confirm("Delete this item permanently?") &&
                    save(removeItem(p, draft.id))
                  }
                />
              </>
            )}
            <em />
            <button className="primary">
              {existing ? "Save changes" : "Create " + noun(p)}
            </button>
          </div>
        </>
      )}
    </form>
  );
}
export { IconButton, Select, Status, Card, types, priorities, colors };
