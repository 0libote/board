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
  const incomplete = fields.find(
    (f) => !f.label.trim() || (f.kind === "move" && !f.lane),
  );
  return (
    <form
      className="tag-editor"
      onSubmit={(event) => {
        event.preventDefault();
        if (trimmed && !conflict && !incomplete)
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
        <strong>Card layout</strong>
        <small>
          Drag a field onto the card or use Add field in any section. Select a
          field to edit it.
        </small>
        <FieldBuilder
          previewTag={{ name: trimmed, color: shade }}
          fields={fields}
          change={setFields}
          lanes={Object.fromEntries(p.lanes.map((l) => [l, l]))}
          limit={remaining}
          tagFields={p.fields ?? []}
        />
      </div>
      {incomplete && (
        <small role="status">
          {!incomplete.label.trim()
            ? "Give the field a label."
            : "Choose a destination for “" + incomplete.label + "”."}
        </small>
      )}
      <div className="actions">
        <small>
          {count > 0 && `Applies to ${count} ${count === 1 ? "card" : "cards"}`}
        </small>
        <em />
        <button type="button" onClick={close}>
          Cancel
        </button>
        <button
          className="primary"
          disabled={conflict || !trimmed || !!incomplete}
        >
          {original ? "Save" : "Create tag"}
        </button>
      </div>
    </form>
  );
}
