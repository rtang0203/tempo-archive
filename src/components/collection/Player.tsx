"use client";

import { type RefObject, useEffect, useRef } from "react";
import type { CollectionTrack } from "@/server/collections";
import { Tempo } from "./Tempo";

export type PlayableTrack = CollectionTrack & { bpm: number };

export interface PlayQueue {
  label: string;
  tracks: PlayableTrack[];
  index: number;
}

interface PlaybackUpdate {
  data: { playingURI: string; isPaused: boolean; isBuffering: boolean; duration: number; position: number };
}
export interface EmbedController {
  loadUri(uri: string): void;
  resume(): void;
  togglePlay(): void;
  destroy(): void;
  addListener(event: "ready", cb: () => void): void;
  addListener(event: "playback_update", cb: (e: PlaybackUpdate) => void): void;
}
interface IFrameAPI {
  createController(el: HTMLElement, opts: { uri: string; width: string; height: number }, cb: (c: EmbedController) => void): void;
}

declare global {
  interface Window {
    onSpotifyIframeApiReady?: (api: IFrameAPI) => void;
  }
}

let apiPromise: Promise<IFrameAPI> | null = null;
function loadIframeApi(): Promise<IFrameAPI> {
  apiPromise ??= new Promise((resolve) => {
    window.onSpotifyIframeApiReady = resolve;
    const s = document.createElement("script");
    s.src = "https://open.spotify.com/embed/iframe-api/v1";
    s.async = true;
    document.body.appendChild(s);
  });
  return apiPromise;
}

export const shuffled = <T,>(xs: T[]): T[] => {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
};

const uriOf = (t: PlayableTrack) => `spotify:track:${t.spotifyId}`;

/**
 * The page's only Spotify embed: plays a queue in order and advances when each track ends.
 * Logged-in Spotify Premium listeners get full tracks; everyone else gets previews.
 * The parent drives pause/resume through `controllerRef` and learns the state from `onPausedChange`.
 */
export function Player({
  queue,
  controllerRef,
  setIndex,
  onPausedChange,
  onOpen,
  onClose,
}: {
  queue: PlayQueue;
  controllerRef: RefObject<EmbedController | null>;
  setIndex: (i: number) => void;
  onPausedChange: (paused: boolean) => void;
  onOpen: (trackId: string) => void;
  onClose: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const loadedUri = useRef<string | null>(null);
  const advanced = useRef(false);
  const track = queue.tracks[queue.index]!;
  const uri = uriOf(track);

  // Latest props for the embed's listeners, which are registered once.
  const latest = useRef({ next: () => {}, onPausedChange });
  latest.current = {
    next: () => {
      if (queue.index + 1 < queue.tracks.length) setIndex(queue.index + 1);
    },
    onPausedChange,
  };

  useEffect(() => {
    let cancelled = false;
    const el = document.createElement("div");
    host.current!.appendChild(el);
    loadIframeApi().then((api) => {
      if (cancelled) return;
      api.createController(el, { uri, width: "100%", height: 80 }, (c) => {
        controllerRef.current = c;
        loadedUri.current = uri;
        // "ready" fires after the first load and again after every loadUri. resume() only ever
        // starts playback; play() alongside it could act as a toggle and leave the track paused.
        c.addListener("ready", () => c.resume());
        // At the end of a track the embed reports position === duration while still unpaused;
        // a pause back at 0 right after the tail of the track also counts as ended.
        let lastPosition = 0;
        c.addListener("playback_update", ({ data }) => {
          if (data.playingURI !== loadedUri.current) return;
          latest.current.onPausedChange(data.isPaused);
          if (advanced.current) return;
          const atEnd = data.duration > 0 && data.position >= data.duration - 250;
          const resetAfterEnd = data.isPaused && data.position === 0 && lastPosition >= data.duration - 1500;
          lastPosition = data.position;
          if (atEnd || resetAfterEnd) {
            advanced.current = true;
            lastPosition = 0;
            latest.current.next();
          }
        });
      });
    });
    return () => {
      cancelled = true;
      controllerRef.current?.destroy();
      controllerRef.current = null;
      onPausedChange(true);
    };
    // The embed is created once; track changes go through loadUri below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const c = controllerRef.current;
    if (!c || loadedUri.current === uri) return;
    loadedUri.current = uri;
    advanced.current = false;
    c.loadUri(uri);
  }, [uri, controllerRef]);

  const btn = "rounded-full px-2 py-1 text-[var(--muted)] hover:text-[var(--fg)] disabled:opacity-30";
  return (
    <div className="fixed inset-x-0 bottom-0 z-40 border-t border-[var(--line)] bg-[var(--panel)] px-4 py-2 shadow-2xl">
      <div className="mx-auto flex max-w-5xl flex-col gap-2 md:flex-row md:items-center">
        <div className="flex min-w-0 items-center gap-2 md:w-72">
          <button className="min-w-0 flex-1 text-left" onClick={() => onOpen(track.trackId)} title="Open track details">
            <div className="truncate text-xs text-[var(--muted)]">
              {queue.label} · <span className="num">{queue.index + 1} / {queue.tracks.length}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="truncate text-sm font-medium">{track.title ?? "Unknown track"}</span>
              <Tempo bpm={track.bpm} />
            </div>
          </button>
          <button className={btn} onClick={() => setIndex(queue.index - 1)} disabled={queue.index === 0} aria-label="Previous track">
            ⏮
          </button>
          <button
            className={btn}
            onClick={() => setIndex(queue.index + 1)}
            disabled={queue.index + 1 >= queue.tracks.length}
            aria-label="Next track"
          >
            ⏭
          </button>
          <button className={btn} onClick={onClose} aria-label="Stop and close player">
            ×
          </button>
        </div>
        <div ref={host} className="h-[80px] min-w-0 flex-1 overflow-hidden rounded-xl" />
      </div>
    </div>
  );
}
