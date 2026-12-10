import type { ComponentChildren } from "preact";

export function ConfirmPanel({
  titleId,
  title,
  confirmLabel,
  busy = false,
  onConfirm,
  onCancel,
  children,
}: {
  titleId: string;
  title: string;
  confirmLabel: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  children: ComponentChildren;
}) {
  return (
    <section class="share-preview" aria-labelledby={titleId}>
      <h4 id={titleId}>{title}</h4>
      {children}
      <button type="button" disabled={busy} onClick={onConfirm}>
        {busy ? "Saving…" : confirmLabel}
      </button>
      <button
        class="secondary-button"
        type="button"
        disabled={busy}
        onClick={onCancel}
      >
        Cancel
      </button>
    </section>
  );
}
