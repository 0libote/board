import React from "react";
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
function Card({ item, project, open, drag, highlight }) {
  const Type = types[item.type],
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
      data-id={item.id}
    >
      <span className="meta">
        <span title={item.type}>
          <Type className={item.type} />
        </span>
        {project.key}-{item.id}
        <span className="push" title={item.priority + " priority"}>
          <Priority className={item.priority} />
        </span>
      </span>
      <strong>{item.title}</strong>
      <span className="tags">
        {item.labels.map((l) => (
          <span className="chip" key={l}>
            <i
              style={{
                background: colors[project.labels.indexOf(l) % colors.length],
              }}
            />
            {l}
          </span>
        ))}
        {item.due && (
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
}) {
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
      <input
        autoFocus
        required
        maxLength={200}
        aria-label="Title"
        placeholder="Item title"
        {...field("title")}
      />
      <textarea
        placeholder="Add notes…"
        aria-label="Notes"
        maxLength={50000}
        {...field("notes")}
      />
      <div className="grid">
        {choice("Status", "lane", p.lanes)}
        {choice("Priority", "priority", Object.keys(priorities))}
        {choice("Type", "type", Object.keys(types))}
        {choice("Module", "module", p.modules, "No module")}
      </div>
      <label>
        Due date
        <input type="date" {...field("due")} />
      </label>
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
      <div className="actions">
        {existing && (
          <>
            <button
              type="button"
              onClick={() => update({ ...draft, archived: !draft.archived })}
            >
              <Archive />
              {draft.archived ? "Restore" : "Archive"}
            </button>
            <IconButton
              icon={Trash2}
              label="Delete item"
              onClick={() =>
                confirm("Delete this item permanently?") &&
                save({
                  ...p,
                  items: p.items.filter((i) => i.id !== draft.id),
                })
              }
            />
          </>
        )}
        <em />
        <button className="primary">
          {existing ? "Save changes" : "Create item"}
        </button>
      </div>
    </form>
  );
}
export { IconButton, Select, Status, Card, types, priorities, colors };
