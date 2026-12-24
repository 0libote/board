import type { Board, Task } from "./generated";
import type { InputField, Editor } from "./ui";
type ChangeValue = string | boolean | string[] | number[] | null;
type EventRow = {
  at: string;
  changes: [string, ChangeValue, ChangeValue, string?][];
};
import React, { useState, useEffect } from "react";
const Preview = React.lazy(() => import("./preview"));
import { dependents, validTags, withValue } from "./model";
export function Notes({
  draft,
  edit,
  field,
  previewInitially,
}: Editor<Task> & { field: InputField; previewInitially: boolean }) {
  const [preview, set] = useState(previewInitially);
  return (
    <div className="notes">
      <div className="actions">
        <button
          type="button"
          aria-pressed={preview}
          className={preview ? "active" : ""}
          onClick={() => set(true)}
        >
          View
        </button>
        <button
          type="button"
          aria-pressed={!preview}
          className={!preview ? "active" : ""}
          onClick={() => set(false)}
        >
          Edit
        </button>
      </div>
      {preview ? (
        <React.Suspense fallback="Loading notes…">
          <Preview draft={draft} edit={edit} />
        </React.Suspense>
      ) : (
        <textarea
          placeholder="Add a description or checklist…"
          aria-label="Notes"
          maxLength={50000}
          {...field("notes")}
          onKeyDown={(e) => {
            if (!(e.ctrlKey || e.metaKey) || !["b", "i"].includes(e.key))
              return;
            e.preventDefault();
            const {
              selectionStart: a,
              selectionEnd: b,
              value,
            } = e.currentTarget;
            const mark = e.key === "b" ? "**" : "*";
            edit({
              ...draft,
              notes:
                value.slice(0, a) +
                mark +
                value.slice(a, b) +
                mark +
                value.slice(b),
            });
          }}
        />
      )}
    </div>
  );
}
const display = (v: ChangeValue) =>
  Array.isArray(v)
    ? v.join(", ") || "None"
    : typeof v === "boolean"
      ? v
        ? "Yes"
        : "No"
      : String(v || "None");
function valid(p: Board, k: string, v: ChangeValue, id: number) {
  if (k === "tags")
    return (
      Array.isArray(v) &&
      v.every((tag) => typeof tag === "string") &&
      validTags(p, v)
    );
  if (k === "blockedBy") {
    const excluded = dependents(p.items, id);
    return (
      Array.isArray(v) &&
      v.every(
        (key) =>
          typeof key === "number" &&
          !excluded.has(key) &&
          p.items.some((i) => i.id === key),
      )
    );
  }
  if (k === "lane") return typeof v === "string" && p.lanes.includes(v);
  if (k === "module")
    return typeof v === "string" && (!v || p.modules.includes(v));
  return !["created", "completed"].includes(k);
}
function fieldName(key: string) {
  switch (key) {
    case "lane":
      return "Status";
    case "blockedBy":
      return "Blocked by";
    case "due":
      return "Due date";
    default:
      return key[0].toUpperCase() + key.slice(1);
  }
}
const historyDate = new Intl.DateTimeFormat(undefined, { dateStyle: "long" });
const historyTime = new Intl.DateTimeFormat(undefined, { timeStyle: "medium" });

