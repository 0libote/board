import { TagEditor } from "./tag-editor";
import { Consent } from "./mcp";
import { Confirmation } from "./confirmation";
import type { Task, Board as Project, Workspace } from "./generated";
import type { Group, Filters, InputField } from "./ui";
type Dialog =
  | Group
  | "item"
  | "settings"
  | "filter"
  | "sort"
  | "options"
  | "help"
  | "palette"
  | "context";
type Anchor = React.CSSProperties & { "--menu-right": string };
import { SettingsPanel } from "./settings";
import { Dashboard, Palette, themeProps } from "./pages";
import { Board, Display, useView } from "./board";
import { doneLane, noun, plural, tagColor, enabled } from "./model";
import { Pin, ChevronUp, Tags, Filter } from "lucide-react";
import React, { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter/index.css";
import "./style.css";
import { Account, post } from "./account";
import {
  LogOut,
  PanelLeft,
  Search,
  LayoutGrid,
  Archive,
  Box,
  Plus,
  Settings,
  ChevronDown,
  Columns3,
  List,
  SlidersHorizontal,
  ArrowDownUp,
  Ellipsis,
  X,
  Download,
  Check,
} from "lucide-react";

import { IconButton, Select, ItemEditor, priorities } from "./items";
import "./features.css";
import "./workspace.css";
import "./controls.css";
import {
  endpoint,
  persist,
  loadWorkspace,
  watchWorkspace,
  type Mutation,
} from "./api";
const emptyFilter = { modules: "", priority: "", tags: "" };
function App({ initial, username }: { initial: Workspace; username: string }) {
  const [data, setData] = useState(initial);
  const [p] = data.projects;
  const [view, change] = useView(p);
  const { list, filter, sort } = view;
  const setList = (list: boolean) => change({ list }),
    setFilter = (filter: Filters) => change({ filter }),
    setSort = (sort: string) => change({ sort });
  const [page, setPage] = useState("Work items");
  const [sidebar, setSidebar] = useState(innerWidth > 760);
  const [query, search] = useState("");
  const [folded, fold] = useState<string[]>([]);
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  function show(value: Dialog | null, location: Anchor | null = null) {
    setAnchor(location);
    setError("");
    setDialog(value);
  }
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [editNotes, setEditNotes] = useState(false);
  const [draft, edit] = useState<Task>(() => make());
  const [settingsDraft, editSettings] = useState(p);
  const [groupName, setGroupName] = useState("");
  function addGroup(group: Group, original = "") {
    setGroupName(original);
    show(group);
  }
  const [auto, setAuto] = useState(false);
  const saved = p.items.find((i) => i.id === draft.id);
  const dirty =
    dialog === "item" &&
    !!saved &&
    JSON.stringify(draft) !== JSON.stringify(saved);
  const paused =
    busy ||
    !!error ||
    dirty ||
    dialog === "settings" ||
    dialog === "tags" ||
    (dialog === "item" && !saved);
  const inspected = dialog === "item" || dialog === "context" ? draft.id : null;
  const [latest, setLatest] = useState(initial.revision);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Keep one live subscription across edits and saves.
  useEffect(() => watchWorkspace(setLatest), []);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Fetch a newer server snapshot when local edits are safe.
  useEffect(() => {
    if (paused || latest <= data.revision) return;
    return loadWorkspace((next) => {
      if (inspected !== null) {
        const item = next.projects[0].items.find(
          (item) => item.id === inspected,
        );
        if (item) edit(item);
        else setDialog(null);
      }
      setData(next);
    });
  }, [latest, data.revision, paused, inspected]);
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
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, busy]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Browser shortcuts need a window listener when focus is outside the board.
  useEffect(() => {
    function keydown(e: KeyboardEvent) {
      if (
        dialog ||
        busy ||
        error ||
        (e.target instanceof Element &&
          e.target.closest("input,textarea,select,[contenteditable]"))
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
  const boardPage = page === "Work items" || page === "Archive";
  const title = page === "Work items" ? plural(p) : page;
  function menu(e: React.MouseEvent, name: Dialog) {
    const rect = e.currentTarget.getBoundingClientRect();
    show(name, {
      top: rect.bottom + 6,
      "--menu-right": Math.max(10, innerWidth - rect.right) + "px",
    });
  }
  function navigate(next: string, filters: Filters = emptyFilter) {
    setPage(next);
    setFilter(filters);
    search("");
    show(null);
    if (innerWidth <= 760) setSidebar(false);
  }
  async function save(board: Project, mutation?: Mutation, stay = false) {
    if (busy) return;
    const projects = [board];
    setAuto(stay);
    setBusy(true);
    const pending = { projects, revision: data.revision + 1 };
    setData(pending);
    try {
      const response = await persist(data, pending, mutation);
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

      if (stay) return true;
      show(null);
      if (dialog === "item" && !existing) navigate("Work items");
      return true;
    } catch (e) {
      setData(data);
      setError(e instanceof Error ? e.message : "Save failed");
      return false;
    } finally {
      setBusy(false);
    }
  }
  function open(item: Task, editNotes = false) {
    setEditNotes(editNotes);
    edit(item);
    show("item");
  }
  function add(lane?: string) {
    open(make(lane));
  }
  function make(lane = filter.lane || p.options?.start || p.lanes[0]) {
    return {
      id: p.next,
      title: "",
      lane,
      notes: enabled(p, "Notes") ? p.options?.template || "" : "",
      priority: filter.priority || p.options?.priority || "Medium",
      tags: [filter.tags, filter.additionalTag].filter((t): t is string => !!t),
      module: filter.modules || "",
      due: "",

      archived: false,
    };
  }
  function update(item: Task, stay = false) {
    const added = item.tags.filter((tag) => !p.tags.includes(tag));
    return save(
      {
        ...p,
        tags: added.length ? [...p.tags, ...added] : p.tags,
        next: Math.max(p.next, item.id + 1),
        items:
          item.id === p.next
            ? [item, ...p.items]
            : p.items.map((i) => (i.id === item.id ? item : i)),
      },
      added.length ? undefined : { item },
      stay,
    );
  }
  const normalizedQuery = query.trim().toLowerCase();
  const shown = p.items.filter(
    (i) =>
      i.archived === (page === "Archive") &&
      Object.entries(filter).every(
        ([k, v]) =>
          !v ||
          (k === "tags" || k === "additionalTag"
            ? i.tags.includes(v)
            : i[k === "modules" ? "module" : (k as keyof Task)] === v),
      ) &&
      (!normalizedQuery ||
        [p.key + "-" + i.id, i.title, i.notes, i.module, ...i.tags]
          .join(" ")
          .toLowerCase()
          .includes(normalizedQuery)),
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
  const field: InputField = (name) => {
    return {
      value: draft[name] || "",
      onChange: (e) => edit({ ...draft, [name]: e.target.value }),
    };
  };
  const reset = () => {
    search("");
    setFilter(emptyFilter);
  };
  const [discarding, setDiscarding] = useState(false);
  function close() {
    if (busy) return;
    if (dirty && !error && draft.title.trim())
      return update({ ...draft, title: draft.title.trim() });
    if (dirty) return setDiscarding(true);
    show(null);
  }
  const [section, setSection] = useState<{ tab: string; lane: string | null }>({
    tab: "General",
    lane: null,
  });
  const settings = (tab = "General", lane: string | null = null) => {
    setSection({ tab, lane });
    editSettings(p);
    show("settings");
  };
  const commands = {
    ["New " + noun(p)]: () => add(),
    "Board settings": () => settings(),
    "Board options": () => show("options"),
    "Keyboard shortcuts": () => show("help"),
    ...Object.fromEntries(
      ["Work items", "Modules", "Tags", "Overview", "Archive"].map((name) => [
        name === "Work items" ? plural(p) : name,
        () => navigate(name),
      ]),
    ),
  };
  return (
    <div
      className="shell"
      {...themeProps(dialog === "settings" ? settingsDraft.theme : p.theme)}
      inert={busy && !auto}
    >
      {discarding && (
        <Confirmation
          title="Discard unsaved changes?"
          description="Your last saved version will be kept."
          action="Discard changes"
          onCancel={() => setDiscarding(false)}
          onConfirm={() => {
            setDiscarding(false);
            show(null);
          }}
        />
      )}
      {sidebar && (
        <>
          <div className="scrim" onClick={() => setSidebar(false)} />
          <aside inert={!!(dialog || error)}>
            <header>
              <span className="logo">{p.theme?.icon || <Columns3 />}</span>
              <b title={p.name}>{p.name}</b>
              <em />
              <IconButton
                icon={PanelLeft}
                label="Hide sidebar"
                onClick={() => setSidebar(false)}
              />
            </header>
            <nav>
              <button className="find" onClick={() => show("palette")}>
                <Search />
                Search
                <em />
                <kbd>{navigator.platform.includes("Mac") ? "⌘" : "Ctrl"} K</kbd>
              </button>
              {Object.entries({
                "Work items": Columns3,
                Tags,
                Overview: LayoutGrid,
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
            {(["modules", "tags"] as const)
              .filter((group) =>
                enabled(p, group === "modules" ? "Module" : "Tags"),
              )
              .map((group) => (
                <section key={group}>
                  <div className="sectionTitle">
                    <button
                      className="groupTitle"
                      onClick={() =>
                        navigate(group === "modules" ? "Modules" : "Tags")
                      }
                    >
                      {group === "tags" ? "Quick tags" : group}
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
                        addGroup(group);
                      }}
                    />
                  </div>
                  {!folded.includes(group) &&
                    p[group].map((name) => (
                      <div
                        className={group === "tags" ? "sidebar-tag" : undefined}
                        key={name}
                      >
                        <button
                          className={filter[group] === name ? "active" : ""}
                          onClick={() =>
                            group === "tags"
                              ? addGroup("tags", name)
                              : navigate("Work items", {
                                  [group]: filter[group] === name ? "" : name,
                                })
                          }
                        >
                          {group === "modules" ? (
                            <Box />
                          ) : (
                            <i
                              style={{
                                background: tagColor(p, name),
                              }}
                            />
                          )}
                          {name}
                        </button>
                        {group === "tags" && (
                          <IconButton
                            label={"Filter by " + name}
                            icon={Filter}
                            onClick={() =>
                              navigate("Work items", {
                                tags: filter.tags === name ? "" : name,
                              })
                            }
                          />
                        )}
                      </div>
                    ))}
                </section>
              ))}
            <footer>
              <button onClick={() => settings()}>
                <Settings />
                Board settings
              </button>
              <div className="profile">
                <span>{username.slice(0, 1).toUpperCase()}</span>
                <b>{username}</b>
                <em />
                <button
                  className="icon"
                  aria-label="Sign out"
                  onClick={async () => {
                    try {
                      const response = await post("logout");
                      if (!response.ok) throw Error();
                      location.reload();
                    } catch {
                      setError("Could not sign out. Try again.");
                    }
                  }}
                  title="Sign out"
                >
                  <LogOut />
                </button>
              </div>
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
            <b>{sidebar || page !== "Work items" ? title : p.name}</b>
          </div>
          {boardPage && <span className="count">{shown.length}</span>}
          <em />
          {boardPage && (
            <div className="tools">
              <div className="views">
                <button
                  aria-label="Board"
                  title="Board"
                  aria-pressed={!list}
                  className={!list ? "selected" : ""}
                  onClick={() => setList(false)}
                >
                  <Columns3 />
                  <span>Board</span>
                </button>
                <button
                  aria-label="List"
                  title="List"
                  aria-pressed={list}
                  className={list ? "selected" : ""}
                  onClick={() => setList(true)}
                >
                  <List />
                  <span>List</span>
                </button>
              </div>
              <button
                title="Filter"
                aria-label="Filter"
                className={filtered || query ? "active" : ""}
                onClick={(e) => menu(e, "filter")}
              >
                <SlidersHorizontal />
                <span>Filter</span>
              </button>
              <button
                title="Sort"
                aria-label="Sort"
                className={sort !== "Manual" ? "active" : ""}
                onClick={(e) => menu(e, "sort")}
              >
                <ArrowDownUp />
                <span>{sort === "Manual" ? "Sort" : sort}</span>
              </button>
              <button
                title="Board options"
                aria-label="Board options"
                onClick={(e) => menu(e, "options")}
              >
                <Ellipsis />
              </button>
            </div>
          )}
          <button
            className="primary"
            aria-label={page === "Tags" ? "New tag" : "New " + noun(p)}
            onClick={() => (page === "Tags" ? addGroup("tags") : add())}
          >
            <Plus />
            <span>New {page === "Tags" ? "tag" : noun(p)}</span>
          </button>
        </header>
        {!boardPage ? (
          <Dashboard
            key={page + p.key}
            p={p}
            page={page}
            navigate={navigate}
            open={open}
            save={save}
            addGroup={addGroup}
          />
        ) : (
          <>
            {(filtered || query) && (
              <div className="scopes">
                {query && (
                  <button onClick={() => search("")}>
                    <Search />
                    {query}
                    <X />
                  </button>
                )}
                {Object.entries(filter).map(
                  ([k, v]) =>
                    v && (
                      <button
                        key={k}
                        onClick={() => setFilter({ ...filter, [k]: "" })}
                      >
                        {v}
                        <X />
                      </button>
                    ),
                )}
                <button onClick={reset}>Clear all</button>
              </div>
            )}
            {!p.items.length &&
              page === "Work items" &&
              !query &&
              !filtered && (
                <div className="first-use">
                  <span>
                    Add your first {noun(p)} in a column or choose a layout.
                  </span>
                  <button onClick={() => settings()}>
                    <Settings />
                    Customise board
                  </button>
                </div>
              )}
            {!shown.length && (filtered || query) && (
              <div className="first-use" role="status">
                No matches. Try another filter or clear all.
              </div>
            )}
            {!shown.length && page === "Archive" && !filtered && !query ? (
              <div className="empty-archive">
                <Archive />
                Your archive is empty
              </div>
            ) : (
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
            )}
          </>
        )}
      </main>
      {(dialog || error) && (
        <div
          className={anchor ? "overlay floating" : "overlay"}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) close();
          }}
          tabIndex={-1}
          ref={(el) => {
            if (el && !el.contains(document.activeElement)) el.focus();
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape" && !(e.target instanceof HTMLOptionElement))
              close();
          }}
        >
          <div
            style={anchor || undefined}
            data-panel={dialog}
            role="dialog"
            aria-modal="true"
            className={dialog === "settings" ? "modal settings-modal" : "modal"}
          >
            <header>
              {{
                error: "Save failed",
                item: existing ? p.key + "-" + draft.id : "New " + noun(p),
                palette: "Search",
                help: "Keyboard shortcuts",
                context: p.key + "-" + draft.id,
                settings: "Board settings",
                modules: "Add module",
                tags: groupName ? "Edit tag" : "Add tag",
                filter: "Filter " + plural(p).toLowerCase(),
                sort: "Sort by",
                options: "Board options",
              }[dialog ?? "error"] || "Save failed"}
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
                draft={settingsDraft}
                edit={editSettings}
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
                editNotes={editNotes}
                field={field}
                setError={setError}
                dirty={dirty}
                busy={busy}
                close={close}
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
                  "Ctrl / ⌘ K": "Search",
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
                <label>
                  Search
                  <input
                    autoFocus
                    type="search"
                    placeholder="Filter by text"
                    value={query}
                    onChange={(e) => search(e.target.value)}
                  />
                </label>
                {Object.entries({
                  lane: p.lanes,

                  modules: enabled(p, "Module") ? p.modules : [],
                  priority: enabled(p, "Priority")
                    ? Object.keys(priorities)
                    : [],
                  tags: enabled(p, "Tags") ? p.tags : [],
                })
                  .filter(([, values]) => values.length)
                  .map(([k, values]) => (
                    <Select
                      key={k}
                      label={k === "lane" ? "Status" : k}
                      options={values}
                      empty="All"
                      value={filter[k as keyof Filters] || ""}
                      onChange={(v) => setFilter({ ...filter, [k]: v })}
                    />
                  ))}
                <div className="actions">
                  <button onClick={reset}>Clear filters</button>
                  <em />
                  <button className="primary" onClick={close}>
                    Show {shown.length}
                  </button>
                </div>
              </>
            )}
            {dialog === "tags" && (
              <TagEditor
                p={p}
                original={groupName}
                close={close}
                save={async (board, name) => {
                  if ((await save(board)) && groupName && groupName !== name) {
                    setFilter({
                      ...filter,
                      tags: filter.tags === groupName ? name : filter.tags,
                      additionalTag:
                        filter.additionalTag === groupName
                          ? name
                          : filter.additionalTag,
                    });
                  }
                }}
              />
            )}
            {dialog === "modules" && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const name = groupName.trim();
                  if (!name) return setError("Enter a name.");
                  if (p.modules.includes(name))
                    return setError("Name already exists.");
                  await save({ ...p, modules: [...p.modules, name] });
                }}
              >
                <label>
                  Name
                  <input
                    required
                    autoFocus
                    maxLength={48}
                    value={groupName}
                    onChange={(e) => setGroupName(e.target.value)}
                  />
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
const root = createRoot(document.querySelector("#root")!);
async function load(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw Error();
  return response.json();
}
async function enter() {
  try {
    const session = await load("/api/session");
    if (!session.username)
      return root.render(<Account session={session} enter={enter} />);
    if (location.pathname === "/oauth/authorize")
      return root.render(<Consent username={session.username} />);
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
