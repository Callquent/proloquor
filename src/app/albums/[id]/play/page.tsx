"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { use, useCallback, useEffect, useRef, useState } from "react";
import { jfetch, photoUrl } from "@/lib/api";
import type { AlbumDetail, Photo } from "@/types/index";

function shuffled<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export default function Play({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const [album, setAlbum] = useState<AlbumDetail | null>(null);
  const [error, setError] = useState("");
  const [order, setOrder] = useState<Photo[]>([]);
  const [index, setIndex] = useState(0);
  const [prev, setPrev] = useState<Photo | null>(null);
  const [playing, setPlaying] = useState(true);
  const [delay, setDelay] = useState(5);
  const [shuffle, setShuffle] = useState(false);
  const [visible, setVisible] = useState(true);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const lastPhoto = useRef<Photo | null>(null);
  const touchX = useRef<number | null>(null);

  const n = order.length;
  const current = order[index];

  useEffect(() => {
    jfetch<AlbumDetail>(`/api/albums/${id}`).then(setAlbum).catch((e) => setError((e as Error).message));
  }, [id]);

  useEffect(() => {
    if (!album) return;
    const list = album.photos.filter((p) => !p.excluded); // les photos écartées ne passent pas dans le diaporama
    setOrder(shuffle ? shuffled(list) : list);
    setIndex(0);
  }, [album, shuffle]);

  const go = useCallback(
    (d: number) => {
      if (n > 0) setIndex((i) => (i + d + n) % n);
    },
    [n]
  );

  // Fondu enchaîné : on garde la photo précédente dessous le temps de la transition
  useEffect(() => {
    if (!current) return;
    const before = lastPhoto.current;
    lastPhoto.current = current;
    if (before && before.id !== current.id) {
      setPrev(before);
      const t = setTimeout(() => setPrev(null), 900);
      return () => clearTimeout(t);
    }
  }, [current]);

  // Avance automatique
  useEffect(() => {
    if (!playing || n < 2) return;
    const t = setTimeout(() => go(1), delay * 1000);
    return () => clearTimeout(t);
  }, [playing, delay, n, index, go]);

  // Préchargement de la photo suivante
  useEffect(() => {
    if (n < 2) return;
    for (const k of [1, 2]) {
      const next = order[(index + k) % n];
      new Image().src = photoUrl(next.id, next.version, "display");
    }
  }, [index, n, order]);

  const reveal = useCallback(() => {
    setVisible(true);
    clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setVisible(false), 3000);
  }, []);

  useEffect(() => {
    reveal();
    return () => clearTimeout(hideTimer.current);
  }, [reveal]);

  const fullscreen = useCallback(() => {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen().catch(() => {});
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.tagName === "SELECT" || t.tagName === "INPUT") return;
      if (e.key === " " && t.tagName === "BUTTON") return;
      if (e.key === "ArrowRight") go(1);
      else if (e.key === "ArrowLeft") go(-1);
      else if (e.key === " ") { e.preventDefault(); setPlaying((p) => !p); }
      else if (e.key === "f" || e.key === "F") fullscreen();
      else if (e.key === "Escape") router.push(`/albums/${id}`);
      else return;
      reveal();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, fullscreen, reveal, router, id]);

  if (error) {
    return (
      <main className="wrap">
        <p className="error">{error}</p>
        <Link className="btn" href="/">Retour aux albums</Link>
      </main>
    );
  }
  if (!album) return <div className="stage" />;
  if (album.photos.every((p) => p.excluded)) {
    return (
      <main className="wrap">
        <p className="muted">
          {album.photos.length === 0
            ? "Cet album ne contient aucune photo."
            : "Toutes les photos de cet album sont écartées du diaporama."}
        </p>
        <Link className="btn primary" href={`/albums/${id}`}>Retour à l&apos;album</Link>
      </main>
    );
  }
  if (!current) return <div className="stage" />;

  return (
    <div
      className={`stage${visible ? "" : " idle"}`}
      onMouseMove={reveal}
      onTouchStart={(e) => { touchX.current = e.touches[0].clientX; reveal(); }}
      onTouchEnd={(e) => {
        if (touchX.current === null) return;
        const dx = e.changedTouches[0].clientX - touchX.current;
        touchX.current = null;
        if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
      }}
    >
      {prev && <img key={`p${prev.id}`} src={photoUrl(prev.id, prev.version, "display")} alt="" />}
      <img key={current.id} className="fade" src={photoUrl(current.id, current.version, "display")} alt={current.caption} />

      {current.caption && <div className="legend">{current.caption}</div>}

      {playing && n > 1 && (
        <div key={`${current.id}-${delay}`} className="progress" style={{ animationDuration: `${delay}s` }} />
      )}

      <div className={`bar${visible ? "" : " hidden"}`}>
        <Link className="btn" href={`/albums/${id}`}>Quitter</Link>
        <button onClick={() => go(-1)} disabled={n < 2}>Précédente</button>
        <button className="primary" onClick={() => setPlaying((p) => !p)}>{playing ? "Pause" : "Lecture"}</button>
        <button onClick={() => go(1)} disabled={n < 2}>Suivante</button>
        <span className="muted">{index + 1} / {n}</span>
        <label className="muted">
          Durée{" "}
          <select value={delay} onChange={(e) => setDelay(Number(e.target.value))}>
            <option value={3}>3 s</option>
            <option value={5}>5 s</option>
            <option value={8}>8 s</option>
            <option value={12}>12 s</option>
          </select>
        </label>
        <label className="muted">
          <input type="checkbox" checked={shuffle} onChange={(e) => setShuffle(e.target.checked)} /> Aléatoire
        </label>
        <button onClick={fullscreen}>Plein écran</button>
      </div>
    </div>
  );
}