export function History({
  p,
  draft,
  restore,
}: {
  p: Board;
  draft: Task;
  restore: (task: Task) => void;
}) {
  const [field, setField] = useState("");
  const [order, setOrder] = useState("newest");
  const [events, set] = useState<EventRow[] | false | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Load this item's change log from SQLite.
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/history/" + p.key + "/" + draft.id, {
      signal: controller.signal,
    })
      .then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then(set)
      .catch(() => {
        if (!controller.signal.aborted) set(false);
      });
    return () => controller.abort();
  }, [p, draft.id]);
  if (!events)
    return (
      <p>{events === null ? "Loading history…" : "Unable to load history."}</p>
    );
  if (!events.length) return <p>No recorded changes yet.</p>;
  const custom = new Map(
    [...(p.fields ?? []), ...(draft.fields ?? [])].map((f) => [
      "field:" + f.id,
      f,
    ]),
  );
  const labels = new Map(
    events.flatMap((e) =>
      e.changes.map(([key, , , label]) => [key, label] as const),
    ),
  );
  const name = (key: string) =>
    custom.get(key)?.label ?? labels.get(key) ?? fieldName(key);
  const canRestore = (k: string, v: ChangeValue) => {
    const f = custom.get(k);
    if (k.startsWith("field:"))
      return !!f && f.kind !== "move" && (!f.tag || draft.tags.includes(f.tag));
    return valid(p, k, v, draft.id);
  };
  const fields = new Set(
    events.flatMap((event) => event.changes.map(([key]) => key)),
  );
  const rows = events.flatMap(({ at, changes }, index) => {
    const date = new Date(at);
    const visible = changes.filter(([key]) => !field || key === field);
    return visible.length
      ? [
          {
            at,
            index,
            day: historyDate.format(date),
            time: historyTime.format(date),
            changes: visible,
          },
        ]
      : [];
  });
  if (order === "oldest") rows.reverse();
  return (
    <>
      <div className="history-controls">
        <select
          aria-label="Filter history by field"
          value={field}
          onChange={(e) => setField(e.target.value)}
        >
          <option value="">All fields</option>
          {Array.from(fields).map((key) => (
            <option key={key} value={key}>
              {name(key)}
            </option>
          ))}
        </select>
        <select
          aria-label="History order"
          value={order}
          onChange={(e) => setOrder(e.target.value)}
        >
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
        </select>
      </div>
      <div className="history" key={field + order}>
        {rows.map(({ at, index, day, time, changes }, i) => (
          <React.Fragment key={index}>
            {day !== rows[i - 1]?.day && <h3>{day}</h3>}
            <section>
              <time dateTime={at}>{time}</time>
              <div>
                {changes.map(([k, from, to]) => (
                  <div className="history-change" key={k}>
                    <div>
                      {k === "notes" ? (
                        <details>
                          <summary>
                            Notes <span>{display(to)}</span>
                          </summary>
                          Before
                          <p>{display(from)}</p>
                          After
                          <p>{display(to)}</p>
                        </details>
                      ) : (
                        <>
                          <b>{name(k)}</b>
                          <p>
                            {from !== null && display(from) + " → "}
                            {display(to)}
                          </p>
                        </>
                      )}
                    </div>
                    {canRestore(k, from) && (
                      <button
                        type="button"
                        onClick={() =>
                          restore(
                            custom.has(k)
                              ? withValue(
                                  draft,
                                  custom.get(k)!.id,
                                  String(from ?? ""),
                                )
                              : { ...draft, [k]: from },
                          )
                        }
                      >
                        Restore {name(k).toLowerCase()}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </section>
          </React.Fragment>
        ))}
      </div>
    </>
  );
}
export function Dependencies({ p, draft, edit }: Editor<Task> & { p: Board }) {
  const links = draft.blockedBy || [];
  const excluded = dependents(p.items, draft.id);
  return (
    <details>
      <summary>Blocked by · {links.length}</summary>
      <div className="dependencies">
        {p.items
          .filter(
            (i) => i.id !== draft.id && (!i.archived || links.includes(i.id)),
          )
          .map((i) => {
            const checked = links.includes(i.id);
            const next = checked
              ? links.filter((id) => id !== i.id)
              : [...links, i.id];
            return (
              <label className="tick" key={i.id}>
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={!checked && excluded.has(i.id)}
                  onChange={() => edit({ ...draft, blockedBy: next })}
                />
                {p.key}-{i.id} {i.title}
              </label>
            );
          })}
      </div>
    </details>
  );
}
