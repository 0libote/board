import { Confirmation } from "./confirmation";
import "./tags.css";
import type { Task, Board, Theme } from "./generated";
import type { Editor, Save, Navigate, Group } from "./ui";
import React, { useState } from "react";
import {
  Plus,
  Pencil,
  Trash2,
  ChevronRight,
  Box,
  Check,
  Search,
  Eye,
} from "lucide-react";
import {
  complete,
  activeItems,
  dashboard,
  changeGroup,
  plural,
  tagColor,
} from "./model";
import { Select, IconButton } from "./items";

type PaletteColors = NonNullable<Theme["custom"]>;
const themes: Record<string, PaletteColors> = {
  Mono: ["#dddddd", "#555555", "#eeeeee", "#202020"],
  Slate: ["#93afcf", "#405574", "#c4ccdb", "#3567de"],
  Lilac: ["#be9af4", "#66499b", "#f8b8cf", "#7044c5"],
  Ocean: ["#63cadd", "#105578", "#81a8f2", "#026897"],
  Forest: ["#7dc5aa", "#13584e", "#c0d380", "#137055"],
  Citrus: ["#ffcc64", "#8a471c", "#ff9066", "#ad490c"],
  Rose: ["#f294aa", "#89385b", "#ffc296", "#b32e60"],
};

function paletteStyle(name: string, [a, b, c, accent]: PaletteColors) {
  return {
    "--a": a,
    "--b": b,
    "--c": c,
    "--accent": name === "Mono" ? "var(--text)" : accent,
  } as React.CSSProperties;
}

function foreground(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? "black" : "white";
}

function currentColors(theme: Theme): PaletteColors {
  const [a, b, c] = themes[theme.gradient] ?? theme.custom ?? themes.Mono;
  return [a, b, c, theme.accent];
}

export const defaultTheme: Theme = {
  mode: "System",
  gradient: "Mono",
  accent: themes.Mono[3],
  glass: false,
  density: "Compact",
  icon: "",
  tint: 65,
  grain: false,
};
export function themeProps(theme = defaultTheme) {
  return {
    "data-mode": theme.mode,
    "data-palette": theme.gradient,
    "data-density": theme.density,
    "data-glass": theme.glass,
    "data-grain": theme.grain,
    style: {
      ...paletteStyle(theme.gradient, currentColors(theme)),
      "--on-accent":
        theme.gradient === "Mono" ? "var(--surface)" : foreground(theme.accent),
      "--tint": theme.tint + "%",
    } as React.CSSProperties,
  };
}
function ColourField({
  label,
  value,
  change,
}: {
  label: string;
  value: string;
  change: (color: string) => void;
}) {
  const [partial, setPartial] = useState<string>();
  function update(next: string) {
    if (/^#?[0-9a-f]{6}$/i.test(next)) {
      setPartial(undefined);
      change("#" + next.slice(-6).toLowerCase());
    } else setPartial(next);
  }
  return (
    <div className="colour-field">
      <span>{label}</span>
      <div>
        <input
          type="color"
          aria-label={label}
          value={value}
          onChange={(e) => update(e.target.value)}
        />
        <input
          aria-label={label + " hex"}
          value={partial ?? value}
          onChange={(e) => update(e.target.value)}
          required
          pattern="#?[0-9a-fA-F]{6}"
          title="Enter six hexadecimal digits, for example #3567de"
          spellCheck={false}
        />
      </div>
    </div>
  );
}

