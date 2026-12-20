import type { Task, Board as Project } from "./generated";
import type { DisplayProps, Save, Update, View } from "./ui";
type GroupValue = string | null;
import { useVirtualizer } from "@tanstack/react-virtual";
import React, { useState } from "react";
import { Plus, Ellipsis, ChevronDown, ChevronRight } from "lucide-react";
import { Card, Status, IconButton, priorities, Select } from "./items";
import { doneLane, progressLane, noun } from "./model";

export function useView(p: Project) {
  const key = p.key;
  const [views, setViews] = useState<Record<string, Partial<View>>>(() =>
    JSON.parse(localStorage.getItem("board.views") || "{}"),
  );
  const view: View = {
    group: "None",
    collapsed: [],
    fields: [],
    list: false,
    sort: "Manual",
    filter: {},
    ...views[key],
  };
  const { type, labels, ...filter } = view.filter as View["filter"] & {
    type?: string;
    labels?: string;
  };
  view.filter = filter;
  if (view.group === "Label") view.group = "Tag";
  if (view.fields.includes("Labels") || view.fields.includes("Type")) {
    const hidden =
      view.fields.includes("Labels") &&
      (view.fields.includes("Tags") || view.fields.includes("Type"));
    view.fields = view.fields.filter(
      (f) => !["Labels", "Tags", "Type"].includes(f),
    );
    if (hidden) view.fields.push("Tags");
  }
  const selected = [
    ...new Set(
      [filter.tags ?? type, filter.additionalTag ?? labels].filter(
        (t): t is string => !!t && p.tags.includes(t),
      ),
    ),
  ];
  filter.tags = selected[0];
  filter.additionalTag = selected[1];
  if (!p.lanes.includes(view.filter.lane ?? "")) delete view.filter.lane;
  if (!p.modules.includes(filter.modules ?? "")) delete filter.modules;
  function change(patch: Partial<View>, destination = key) {
    const next = {
      ...views,
      [destination]: { ...views[destination], ...patch },
    };
    localStorage.setItem("board.views", JSON.stringify(next));
    setViews(next);
  }
  return [view, change] as const;
}
export function Display({ view, change }: DisplayProps) {
  return (
    <>
      <Select
        label="Group by"
        options={["None", "Priority", "Module", "Tag"]}
        value={view.group}
        onChange={(group) => change({ group })}
      />
      <label className="tick">
        <input
          type="checkbox"
          checked={!!view.hideDone}
          onChange={(e) => change({ hideDone: e.target.checked })}
        />
        Hide completed column
      </label>
      <label className="tick">
        <input
          type="checkbox"
          checked={!!view.openAfterQuickAdd}
          onChange={(e) => change({ openAfterQuickAdd: e.target.checked })}
        />
        Open editor after quick add
      </label>
      <div>Show on cards</div>
      <div className="choices">
        {["ID", "Tags", "Priority", "Due date", "Module"].map((name) => (
          <label key={name} className="tick">
            <input
              type="checkbox"
              checked={!view.fields.includes(name)}
              onChange={(e) =>
                change({
                  fields: e.target.checked
                    ? view.fields.filter((f) => f !== name)
                    : [...view.fields, name],
                })
              }
            />
            {name}
          </label>
        ))}
      </div>
      <button
        type="button"
        onClick={() =>
          change({
            collapsed: [],
            fields: [],
            group: "None",
            hideDone: false,
            openAfterQuickAdd: false,
          })
        }
      >
        Reset display
      </button>
    </>
  );
}
function VirtualCards({
  items,
  children,
}: {
  items: Task[];
  children: (item: Task) => React.ReactNode;
}) {
  const container = React.useRef<HTMLDivElement>(null);
  const virtual = useVirtualizer({
    count: items.length,
    getScrollElement: () => container.current?.parentElement ?? null,
    estimateSize: () => 96,
    getItemKey: (index) => items[index].id,
    overscan: 6,
  });
  return (
    <div
      ref={container}
      style={{ height: virtual.getTotalSize(), position: "relative" }}
    >
      {virtual.getVirtualItems().map((row) => (
        <div
          key={row.key}
          data-index={row.index}
          ref={virtual.measureElement}
          style={{
            position: "absolute",
            top: 0,
            width: "100%",
            display: "flow-root",
            transform: "translateY(" + row.start + "px)",
          }}
        >
          {children(items[row.index])}
        </div>
      ))}
    </div>
  );
}
function Cards({
  items,
  children,
}: {
  items: Task[];
  children: (item: Task) => React.ReactNode;
}) {
  return items.length > 80 ? (
    <VirtualCards items={items}>{children}</VirtualCards>
  ) : (
    items.map(children)
  );
}
export function Board({
  p,
  shown,
  view,
  change,
  archive,
  open,
  make,
  update,
  save,
  laneOptions,
  context,
}: DisplayProps & {
  p: Project;
  shown: Task[];
  archive: boolean;
  open: (item: Task, editNotes?: boolean) => void;
  make: (lane: string) => Task;
  update: Update;
  save: Save;
  laneOptions: (lane: string) => void;
  context: (item: Task) => void;
}) {
  const [dragging, drag] = useState<{ item: Task; g: GroupValue } | null>(null);
  const [target, aim] = useState<{
    lane: string;
    g: GroupValue;
    id: number;
  } | null>(null);
  const [quick, start] = useState<string | null>(null);
  const { group, list, collapsed } = view;
  const groups =
    group === "Priority"
      ? Object.keys(priorities).reverse()
      : group === "Tag"
        ? [...p.tags, ""]
        : group === "Module"
          ? [...p.modules, ""]
          : [null];
  const belongs = (i: Task, g: GroupValue) =>
    g === null ||
    (group === "Priority"
      ? i.priority === g
      : group === "Tag"
        ? g
          ? i.tags.includes(g)
          : !i.tags.length
        : i.module === g);
  function assign(i: Task, g: GroupValue, from?: GroupValue) {
    if (g === null) return i;
    if (group === "Priority") return { ...i, priority: g };
    if (group === "Module") return { ...i, module: g };
    return {
      ...i,
      tags: g ? [...new Set([...i.tags.filter((l) => l !== from), g])] : [],
    };
  }
  function drop(lane: string, g: GroupValue, before: number) {
    drag(null);
    aim(null);
    if (!dragging || dragging.item.id === before) return;
    const items = p.items.filter((i) => i.id !== dragging.item.id);
    const item = assign({ ...dragging.item, lane }, g, dragging.g);
    items.splice(
      before ? items.findIndex((i) => i.id === before) : items.length,
      0,
      item,
    );
    change({ sort: "Manual" });
    save({ ...p, items }, { item, before: before || 0 });
  }
  function row(g: GroupValue) {
    return (
      <div className={list ? "board list" : "board"}>
        {p.lanes.map((lane, index) => {
          if (
            !archive &&
            view.hideDone &&
            lane === doneLane(p) &&
            p.lanes.length > 1
          )
            return null;
          const items = shown.filter((i) => i.lane === lane && belongs(i, g));
          const limit = p.options?.limits[lane];
          const total = p.items.filter(
            (i) => i.lane === lane && !i.archived,
          ).length;
          const closed = collapsed.includes(lane);
          const active = dragging && target?.lane === lane && target.g === g;
          const key = JSON.stringify([lane, g]);
          return (
            <article
              key={lane}
              style={
                items.length > 80 && (list || group !== "None")
                  ? { maxHeight: "70vh" }
                  : undefined
              }
              className={(active ? "over " : "") + (closed ? "collapsed" : "")}
              onDragOver={(e) => {
                if (dragging) {
                  e.preventDefault();
                  aim({
                    lane,
                    g,
                    id: Number(
                      (e.target as Element).closest<HTMLElement>(".card")
                        ?.dataset.id,
                    ),
                  });
                }
              }}
              onDrop={(e) => {
                e.preventDefault();
                drop(
                  lane,
                  g,
                  Number(
                    (e.target as Element).closest<HTMLElement>(".card")?.dataset
                      .id,
                  ),
                );
              }}
            >
              <div className="lane">
                <button
                  className="fold"
                  aria-expanded={!closed}
                  onClick={() =>
                    change({
                      collapsed: closed
                        ? collapsed.filter((l) => l !== lane)
                        : [...collapsed, lane],
                    })
                  }
                >
                  {p.options?.colors[lane] ? (
                    <i style={{ background: p.options.colors[lane] }} />
                  ) : (
                    <Status
                      index={
                        lane === doneLane(p)
                          ? 3
                          : lane === progressLane(p)
                            ? 1
                            : index === 2
                              ? 2
                              : 0
                      }
                    />
                  )}
                  <span className="lane-name">{lane}</span>
                  <span
                    className={
                      limit && !archive && total > limit
                        ? "count excess"
                        : "count"
                    }
                    title={
                      limit && !archive
                        ? total + " active cards, limit " + limit
                        : undefined
                    }
                  >
                    {limit && !archive ? total + "/" + limit : items.length}
                  </span>
                  {closed ? <ChevronRight /> : <ChevronDown />}
                </button>
                <em />
                {!archive && !closed && (
                  <IconButton
                    icon={Plus}
                    label={"Add to " + lane}
                    onClick={() => open(assign(make(lane), g))}
                  />
                )}
                {!closed && (
                  <IconButton
                    icon={Ellipsis}
                    label={lane + " options"}
                    onClick={() => laneOptions(lane)}
                  />
                )}
              </div>
              {!closed && (
                <>
                  <Cards items={items}>
                    {(item) => (
                      <Card
                        key={item.id}
                        item={item}
                        project={p}
                        open={() => open(item)}
                        drag={(id) => drag(id ? { item, g } : null)}
                        highlight={
                          active &&
                          target.id === item.id &&
                          dragging.item.id !== item.id
                        }
                        view={view}
                        context={() => context(item)}
                        update={update}
                      />
                    )}
                  </Cards>
                  {!archive &&
                    (quick === key ? (
                      <form
                        className="quick"
                        onSubmit={async (e) => {
                          e.preventDefault();
                          const title = String(
                            new FormData(e.currentTarget).get("title"),
                          ).trim();
                          if (!title) return;
                          const item = { ...assign(make(lane), g), title };
                          if (await update(item)) {
                            start(null);
                            if (view.openAfterQuickAdd) open(item, true);
                          }
                        }}
                      >
                        <input
                          aria-label="Quick title"
                          name="title"
                          autoFocus
                          required
                          maxLength={200}
                          placeholder="Title and Enter"
                          onKeyDown={(e) => {
                            if (e.key === "Escape") start(null);
                          }}
                        />
                        <div className="actions">
                          <button className="primary">Add</button>
                          <button type="button" onClick={() => start(null)}>
                            Cancel
                          </button>
                        </div>
                      </form>
                    ) : (
                      <button className="add" onClick={() => start(key)}>
                        <Plus />
                        Add {noun(p)}
                      </button>
                    ))}
                </>
              )}
            </article>
          );
        })}
      </div>
    );
  }
  if (group === "None") return row(null);
  return (
    <div className="swim">
      {groups.map((g) => (
        <details key={g} open>
          <summary>
            {g || "No " + group.toLowerCase()} ·{" "}
            {shown.filter((i) => belongs(i, g)).length}
          </summary>
          {row(g)}
        </details>
      ))}
    </div>
  );
}
