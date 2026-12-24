import { useState } from "react";
import { createPortal } from "react-dom";
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from "lucide-react";
import type { Board, CardField, Task } from "./generated";
import type { Editor } from "./ui";
import { Confirmation } from "./confirmation";
import { newFieldId, withValue } from "./model";
import "./fields.css";

const kinds = {
  text: "Short text",
  paragraph: "Long text",
  check: "Checkbox",
  date: "Date",
  move: "Scheduled move",
};
const positions = {
  top: "Under title",
  above: "Above notes",
  below: "Below notes",
  side: "With properties",
  bottom: "Below tags",
};
type Choices = Record<string, string>;
type Setup = {
  fields: CardField[];
  change: (fields: CardField[]) => void;
  tags?: Choices;
  lanes: Choices;
};
function FieldDialog({
  field,
  tags,
  lanes,
  save,
  close,
}: Pick<Setup, "tags" | "lanes"> & {
  field: CardField;
  save: (field: CardField) => void;
  close: () => void;
}) {
  const [draft, set] = useState(field);
  function choice(
    title: string,
    key: "position" | "tag" | "lane" | "kind",
    options: Choices,
  ) {
    return (
      <label>
        {title}
        <select
          required={key === "lane"}
          disabled={key === "kind" && !!field.id}
          value={draft[key]}
          onChange={(e) => set({ ...draft, [key]: e.target.value })}
        >
          {key === "lane" && <option value="">Choose column</option>}
          {Object.entries(options).map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
    );
  }
  return createPortal(
    <dialog
      className="confirmation field-dialog"
      aria-label="Customize field"
      ref={(el) => {
        if (el && !el.open) el.showModal();
      }}
      onCancel={close}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (!draft.label.trim()) return;
          save({
            ...draft,
            id: field.id || newFieldId(),
            label: draft.label.trim(),
            lane: draft.kind === "move" ? draft.lane : "",
          });
        }}
      >
        <h2>{field.id ? "Edit field" : "Add field"}</h2>
        <label>
          Field label
          <input
            autoFocus
            required
            maxLength={100}
            placeholder="e.g. Review notes"
            value={draft.label}
            onChange={(e) => set({ ...draft, label: e.target.value })}
          />
        </label>
        {choice("Field type", "kind", kinds)}
        {tags && choice("Show on", "tag", { "": "All cards", ...tags })}
        {choice("Placement", "position", positions)}
        {draft.kind === "move" && (
          <>
            {choice("Move to", "lane", lanes)}
            <small>
              Set a date and time on each card. The server moves it once, even
              when the board is closed.
            </small>
          </>
        )}
        <div className="actions">
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button className="primary" disabled={!draft.label.trim()}>
            {field.id ? "Update field" : "Add field"}
          </button>
        </div>
      </form>
    </dialog>,
    document.querySelector(".shell")!,
  );
}

export function FieldBuilder({ fields, change, tags, lanes }: Setup) {
  const [editing, set] = useState<CardField>();
  const [removing, remove] = useState<CardField>();
  function move(i: number, step: number) {
    const next = fields.slice();
    next.splice(i + step, 0, ...next.splice(i, 1));
    change(next);
  }
  return (
    <div className="field-builder">
      {fields.map((f, i) => (
        <div key={f.id} className="field-row">
          <button
            type="button"
            onClick={() => set(f)}
            aria-label={"Edit " + f.label}
          >
            <Pencil />
            <span>
              {f.label}
              <small>
                {[
                  f.tag ? tags?.[f.tag] : tags ? "All cards" : "",
                  kinds[f.kind],
                  lanes[f.lane],
                  positions[f.position],
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </small>
            </span>
          </button>
          <button
            type="button"
            disabled={!i}
            aria-label={"Move " + f.label + " up"}
            onClick={() => move(i, -1)}
          >
            <ArrowUp />
          </button>
          <button
            type="button"
            disabled={i === fields.length - 1}
            aria-label={"Move " + f.label + " down"}
            onClick={() => move(i, 1)}
          >
            <ArrowDown />
          </button>
          <button
            type="button"
            aria-label={"Remove field " + f.label}
            onClick={() => remove(f)}
          >
            <Trash2 />
          </button>
        </div>
      ))}
      <button
        type="button"
        disabled={fields.length >= 100}
        onClick={() =>
          set({
            id: "",
            label: "",
            tag: "",
            kind: "text",
            position: "above",
            lane: "",
          })
        }
      >
        <Plus />
        Add field
      </button>
      {editing && (
        <FieldDialog
          field={editing}
          tags={tags}
          lanes={lanes}
          close={() => set(undefined)}
          save={(f) => {
            change(
              editing.id
                ? fields.map((row) => (row.id === f.id ? f : row))
                : [...fields, f],
            );
            set(undefined);
          }}
        />
      )}
      {removing && (
        <Confirmation
          title={"Remove “" + removing.label + "”?"}
          description={
            tags
              ? "Saving removes this field, its values and any pending moves from all cards."
              : "This removes the field and its value from this card."
          }
          action="Remove field"
          onCancel={() => remove(undefined)}
          onConfirm={() => {
            change(fields.filter((f) => f.id !== removing.id));
            remove(undefined);
          }}
        />
      )}
    </div>
  );
}

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
function localTime(value: string) {
  if (!value) return "";
  const d = new Date(value);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}
function FieldInput({
  field,
  value,
  update,
  archived,
}: {
  field: CardField;
  value: string;
  update: (value: string) => void;
  archived: boolean;
}) {
  const props = {
    "aria-label": field.label,
    value,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      update(e.target.value),
  };
  switch (field.kind) {
    case "paragraph":
      return <textarea {...props} rows={3} maxLength={50000} />;
    case "check":
      return (
        <input
          type="checkbox"
          aria-label={field.label}
          checked={!!value}
          onChange={(e) => update(e.target.checked ? "true" : "")}
        />
      );
    case "move":
      return (
        <span>
          <input
            type="datetime-local"
            aria-label={field.label}
            value={localTime(value)}
            max="9999-12-31T23:59"
            onChange={(e) => {
              const time = e.target.value;
              if (!time) update("");
              else if (e.target.validity.valid)
                update(new Date(time).toISOString());
            }}
          />
          <small>
            Move to {field.lane} · {zone}
            {archived ? " · Paused while archived" : ""}
          </small>
        </span>
      );
    case "text":
      return <input {...props} maxLength={500} />;
    case "date":
      return <input {...props} type="date" max="9999-12-31" />;
  }
}
export function CardFields({
  p,
  draft,
  edit,
  position,
}: Editor<Task> & { p: Board; position: CardField["position"] }) {
  return [...(p.fields ?? []), ...(draft.fields ?? [])]
    .filter(
      (f) => f.position === position && (!f.tag || draft.tags.includes(f.tag)),
    )
    .map((f) => (
      <label className="custom-field" key={f.id}>
        <span>
          {f.label}
          {f.tag && <small>{f.tag}</small>}
        </span>
        <FieldInput
          field={f}
          value={draft.customValues?.[f.id] ?? ""}
          archived={draft.archived}
          update={(v) => edit(withValue(draft, f.id, v))}
        />
      </label>
    ));
}
