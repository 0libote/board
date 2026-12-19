import type { Board, Task } from "./generated";
import type { InputField, Editor } from "./ui";
type ChangeValue =
  string | boolean | string[] | number[] | Record<string, string> | null;
type EventRow = { at: string; changes: [string, ChangeValue, ChangeValue][] };
import React, { useState, useEffect } from "react";
const Preview = React.lazy(() => import("./preview"));
import { dependents, cardTypes } from "./model";
export function Notes({
  draft,
  edit,
  field,
}: Editor<Task> & { field: InputField }) {
  const [preview, set] = useState(false);
  return (
    <div className="notes">
      <div className="actions">
        <button
          type="button"
          className={!preview ? "active" : ""}
          onClick={() => set(false)}
        >
          Notes
        </button>
        <button
          type="button"
          className={preview ? "active" : ""}
          onClick={() => set(true)}
        >
          Preview
        </button>
      </div>
      {preview ? (
        <React.Suspense fallback="Loading preview…">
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
  if (k === "type") return typeof v === "string" && cardTypes(p).includes(v);
  if (k === "values")
    return Object.keys(v ?? {}).every((id) =>
      p.options?.fields.some((f) => f.id === id),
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
  if (k === "labels")
    return (
      Array.isArray(v) &&
      v.every((l) => typeof l === "string" && p.labels.includes(l))
    );
  return !["created", "completed"].includes(k);
}
export function History({
  p,
  draft,
  restore,
}: {
  p: Board;
  draft: Task;
  restore: (task: Task) => void;
}) {
  const value = (key: string, data: ChangeValue) =>
    key !== "values"
      ? display(data)
      : Object.entries(data ?? {})
          .map(
            ([id, v]) =>
              (p.options?.fields.find((f) => f.id === id)?.name ||
                "Removed field") +
              " · " +
              v,
          )
          .join(", ") || "None";
  const [events, set] = useState<EventRow[] | false | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Load this item's change log from SQLite.
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/history/" + p.key + "/" + draft.id, {
      signal: controller.signal,
    })
      .then((r) => r.json())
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
  return (
    <div className="history">
      {!events.length && "No recorded changes yet."}
      {events.map(({ at, changes }, j) => (
        <section key={j}>
          <small>{new Date(at).toLocaleString()}</small>
          {changes.map(([k, from, to]) => (
            <div key={k}>
              <b>
                {k === "blockedBy"
                  ? "Blocked by"
                  : k === "values"
                    ? "Custom fields"
                    : k}
              </b>
              <p>
                {from !== null && value(k, from) + " → "}
                {value(k, to)}
              </p>
              {valid(p, k, from, draft.id) && (
                <button
                  type="button"
                  onClick={() => restore({ ...draft, [k]: from })}
                >
                  Restore {k}
                </button>
              )}
            </div>
          ))}
        </section>
      ))}
    </div>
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
