"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { use, useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import { jfetch, photoUrl, url } from "@/lib/api";
import AlbumTitle from "@/components/album/AlbumTitle";
import type { AlbumDetail, UploadResult } from "@/types/index";

const CONCURRENCY = 3; // nombre de photos envoyées en parallèle

type Progress = { done: number; total: number; fraction: number };

// XMLHttpRequest plutôt que fetch : seul moyen d'obtenir la progression de l'envoi
function sendFile(albumId: string, file: File, onUpload: (fraction: number) => void): Promise<UploadResult> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url(`/api/albums/${albumId}/photos`));
    xhr.responseType = "json";
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onUpload(e.loaded / e.total);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve(xhr.response as UploadResult);
      else reject(new Error(xhr.response?.error || "Échec de l'envoi."));
    };
    xhr.onerror = () => reject(new Error("Connexion perdue pendant l'envoi."));
    const fd = new FormData();
    fd.append("files", file);
    xhr.send(fd);
  });
}

export default function AlbumPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const menu = useRef<HTMLDetailsElement>(null);
  const [album, setAlbum] = useState<AlbumDetail | null>(null);
  const [error, setError] = useState("");
  const [notes, setNotes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState<string | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [over, setOver] = useState(false);
  const [filter, setFilter] = useState<"all" | "in" | "out">("all");

  const load = useCallback(async () => {
    try {
      setAlbum(await jfetch<AlbumDetail>(`/api/albums/${id}`));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== "Escape") return;
      document.querySelectorAll<HTMLDetailsElement>("details.menu[open]").forEach((d) => {
        if (e instanceof KeyboardEvent || !d.contains(e.target as Node)) d.open = false;
      });
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, []);

  async function upload(files: FileList | File[]) {
    // Ordre naturel des noms de fichiers (IMG_2 avant IMG_10)
    const list = Array.from(files)
      .filter((f) => f.type.startsWith("image/"))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    if (!list.length) {
      setError("Aucune image à envoyer.");
      return;
    }
    setBusy(true);
    setError("");
    setNotes([]);

    const partial = new Array<number>(list.length).fill(0); // avancement de l'envoi des fichiers en cours
    let done = 0;
    let added = 0;
    let rotated = 0;
    let next = 0;
    const rejected: { name: string; reason: string }[] = [];
    const duplicates: { name: string; reason: string }[] = [];
    const excludedList: { name: string; reason: string }[] = [];
    const failures: string[] = [];
    const warnings = new Set<string>();

    const refresh = () =>
      setProgress({
        done,
        total: list.length,
        fraction: (done + partial.reduce((s, f) => s + f, 0)) / list.length,
      });
    refresh();

    const attempt = async (i: number) => {
      const onUpload = (f: number) => {
        partial[i] = 0.5 * f; // la 2e moitié correspond au traitement côté serveur
        refresh();
      };
      try {
        return await sendFile(id, list[i], onUpload);
      } catch {
        return await sendFile(id, list[i], onUpload); // un seul nouvel essai
      }
    };

    const worker = async () => {
      while (next < list.length) {
        const i = next++;
        try {
          const res = await attempt(i);
          added += res.added;
          rotated += res.rotated;
          rejected.push(...res.rejected);
          duplicates.push(...(res.duplicates ?? []));
          excludedList.push(...res.excluded);
          res.warnings.forEach((w) => warnings.add(w));
        } catch (e) {
          failures.push(`${list[i].name} : ${(e as Error).message}`);
        }
        partial[i] = 0;
        done++;
        refresh();
        if (done % 3 === 0) void load(); // les photos apparaissent au fil de l'envoi
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, list.length) }, worker));

    const lines: string[] = [];
    if (added) {
      lines.push(
        `${added} photo(s) ajoutée(s)${excludedList.length ? `, dont ${excludedList.length} écartée(s) du diaporama.` : "."}`
      );
    }
    if (rotated) lines.push(`${rotated} photo(s) remise(s) dans le bon sens.`);
    excludedList.forEach((r) => lines.push(`${r.name} : ${r.reason}, écartée du diaporama.`));
    rejected.forEach((r) => lines.push(`${r.name} : ${r.reason}, non importée.`));
    duplicates.forEach((r) => lines.push(`${r.name} : ${r.reason}, non importée.`));
    failures.forEach((f) => lines.push(`${f} Non importée.`));
    warnings.forEach((w) => lines.push(w));
    setNotes(lines);
    setProgress(null);
    setBusy(false);
    if (input.current) input.current.value = "";
    await load();
  }

  // Présentations : générées côté serveur puis téléchargées (la préparation peut prendre quelques secondes)
  async function exportDeck(format: "pptx" | "odp") {
    if (menu.current) menu.current.open = false;
    setExporting(format);
    setError("");
    try {
      const res = await fetch(url(`/api/albums/${id}/export?format=${format}`));
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || "L'export a échoué.");
      }
      const link = document.createElement("a");
      link.href = URL.createObjectURL(await res.blob());
      link.download = `${(album?.name ?? "album").replace(/[\\/:*?"<>|]/g, "").trim() || "album"}.${format}`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    } catch (e) {
      setError((e as Error).message);
    }
    setExporting(null);
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setOver(false);
    if (!busy) upload(e.dataTransfer.files);
  }

  async function rename(name: string) {
    try {
      await jfetch(`/api/albums/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      setAlbum((a) => (a ? { ...a, name } : a));
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function saveCaption(photoId: number, caption: string, previous: string) {
    if (caption === previous) return;
    try {
      await jfetch(`/api/photos/${photoId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ caption }),
      });
      setAlbum((a) =>
        a ? { ...a, photos: a.photos.map((p) => (p.id === photoId ? { ...p, caption } : p)) } : a
      );
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function setExcluded(photoId: number, excluded: boolean) {
    setError("");
    try {
      await jfetch(`/api/photos/${photoId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ excluded }),
      });
      setAlbum((a) =>
        a
          ? {
              ...a,
              photos: a.photos.map((p) =>
                p.id === photoId ? { ...p, excluded, exclusionReason: excluded ? "écartée manuellement" : "" } : p
              ),
            }
          : a
      );
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function rotatePhoto(photoId: number, angle: number) {
    setError("");
    try {
      await jfetch(`/api/photos/${photoId}/rotate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ angle }),
      });
      await load(); // la photo change de version, donc d'URL : l'image est rechargée
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function removePhoto(photoId: number) {
    if (!confirm("Supprimer cette photo ?")) return;
    try {
      await jfetch(`/api/photos/${photoId}`, { method: "DELETE" });
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function removeAlbum() {
    if (!confirm("Supprimer cet album et toutes ses photos ?")) return;
    try {
      await jfetch(`/api/albums/${id}`, { method: "DELETE" });
      router.push("/");
    } catch (err) {
      setError((err as Error).message);
    }
  }

  if (!album) {
    return (
      <main className="wrap">
        {error ? (
          <>
            <p className="error">{error}</p>
            <Link className="btn" href="/">Retour aux albums</Link>
          </>
        ) : (
          <p className="muted">Chargement…</p>
        )}
      </main>
    );
  }

  const empty = album.photos.length === 0;
  const included = album.photos.filter((p) => !p.excluded).length;
  const excludedCount = album.photos.length - included;

  return (
    <main
      className={`wrap${over ? " dragging" : ""}`}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false); }}
      onDrop={onDrop}
    >
      <p><Link href="/" className="muted">← Mes albums</Link></p>

      <header className="top">
        <div className="heading">
          <AlbumTitle name={album.name} onRename={rename} />
          <p className="muted">
            {album.photos.length} photo{album.photos.length > 1 ? "s" : ""} · {included} dans le diaporama
          </p>
        </div>
        <div className="actions">
          {included > 0 && (
            <>
              <Link className="btn primary" href={`/albums/${id}/play`}>▶ Lancer le diaporama</Link>
              <details className="menu" ref={menu}>
                <summary className="btn">{exporting ? "Préparation…" : "Exporter ▾"}</summary>
                <div className="menu-list">
                  <button disabled={!!exporting} onClick={() => exportDeck("pptx")}>PowerPoint (.pptx)</button>
                  <button disabled={!!exporting} onClick={() => exportDeck("odp")}>OpenDocument (.odp)</button>
                  <a className="btn" href={url(`/api/albums/${id}/export?format=zip`)} download onClick={() => { if (menu.current) menu.current.open = false; }}>
                    Photos d&apos;origine (.zip)
                  </a>
                </div>
              </details>
            </>
          )}
          <button onClick={() => input.current?.click()} disabled={busy}>
            {busy ? "Envoi en cours…" : "+ Ajouter des photos"}
          </button>
          <details className="menu">
            <summary className="btn" aria-label="Autres actions">⋯</summary>
            <div className="menu-list">
              <button className="danger" onClick={removeAlbum}>Supprimer l&apos;album</button>
            </div>
          </details>
        </div>
      </header>

      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => e.target.files && upload(e.target.files)}
      />

      {excludedCount > 0 && (
        <div className="filters" role="group" aria-label="Filtrer les photos">
          {([["all", "Toutes", album.photos.length], ["in", "Diaporama", included], ["out", "Écartées", excludedCount]] as const).map(
            ([key, label, count]) => (
              <button key={key} className={filter === key ? "on" : ""} aria-pressed={filter === key} onClick={() => setFilter(key)}>
                {label} <span>{count}</span>
              </button>
            )
          )}
        </div>
      )}

      {error && <p className="error">{error}</p>}
      {notes.length > 0 && (
        <ul className="muted notes">
          {notes.map((n, i) => <li key={i}>{n}</li>)}
        </ul>
      )}

      {progress && (
        <div className="progress-line" role="status">
          <progress value={progress.fraction} max={1} />
          <span className="muted">{progress.done} / {progress.total} photos traitées</span>
        </div>
      )}

      {empty ? (
        <button className="drop" onClick={() => input.current?.click()} disabled={busy}>
          <strong>Ajouter vos premières photos</strong>
          <span>Cliquez ou glissez-les ici (JPEG, PNG, WebP, GIF, AVIF, 25 Mo max chacune).</span>
          <span>Les photos floues, noires ou blanches sont écartées du diaporama ; vous pouvez les y remettre.</span>
        </button>
      ) : (
        <div className="grid">
          {album.photos.filter((p) => filter === "all" || excludedCount === 0 || p.excluded === (filter === "out")).map((p) => (
            <div className={`cell${p.excluded ? " excluded" : ""}`} key={p.id}>
              <div className="thumb">
                <img src={photoUrl(p.id, p.version, "thumb")} alt={p.caption} loading="lazy" decoding="async" />
                {p.excluded && <span className="badge">Écartée</span>}
                <div className="tools">
                  <button onClick={() => rotatePhoto(p.id, -90)} aria-label="Pivoter à gauche" title="Pivoter à gauche">↺</button>
                  <button onClick={() => rotatePhoto(p.id, 90)} aria-label="Pivoter à droite" title="Pivoter à droite">↻</button>
                </div>
                <button onClick={() => removePhoto(p.id)} aria-label="Supprimer la photo" title="Supprimer">×</button>
              </div>
              <input
                type="text"
                defaultValue={p.caption}
                placeholder="Légende"
                maxLength={300}
                aria-label="Légende de la photo"
                onBlur={(e) => saveCaption(p.id, e.target.value, p.caption)}
              />
              {p.excluded ? (
                <div className="reason">
                  <span>{p.exclusionReason}</span>
                  <button className="linkbtn accent" onClick={() => setExcluded(p.id, false)}>
                    Remettre dans le diaporama
                  </button>
                </div>
              ) : (
                <button className="linkbtn" onClick={() => setExcluded(p.id, true)}>
                  Retirer du diaporama
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </main>
  );
}
