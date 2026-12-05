"use client";

import { useEffect, useState } from "react";

type Props = {
  src: string | null;
  name: string;
  initials: string;
};

export default function GroupImageLightbox({ src, name, initials }: Props) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open]);

  if (!src) {
    return (
      <div className="ak-workspace-group-image" role="img" aria-label={name + " initials"}>
        <span aria-hidden="true">{initials}</span>
      </div>
    );
  }

  return (
    <>
      <button
        type="button"
        className="ak-workspace-group-image ak-group-image-trigger"
        onClick={() => setOpen(true)}
        aria-label={"Expand " + name + " group photo"}
        aria-haspopup="dialog"
      >
        <img src={src} alt="" />
        <span className="ak-group-image-zoom" aria-hidden="true">
          <svg viewBox="0 0 24 24"><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 5 5" /></svg>
        </span>
      </button>
      {open && (
        <div
          className="ak-group-image-lightbox"
          role="presentation"
          onClick={() => setOpen(false)}
        >
          <div
            className="ak-group-image-lightbox-panel"
            role="dialog"
            aria-modal="true"
            aria-label={name + " group photo"}
            onClick={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              className="ak-group-image-lightbox-close"
              onClick={() => setOpen(false)}
              aria-label="Close group photo"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
            </button>
            <img src={src} alt={name + " group photo"} />
          </div>
        </div>
      )}
    </>
  );
}
