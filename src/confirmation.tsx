import { useId } from "react";

export function Confirmation({
  title,
  description,
  action,
  onCancel,
  onConfirm,
  busy,
}: {
  title: string;
  description: string;
  action: string;
  onCancel: () => void;
  onConfirm: () => void;
  busy?: boolean;
}) {
  const id = useId();
  return (
    <dialog
      className="confirmation"
      role="alertdialog"
      aria-labelledby={id}
      aria-describedby={id + "-description"}
      ref={(dialog) => {
        if (dialog && !dialog.open) dialog.showModal();
      }}
      onKeyDown={(event) => event.stopPropagation()}
      onClose={onCancel}
    >
      <h2 id={id}>{title}</h2>
      <p id={id + "-description"}>{description}</p>
      <div className="actions">
        <button
          type="button"
          onClick={(event) => event.currentTarget.closest("dialog")?.close()}
        >
          Cancel
        </button>
        <button
          type="button"
          className="destructive"
          disabled={busy}
          onClick={onConfirm}
        >
          {action}
        </button>
      </div>
    </dialog>
  );
}
