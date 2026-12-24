import { useEffect, useMemo, useRef, useState } from "react";
import { useSelector } from "react-redux";
import { Download, X } from "lucide-react";
import { selectStoryById } from "../../entities/story";
import { toast } from "../../shared/ui";
import { usePlayer } from "../../features/audio-player";
import "./queue-panel.css";

const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** 320px chapters panel: pick a chapter, or tick several to merge one MP3. */
export function QueuePanel({ storyId, onClose }) {
  const story = useSelector(selectStoryById(storyId));
  const player = usePlayer();
  const [selected, setSelected] = useState(() => new Set());
  const [downloading, setDownloading] = useState(false);
  const abortRef = useRef(null);

  const chapters = story?.chapters ?? [];
  const ready = useMemo(() => chapters.filter((chapter) => chapter.audioUrl), [chapters]);
  const picked = useMemo(() => ready.filter((chapter) => selected.has(chapter.id)), [ready, selected]);
  const playingId = player.current?.storyId === storyId ? player.chapter?.id : null;

  useEffect(() => {
    setSelected(new Set());
    return () => abortRef.current?.abort();
  }, [storyId]);

  const toggle = (chapterId, checked) =>
    setSelected((current) => {
      const next = new Set(current);
      if (checked) next.add(chapterId);
      else next.delete(chapterId);
      return next;
    });

  const download = async () => {
    if (!picked.length || downloading) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setDownloading(true);
    try {
      const response = await fetch(`/api/stories/${storyId}/audio-download`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chapter_ids: picked.map((chapter) => chapter.id) }),
        signal: controller.signal,
      });
      const contentType = response.headers.get("content-type") || "";
      if (!response.ok || !contentType.toLowerCase().includes("audio/mpeg")) {
        const body = await response.text();
        let message = `The server did not return an MP3 file (HTTP ${response.status}).`;
        try {
          const payload = JSON.parse(body);
          if (payload.message) message = payload.message;
        } catch {
          if (contentType.toLowerCase().includes("text/html")) {
            message = "The backend was not restarted after the update. Restart it and try again.";
          }
        }
        throw new Error(message);
      }

      const blob = await response.blob();
      if (controller.signal.aborted) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      const numbers = picked.map((chapter) => chapter.number).sort((left, right) => left - right);
      const first = numbers[0];
      const last = numbers[numbers.length - 1];
      link.download = `Chapter ${first === last ? first : `${first}-${last}`}.mp3`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      if (error.name !== "AbortError") {
        toast.error("Could not download the audio", error.message || "Please try again.", 6000);
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setDownloading(false);
    }
  };

  return (
    <aside className="queue-panel" aria-label="Chapters">
      <div className="queue-head">
        <div>
          <div className="queue-title">Chapters</div>
          <div className="queue-sub">
            {plural(chapters.length, "chapter")}
            {ready.length ? ` · ${ready.length} with audio` : ""}
          </div>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close the chapters panel">
          <X size={16} strokeWidth={1.8} />
        </button>
      </div>

      <div className="queue-list">
        {chapters.map((chapter) => {
          const isPlaying = chapter.id === playingId;
          const selectable = Boolean(chapter.audioUrl);
          return (
            <div key={chapter.id} className={`qrow${isPlaying ? " is-current" : ""}`}>
              <input
                type="checkbox"
                className="qcheck"
                checked={selected.has(chapter.id)}
                disabled={!selectable}
                aria-label={`Select chapter ${chapter.number} for download`}
                onChange={(event) => toggle(chapter.id, event.target.checked)}
              />
              <button
                type="button"
                className="qrow-main"
                onClick={() => player.play(storyId, chapter)}
                title={selectable ? "Play this chapter" : "This chapter has no audio yet"}
              >
                <span className="qrow-n">{String(chapter.number).padStart(2, "0")}</span>
                <span className="qrow-body">
                  <span className="qrow-title">{chapter.title || `Chapter ${chapter.number}`}</span>
                  <span className="qrow-meta">
                    {isPlaying ? "Playing now" : selectable ? "Ready" : "No audio yet"}
                  </span>
                </span>
              </button>
            </div>
          );
        })}

        {!chapters.length && <p className="qrow-empty">This story has no chapters yet.</p>}
      </div>

      <div className="queue-foot">
        <button
          type="button"
          className="btn btn-outline"
          disabled={!picked.length}
          onClick={() => (picked.length === ready.length ? setSelected(new Set()) : setSelected(new Set(ready.map((c) => c.id))))}
        >
          {picked.length === ready.length && ready.length ? "Clear" : "Select all"}
        </button>
        <button
          type="button"
          className="btn btn-dark"
          onClick={download}
          disabled={!picked.length || downloading}
        >
          <Download size={13} strokeWidth={2} aria-hidden="true" />
          {downloading ? "Merging…" : `Download (${picked.length})`}
        </button>
      </div>
    </aside>
  );
}
