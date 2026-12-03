"use client";

import { useRef, useState } from "react";
import { IconClose, IconPlus } from "./Icons";

/**
 * A button that opens a form in a side panel (full screen on phones).
 * `kind="new"` shows a primary "+ label" button; otherwise a small quiet "Edit" button.
 * The form is mounted fresh each time the panel opens, so it always shows the latest saved values.
 */
export function EditDrawer({
  title,
  subtitle,
  label,
  kind = "edit",
  children,
}: {
  title: string;
  subtitle?: string;
  label?: string;
  kind?: "new" | "edit";
  children: React.ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [opened, setOpened] = useState(0);

  return (
    <>
      <button
        type="button"
        className={kind === "new" ? "ad-btn ad-btn-primary" : "ad-btn ad-btn-quiet ad-btn-sm"}
        onClick={() => {
          setOpened((n) => n + 1);
          dialog.current?.showModal();
        }}
      >
        {kind === "new" ? (
          <>
            <IconPlus />
            {label ?? "New"}
          </>
        ) : (
          (label ?? "Edit")
        )}
      </button>
      <dialog
        ref={dialog}
        className="ad-dialog ad-drawer"
        aria-label={title}
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current?.close();
        }}
      >
        <div className="ad-dialog-body">
          <header className="ad-dialog-head">
            <div>
              <h2>{title}</h2>
              {subtitle && <p>{subtitle}</p>}
            </div>
            <button type="button" className="ad-icon-btn" onClick={() => dialog.current?.close()} aria-label="Close">
              <IconClose />
            </button>
          </header>
          {opened > 0 && <div key={opened}>{children}</div>}
        </div>
      </dialog>
    </>
  );
}
