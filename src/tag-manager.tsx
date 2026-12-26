import { useState, type CSSProperties } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { FieldDialog } from "./fields";
import { kinds } from "./field-layout";
import { Confirmation } from "./confirmation";
import type { Board, CardField } from "./generated";
import { newFieldId, tagPalette } from "./model";
import "./tag-manager.css";

type Row = { key: string; original: string; name: string; color: string };

function Badge({ row }: { row: Row }) {
  return (
    <span
      className="tag-badge card-tag"
      style={{ "--tag-color": row.color } as CSSProperties}
    >
      {row.name.trim() || "New tag"}
    </span>
  );
}

export function TagManager({
  board,
  rows,
  counts,
  fields,
  selected,
  select,
  change,
  changeFields,
  lanes,
}: {
  board: Board;
  rows: Row[];
  counts: Map<string, number>;
  fields: CardField[];
  selected?: string;
  select: (key?: string) => void;
  change: (next: Row[]) => void;
  changeFields: (fields: CardField[]) => void;
  lanes: Record<string, string>;
}) {
  const [query, search] = useState("");
  const [editing, edit] = useState<CardField>();
  const [confirm, ask] = useState(false);
  const matches = rows.filter((row) =>
    row.name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const active = rows.find((row) => row.key === selected) ?? rows[0];
  const cards = board.items.filter(
    (item) => active?.original && item.tags.includes(active.original),
  );
  const linked = fields.filter((field) => field.tag === active?.key);
  const name = active?.name.trim();
  const duplicate =
    name &&
    rows.some(
      (row) =>
        row !== active && row.name.trim().toLowerCase() === name.toLowerCase(),
    );
  function choose(key: string) {
    search("");
    select(key);
  }
  function add() {
    const blank = rows.find((row) => !row.name.trim());
    if (blank) return choose(blank.key);
    const key = newFieldId();
    change([
      ...rows,
      {
        key,
        original: "",
        name: "",
        color: tagPalette[rows.length % tagPalette.length],
      },
    ]);
    choose(key);
  }
  function update(patch: Partial<Pick<Row, "name" | "color">>) {
    change(rows.map((row) => (row === active ? { ...row, ...patch } : row)));
  }
  function remove() {
    changeFields(fields.filter((field) => field.tag !== active.key));
    change(rows.filter((row) => row !== active));
    select(undefined);
    ask(false);
  }
  return (
    <div
      className="tag-manager"
      data-editing={!!selected && active?.key === selected}
    >
      <div className="custom-heading">
        <div className="fields-intro">
          <h2>Manage tags</h2>
          <small>Group related cards and see where each tag is used.</small>
        </div>
        <button className="primary" type="button" onClick={add}>
          <Plus />
          Add tag
        </button>
      </div>
      {rows.length === 0 ? (
        <p>Add your first tag to group cards by topic, team or type of work.</p>
      ) : (
        <div className="tag-workspace">
          <section className="tag-directory">
            <label>
              <Search />
              <input
                type="search"
                aria-label="Search tags"
                placeholder="Search tags"
                value={query}
                onChange={(e) => search(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    if (matches.length === 1) choose(matches[0].key);
                  }
                }}
              />
            </label>
            <div className="tag-results">
              {matches.map((row) => {
                const count = counts.get(row.original) ?? 0;
                return (
                  <button
                    type="button"
                    key={row.key}
                    aria-label={"Edit tag " + (row.name.trim() || "New tag")}
                    aria-pressed={active === row}
                    onClick={() => choose(row.key)}
                  >
                    <Badge row={row} />
                    <small>
                      {count} {count === 1 ? "card" : "cards"}
                    </small>
                    <ChevronRight />
                  </button>
                );
              })}
              {!matches.length && (
                <small>
                  No matching tags.{" "}
                  <button type="button" onClick={() => search("")}>
                    Clear search
                  </button>
                </small>
              )}
            </div>
          </section>
          {active && (
            <section className="tag-detail" key={active.key}>
              <button
                className="tags-back"
                type="button"
                onClick={() => select(undefined)}
              >
                <ChevronLeft />
                All tags
              </button>
              <div className="tag-sample">
                <Badge row={active} />
                <small>Tag preview</small>
              </div>
              <label>
                Tag name
                <input
                  autoFocus={!active.original && !active.name}
                  placeholder="e.g. Needs review"
                  maxLength={200}
                  value={active.name}
                  onChange={(e) => update({ name: e.target.value })}
                />
              </label>
              {duplicate && (
                <small role="alert">That name is already in use.</small>
              )}
              <div role="group" aria-label="Tag color" className="tag-colors">
                <strong>Color</strong>
                {tagPalette.map((color, i) => (
                  <button
                    key={color}
                    type="button"
                    style={{ backgroundColor: color }}
                    aria-label={
                      ["Blue", "Red", "Purple", "Teal", "Orange", "Pink"][i]
                    }
                    aria-pressed={color === active.color}
                    onClick={() => update({ color })}
                  >
                    {color === active.color && <Check />}
                  </button>
                ))}
                <label>
                  <input
                    type="color"
                    aria-label={"Color for " + name}
                    value={active.color}
                    onChange={(e) => update({ color: e.target.value })}
                  />
                  Custom
                </label>
              </div>
              <div className="tag-usage">
                <h3>Cards using this tag ({cards.length})</h3>
                {cards.length ? (
                  <ul>
                    {cards.map((card) => (
                      <li key={card.id}>
                        <span>{card.title}</span>
                        <small>{card.archived ? "Archived" : card.lane}</small>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <small>
                    Open a card and choose this tag under Tags to use it.
                  </small>
                )}
              </div>
              <div className="tag-usage">
                <div className="custom-heading">
                  <h3>Custom fields ({linked.length})</h3>
                  {fields.length < 100 ? (
                    <button
                      type="button"
                      disabled={!name || !!duplicate}
                      onClick={() =>
                        edit({
                          id: "",
                          label: "",
                          kind: "text",
                          position: "above",
                          tag: active.key,
                          lane: "",
                        })
                      }
                    >
                      <Plus /> Add field
                    </button>
                  ) : (
                    <small>Field limit reached</small>
                  )}
                </div>
                {linked.length ? (
                  <ul>
                    {linked.map((field) => (
                      <li key={field.id}>
                        <button type="button" onClick={() => edit(field)}>
                          {field.label}
                          <ChevronRight />
                        </button>
                        <small>{kinds[field.kind]}</small>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <small>
                    These fields appear only on cards with this tag.
                  </small>
                )}
              </div>
              <button
                type="button"
                className="remove-tag"
                aria-label={"Remove " + (name || "new tag")}
                onClick={() =>
                  cards.length || linked.length ? ask(true) : remove()
                }
              >
                <Trash2 />
                Remove tag
              </button>
              {editing && (
                <FieldDialog
                  field={editing}
                  lanes={lanes}
                  close={() => edit(undefined)}
                  save={(next) => {
                    changeFields(
                      editing.id
                        ? fields.map((field) =>
                            field.id === next.id ? next : field,
                          )
                        : [...fields, next],
                    );
                    edit(undefined);
                  }}
                />
              )}
              {confirm && (
                <Confirmation
                  title={"Remove “" + name + "”?"}
                  description={`Saving removes this tag from ${cards.length} ${cards.length === 1 ? "card" : "cards"}, including archived cards. ${linked.length ? "It also deletes the linked fields, their values and pending moves." : "The cards will stay on the board."}`}
                  action="Remove tag"
                  onCancel={() => ask(false)}
                  onConfirm={remove}
                />
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
