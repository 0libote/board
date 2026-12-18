import React, { useState } from "react";
import {
  ArrowUp,
  ArrowDown,
  Archive,
  RotateCcw,
  Plus,
  Pencil,
  Trash2,
  ChevronRight,
  Box,
  Mountain,
  Check,
} from "lucide-react";
import {
  complete,
  activeItems,
  dashboard,
  changeGroup,
  doneLane,
  progressLane,
} from "./model";
import { Select, IconButton, colors } from "./items";

export const themes = {
  Lilac: ["#dfd6ff", "#c7d6fc", "#fadadd"],
  Ocean: ["#bbe9ff", "#c6d2ff", "#9ce9e3"],
  Citrus: ["#ffecad", "#ffbf98", "#ddf5a3"],
  Rose: ["#ffc8df", "#edb4f2", "#ffdeba"],
  Forest: ["#bbefd8", "#a5d7c5", "#e1eaa7"],
  Slate: ["#dee4ef", "#afbed7", "#e4e6ef"],
};
export const defaultTheme = {
  mode: "System",
  gradient: "Lilac",
  accent: "#7053dc",
  glass: false,
  density: "Comfortable",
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
    },
  };
}
export function Appearance({ draft, edit }) {
  const theme = draft.theme || defaultTheme;
  const set = (k, v) => edit({ ...draft, theme: { ...theme, [k]: v } });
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
          Project icon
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
        {["glass", "grain"].map((k) => (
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
      <div className="grid">
        <Select
          label="Completed"
          options={draft.lanes}
          value={doneLane(draft)}
          onChange={(v) => edit({ ...draft, doneLane: v })}
        />
        <Select
          label="In progress"
          options={draft.lanes}
          empty="None"
          value={progressLane(draft)}
          onChange={(v) => edit({ ...draft, progressLane: v })}
        />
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
function Progress({ p, items }) {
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
  projects,
  page,
  visit,
  navigate,
  open,
  save,
  show,
  edit,
}) {
  const [editing, setEditing] = useState(null);
  const items = activeItems(p);
  if (page === "Home")
    return (
      <div className="dashboard">
        <h1>Home</h1>
        <div className="panels">
          {Object.entries(dashboard(projects)).map(([name, rows]) => (
            <section key={name}>
              <h3>
                {name} <span className="count">{rows.length}</span>
              </h3>
              {!rows.length && <small>No items</small>}
              {rows.map(({ p: x, i }) => (
                <button
                  key={x.key + i.id.toString().padStart(16, "0")}
                  onClick={() => {
                    visit(x.key);
                    open(i);
                  }}
                >
                  <span>
                    <small>
                      {x.key}-{i.id} · {x.name}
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
        <h2>Projects</h2>
        <div className="panels">
          {projects
            .filter((x) => !x.archived)
            .map((x) => (
              <button
                className="summary"
                key={x.key}
                onClick={() => visit(x.key)}
              >
                <b>
                  {x.theme?.icon} {x.name}
                </b>
                <Progress p={x} items={activeItems(x)} />
              </button>
            ))}
        </div>
      </div>
    );
  if (page === "Overview")
    return (
      <div className="dashboard">
        <h1>{p.name}</h1>
        <section>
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
              Manage {p[title.toLowerCase()].length} {title.toLowerCase()}
              <ChevronRight />
            </button>
          </section>
        ))}
        <button className="primary" onClick={() => navigate("Work items")}>
          Open board
        </button>
      </div>
    );
  const group = page.toLowerCase();
  const labels = group === "labels";
  return (
    <div className="dashboard">
      <h1>{page}</h1>
      <button
        className="primary"
        onClick={() => {
          edit({});
          show(group);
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
export function Projects({ projects, visit, commit, create }) {
  function move(index, delta) {
    const next = projects.slice();
    next.splice(index + delta, 0, ...next.splice(index, 1));
    commit(next);
  }
  return (
    <>
      {projects.map((x, j) => (
        <div key={x.key} className="actions">
          <button disabled={x.archived} onClick={() => visit(x.key)}>
            {x.theme?.icon || <Mountain />}
            {x.name}
            {x.archived && " (archived)"}
          </button>
          <em />
          {j > 0 && (
            <IconButton
              icon={ArrowUp}
              label="Move up"
              onClick={() => move(j, -1)}
            />
          )}
          {j < projects.length - 1 && (
            <IconButton
              icon={ArrowDown}
              label="Move down"
              onClick={() => move(j, 1)}
            />
          )}
          {(x.archived ||
            projects.some((y) => !y.archived && x.key !== y.key)) && (
            <IconButton
              icon={x.archived ? RotateCcw : Archive}
              label={x.archived ? "Restore project" : "Archive project"}
              onClick={() =>
                commit(
                  projects.map((y) =>
                    x === y ? { ...x, archived: !x.archived } : y,
                  ),
                )
              }
            />
          )}
        </div>
      ))}
      <button onClick={create}>
        <Plus />
        New project
      </button>
    </>
  );
}
export function Palette({ projects, visit, open, commands }) {
  const [q, set] = useState("");
  const [index, select] = useState(0);
  const entries = Object.entries(commands).map(([title, run]) => ({
    title,
    run,
    kind: "Command",
  }));
  for (const p of projects.filter((p) => !p.archived)) {
    entries.push({ title: p.name, kind: p.key, run: () => visit(p.key) });
    for (const group of ["modules", "labels"])
      for (const v of p[group])
        entries.push({
          title: v,
          kind: p.name + " · " + group,
          run: () => {
            visit(p.key, { [group]: v });
          },
        });
    for (const i of activeItems(p))
      entries.push({
        title: i.title,
        kind: p.key + "-" + i.id + " · " + p.name,
        extra: [i.notes, i.module, ...i.labels].join(" "),
        run: () => {
          visit(p.key);
          open(i);
        },
      });
  }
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
        placeholder="Search all projects or run a command"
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
