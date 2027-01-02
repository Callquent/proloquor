"use client";

import { useRef, useState } from "react";

// Titre modifiable sur place : Entrée ou clic ailleurs enregistre, Échap annule
export default function AlbumTitle({ name, onRename }: { name: string; onRename: (name: string) => void }) {
  const [editing, setEditing] = useState(false);
  const cancelled = useRef(false);

  function finish(value: string) {
    setEditing(false);
    const next = value.trim();
    if (!cancelled.current && next && next !== name) onRename(next);
  }

  if (!editing) {
    return (
      <h1>
        <button
          type="button"
          className="title-button"
          title="Renommer l'album"
          onClick={() => {
            cancelled.current = false;
            setEditing(true);
          }}
        >
          <span>{name}</span>
          <span className="pen" aria-hidden="true">✎</span>
        </button>
      </h1>
    );
  }

  return (
    <div>
      <input
        type="text"
        className="title-input"
        defaultValue={name}
        maxLength={80}
        aria-label="Nom de l'album"
        autoFocus
        onFocus={(e) => e.target.select()}
        onBlur={(e) => finish(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") cancelled.current = true;
          if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
        }}
      />
      <span className="title-hint">Entrée pour enregistrer, Échap pour annuler</span>
    </div>
  );
}
