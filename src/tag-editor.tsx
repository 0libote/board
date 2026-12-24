import { useState } from "react";
import type { Board } from "./generated";
import { FieldBuilder } from "./fields";
import { saveTag, tagColor } from "./model";
import "./tag-editor.css";

export function TagEditor({
  p,
  original,
  save,
  close,
}: {
  p: Board;
  original: string;
  save: (board: Board, name: string) => void;
  close: () => void;
}) {
  const [name, setName] = useState(original);
  const [color, setColor] = useState<string>();
  const [fields, setFields] = useState(
    () => p.fields?.filter((f) => original && f.tag === original) ?? [],
  );
  const trimmed = name.trim();
  const conflict = p.tags.some(
    (t) => t !== original && t.toLowerCase() === trimmed.toLowerCase(),
  );
  const shade = color ?? tagColor(p, original || trimmed);
  const count = original
    ? p.items.filter((item) => item.tags.includes(original)).length
    : 0;
  const remaining =
    100 -
    (p.fields?.filter((f) => !original || f.tag !== original).length ?? 0);
  return (
    <form
      className="tag-editor"
      onSubmit={(event) => {
        event.preventDefault();
        if (trimmed && !conflict)
          save(saveTag(p, original, trimmed, shade, fields), trimmed);
      }}
    >
      <div className="tag-identity">
        <input
          type="color"
          aria-label="Tag color"
          value={shade}
          onChange={(e) => setColor(e.target.value)}
        />
        <input
          autoFocus
          required
          placeholder="Tag name"
          aria-label="Name"
          maxLength={200}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      {conflict && <small role="alert">That tag already exists.</small>}
      <div className="tag-options">
        <strong>When this tag is on a card</strong>
        <small>
          {fields.length
            ? "Each card has its own answers. Removing the tag hides them and pauses scheduled moves."
            : "Use the tag on its own, or add fields that appear when you select it."}
        </small>
        <FieldBuilder
          fields={fields}
          change={setFields}
          lanes={Object.fromEntries(p.lanes.map((l) => [l, l]))}
          limit={remaining}
          tagFields={p.fields ?? []}
        />
      </div>
      <div className="actions">
        <small>
          {count > 0 && `Applies to ${count} ${count === 1 ? "card" : "cards"}`}
        </small>
        <em />
        <button type="button" onClick={close}>
          Cancel
        </button>
        <button className="primary" disabled={conflict || !trimmed}>
          {original ? "Save" : "Create tag"}
        </button>
      </div>
    </form>
  );
}