export function Appearance({ draft, edit }: Editor<Board>) {
  const theme = draft.theme || defaultTheme;
  const set = <K extends keyof Theme>(k: K, v: Theme[K]) =>
    edit({ ...draft, theme: { ...theme, [k]: v } });
  const custom = theme.gradient === "Custom";
  const colors = currentColors(theme);
  const mono = theme.gradient === "Mono";
  const palettes = { ...themes, Custom: theme.custom ?? colors };
  function customize(index: number, value: string) {
    const next: PaletteColors = [...colors];
    next[index] = value;
    edit({
      ...draft,
      theme: { ...theme, gradient: "Custom", custom: next, accent: next[3] },
    });
  }
  function choose(gradient: string, selected: PaletteColors) {
    edit({
      ...draft,
      theme: {
        ...theme,
        gradient,
        accent: selected[3],
        custom: gradient === "Custom" ? selected : theme.custom,
      },
    });
  }
  return (
    <>
      <h3>Board colours</h3>
      <div className="swatches">
        {Object.entries(palettes).map(([name, values]) => (
          <button
            type="button"
            key={name}
            aria-pressed={theme.gradient === name}
            style={paletteStyle(
              name,
              theme.gradient === name ? colors : values,
            )}
            onClick={() => choose(name, values)}
          >
            <span className="mini-board" aria-hidden="true">
              <span />
              <span />
              <span />
            </span>
            <span>
              <span className="palette-name">{name}</span>
              {theme.gradient === name && <Check />}
            </span>
          </button>
        ))}
      </div>
      {custom && (
        <div className="custom-colors">
          {["Gradient start", "Sidebar", "Gradient end", "Accent"].map(
            (label, i) => (
              <ColourField
                key={label}
                label={label}
                value={colors[i]}
                change={(value) => customize(i, value)}
              />
            ),
          )}
        </div>
      )}
      <div className={custom || mono ? "appearance-options" : "grid"}>
        <Select
          label="Appearance"
          options={["System", "Light", "Dark"]}
          value={theme.mode}
          onChange={(v) => set("mode", v)}
        />
        <Select
          label="Card density"
          options={["Comfortable", "Compact"]}
          value={theme.density}
          onChange={(v) => set("density", v)}
        />
        <label>
          Board icon
          <input
            value={theme.icon}
            maxLength={20}
            placeholder="Emoji"
            onChange={(e) =>
              set(
                "icon",
                Array.from(new Intl.Segmenter().segment(e.target.value))[0]
                  ?.segment || "",
              )
            }
          />
        </label>
        {!custom && !mono && (
          <ColourField
            key={theme.gradient}
            label="Accent"
            value={theme.accent}
            change={(value) => set("accent", value)}
          />
        )}
      </div>
      <label>
        <span className="tint-label">
          Sidebar tint <span aria-hidden="true">{theme.tint}%</span>
        </span>
        <input
          type="range"
          style={{ "--fill": theme.tint + "%" } as React.CSSProperties}
          value={theme.tint}
          onChange={(e) => set("tint", +e.target.value)}
        />
      </label>
      <div className="choices">
        {(["glass", "grain"] as const).map((k) => (
          <label className="tick" key={k}>
            <input
              type="checkbox"
              checked={theme[k]}
              onChange={(e) => set(k, e.target.checked)}
            />
            {k === "glass" ? "Glass cards" : "Grain"}
          </label>
        ))}
      </div>
      <button
        type="button"
        onClick={() =>
          edit({ ...draft, theme: { ...defaultTheme, custom: theme.custom } })
        }
      >
        Reset appearance
      </button>
    </>
  );
}
function Progress({ p, items }: { p: Board; items: Task[] }) {
  const done = items.filter((i) => complete(p, i)).length;
  return (
    <>
      <small>
        {done} of {items.length} complete
      </small>
      <progress value={done} max={items.length || 1} />
    </>
  );
}
export function Dashboard({
  p,
  page,
  navigate,
  open,
  save,
  addGroup,
}: {
  p: Board;
  page: string;
  navigate: Navigate;
  open: (item: Task) => void;
  save: Save;
  addGroup: (group: Group, original?: string) => void;
}) {
  if (page === "Tags")
    return (
      <TagsDashboard
        p={p}
        navigate={navigate}
        save={save}
        addGroup={addGroup}
      />
    );
  return (
    <GroupDashboard
      p={p}
      page={page}
      navigate={navigate}
      open={open}
      save={save}
      addGroup={addGroup}
    />
  );
}
function TagsDashboard({
  p,
  navigate,
  save,
  addGroup,
}: {
  p: Board;
  navigate: Navigate;
  save: Save;
  addGroup: (group: Group, original?: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [removing, setRemoving] = useState<string>();
  const counts = new Map<string, number>();
  for (const item of p.items)
    if (!item.archived)
      for (const tag of item.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  const query = search.trim().toLowerCase();
  const names = p.tags.filter((name) => name.toLowerCase().includes(query));
  return (
    <div className="dashboard tags-dashboard">
      <div className="tags-heading">
        <h1>Tags</h1>
        <p>Select a tag to design its card layout or schedule a move.</p>
      </div>
      {removing && (
        <Confirmation
          title="Delete tag?"
          description={
            "“" +
            removing +
            "” will be removed from all items. The items will be kept." +
            (p.fields?.some((f) => f.tag === removing)
              ? " This also deletes its custom fields, values and scheduled moves."
              : "")
          }
          action="Delete tag"
          onCancel={() => setRemoving(undefined)}
          onConfirm={() => {
            setRemoving(undefined);
            save(changeGroup(p, "tags", removing, ""));
          }}
        />
      )}
      <div className="tags-toolbar">
        <label className="tags-search">
          <Search aria-hidden="true" />
          <input
            type="search"
            aria-label="Search tags"
            placeholder="Search tags"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
      </div>
      {!names.length ? (
        <p className="tags-empty">
          {!p.tags.length && !query
            ? "No tags yet. Add one from the header."
            : "No tags found."}
          {search.trim() && (
            <>
              {" "}
              <button type="button" onClick={() => setSearch("")}>
                Clear search
              </button>
            </>
          )}
        </p>
      ) : (
        <div className="tag-list">
          {names.map((name) => {
            const fields = p.fields?.filter((f) => f.tag === name) ?? [];
            const color = tagColor(p, name);
            const summary = fields.length
              ? fields
                  .map((f) =>
                    f.kind === "move" ? f.label + " → " + f.lane : f.label,
                  )
                  .join(" · ")
              : "No fields or scheduled moves";
            return (
              <div className="tag-list-row" key={name}>
                <button
                  type="button"
                  className="tag-edit-row"
                  aria-label={"Edit " + name}
                  onClick={() => addGroup("tags", name)}
                >
                  <span
                    className="tag-color"
                    style={{ background: color }}
                    aria-hidden="true"
                  />
                  <span className="tag-copy">
                    <strong>{name}</strong>
                    <small>{summary}</small>
                  </span>
                  <Pencil className="tag-edit-icon" aria-hidden="true" />
                </button>
                <div className="tag-row-actions">
                  <button
                    type="button"
                    className="tag-view-button"
                    title={"View cards tagged " + name}
                    onClick={() => navigate("Work items", { tags: name })}
                  >
                    <Eye aria-hidden="true" />
                    <span>View cards ({counts.get(name) ?? 0})</span>
                  </button>
                  <IconButton
                    label={"Delete " + name}
                    icon={Trash2}
                    onClick={() => setRemoving(name)}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
function GroupDashboard({
  p,
  page,
  navigate,
  open,
  save,
  addGroup,
}: {
  p: Board;
  page: string;
  navigate: Navigate;
  open: (item: Task) => void;
  save: Save;
  addGroup: (group: Group, original?: string) => void;
}) {
  const [removing, setRemoving] = useState<string>();
  const [editing, setEditing] = useState<{
    name: string;
    old: string;
  } | null>(null);
  const items = activeItems(p);
  if (page === "Overview")
    return (
      <div className="dashboard">
        <div className="panels">
          {Object.entries(dashboard(p)).map(([name, rows]) => (
            <section key={name}>
              <h3>
                {name} <span className="count">{rows.length}</span>
              </h3>
              {!rows.length && <small>No {plural(p).toLowerCase()}</small>}
              {rows.map((i) => (
                <button key={i.id} onClick={() => open(i)}>
                  <span>
                    <small>
                      {p.key}-{i.id}
                    </small>
                    {i.title}
                  </span>
                  <em />
                  {i.due && <small>{i.due}</small>}
                </button>
              ))}
            </section>
          ))}
        </div>
        <section>
          <h3>Board progress</h3>
          <Progress p={p} items={items} />
          <div className="panels">
            {p.lanes.map((l) => (
              <button
                key={l}
                onClick={() => navigate("Work items", { lane: l })}
              >
                {l}
                <em />
                {items.filter((i) => i.lane === l).length}
                <ChevronRight />
              </button>
            ))}
          </div>
        </section>
        {["Modules", "Tags"].map((title) => (
          <section key={title}>
            <h3>{title}</h3>
            <button onClick={() => navigate(title)}>
              Manage {p[title === "Tags" ? "tags" : "modules"].length}{" "}
              {title.toLowerCase()}
              <ChevronRight />
            </button>
          </section>
        ))}
        <button className="primary" onClick={() => navigate("Work items")}>
          Open board
        </button>
      </div>
    );
  const names = p.modules;
  return (
    <div className="dashboard">
      <h1>{page}</h1>
      {removing && (
        <Confirmation
          title="Delete module?"
          description={
            "“" +
            removing +
            "” will be removed from all items. The items will be kept."
          }
          action="Delete module"
          onCancel={() => setRemoving(undefined)}
          onConfirm={() => {
            setRemoving(undefined);
            save(changeGroup(p, "modules", removing, ""));
          }}
        />
      )}
      <div className="tag-tools">
        <button
          className="primary"
          onClick={() => {
            addGroup("modules");
          }}
        >
          <Plus />
          Add module
        </button>
      </div>
      <div className="panels">
        {names.map((name) => {
          const scoped = items.filter((i) => i.module === name);
          const clash = (value: string) =>
            value !== name && p.modules.includes(value);
          return (
            <section key={name}>
              {editing?.old === name ? (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const next = editing.name.trim();
                    if (!next || clash(next)) return;
                    if (await save(changeGroup(p, "modules", name, next)))
                      setEditing(null);
                  }}
                >
                  <input
                    required
                    maxLength={48}
                    aria-label="Name"
                    value={editing.name}
                    onChange={(e) =>
                      setEditing({ ...editing, name: e.target.value })
                    }
                  />
                  {clash(editing.name.trim()) && (
                    <small>Name already exists</small>
                  )}
                  <div className="actions">
                    <button className="primary">Save</button>
                    <button type="button" onClick={() => setEditing(null)}>
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <>
                  <div className="group-actions">
                    <button
                      onClick={() => navigate("Work items", { modules: name })}
                    >
                      <Box />
                      {name}
                    </button>
                    <IconButton
                      label={"Edit " + name}
                      icon={Pencil}
                      onClick={() => setEditing({ old: name, name })}
                    />
                    <IconButton
                      label={"Delete " + name}
                      icon={Trash2}
                      onClick={() => setRemoving(name)}
                    />
                  </div>
                  <Progress p={p} items={scoped} />
                </>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
export function Palette({
  p,
  navigate,
  open,
  commands,
}: {
  p: Board;
  navigate: Navigate;
  open: (item: Task) => void;
  commands: Record<string, () => void>;
}) {
  const [q, set] = useState("");
  const [index, select] = useState(0);
  const words = q.toLowerCase().trim().split(/\s+/);
  const hits: { title: string; kind: string; run: () => void }[] = [];
  function add(title: string, kind: string, run: () => void, extra = "") {
    const text = [title, kind, extra].join(" ").toLowerCase();
    if (words.every((word) => text.includes(word)))
      hits.push({ title, kind, run });
  }
  const limit = 80;
  for (const [title, run] of Object.entries(commands)) {
    if (hits.length === limit) break;
    add(title, "Command", run);
  }
  for (const group of ["modules", "tags"] as const)
    for (const v of p[group]) {
      if (hits.length === limit) break;
      add(v, group, () => navigate("Work items", { [group]: v }));
    }
  for (const i of p.items) {
    if (hits.length === limit) break;
    if (!i.archived)
      add(
        i.title,
        p.key + "-" + i.id,
        () => open(i),
        [i.notes, i.module, ...i.tags].join(" "),
      );
  }
  return (
    <>
      <input
        autoFocus
        placeholder="Search this board or run a command"
        value={q}
        onChange={(e) => {
          set(e.target.value);
          select(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            hits[index]?.run();
          }
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            const next = Math.max(
              0,
              Math.min(
                hits.length - 1,
                index + (e.key === "ArrowDown" ? 1 : -1),
              ),
            );
            select(next);
            document
              .getElementById("result-" + next)
              ?.scrollIntoView({ block: "nearest" });
          }
        }}
      />
      <div className="results">
        {!hits.length && "No matches"}
        {hits.map((e, j) => (
          <button
            id={"result-" + j}
            key={j}
            className={index === j ? "active" : ""}
            onClick={e.run}
          >
            <span>
              <small>{e.kind}</small>
              {e.title}
            </span>
          </button>
        ))}
      </div>
    </>
  );
}
