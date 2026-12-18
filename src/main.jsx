import { SettingsPanel } from "./settings";
import { Dashboard, Palette, themeProps } from "./pages";
import { Board, Display, useView } from "./board";
import {
  doneLane,
  noun,
  plural,
  cardTypes,
  customValues,
  enabled,
} from "./model";
import { House, Command, Pin, ChevronUp } from "lucide-react";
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
  priorities,
  colors,
} from "./items.jsx";
import "./features.css";
const endpoint = "/api/workspace";
const emptyFilter = { labels: "", modules: "", priority: "", type: "" };
function App({ initial, username }) {
  const [data, setData] = useState(initial);
  const [p] = data.projects;
  const [view, change] = useView(p);
  const { list, filter, sort } = view;
  const setList = (list) => change({ list }),
    setFilter = (filter) => change({ filter }),
    setSort = (sort) => change({ sort });
  const [page, setPage] = useState("Work items");
  const [sidebar, setSidebar] = useState(innerWidth > 760);
  const [query, search] = useState("");
  const [folded, fold] = useState([]);
  const [dialog, setDialog] = useState(null);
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
  async function save(board, stay = false) {
    if (busy) return;
    const projects = [board];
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
      if (dialog === "item" && !existing) navigate("Work items");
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
  function make(lane = filter.lane || p.options?.start || p.lanes[0]) {
    return {
      id: p.next,
      title: "",
      lane,
      notes: enabled(p, "Notes") ? p.options?.template || "" : "",
      priority: filter.priority || p.options?.priority || "Medium",
      type: filter.type || cardTypes(p)[0],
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
      [
        p.key + "-" + i.id,
        i.title,
        i.notes,
        i.module,
        ...i.labels,
        ...customValues(i),
      ]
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
  const [section, setSection] = useState({});
  const settings = (tab = "General", lane = null) => {
    setSection({ tab, lane });
    edit(p);
    show("settings");
  };
  const commands = {
    ["New " + noun(p)]: () => add(),
    "Board settings": () => settings(),
    "Board options": () => show("options"),
    "Keyboard shortcuts": () => show("help"),
    ...Object.fromEntries(
      ["Home", "Work items", "Modules", "Labels", "Overview", "Archive"].map(
        (name) => [
          name === "Work items" ? plural(p) : name,
          () => navigate(name),
        ],
      ),
    ),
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
                placeholder={"Search " + plural(p).toLowerCase()}
                aria-label={"Search " + plural(p).toLowerCase()}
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
                  {name === "Work items" ? plural(p) : name}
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
              <button onClick={() => settings()}>
                <Settings />
                Board settings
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
          <div className="board-name">
            <span className="mark">{p.theme?.icon || <Mountain />}</span>
            <b>{p.name}</b>
          </div>
          <ChevronRight className="crumb" />
          <span className="page">
            {page === "Work items" ? plural(p) : page}
          </span>
          {["Work items", "Archive"].includes(page) && (
            <span className="count">{shown.length}</span>
          )}
          <em />
          <button
            className="primary"
            aria-label={"New " + noun(p)}
            onClick={() => add()}
          >
            <Plus />
            <span>New {noun(p)}</span>
          </button>
        </header>
        {!["Work items", "Archive"].includes(page) ? (
          <Dashboard
            key={page + p.key}
            p={p}
            page={page}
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
              laneOptions={(lane) => settings("Columns", lane)}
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
          <div
            role="dialog"
            aria-modal="true"
            className={dialog === "settings" ? "modal settings-modal" : "modal"}
          >
            <header>
              {{
                item: existing ? p.key + "-" + draft.id : "New " + noun(p),
                palette: "Quick find",
                help: "Keyboard shortcuts",
                context: p.key + "-" + draft.id,
                settings: "Board settings",
                modules: "Add module",
                labels: "Add label",
                filter: "Filter " + plural(p).toLowerCase(),
                sort: "Sort by",
                options: "Board options",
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
            {dialog === "settings" && (
              <SettingsPanel
                p={p}
                draft={draft}
                edit={edit}
                save={save}
                close={close}
                view={view}
                change={change}
                initialTab={section.tab}
                focusLane={section.lane}
              />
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
            {dialog === "palette" && (
              <Palette
                p={p}
                navigate={navigate}
                open={open}
                commands={commands}
              />
            )}
            {dialog === "help" && (
              <div className="shortcuts">
                {Object.entries({
                  "Ctrl / ⌘ K": "Quick find",
                  N: "New " + noun(p),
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
                <button onClick={() => open(draft)}>Edit {noun(p)}</button>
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
                <button onClick={() => settings()}>
                  <Settings />
                  Board settings
                </button>
                <button onClick={() => show("help")}>Keyboard shortcuts</button>
                <button onClick={() => settings("Columns")}>
                  <Columns3 />
                  Manage columns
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
                  type: cardTypes(p),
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
            {["modules", "labels"].includes(dialog) && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const name = draft.name.trim();
                  if (!name) return setError("Enter a name.");
                  const group = dialog;
                  if (p[group].includes(name))
                    return setError("Name already exists.");
                  await save({ ...p, [group]: [...p[group], name] });
                }}
              >
                <label>
                  Name
                  <input required autoFocus maxLength={48} {...field("name")} />
                </label>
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
async function enter() {
  try {
    const session = await load("/api/session");
    if (!session.username)
      return root.render(<Account session={session} enter={enter} />);
    const initial = await load(endpoint);
    root.render(<App initial={initial} username={session.username} />);
  } catch {
    root.render(
      <button onClick={() => location.reload()}>
        Unable to load board. Retry
      </button>,
    );
  }
}
enter();
