import { useRef, useState, type PointerEvent } from "react";
import {
  AlignLeft,
  CalendarDays,
  CheckSquare,
  Clock,
  GripVertical,
  Plus,
  Type,
} from "lucide-react";
import type { CardField } from "./generated";
import "./field-layout.css";

export const kinds = {
  text: "Short text",
  paragraph: "Long text",
  check: "Checkbox",
  date: "Date",
  move: "Scheduled move",
};
export const positions = {
  top: "Under title",
  above: "Above notes",
  below: "Below notes",
  side: "With properties",
  bottom: "Below tags",
};
const icons = {
  text: Type,
  paragraph: AlignLeft,
  check: CheckSquare,
  date: CalendarDays,
  move: Clock,
};
type Kind = CardField["kind"];
type Position = CardField["position"];
export type DropTarget = { position: Position; before?: string };
type Source = { field: CardField } | { kind: Kind };
export function placeField(
  fields: CardField[],
  field: CardField,
  { position, before }: DropTarget,
) {
  const next = fields.filter((f) => f.id !== field.id);
  const index = next.findIndex((f) => f.id === before);
  next.splice(index < 0 ? next.length : index, 0, { ...field, position });
  return next;
}

function destination(
  e: PointerEvent<HTMLButtonElement>,
  source: Source,
): DropTarget | undefined {
  const zone = document
    .elementFromPoint(e.clientX, e.clientY)
    ?.closest<HTMLElement>("[data-zone]");
  if (!zone || !e.currentTarget.closest(".layout-builder")?.contains(zone))
    return;
  const before = Array.from(
    zone.querySelectorAll<HTMLElement>("[data-field-id]"),
  ).find((row) => {
    if ("field" in source && source.field.id === row.dataset.fieldId)
      return false;
    const rect = row.getBoundingClientRect();
    return e.clientY < rect.top + rect.height / 2;
  });
  return {
    position: zone.dataset.zone as Position,
    before: before?.dataset.fieldId,
  };
}

export function FieldLayout({
  fields,
  active,
  choose,
  add,
  change,
  full,
  lanes,
  tags,
  previewTag,
}: {
  fields: CardField[];
  active?: string;
  choose: (f: CardField, moved?: boolean) => void;
  add: (kind: Kind, target?: DropTarget) => void;
  change: (fields: CardField[]) => void;
  full: boolean;
  lanes: Record<string, string>;
  previewTag?: { name: string; color: string };
  tags?: Record<string, string>;
}) {
  const start = useRef<{ x: number; y: number; dragged: boolean } | null>(null);
  const [drag, setDrag] = useState<{
    target?: DropTarget;
    x: number;
    y: number;
    label: string;
  }>();
  function handlers(source: Source) {
    const existing = "field" in source;
    return {
      onPointerDown(e: PointerEvent<HTMLButtonElement>) {
        if (e.button !== 0 || !e.isPrimary) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = { x: e.clientX, y: e.clientY, dragged: false };
      },
      onPointerMove(e: PointerEvent<HTMLButtonElement>) {
        const origin = start.current;
        if (!origin || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
        if (
          !origin.dragged &&
          Math.hypot(e.clientX - origin.x, e.clientY - origin.y) < 5
        )
          return;
        origin.dragged = true;
        const scroller = e.currentTarget.closest(
          ".pref-body,.tag-options,.modal",
        );
        if (scroller) {
          const rect = scroller.getBoundingClientRect();
          if (e.clientY < rect.top + 42) scroller.scrollTop -= 20;
          if (e.clientY > rect.bottom - 60) scroller.scrollTop += 20;
        }
        setDrag({
          x: e.clientX,
          y: e.clientY,
          target: destination(e, source),
          label: existing ? source.field.label : kinds[source.kind],
        });
      },
      onPointerUp(e: PointerEvent<HTMLButtonElement>) {
        if (!start.current?.dragged) return;
        const target = destination(e, source);
        setDrag(undefined);
        if (!target) return;
        if (existing) {
          change(placeField(fields, source.field, target));
          choose(source.field, true);
        } else add(source.kind, target);
      },
      onLostPointerCapture() {
        setDrag(undefined);
      },
      onClick(e: React.MouseEvent) {
        if (e.detail && start.current?.dragged) return;
        if (existing) choose(source.field);
        else add(source.kind);
      },
    };
  }
  function zone(position: Position) {
    const rows = fields.filter((f) => f.position === position);
    const hit = drag?.target?.position === position;
    return (
      <div
        data-zone={position}
        className="layout-zone"
        role="group"
        aria-label={positions[position]}
        data-over={hit}
        data-end={hit && !drag?.target?.before}
      >
        <div className="zone-heading">
          <small>{positions[position]}</small>
          {!full && (
            <label className="zone-add">
              <Plus /> Add field
              <select
                aria-label={"Add field " + positions[position].toLowerCase()}
                value=""
                onChange={(e) => add(e.target.value as Kind, { position })}
              >
                <option value="" disabled>
                  Choose a field
                </option>
                {Object.entries(kinds).map(([key, title]) => (
                  <option key={key} value={key}>
                    {title}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        {rows.map((field) => {
          const Icon = icons[field.kind];
          return (
            <button
              type="button"
              key={field.id}
              data-field-id={field.id}
              aria-label={"Edit " + field.label}
              aria-pressed={active === field.id}
              data-before={hit && drag?.target?.before === field.id}
              {...handlers({ field })}
            >
              <GripVertical />
              <Icon />
              <span>
                {field.label || kinds[field.kind]}
                {field.tag && tags && <small>{tags[field.tag]}</small>}
                {field.kind === "move" && (
                  <small>→ {lanes[field.lane] || "Choose column"}</small>
                )}
              </span>
            </button>
          );
        })}
      </div>
    );
  }
  return (
    <div className="layout-builder">
      <div className="layout-tools">
        {(Object.keys(kinds) as Kind[]).map((kind) => {
          const Icon = icons[kind];
          return (
            <button
              disabled={full}
              key={kind}
              type="button"
              {...handlers({ kind })}
            >
              <Icon />
              {kinds[kind]}
            </button>
          );
        })}
      </div>
      <div className="layout-card">
        <strong>Card title</strong>
        {zone("top")}
        <div className="layout-columns">
          <div>
            {zone("above")}
            <div className="layout-notes">Notes</div>
            {zone("below")}
          </div>
          <div>
            <div className="layout-properties">
              Status · Priority · Due date
            </div>
            {zone("side")}
            <div className="layout-properties">
              Tags
              {previewTag && (
                <span className="layout-tag">
                  <i style={{ background: previewTag.color }} />
                  {previewTag.name || "New tag"}
                </span>
              )}
            </div>
            {zone("bottom")}
          </div>
        </div>
      </div>
      {drag && (
        <div
          className="drag-field"
          style={{ left: drag.x + 12, top: drag.y + 8 }}
        >
          {drag.label}
        </div>
      )}
    </div>
  );
}
