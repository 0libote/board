import { Appearance, Dashboard, Projects, Palette, themeProps } from "./pages";
import { Board, Display, useView } from "./board";
import { doneLane, progressLane } from "./model";
import {
  House,
  Command,
  Pin,
  ArrowLeft,
  ArrowRight,
  ChevronUp,
} from "lucide-react";
import React, { useState, useEffect } from "react";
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
  ItemEditor,
  types,
  priorities,
  colors,
} from "./items.jsx";
import "./features.css";
const endpoint = "/api/workspace";
const emptyFilter = { labels: "", modules: "", priority: "", type: "" };
function App({ initial, createProject, username }) {
  const [data, setData] = useState(initial);
  const [key, setKey] = useState(localStorage.project);
  const p =
    data.projects.find((x) => x.key === key && !x.archived) ||
    data.projects.find((x) => !x.archived);
  const [view, change] = useView(p);
  const { list, filter, sort } = view;
  const setList = (list) => change({ list }),
    setFilter = (filter) => change({ filter }),
    setSort = (sort) => change({ sort });
  const [page, setPage] = useState("Work items");
  const [sidebar, setSidebar] = useState(innerWidth > 760);
  const [query, search] = useState("");
  const [folded, fold] = useState([]);
  const [dialog, setDialog] = useState(createProject ? "create" : null);
  function show(value) {
    setError("");
    setDialog(value);
  }
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [draft, edit] = useState({});
  const [auto, setAuto] = useState(false);
  const saved = p.items.find((i) => i.id === draft.id);
  const dirty =
    dialog === "item" &&
    !!saved &&
    JSON.stringify(draft) !== JSON.stringify(saved);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Debounce writes of existing tasks to the server.
  useEffect(() => {
    if (
      !dirty ||
      busy ||
      error ||
      !draft.title.trim() ||
      draft.title !== draft.title.trim()
    )
      return;
    const timer = setTimeout(() => update(draft, true), 900);
    return () => clearTimeout(timer);
  }, [draft, dirty, busy, error]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Let the browser warn before unloading a pending write.
  useEffect(() => {
    if (!dirty && !busy) return;
    const warn = (e) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, busy]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Browser shortcuts need a window listener when focus is outside the board.
  useEffect(() => {
    function keydown(e) {
      if (
        dialog ||
        busy ||
        error ||
        e.target.closest?.("input,textarea,select,[contenteditable]")
      )
        return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        show("palette");
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.key === "n") add();
        if (e.key === "?") show("help");
        if (e.key === "/") {
          e.preventDefault();
          show("palette");
        }
      }
    }
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  });

  const filtered = Object.values(filter).some(Boolean);
  function navigate(next, filters = emptyFilter) {
    setPage(next);
    setFilter(filters);
    search("");
    show(null);
    if (innerWidth <= 760) setSidebar(false);
  }
  function switchTo(k, scope) {
    if (scope) change({ filter: scope }, k);
    localStorage.project = k;
    setKey(k);
    setPage("Work items");
    search("");
    show(null);
    if (innerWidth <= 760) setSidebar(false);
  }
  async function save(project, remove = false, stay = false, all = null) {
    if (busy) return;
    const projects =
      all ??
      (remove
        ? data.projects.filter((x) => x.key !== project.key)
        : data.projects.some((x) => x.key === project.key)
          ? data.projects.map((x) => (x.key === project.key ? project : x))
          : [...data.projects, project]);
    setAuto(stay);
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
      if (stay) return true;
      show(null);
      if (!projects.some((x) => !x.archived && x.key === p.key))
        switchTo(projects.find((x) => !x.archived).key);
      else if (project.key !== p.key) switchTo(project.key);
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
  function add(lane) {
    open(make(lane));
  }
  function make(lane = filter.lane || p.lanes[0]) {
    return {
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
    };
  }
  function update(item, stay = false) {
    return save(
      {
        ...p,
        next: Math.max(p.next, item.id + 1),
        items:
          item.id === p.next
            ? [item, ...p.items]
            : p.items.map((i) => (i.id === item.id ? item : i)),
      },
      false,
      stay,
    );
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
  function close() {
    if (busy) return;
    if (dirty && !error && draft.title.trim())
      return update({ ...draft, title: draft.title.trim() });
    if (dirty && !confirm("Discard unsaved changes?")) return;
    show(null);
  }
  const settings = () => {
    edit(p);
    show("settings");
  };
  const create = () => {
    edit({});
    show("create");
  };
  const commands = {
    "New item": () => add(),
    "New project": create,
    "Project settings": settings,
    "Board options": () => show("options"),
    "Keyboard shortcuts": () => show("help"),
    ...Object.fromEntries(
      ["Home", "Work items", "Modules", "Labels", "Overview", "Archive"].map(
        (name) => [name, () => navigate(name)],
      ),
    ),
  };
  const moveLane = (delta) => {
    const lanes = [...p.lanes];
    const index = lanes.indexOf(draft.old);
    lanes.splice(index + delta, 0, ...lanes.splice(index, 1));
    save({ ...p, lanes, doneLane: doneLane(p), progressLane: progressLane(p) });
  };

  return (
    <div
      className="shell"
      {...themeProps(dialog === "settings" ? draft.theme : p.theme)}
      inert={busy && !auto}
    >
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
                  if (!["Work items", "Archive"].includes(page))
                    setPage("Work items");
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
              <button onClick={() => show("palette")}>
                <Command />
                Quick find
                <em />
                <small>⌘ K</small>
              </button>
              {Object.entries({
                Home: House,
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
            {p.items.some((i) => i.pinned && !i.archived) && (
              <section>
                <div className="sectionTitle">Pinned</div>
                {p.items
                  .filter((i) => i.pinned && !i.archived)
                  .map((i) => (
                    <button key={i.id} onClick={() => open(i)}>
                      <Pin />
                      {i.title}
                    </button>
                  ))}
              </section>
            )}
            {["modules", "labels"].map((group) => (
              <section key={group}>
                <div className="sectionTitle">
                  <button
                    className="groupTitle"
                    onClick={() =>
                      navigate(group === "modules" ? "Modules" : "Labels")
                    }
                  >
                    {group}
                  </button>
                  <IconButton
                    label={"Toggle " + group}
                    icon={folded.includes(group) ? ChevronDown : ChevronUp}
                    onClick={() =>
                      fold(
                        folded.includes(group)
                          ? folded.filter((x) => x !== group)
                          : [...folded, group],
                      )
                    }
                  />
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
                {!folded.includes(group) &&
                  p[group].map((name, index) => (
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
                          style={{
                            background:
                              p.labelColors?.[name] ||
                              colors[index % colors.length],
                          }}
                        />
                      )}
                      {name}
                    </button>
                  ))}
              </section>
            ))}
            <footer>
              <button onClick={settings}>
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
            <span className="mark">{p.theme?.icon || <Mountain />}</span>
            <b>{p.name}</b>
            <ChevronDown />
          </button>
          <ChevronRight className="crumb" />
          <span className="page">{page}</span>
          {["Work items", "Archive"].includes(page) && (
            <span className="count">{shown.length}</span>
          )}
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
        {!["Work items", "Archive"].includes(page) ? (
          <Dashboard
            key={page + p.key}
            p={p}
            projects={data.projects}
            page={page}
            visit={switchTo}
            navigate={navigate}
            open={open}
            save={save}
            show={show}
            edit={edit}
          />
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
            <Board
              key={p.key + page}
              p={p}
              shown={shown}
              view={view}
              change={change}
              archive={page === "Archive"}
              open={open}
              make={make}
              update={update}
              save={save}
              laneOptions={(lane) => {
                edit({ name: lane, old: lane });
                show("lane");
              }}
              context={(item) => {
                edit(item);
                show("context");
              }}
            />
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
                palette: "Quick find",
                help: "Keyboard shortcuts",
                context: p.key + "-" + draft.id,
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
                dirty={dirty}
                busy={busy}
                update={update}
                save={save}
              />
            )}
            {dialog === "projects" && (
              <Projects
                projects={data.projects}
                visit={switchTo}
                commit={(projects) => save(p, false, false, projects)}
                create={create}
              />
            )}
            {dialog === "palette" && (
              <Palette
                projects={data.projects}
                visit={switchTo}
                open={open}
                commands={commands}
              />
            )}
            {dialog === "help" && (
              <div className="shortcuts">
                {Object.entries({
                  "Ctrl / ⌘ K": "Quick find",
                  N: "New item",
                  F2: "Rename focused card",
                  "Ctrl / ⌘ [ or ]": "Move focused card",
                  "Ctrl / ⌘ Enter": "Complete focused card",
                  "Ctrl / ⌘ B or I": "Bold or italic in notes",
                  "?": "Keyboard shortcuts",
                }).map(([key, name]) => (
                  <p key={key}>
                    <kbd>{key}</kbd> {name}
                  </p>
                ))}
              </div>
            )}
            {dialog === "context" && (
              <>
                <button onClick={() => open(draft)}>Edit item</button>
                <button
                  onClick={() => update({ ...draft, pinned: !draft.pinned })}
                >
                  {draft.pinned ? "Unpin" : "Pin to sidebar"}
                </button>
                <button onClick={() => update({ ...draft, lane: doneLane(p) })}>
                  Mark complete
                </button>
                <button
                  onClick={() =>
                    update({ ...draft, archived: !draft.archived })
                  }
                >
                  {draft.archived ? "Restore" : "Archive"}
                </button>
              </>
            )}
            {dialog === "options" && (
              <>
                <Display view={view} change={change} />
                <button onClick={settings}>
                  <Settings />
                  Project settings
                </button>
                <button onClick={() => show("help")}>Keyboard shortcuts</button>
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
                  lane: p.lanes,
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
                  if (dialog === "settings") {
                    if (progressLane(draft) === doneLane(draft))
                      return setError(
                        "Choose different columns for completed and in progress.",
                      );
                    return save({ ...draft, name });
                  }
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
                      doneLane: doneLane(p) === draft.old ? name : doneLane(p),
                      progressLane:
                        progressLane(p) === draft.old ? name : progressLane(p),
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
                {dialog === "settings" && (
                  <Appearance draft={draft} edit={edit} />
                )}
                {dialog === "lane" && draft.old && (
                  <div className="actions">
                    {p.lanes.indexOf(draft.old) > 0 && (
                      <button type="button" onClick={() => moveLane(-1)}>
                        <ArrowLeft />
                        Move left
                      </button>
                    )}
                    {p.lanes.indexOf(draft.old) < p.lanes.length - 1 && (
                      <button type="button" onClick={() => moveLane(1)}>
                        Move right
                        <ArrowRight />
                      </button>
                    )}
                  </div>
                )}
                {dialog === "settings" &&
                  data.projects.filter((x) => !x.archived).length > 1 && (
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
                          doneLane:
                            doneLane(p) === draft.old ? undefined : doneLane(p),
                          progressLane:
                            progressLane(p) === draft.old
                              ? undefined
                              : progressLane(p),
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
