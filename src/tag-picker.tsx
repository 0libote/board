import { useState, type CSSProperties } from "react";
import { Plus, Search, TriangleAlert, X } from "lucide-react";
import type { Board, Task } from "./generated";
import { tagColor } from "./model";
import "./tag-picker.css";

const shortListLimit = 8;

function fieldCountLabel(count: number) {
  return count + (count === 1 ? " field" : " fields");
}

export function TagPicker({
  p,
  draft,
  edit,
}: {
  p: Board;
  draft: Task;
  edit: (draft: Task) => void;
}) {
  const [tagQuery, setTagQuery] = useState("");
  const selected = draft.tags;
  const available = [...new Set([...p.tags, ...selected])];
  const query = tagQuery.trim().toLowerCase();
  const suggested = tagQuery.trim();
  const match = available.find((tag) => tag.toLowerCase() === query);
  const unselected = available.filter((tag) => !selected.includes(tag));
  const matches = unselected.filter((tag) => tag.toLowerCase().includes(query));
  const longList = available.length > shortListLimit;
  const counts = new Map<string, number>();
  const paused = new Set<string>();
  for (const field of p.fields ?? []) {
    if (!field.tag) continue;
    counts.set(field.tag, (counts.get(field.tag) ?? 0) + 1);
    if (
      field.kind === "move" &&
      draft.customValues?.[field.id] &&
      !selected.includes(field.tag)
    )
      paused.add(field.tag);
  }

  function addTag(tag = match ?? suggested) {
    if (!tag) return;
    if (!selected.includes(tag)) edit({ ...draft, tags: [...selected, tag] });
    setTagQuery("");
  }

  const renderTag = (tag: string, active: boolean, long: boolean) => {
    const count = counts.get(tag) ?? 0;
    const label = count ? fieldCountLabel(count) : "";
    return (
      <button
        type="button"
        key={tag}
        aria-label={tag}
        aria-pressed={active}
        className={active ? "tag-chip" : "tag-option"}
        style={{ "--tag-color": tagColor(p, tag) } as CSSProperties}
        title={(active ? "Remove " : "") + tag + (label ? " · " + label : "")}
        onClick={() =>
          active
            ? edit({ ...draft, tags: selected.filter((t) => t !== tag) })
            : addTag(tag)
        }
      >
        <i aria-hidden="true" />
        <span>{tag}</span>
        {count > 0 && (
          <small className="tag-count" aria-hidden="true">
            {label}
          </small>
        )}
        {active ? (
          <X className="tag-chip-icon" aria-hidden="true" />
        ) : (
          long && <Plus className="tag-option-icon" aria-hidden="true" />
        )}
      </button>
    );
  };

  return (
    <div className="tag-picker-field">
      <span className="tag-picker-label">Tags</span>
      <div className="tag-picker" role="group" aria-label="Tags">
        {selected.length > 0 && (
          <div className="tag-picker-selected">
            {selected.map((tag) => renderTag(tag, true, false))}
          </div>
        )}
        <div className="tag-picker-search">
          <Search aria-hidden="true" />
          <input
            aria-label="Find or create tag"
            placeholder="Find or create…"
            maxLength={200}
            value={tagQuery}
            onChange={(e) => setTagQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                addTag();
              }
            }}
          />
          {tagQuery && (
            <button
              type="button"
              className="tag-picker-clear"
              aria-label="Clear tag search"
              title="Clear"
              onClick={() => setTagQuery("")}
            >
              <X aria-hidden="true" />
            </button>
          )}
        </div>
        {query && !match && (
          <button
            type="button"
            className="tag-picker-create"
            onClick={() => addTag()}
          >
            <Plus aria-hidden="true" />
            Create “{suggested}”
          </button>
        )}
        {paused.size > 0 && (
          <p className="tag-picker-move" role="status">
            <TriangleAlert aria-hidden="true" />
            <span>
              Scheduled moves paused. Add back {Array.from(paused).join(", ")}{" "}
              to resume.
            </span>
          </p>
        )}
        {matches.length > 0 && (
          <div
            className={
              longList ? "tag-picker-options long" : "tag-picker-options"
            }
          >
            {matches.map((tag) => renderTag(tag, false, longList))}
          </div>
        )}
      </div>
    </div>
  );
}
