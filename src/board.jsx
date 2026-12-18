import React, { useState } from "react";
import { Plus, Ellipsis, ChevronDown, ChevronRight } from "lucide-react";
import { Card, Status, IconButton, priorities, Select } from "./items";
import { doneLane, progressLane, noun, cardTypes } from "./model";

export function useView(p) {
  const key = p.key;
  const [views, setViews] = useState(() =>
    JSON.parse(localStorage.getItem("board.views") || "{}"),
  );
  const view = {
    group: "None",
    collapsed: [],
    fields: [],
    list: false,
    sort: "Manual",
    filter: {},
    ...views[key],
  };
  view.filter = { ...view.filter };
  if (!cardTypes(p).includes(view.filter.type)) delete view.filter.type;
  if (!p.lanes.includes(view.filter.lane)) delete view.filter.lane;
  for (const group of ["modules", "labels"])
    if (!p[group].includes(view.filter[group])) delete view.filter[group];
  function change(patch, destination = key) {
    const next = {
      ...views,
      [destination]: { ...views[destination], ...patch },
    };
    localStorage.setItem("board.views", JSON.stringify(next));
    setViews(next);
  }
  return [view, change];
}
export function Display({ view, change }) {
  return (
    <>
      <Select
        label="Group by"
        options={["None", "Priority", "Module", "Label"]}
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
      <div>Show on cards</div>
      <div className="choices">
        {["ID", "Type", "Priority", "Labels", "Due date", "Module"].map(
          (name) => (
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
          ),
        )}
      </div>
      <button
        type="button"
        onClick={() =>
          change({ collapsed: [], fields: [], group: "None", hideDone: false })
        }
      >
        Reset display
      </button>
    </>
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
}) {
  const [dragging, drag] = useState(null);
  const [target, aim] = useState(null);
  const [quick, start] = useState(null);
  const { group, list, collapsed } = view;
  const groups =
    group === "Priority"
      ? Object.keys(priorities).reverse()
      : group === "Label"
        ? [...p.labels, ""]
        : group === "Module"
          ? [...p.modules, ""]
          : [null];
  const belongs = (i, g) =>
    g === null ||
    (group === "Priority"
      ? i.priority === g
      : group === "Label"
        ? g
          ? i.labels.includes(g)
          : !i.labels.length
        : i.module === g);
  function assign(i, g, from) {
    if (g === null) return i;
    if (group === "Priority") return { ...i, priority: g };
    if (group === "Module") return { ...i, module: g };
    return {
      ...i,
      labels: g ? [...new Set([...i.labels.filter((l) => l !== from), g])] : [],
    };
  }
  function drop(lane, g, before) {
    drag(null);
    aim(null);
    if (!dragging || dragging.item.id === before) return;
    const items = p.items.filter((i) => i.id !== dragging.item.id);
    items.splice(
      before ? items.findIndex((i) => i.id === before) : items.length,
      0,
      assign({ ...dragging.item, lane }, g, dragging.g),
    );
    change({ sort: "Manual" });
    save({ ...p, items });
  }
  function row(g) {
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
              className={(active ? "over " : "") + (closed ? "collapsed" : "")}
              onDragOver={(e) => {
                if (dragging) {
                  e.preventDefault();
                  aim({
                    lane,
                    g,
                    id: Number(e.target.closest(".card")?.dataset.id),
                  });
                }
              }}
              onDrop={(e) => {
                e.preventDefault();
                drop(lane, g, Number(e.target.closest(".card")?.dataset.id));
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
                  {items.map((item) => (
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
                  ))}
                  {!archive &&
                    (quick === key ? (
                      <form
                        className="quick"
                        onSubmit={async (e) => {
                          e.preventDefault();
                          const title = e.target.elements.title.value.trim();
                          if (
                            title &&
                            (await update({ ...assign(make(lane), g), title }))
                          )
                            start(null);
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
