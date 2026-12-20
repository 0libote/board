import { Integrations } from "./mcp";
import { Plug } from "lucide-react";
import type { Board, Options, Field } from "./generated";
import type { Column } from "./model";
import type { Editor, Save, DisplayProps } from "./ui";
import type { LucideIcon } from "lucide-react";
type Preset = [string, LucideIcon, string, string, string[], string[]];
import React, { useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Columns3,
  Shapes,
  SlidersHorizontal,
  Palette,
  Eye,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  BookOpen,
  Clapperboard,
  Users,
  CheckSquare,
  Check,
} from "lucide-react";
import { Appearance } from "./pages";
import { Display } from "./board";
import { CardContent, Select, priorities } from "./items";
import {
  day,
  layoutMapping,
  initialColumns,
  applyColumns,
  doneLane,
  progressLane,
  cardTypes,
  taskTypes,
  builtinFields,
  noun,
  plural,
} from "./model";
import "./settings.css";

const tabs = {
  General: SlidersHorizontal,
  Columns: Columns3,
  "Card fields": Shapes,
  Appearance: Palette,
  "My view": Eye,
  MCP: Plug,
};
const presets: Preset[] = [
  [
    "Everyday",
    CheckSquare,
    "card",
    "Cards",
    ["To do", "Doing", "Done"],
    ["Task", "Idea", "Reminder"],
  ],
  [
    "Reading",
    BookOpen,
    "book",
    "Books",
    ["Want to read", "Reading", "Finished"],
    ["Book", "Audiobook", "Article"],
  ],
  [
    "Content",
    Clapperboard,
    "post",
    "Posts",
    ["Ideas", "Drafting", "Review", "Scheduled", "Published"],
    ["Post", "Video", "Newsletter"],
  ],
  [
    "Hiring",
    Users,
    "candidate",
    "Candidates",
    ["Applied", "Interview", "Offer", "Hired"],
    ["Full-time", "Part-time", "Contract"],
  ],
];
function CardPreview({
  draft,
  view,
  index,
  select,
  type,
}: {
  draft: Board;
  view: DisplayProps["view"];
  index: number;
  select: (index: number) => void;
  type: string;
}) {
  const count = draft.items.length;
  const current = draft.items[index - 1];
  const sampleLabel = draft.labels[0] || "Planning";
  const project =
    current || draft.labels.length
      ? draft
      : { ...draft, labels: [sampleLabel] };
  const item = current ?? {
    title: "Review the launch checklist",
    id: draft.next,
    type,
    priority: "High",
    due: day(),
    lane: draft.lanes[0],
    archived: false,
    notes: "",
    labels: [sampleLabel],
    module: draft.modules[0] || "Website",
    values: Object.fromEntries(
      (draft.options?.fields ?? []).map((f) => [
        f.id,
        f.kind === "Date" ? day() : f.kind === "Number" ? "3" : "Example",
      ]),
    ),
  };
  return (
    <section className="preview-panel" aria-label="Card preview">
      <div className="preview-controls">
        <b>Card preview</b>
        <em />
        {count > 0 && (
          <button
            type="button"
            aria-label="Previous preview"
            onClick={() => select(index === 0 ? count : index - 1)}
          >
            <ChevronLeft />
          </button>
        )}
        <small aria-live="polite">
          {current ? index + " / " + count : "Sample"}
        </small>
        {count > 0 && (
          <button
            type="button"
            aria-label="Next preview"
            onClick={() => select(index === count ? 0 : index + 1)}
          >
            <ChevronRight />
          </button>
        )}
      </div>
      <div className={view.list ? "card-preview list" : "card-preview"}>
        <div className="card" data-complete={doneLane(project) === item.lane}>
          <CardContent project={project} item={item} view={view} />
        </div>
      </div>
    </section>
  );
}

