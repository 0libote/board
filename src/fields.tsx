import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  CalendarDays,
  CheckSquare,
  Type,
  ArrowDown,
  ArrowUp,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import type { Board, CardField, Task } from "./generated";
import type { Editor } from "./ui";
import { Confirmation } from "./confirmation";
import { newFieldId, withValue } from "./model";
import "./fields.css";

import {
  FieldLayout,
  kinds,
  positions,
  placeField,
  type DropTarget,
} from "./field-layout";
type Choices = Record<string, string>;
type Setup = {
  fields: CardField[];
  change: (fields: CardField[]) => void;
  tagFields?: CardField[];
  previewTag?: { name: string; color: string };
  limit?: number;
  tags?: Choices;
  lanes: Choices;
};
function FieldControls({
  draft,
  set,
  locked,
  tags,
  lanes,
  inline = false,
}: Pick<Setup, "tags" | "lanes"> & {
  draft: CardField;
  set: (field: CardField) => void;
  locked: boolean;
  inline?: boolean;
}) {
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
          disabled={key === "kind" && locked}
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
  return (
    <>
      <label>
        Field label
        <input
          autoFocus={!inline || !locked}
          onFocus={(e) => {
            if (inline && !locked) e.target.select();
          }}
          required
          pattern=".*\S.*"
          maxLength={100}
          placeholder="e.g. Review notes"
          value={draft.label}
          onChange={(e) => set({ ...draft, label: e.target.value })}
        />
      </label>
      {choice("Field type", "kind", kinds)}
      {tags && choice("Show on", "tag", { "": "All cards", ...tags })}
      {tags && draft.tag && (
        <small>
          Removing this tag from a card hides its fields and pauses scheduled
          moves for that tag.
        </small>
      )}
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
    </>
  );
}
export function FieldDialog({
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
        <FieldControls
          draft={draft}
          set={set}
          lanes={lanes}
          tags={tags}
          locked={!!field.id}
        />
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

export function FieldBuilder({
  fields,
  change,
  tags,
  lanes,
  tagFields,
  previewTag,
  limit = 100,
}: Setup) {
  const [editing, set] = useState<CardField>();
  const [removing, remove] = useState<CardField>();
  const [expanded, expand] = useState(false);
  const controls = useRef<HTMLDivElement>(null);
  const [selected, select] = useState<string>();
  const active = fields.find((f) => f.id === selected) ?? fields[0];
  const [drop, setDrop] = useState<DropTarget>();
  function add(kind: CardField["kind"], target?: DropTarget, label?: string) {
    const position = target?.position ?? (kind === "move" ? "side" : "above");
    const field: CardField = {
      id: tagFields ? newFieldId() : "",
      label:
        label ?? (kind === "move" ? "Move at" : tagFields ? kinds[kind] : ""),
      kind,
      position,
      tag: "",
      lane: "",
    };
    if (tagFields) {
      change(placeField(fields, field, target ?? { position }));
      select(field.id);
    } else {
      setDrop(target);
      set(field);
    }
  }
  const canvas = (
    <FieldLayout
      fields={fields}
      change={change}
      previewTag={previewTag}
      active={tagFields ? active?.id : undefined}
      lanes={lanes}
      tags={tags}
      full={fields.length >= limit}
      choose={(f, moved) => {
        if (!tagFields) {
          if (!moved) set(f);
          return;
        }
        select(f.id);
        if (!moved && window.matchMedia("(max-width: 820px)").matches)
          requestAnimationFrame(() =>
            controls.current?.scrollIntoView({ block: "nearest" }),
          );
      }}
      add={add}
    />
  );
  function neighbor(i: number, step: number) {
    for (let j = i + step; j >= 0 && j < fields.length; j += step) {
      if (fields[j].position === fields[i].position) return j;
    }
    return -1;
  }
  function move(i: number, step: number) {
    const j = neighbor(i, step);
    if (j < 0) return;
    const next = fields.slice();
    [next[i], next[j]] = [next[j], next[i]];
    change(next);
  }
  return (
    <div className="field-builder">
      {tags && (
        <>
          <div className="custom-heading">
            <h3>Custom fields</h3>
            {fields.length < limit && (
              <button
                type="button"
                className="primary"
                onClick={() => add("text")}
              >
                <Plus />
                Add field
              </button>
            )}
          </div>
          <small>
            Track extra details on every card or only on cards with a specific
            tag.
          </small>
          {!fields.length && (
            <div className="field-examples">
              <strong>Start with an example</strong>
              <button
                type="button"
                onClick={() => add("text", undefined, "Reviewer")}
              >
                <Type />
                Reviewer
              </button>
              <button
                type="button"
                onClick={() => add("date", undefined, "Start date")}
              >
                <CalendarDays />
                Start date
              </button>
              <button
                type="button"
                onClick={() => add("check", undefined, "Approved")}
              >
                <CheckSquare />
                Approved
              </button>
            </div>
          )}
        </>
      )}
      {tagFields ? (
        canvas
      ) : (
        <details
          className="layout-disclosure"
          onToggle={(e) => expand(e.currentTarget.open)}
        >
          <summary>Arrange fields on the card</summary>
          {expanded && canvas}
        </details>
      )}
      {fields.map((f, i) =>
        tagFields && active !== f ? null : (
          <div key={f.id} className={tagFields ? "tag-field" : "field-row"}>
            {tagFields ? (
              <div className="tag-controls" ref={controls}>
                <strong>Field settings</strong>
                <FieldControls
                  inline
                  draft={f}
                  set={(next) =>
                    change(fields.map((field) => (field === f ? next : field)))
                  }
                  lanes={lanes}
                  locked={tagFields.some((saved) => saved.id === f.id)}
                />
              </div>
            ) : (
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
            )}
            <div className="field-actions">
              <button
                type="button"
                disabled={neighbor(i, -1) < 0}
                aria-label={"Move " + f.label + " up"}
                onClick={() => move(i, -1)}
              >
                <ArrowUp />
              </button>
              <button
                type="button"
                disabled={neighbor(i, 1) < 0}
                aria-label={"Move " + f.label + " down"}
                onClick={() => move(i, 1)}
              >
                <ArrowDown />
              </button>
              <button
                type="button"
                aria-label={"Remove field " + f.label}
                onClick={() =>
                  tagFields && !tagFields.some((saved) => saved.id === f.id)
                    ? change(fields.filter((field) => field !== f))
                    : remove(f)
                }
              >
                <Trash2 />
              </button>
            </div>
          </div>
        ),
      )}
      {fields.length >= limit ? (
        <small>Field limit reached.</small>
      ) : (
        !tagFields &&
        !tags && (
          <div className="field-add">
            <button type="button" onClick={() => add("text")}>
              <Plus />
              Add field
            </button>
          </div>
        )
      )}
      {tagFields && !active && (
        <div className="layout-empty">
          <strong>Add your first field</strong>
          <small>
            Choose Add field where you want it on the card. Each card with this
            tag keeps its own answers.
          </small>
        </div>
      )}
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
                : placeField(
                    fields,
                    f,
                    drop?.position === f.position
                      ? drop
                      : { position: f.position },
                  ),
            );
            set(undefined);
          }}
        />
      )}
      {removing && (
        <Confirmation
          title={"Remove “" + removing.label + "”?"}
          description={
            tags || tagFields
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
