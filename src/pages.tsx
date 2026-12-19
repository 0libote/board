import type { Task, Board, Theme } from "./generated";
import type { Editor, Save, Navigate, Group } from "./ui";
import React, { useState } from "react";
import { Plus, Pencil, Trash2, ChevronRight, Box, Check } from "lucide-react";
import {
  complete,
  activeItems,
  dashboard,
  changeGroup,
  customValues,
  plural,
} from "./model";
import { Select, IconButton, colors } from "./items";

export const themes: Record<string, string[]> = {
  Lilac: ["#dfd6ff", "#c7d6fc", "#fadadd"],
  Ocean: ["#bbe9ff", "#c6d2ff", "#9ce9e3"],
  Citrus: ["#ffecad", "#ffbf98", "#ddf5a3"],
  Rose: ["#ffc8df", "#edb4f2", "#ffdeba"],
  Forest: ["#bbefd8", "#a5d7c5", "#e1eaa7"],
  Slate: ["#c9d3e4", "#adb3d8", "#ebd8db"],
};
export const defaultTheme: Theme = {
  mode: "System",
  gradient: "Slate",
  accent: "#3567de",
  glass: false,
  density: "Compact",
  icon: "",
  tint: 65,
  grain: false,
};
export function themeProps(theme = defaultTheme) {
  const [a, b, c] = themes[theme.gradient];
  return {
    "data-mode": theme.mode,
    "data-density": theme.density,
    "data-glass": theme.glass,
    "data-grain": theme.grain,
    style: {
      "--a": a,
      "--b": b,
      "--c": c,
      "--accent": theme.accent,
      "--tint": theme.tint + "%",
    } as React.CSSProperties,
  };
}
export function Appearance({ draft, edit }: Editor<Board>) {
  const theme = draft.theme || defaultTheme;
  const set = <K extends keyof Theme>(k: K, v: Theme[K]) =>
    edit({ ...draft, theme: { ...theme, [k]: v } });
  return (
    <>
      <div className="grid">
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
        <label>
          Accent
          <input
            type="color"
            value={theme.accent}
            onChange={(e) => set("accent", e.target.value)}
          />
        </label>
      </div>
      <div className="swatches">
        {Object.entries(themes).map(([k, v]) => (
          <button
            type="button"
            key={k}
            title={k}
            aria-label={k}
            aria-pressed={theme.gradient === k}
            style={{
              background: "linear-gradient(120deg," + v.join(",") + ")",
            }}
            onClick={() => set("gradient", k)}
          >
            {theme.gradient === k && <Check />}
          </button>
        ))}
      </div>
      <label>
        Sidebar tint
        <input
          type="range"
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
        onClick={() => edit({ ...draft, theme: defaultTheme })}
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
  addGroup: (group: Group) => void;
}) {
  const [editing, setEditing] = useState<{
    name: string;
    old: string;
    color: string;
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
        {["Modules", "Labels"].map((title) => (
          <section key={title}>
            <h3>{title}</h3>
            <button onClick={() => navigate(title)}>
              Manage {p[title === "Labels" ? "labels" : "modules"].length}{" "}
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
  const group = page === "Labels" ? "labels" : "modules";
  const labels = group === "labels";
  return (
    <div className="dashboard">
      <h1>{page}</h1>
      <button
        className="primary"
        onClick={() => {
          addGroup(group);
        }}
      >
        <Plus />
        Add {group.slice(0, -1)}
      </button>
      <div className="panels">
        {p[group].map((name, index) => {
          const color = p.labelColors?.[name] || colors[index % colors.length];
          const scoped = items.filter((i) =>
            labels ? i.labels.includes(name) : i.module === name,
          );
          return (
            <section key={name}>
              {editing?.old === name ? (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const next = editing.name.trim();
                    if (!next || (next !== name && p[group].includes(next)))
                      return;
                    if (
                      await save(
                        changeGroup(p, group, name, next, editing.color),
                      )
                    )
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
                  {labels && (
                    <input
                      aria-label="Label color"
                      type="color"
                      value={editing.color}
                      onChange={(e) =>
                        setEditing({ ...editing, color: e.target.value })
                      }
                    />
                  )}
                  {editing.name.trim() !== name &&
                    p[group].includes(editing.name.trim()) && (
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
                  <div className="actions">
                    <button
                      onClick={() => navigate("Work items", { [group]: name })}
                    >
                      {labels ? <i style={{ background: color }} /> : <Box />}
                      {name}
                    </button>
                    <em />
                    <IconButton
                      label={"Edit " + name}
                      icon={Pencil}
                      onClick={() => setEditing({ old: name, name, color })}
                    />
                    <IconButton
                      label={"Delete " + name}
                      icon={Trash2}
                      onClick={() =>
                        confirm("Remove " + name + " from all items?") &&
                        save(changeGroup(p, group, name, ""))
                      }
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
  const entries: {
    title: string;
    kind: string;
    extra?: string;
    run: () => void;
  }[] = Object.entries(commands).map(([title, run]) => ({
    title,
    run,
    kind: "Command",
  }));
  for (const group of ["modules", "labels"] as const)
    for (const v of p[group])
      entries.push({
        title: v,
        kind: group,
        run: () => {
          navigate("Work items", { [group]: v });
        },
      });
  for (const i of activeItems(p))
    entries.push({
      title: i.title,
      kind: p.key + "-" + i.id,
      extra: [i.notes, i.module, ...i.labels, ...customValues(i)].join(" "),
      run: () => open(i),
    });
  const words = q.toLowerCase().trim().split(/\s+/);
  const hits = entries
    .filter((e) =>
      words.every((w) =>
        [e.title, e.kind, e.extra].join(" ").toLowerCase().includes(w),
      ),
    )
    .slice(0, 80);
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