function rolesFor(p: Board) {
  return {
    start: Math.max(0, p.lanes.indexOf(p.options?.start ?? "")),
    progress: p.lanes.indexOf(progressLane(p)),
    done: p.lanes.indexOf(doneLane(p)),
  };
}
function newId() {
  return (
    "f" +
    Array.from(crypto.getRandomValues(new Uint32Array(3)), (n) =>
      n.toString(36),
    ).join("-")
  );
}
function Role({
  label,
  columns,
  value,
  set,
  optional,
}: {
  label: string;
  columns: Column[];
  value: number | undefined;
  set: (n: number) => void;
  optional?: boolean;
}) {
  return (
    <label>
      {label}
      <select value={value} onChange={(e) => set(+e.target.value)}>
        {optional && <option value="-1">None</option>}
        {columns.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name || "Unnamed"}
          </option>
        ))}
      </select>
    </label>
  );
}
export function SettingsPanel({
  p,
  draft,
  edit,
  save,
  close,
  view,
  change,
  initialTab,
  focusLane,
}: Editor<Board> &
  DisplayProps & {
    p: Board;
    save: Save;
    close: () => void;
    initialTab: string;
    focusLane: string | null;
  }) {
  const [tab, go] = useState(initialTab);
  const [columns, setColumns] = useState(() => initialColumns(p));
  const [mapping, setMapping] = useState<Map<string, number> | null>(null);
  const [roles, setRoles] = useState(() => rolesFor(p));
  const [local, localEdit] = useState(view);
  const [preview, selectPreview] = useState(0);
  const [newType, setNewType] = useState("");
  const [error, warn] = useState("");
  const options: Options = draft.options || {
    start: p.lanes[0],
    limits: {},
    colors: {},
    singular: noun(p),
    plural: plural(p),
    hidden: [],
    template: "",
    priority: "Medium",
    fields: [],
    types: cardTypes(p),
  };
  const patch = (values: Partial<Options>) =>
    edit({ ...draft, options: { ...options, ...values } });
  const kinds = options.types;
  const exclusive = options.exclusiveTypes ?? [];
  const usedTypes = new Set(p.items.flatMap(taskTypes));
  const combined = new Set(
    p.items.filter((i) => i.extraTypes?.length).flatMap(taskTypes),
  );
  function addType() {
    const name = newType.trim();
    if (!name) return;
    if (kinds.some((k) => k.toLowerCase() === name.toLowerCase()))
      return fail("Card fields", "That card type already exists.");
    patch({ types: [...kinds, name] });
    setNewType("");
    warn("");
  }
  function preset([title, , singular, plural, lanes, kinds]: Preset) {
    const next = {
      ...draft,
      lanes,
      doneLane: lanes.at(-1),
      progressLane: lanes[1],
      options: {
        ...options,
        singular,
        plural,
        start: lanes[0],
        types: [...new Set([...kinds, ...usedTypes])],
        exclusiveTypes: exclusive.filter(
          (k) => kinds.includes(k) || usedTypes.has(k),
        ),
        colors: {},
        limits: {},
      },
    };
    edit(next);
    setNewType("");
    setMapping(layoutMapping(p, initialColumns(next)));
    setColumns(initialColumns(next));
    setRoles(rolesFor(next));
    warn("");
  }
  const modify = (j: number, values: Partial<Column>) =>
    setColumns(columns.map((c, i) => (i === j ? { ...c, ...values } : c)));
  function move(index: number, delta: number) {
    const next = columns.slice();
    next.splice(index + delta, 0, ...next.splice(index, 1));
    setColumns(next);
  }
  function remove(c: Column) {
    const remaining = columns.filter((x) => x !== c);
    setColumns(remaining);
    const done = c.id === roles.done ? remaining.at(-1)!.id : roles.done;
    setRoles({
      start: roles.start === c.id ? remaining[0].id : roles.start,
      done,
      progress: [done, c.id].includes(roles.progress) ? -1 : roles.progress,
    });
  }
  function field(j: number, values: Partial<Field>) {
    patch({
      fields: options.fields.map((f, i) => (i === j ? { ...f, ...values } : f)),
    });
  }
  function fail(section: string, message: string) {
    go(section);
    warn(message);
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (newType.trim())
      return fail(
        "Card fields",
        "Add the new card type or clear its name before saving.",
      );
    const name = draft.name.trim();
    if (!name || !options.singular.trim() || !options.plural.trim())
      return fail("General", "Give your board and cards a name.");
    const names = columns.map((c) => c.name.trim().toLowerCase());
    if (names.includes("") || new Set(names).size !== columns.length)
      return fail("Columns", "Each column needs a unique name.");
    if (
      columns.some(
        (c) =>
          c.limit !== "" &&
          (!Number.isInteger(+c.limit) || +c.limit < 1 || +c.limit > 9999),
      )
    )
      return fail(
        "Columns",
        "Use a whole number from 1 to 9999 or leave the limit blank.",
      );
    if (roles.done === roles.progress)
      return fail(
        "Columns",
        "Choose separate columns for completed and in progress.",
      );
    const fields = options.fields.map((f) => ({ ...f, name: f.name.trim() }));
    if (
      fields.some((f) => !f.name) ||
      new Set(fields.map((f) => f.name.toLowerCase())).size !== fields.length
    )
      return fail("Card fields", "Give each custom field a unique name.");
    if (
      !kinds.length ||
      new Set(kinds).size !== kinds.length ||
      kinds.some((t) => t.length > 40)
    )
      return fail(
        "Card fields",
        "Use unique types of up to 40 characters each.",
      );
    const missing = [...usedTypes].filter((k) => !kinds.includes(k));
    if (missing.length)
      return fail(
        "Card fields",
        "These types are still in use. Keep " +
          missing.join(", ") +
          " in the list.",
      );
    const next = applyColumns(
      {
        ...draft,
        name,
        options: {
          ...options,
          fields,
          types: kinds,
          singular: options.singular.trim(),
          plural: options.plural.trim(),
        },
      },
      columns,
      roles,
      mapping,
    );
    const mapped = (lane?: string) =>
      columns
        .find((c) =>
          mapping ? c.id === mapping.get(lane ?? "") : c.original === lane,
        )
        ?.name.trim();
    if (await save(next))
      change({
        ...local,
        collapsed: local.collapsed.map(mapped).filter((x) => x !== undefined),
        filter: {
          ...local.filter,
          lane: mapped(local.filter.lane),
          type: kinds.includes(local.filter.type ?? "")
            ? local.filter.type
            : "",
        },
      });
  }
  return (
    <form className="preferences" onSubmit={submit} noValidate>
      <div className="pref-layout">
        <nav>
          {Object.entries(tabs).map(([key, Icon]) => (
            <button
              type="button"
              key={key}
              className={tab === key ? "active" : ""}
              onClick={() => {
                go(key);
                warn("");
              }}
            >
              <Icon />
              {key}
            </button>
          ))}
        </nav>
        <div className="pref-body" key={tab}>
          {["My view", "Appearance", "Card fields"].includes(tab) && (
            <CardPreview
              draft={draft}
              view={local}
              index={preview}
              select={selectPreview}
              type={kinds[0]}
            />
          )}
          {tab === "MCP" && <Integrations />}
          {tab === "General" && (
            <>
              <label>
                Board name
                <input
                  value={draft.name}
                  maxLength={48}
                  onChange={(e) => edit({ ...draft, name: e.target.value })}
                />
              </label>
              <div className="grid">
                {(["singular", "plural"] as const).map((key) => (
                  <label key={key}>
                    {key === "singular" ? "One card" : "Many cards"}
                    <input
                      maxLength={40}
                      value={options[key]}
                      onChange={(e) => patch({ [key]: e.target.value })}
                    />
                  </label>
                ))}
              </div>
              <small>
                Buttons and navigation will say “New {options.singular}” and “
                {options.plural}”.
              </small>
              <>
                <h3>Starting layouts</h3>
                <small>
                  Try a layout, then make it yours. This changes columns, card
                  names and types. Your appearance settings stay the same.
                </small>
                <div className="preset-grid">
                  {presets.map((row) => {
                    const [title, Icon, , , lanes] = row;
                    return (
                      <button
                        type="button"
                        key={title}
                        className={
                          JSON.stringify(columns.map((c) => c.name)) ===
                          JSON.stringify(lanes)
                            ? "active"
                            : ""
                        }
                        onClick={() => preset(row)}
                      >
                        <Icon />
                        <b>{title}</b>
                        <small>{lanes.join(" → ")}</small>
                      </button>
                    );
                  })}
                </div>
                {mapping && p.items.length > 0 && (
                  <>
                    <h3>Place existing cards</h3>
                    <small>
                      Choose a destination for each occupied column. Includes
                      archived cards.
                    </small>
                    <div className="grid">
                      {p.lanes.map((lane) => {
                        const count = p.items.filter(
                          (i) => i.lane === lane,
                        ).length;
                        return count ? (
                          <Role
                            key={lane}
                            label={lane + " (" + count + ")"}
                            columns={columns}
                            value={mapping.get(lane)}
                            set={(id) =>
                              setMapping(new Map(mapping).set(lane, id))
                            }
                          />
                        ) : null;
                      })}
                    </div>
                  </>
                )}
              </>
              <h3>New card defaults</h3>
              <div className="grid">
                <Role
                  label="Starting column"
                  columns={columns}
                  value={roles.start}
                  set={(start) => setRoles({ ...roles, start })}
                />
                <Select
                  label="Priority"
                  options={Object.keys(priorities)}
                  value={options.priority}
                  onChange={(priority) => patch({ priority })}
                />
              </div>
              <label>
                Notes template
                <textarea
                  rows={3}
                  maxLength={10000}
                  placeholder="Add a checklist or prompts for each new card…"
                  value={options.template}
                  onChange={(e) => patch({ template: e.target.value })}
                />
              </label>
            </>
          )}
          {tab === "Columns" && (
            <>
              <h3>Workflow</h3>
              <small>
                Order your columns from left to right. Optional limits flag
                crowded columns without blocking moves.
              </small>
              {columns.map((c, j) => {
                const used = p.items.filter((i) =>
                  mapping
                    ? mapping.get(i.lane) === c.id
                    : i.lane === c.original,
                ).length;
                return (
                  <div className="column-edit" key={c.id}>
                    <input
                      type="color"
                      aria-label={"Column " + (j + 1) + " color"}
                      value={c.color}
                      onChange={(e) => modify(j, { color: e.target.value })}
                    />
                    <input
                      autoFocus={!!focusLane && focusLane === c.original}
                      aria-label={"Column " + (j + 1) + " name"}
                      placeholder="Column name"
                      maxLength={48}
                      value={c.name}
                      onChange={(e) => modify(j, { name: e.target.value })}
                    />
                    <input
                      type="number"
                      min="1"
                      max="9999"
                      aria-label={"Column " + (j + 1) + " limit"}
                      placeholder="Limit"
                      value={c.limit}
                      onChange={(e) => modify(j, { limit: e.target.value })}
                    />
                    <button
                      type="button"
                      aria-label="Move left"
                      disabled={!j}
                      onClick={() => move(j, -1)}
                    >
                      <ArrowUp />
                    </button>
                    <button
                      type="button"
                      aria-label="Move right"
                      disabled={j === columns.length - 1}
                      onClick={() => move(j, 1)}
                    >
                      <ArrowDown />
                    </button>
                    <button
                      type="button"
                      title={
                        used
                          ? "Move all cards, including archived cards, before removing this column"
                          : "Remove column"
                      }
                      disabled={!!used || columns.length === 1}
                      onClick={() => remove(c)}
                    >
                      <Trash2 />
                    </button>
                  </div>
                );
              })}
              <button
                type="button"
                onClick={() =>
                  setColumns([
                    ...columns,
                    {
                      id: Math.max(...columns.map((c) => c.id)) + 1,
                      name: "",
                      limit: "",
                      color: "#8d75eb",
                    },
                  ])
                }
              >
                <Plus />
                Add column
              </button>
              <h3>Progress tracking</h3>
              <div className="grid">
                {(["progress", "done"] as const).map((key) => (
                  <Role
                    key={key}
                    label={key === "done" ? "Completed" : "In progress"}
                    optional={key === "progress"}
                    columns={columns}
                    value={roles[key]}
                    set={(v) => setRoles({ ...roles, [key]: v })}
                  />
                ))}
              </div>
            </>
          )}
          {tab === "Card fields" && (
            <>
              <h3>Built-in fields</h3>
              <small>Hidden fields keep their existing values.</small>
              <div className="choices">
                {builtinFields.map((name) => (
                  <label className="tick" key={name}>
                    <input
                      type="checkbox"
                      checked={!options.hidden.includes(name)}
                      onChange={(e) =>
                        patch({
                          hidden: e.target.checked
                            ? options.hidden.filter((x) => x !== name)
                            : [...options.hidden, name],
                        })
                      }
                    />
                    {name}
                  </label>
                ))}
              </div>
              <h3>Card types</h3>
              <small>
                Cards can have several types. Turn on “Use alone” to prevent a
                type from being combined with others.
              </small>
              <div className="type-list">
                {kinds.map((kind, index) => {
                  const alone = exclusive.includes(kind);
                  return (
                    <div className="type-row" key={kind}>
                      <strong>{kind}</strong>
                      <button
                        type="button"
                        aria-label={"Make " + kind + " default"}
                        aria-pressed={!index}
                        className={!index ? "active" : ""}
                        onClick={() =>
                          patch({
                            types: [kind, ...kinds.filter((k) => k !== kind)],
                          })
                        }
                      >
                        {index ? "Set default" : "Default"}
                      </button>
                      <label
                        className="tick"
                        title={
                          combined.has(kind)
                            ? "Already combined on a card"
                            : undefined
                        }
                      >
                        <input
                          type="checkbox"
                          aria-label={"Use " + kind + " alone"}
                          checked={alone}
                          disabled={combined.has(kind)}
                          onChange={() =>
                            patch({
                              exclusiveTypes: alone
                                ? exclusive.filter((k) => k !== kind)
                                : [...exclusive, kind],
                            })
                          }
                        />
                        Use alone
                      </label>
                      <button
                        type="button"
                        aria-label={"Remove " + kind}
                        title={
                          usedTypes.has(kind)
                            ? "In use on a card"
                            : kinds.length === 1
                              ? "Keep at least one type"
                              : "Remove type"
                        }
                        disabled={usedTypes.has(kind) || kinds.length === 1}
                        onClick={() =>
                          patch({
                            types: kinds.filter((k) => k !== kind),
                            exclusiveTypes: exclusive.filter((k) => k !== kind),
                          })
                        }
                      >
                        <Trash2 />
                      </button>
                    </div>
                  );
                })}
                <div className="type-row">
                  <input
                    aria-label="New card type"
                    placeholder="New card type"
                    maxLength={40}
                    value={newType}
                    onChange={(e) => setNewType(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        addType();
                      }
                    }}
                  />
                  <button
                    type="button"
                    disabled={!newType.trim()}
                    onClick={addType}
                  >
                    <Plus />
                    Add type
                  </button>
                </div>
              </div>
              <h3>Custom fields</h3>
              {options.fields.map((f, j) => {
                const used = p.items.some(
                  (i) => i.values?.[f.id] !== undefined,
                );
                return (
                  <div className="custom-edit" key={f.id}>
                    <input
                      aria-label="Field name"
                      placeholder="Field name"
                      value={f.name}
                      maxLength={40}
                      onChange={(e) => field(j, { name: e.target.value })}
                    />
                    <select
                      aria-label="Field type"
                      value={f.kind}
                      disabled={used}
                      onChange={(e) => field(j, { kind: e.target.value })}
                    >
                      {["Text", "Number", "Date", "Checkbox"].map((k) => (
                        <option key={k}>{k}</option>
                      ))}
                    </select>
                    <label className="tick">
                      <input
                        type="checkbox"
                        checked={f.show}
                        onChange={(e) => field(j, { show: e.target.checked })}
                      />
                      On card
                    </label>
                    <button
                      disabled={used}
                      type="button"
                      title={
                        used
                          ? "Clear values on all cards before removing"
                          : "Remove field"
                      }
                      onClick={() =>
                        patch({ fields: options.fields.filter((x) => x !== f) })
                      }
                    >
                      <Trash2 />
                    </button>
                  </div>
                );
              })}
              <button
                type="button"
                disabled={options.fields.length >= 30}
                onClick={() =>
                  patch({
                    fields: [
                      ...options.fields,
                      { id: newId(), name: "", kind: "Text", show: true },
                    ],
                  })
                }
              >
                <Plus />
                Add field
              </button>
            </>
          )}
          {tab === "Appearance" && <Appearance draft={draft} edit={edit} />}
          {tab === "My view" && (
            <>
              <small>These settings apply only to this browser.</small>
              <Select
                label="Layout"
                options={["Board", "List"]}
                value={local.list ? "List" : "Board"}
                onChange={(v) => localEdit({ ...local, list: v === "List" })}
              />
              <Display
                view={local}
                change={(patch) => localEdit({ ...local, ...patch })}
              />
            </>
          )}
        </div>
      </div>
      <div className="pref-actions">
        {error && <span role="alert">{error}</span>}
        <em />
        <button type="button" onClick={close}>
          Cancel
        </button>
        <button className="primary">
          <Check />
          Save changes
        </button>
      </div>
    </form>
  );
}
