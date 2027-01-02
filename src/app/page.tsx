"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { jfetch, photoUrl } from "@/lib/api";
import type { Album } from "@/types/index";

export default function Home() {
  const [albums, setAlbums] = useState<Album[] | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setAlbums(await jfetch<Album[]>("/api/albums"));
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function create(e: FormEvent) {
    e.preventDefault();
    setError("");
    try {
      await jfetch("/api/albums", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      setName("");
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <main className="wrap">
      <div className="top">
        <h1><img src={`${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/logo.svg`} alt="" width={36} height={36} style={{ verticalAlign: "middle", marginRight: 10 }} />Mes albums</h1>
      </div>

      <form className="form-line" onSubmit={create}>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Nom du nouvel album"
          aria-label="Nom du nouvel album"
          maxLength={80}
        />
        <button className="primary" type="submit" disabled={!name.trim()}>Créer l&apos;album</button>
      </form>

      {error && <p className="error">{error}</p>}

      {albums && albums.length === 0 && (
        <p className="muted">Aucun album pour le moment. Créez-en un pour y ajouter vos photos.</p>
      )}

      <div className="albums">
        {albums?.map((a) => (
          <Link key={a.id} href={`/albums/${a.id}`} className="album">
            <div className="pile">
              {a.coverId ? (
                <img src={photoUrl(a.coverId, a.coverVersion ?? "", "thumb")} alt="" loading="lazy" decoding="async" />
              ) : (
                <div className="vide">Album vide</div>
              )}
            </div>
            <h2>{a.name}</h2>
            <span className="muted">
              {a.count} photo{a.count > 1 ? "s" : ""}
              {a.excludedCount > 0 && ` · ${a.excludedCount} écartée${a.excludedCount > 1 ? "s" : ""}`}
            </span>
          </Link>
        ))}
      </div>
    </main>
  );
}
