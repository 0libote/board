import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter/index.css";
import "./style.css";
import { Account, post } from "./account.jsx";
import {
  Layers,
  LogOut,
  PanelLeft,
  Search,
  LayoutGrid,
  Layers3,
  Archive,
  Box,
  Plus,
  Settings,
  ChevronDown,
  ChevronRight,
  Columns3,
  List,
  SlidersHorizontal,
  ArrowDownUp,
  Ellipsis,
  Mountain,
  X,
  Download,
  Check,
} from "lucide-react";

import {
  IconButton,
  Select,
  Status,
  Card,
  ItemEditor,
  types,
  priorities,
  colors,
} from "./items.jsx";
const endpoint = "/api/workspace";
const emptyFilter = { labels: "", modules: "", priority: "", type: "" };
function App({ initial, createProject, username }) {
  const [data, setData] = useState(initial);
  const [key, setKey] = useState(localStorage.project);
  const p = data.projects.find((x) => x.key === key) || data.projects[0];
  const [page, setPage] = useState("Work items"),
    [list, setList] = useState(false);
  const [sidebar, setSidebar] = useState(innerWidth > 760);
  const [query, search] = useState(""),
    [filter, setFilter] = useState(emptyFilter),
    [sort, setSort] = useState("Manual");
  const [dialog, setDialog] = useState(createProject ? "create" : null);
  function show(value) {
    setError("");
    setDialog(value);
  }
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [dragging, drag] = useState(null),
    [target, setTarget] = useState(null);
  const [draft, edit] = useState({});
  const active = p.items.filter((i) => !i.archived);
  const filtered = Object.values(filter).some(Boolean);
  function navigate(next, filters = emptyFilter) {
    setPage(next);
    setFilter(filters);
    search("");
    show(null);
    if (innerWidth <= 760) setSidebar(false);
  }
  function switchTo(k) {
    localStorage.project = k;
    setKey(k);
    navigate("Work items");
  }
  async function save(project, remove = false) {
    if (busy) return;
    const projects = remove
      ? data.projects.filter((x) => x.key !== project.key)
      : data.projects.some((x) => x.key === project.key)
        ? data.projects.map((x) => (x.key === project.key ? project : x))
        : [...data.projects, project];
    setBusy(true);
    try {
      const response = await fetch(endpoint, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...data, projects }),
      });
      if (response.status === 401)
        throw Error(
          "Your session expired. Copy any unsaved text, then reload to sign in.",
        );
      if (!response.ok)
        throw Error(
          response.status === 409
            ? "Another device updated the board. Reload to see its changes."
            : response.status === 413
              ? "Workspace size limit reached."
              : "Could not save changes. Check the fields and try again.",
        );
      setData({ projects, revision: data.revision + 1 });
      show(null);
      if (remove || project.key !== p.key)
        switchTo(remove ? projects[0].key : project.key);
      else if (dialog === "item" && !existing) navigate("Work items");
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  function open(item) {
    edit(item);
    show("item");
  }
  function add(lane = p.lanes[0]) {
    open({
      id: p.next,
      title: "",
      lane,
      notes: "",
      priority: filter.priority || "Medium",
      type: filter.type || "Task",
      module: filter.modules || "",
      due: "",
      labels: filter.labels ? [filter.labels] : [],
      archived: false,
    });
  }
  function update(item) {
    return save({
      ...p,
      next: Math.max(p.next, item.id + 1),
      items:
        item.id === p.next
          ? [item, ...p.items]
          : p.items.map((i) => (i.id === item.id ? item : i)),
    });
  }
  function drop(lane, before) {
    drag(null);
    setTarget(null);
    if (!dragging || dragging === before) return;
    if (sort !== "Manual") setSort("Manual");
    const items = p.items.filter((i) => i.id !== dragging);
    items.splice(
      before ? items.findIndex((i) => i.id === before) : items.length,
      0,
      { ...p.items.find((i) => i.id === dragging), lane },
    );
    save({ ...p, items });
  }
  const shown = p.items.filter(
    (i) =>
      i.archived === (page === "Archive") &&
      Object.entries(filter).every(
        ([k, v]) =>
          !v ||
          (k === "labels"
            ? i.labels.includes(v)
            : i[k === "modules" ? "module" : k] === v),
      ) &&
      [p.key + "-" + i.id, i.title, i.notes, i.module, ...i.labels]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  if (sort === "Priority")
    shown.sort(
      (a, b) =>
        Object.keys(priorities).indexOf(b.priority) -
        Object.keys(priorities).indexOf(a.priority),
    );
  if (sort === "Due date")
    shown.sort((a, b) => (a.due || "z").localeCompare(b.due || "z"));
  if (sort === "Newest") shown.sort((a, b) => b.id - a.id);
  const existing = draft.id !== p.next;
  function field(name) {
    return {
      value: draft[name] || "",
      onChange: (e) => edit({ ...draft, [name]: e.target.value }),
    };
  }
  const reset = () => {
    search("");
    setFilter(emptyFilter);
  };
  const close = () => show(null);
  return (
    <div className="shell" inert={busy}>
      {sidebar && (
        <>
          <div className="scrim" onClick={() => setSidebar(false)} />
          <aside inert={!!(dialog || error)}>
            <header>
              <span className="logo">
                <Layers />
              </span>
              Board
              <em />
              <IconButton
                icon={PanelLeft}
                label="Hide sidebar"
                onClick={() => setSidebar(false)}
              />
            </header>
            <div className="search">
              <Search />
              <input
                placeholder="Search items"
                aria-label="Search items"
                value={query}
                onChange={(e) => {
                  search(e.target.value);
                  if (page === "Overview") setPage("Work items");
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && innerWidth <= 760) setSidebar(false);
                }}
              />
              {query && (
                <IconButton
                  icon={X}
                  label="Clear search"
                  onClick={() => search("")}
                />
              )}
            </div>
            <nav>
              {Object.entries({
                Overview: LayoutGrid,
                "Work items": Layers3,
                Archive,
              }).map(([name, Icon]) => (
                <button
                  key={name}
                  className={page === name && !filtered ? "active" : ""}
                  onClick={() => navigate(name)}
                >
                  <Icon />
                  {name}
                </button>
              ))}
            </nav>
            {["modules", "labels"].map((group) => (
              <section key={group}>
                <div className="sectionTitle">
                  {group}
                  <em />
                  <IconButton
                    icon={Plus}
                    label={"Add " + group.slice(0, -1)}
                    onClick={() => {
                      edit({});
                      show(group);
                    }}
                  />
                </div>
                {p[group].map((name, index) => (
                  <button
                    className={filter[group] === name ? "active" : ""}
                    key={name}
                    onClick={() =>
                      navigate("Work items", {
                        [group]: filter[group] === name ? "" : name,
                      })
                    }
                  >
                    {group === "modules" ? (
                      <Box />
                    ) : (
                      <i
                        style={{ background: colors[index % colors.length] }}
                      />
                    )}
                    {name}
                  </button>
                ))}
              </section>
            ))}
            <footer>
              <button
                onClick={() => {
                  edit(p);
                  show("settings");
                }}
              >
                <Settings />
                Project settings
              </button>
              <button
                onClick={async () => {
                  try {
                    const response = await post("logout");
                    if (!response.ok) throw Error();
                    location.reload();
                  } catch {
                    setError("Could not sign out. Try again.");
                  }
                }}
                title={username}
              >
                <LogOut />
                Sign out
              </button>
            </footer>
          </aside>
        </>
      )}
      <main inert={!!(dialog || error)}>
        <header>
          {!sidebar && (
            <IconButton
              icon={PanelLeft}
              label="Show sidebar"
              onClick={() => setSidebar(true)}
            />
          )}
          <button className="project" onClick={() => show("projects")}>
            <span className="mark">
              <Mountain />
            </span>
            <b>{p.name}</b>
            <ChevronDown />
          </button>
          <ChevronRight className="crumb" />
          <span className="page">{page}</span>
          <span className="count">{shown.length}</span>
          <em />
          <button
            className="primary"
            aria-label="New item"
            onClick={() => add()}
          >
            <Plus />
            <span>New item</span>
          </button>
        </header>
        {page === "Overview" ? (
          <div className="overview">
            <h1>{p.name}</h1>
            <p>{active.length} work items</p>
            {p.lanes.map((l, index) => (
              <div key={l}>
                <Status index={index} />
                {l}
                <em />
                {active.filter((i) => i.lane === l).length}
              </div>
            ))}
            <button className="primary" onClick={() => navigate("Work items")}>
              Open board
            </button>
          </div>
        ) : (
          <>
            <div className="tools">
              <div className="views">
                <button
                  className={!list ? "selected" : ""}
                  onClick={() => setList(false)}
                >
                  <Columns3 />
                  Board
                </button>
                <button
                  className={list ? "selected" : ""}
                  onClick={() => setList(true)}
                >
                  <List />
                  List
                </button>
              </div>
              <em />
              {(filtered || query) && (
                <button onClick={reset}>
                  <X />
                  Clear
                </button>
              )}
              <button
                aria-label="Filter"
                className={filtered ? "active" : ""}
                onClick={() => show("filter")}
              >
                <SlidersHorizontal />
                <span>Filter</span>
              </button>
              <button aria-label="Sort" onClick={() => show("sort")}>
                <ArrowDownUp />
                <span>{sort === "Manual" ? "Sort" : sort}</span>
              </button>
              <IconButton
                icon={Ellipsis}
                label="Board options"
                onClick={() => show("options")}
              />
            </div>
            <div className={list ? "board list" : "board"}>
              {p.lanes.map((lane, index) => {
                const items = shown.filter((i) => i.lane === lane);
                return (
                  <article
                    key={lane}
                    className={dragging && target?.lane === lane ? "over" : ""}
                    onDragOver={(e) => {
                      if (dragging) {
                        e.preventDefault();
                        setTarget({
                          lane,
                          id: Number(e.target.closest(".card")?.dataset.id),
                        });
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      drop(lane, Number(e.target.closest(".card")?.dataset.id));
                    }}
                  >
                    <div className="lane">
                      <Status index={index} />
                      {lane}
                      <span className="count">{items.length}</span>
                      <em />
                      {page !== "Archive" && (
                        <IconButton
                          icon={Plus}
                          label={"Add to " + lane}
                          onClick={() => add(lane)}
                        />
                      )}
                      <IconButton
                        icon={Ellipsis}
                        label={lane + " options"}
                        onClick={() => {
                          edit({ name: lane, old: lane });
                          show("lane");
                        }}
                      />
                    </div>
                    {items.map((item) => (
                      <Card
                        key={item.id}
                        item={item}
                        project={p}
                        open={() => open(item)}
                        drag={drag}
                        highlight={
                          dragging &&
                          target?.id === item.id &&
                          dragging !== item.id
                        }
                      />
                    ))}
                    {page !== "Archive" && (
                      <button className="add" onClick={() => add(lane)}>
                        <Plus />
                        Add item
                      </button>
                    )}
                  </article>
                );
              })}
            </div>
          </>
        )}
      </main>
      {(dialog || error) && (
        <div
          className={"overlay " + (dialog === "item" ? "drawer" : "")}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) close();
          }}
          tabIndex={-1}
          ref={(el) => {
            if (el && !el.contains(document.activeElement)) el.focus();
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") close();
          }}
        >
          <div role="dialog" aria-modal="true" className="modal">
            <header>
              {{
                item: existing ? p.key + "-" + draft.id : "New work item",
                projects: "Projects",
                settings: "Project settings",
                create: "New project",
                modules: "Add module",
                labels: "Add label",
                filter: "Filter items",
                sort: "Sort by",
                options: "Board options",
                lane: draft.old ? "Edit column" : "Add column",
              }[dialog] || "Save failed"}
              <em />
              <IconButton icon={X} label="Close" onClick={close} />
            </header>
            {error && (
              <p role="alert">
                {error}{" "}
                <button onClick={() => location.reload()}>Reload</button>
              </p>
            )}
            {dialog === "item" && (
              <ItemEditor
                p={p}
                draft={draft}
                edit={edit}
                existing={existing}
                field={field}
                setError={setError}
                update={update}
                save={save}
              />
            )}
            {dialog === "projects" && (
              <>
                {data.projects.map((x) => (
                  <button key={x.key} onClick={() => switchTo(x.key)}>
                    <Mountain />
                    {x.name}
                    {x.key === p.key && <Check />}
                  </button>
                ))}
                <button
                  onClick={() => {
                    edit({});
                    show("create");
                  }}
                >
                  <Plus />
                  New project
                </button>
              </>
            )}
            {dialog === "options" && (
              <>
                <button
                  onClick={() => {
                    edit({});
                    show("lane");
                  }}
                >
                  <Plus />
                  Add column
                </button>
                <a href={endpoint} download="board.json">
                  <Download />
                  Export workspace
                </a>
              </>
            )}
            {dialog === "sort" &&
              ["Manual", "Priority", "Due date", "Newest"].map((s) => (
                <button
                  key={s}
                  onClick={() => {
                    setSort(s);
                    close();
                  }}
                >
                  {s}
                  {sort === s && <Check />}
                </button>
              ))}
            {dialog === "filter" && (
              <>
                {Object.entries({
                  labels: p.labels,
                  modules: p.modules,
                  priority: Object.keys(priorities),
                  type: Object.keys(types),
                }).map(([k, values]) => (
                  <Select
                    key={k}
                    label={k}
                    options={values}
                    empty="All"
                    value={filter[k] || ""}
                    onChange={(v) => setFilter({ ...filter, [k]: v })}
                  />
                ))}
                <button className="primary" onClick={close}>
                  Done
                </button>
              </>
            )}
            {["settings", "create", "modules", "labels", "lane"].includes(
              dialog,
            ) && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const name = draft.name.trim();
                  if (!name) return setError("Enter a name.");
                  if (dialog === "settings") return save({ ...p, name });
                  if (dialog === "create") {
                    const key = draft.key.toUpperCase();
                    if (data.projects.some((x) => x.key === key))
                      return setError("Project key already exists.");
                    return save({
                      name,
                      key,
                      next: 1,
                      items: [],
                      labels: [],
                      modules: [],
                      lanes: ["Backlog", "In progress", "In review", "Done"],
                    });
                  }
                  const group = dialog === "lane" ? "lanes" : dialog;
                  if (p[group].includes(name) && name !== draft.old)
                    return setError("Name already exists.");
                  if (draft.old)
                    return save({
                      ...p,
                      lanes: p.lanes.map((l) => (l === draft.old ? name : l)),
                      items: p.items.map((i) =>
                        i.lane === draft.old ? { ...i, lane: name } : i,
                      ),
                    });
                  await save({ ...p, [group]: [...p[group], name] });
                }}
              >
                <label>
                  Name
                  <input required autoFocus maxLength={48} {...field("name")} />
                </label>
                {dialog === "create" && (
                  <label>
                    Project key
                    <input
                      required
                      pattern="[a-zA-Z0-9]{1,8}"
                      placeholder="WEB"
                      {...field("key")}
                    />
                  </label>
                )}
                {dialog === "settings" && data.projects.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      confirm("Delete this project and all its items?") &&
                      save(p, true)
                    }
                  >
                    Delete project
                  </button>
                )}
                {dialog === "lane" &&
                  draft.old &&
                  p.lanes.length > 1 &&
                  !p.items.some((i) => i.lane === draft.old) && (
                    <button
                      type="button"
                      onClick={() =>
                        save({
                          ...p,
                          lanes: p.lanes.filter((l) => l !== draft.old),
                        })
                      }
                    >
                      Delete empty column
                    </button>
                  )}
                <button className="primary">Save</button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
const root = createRoot(document.querySelector("#root"));
async function load(url) {
  const response = await fetch(url);
  if (!response.ok) throw Error();
  return response.json();
}
async function enter(createProject = false) {
  try {
    const session = await load("/api/session");
    if (!session.username)
      return root.render(<Account session={session} enter={enter} />);
    const initial = await load(endpoint);
    root.render(
      <App
        initial={initial}
        username={session.username}
        createProject={createProject}
      />,
    );
  } catch {
    root.render(
      <button onClick={() => location.reload()}>
        Unable to load board. Retry
      </button>,
    );
  }
}
enter();
