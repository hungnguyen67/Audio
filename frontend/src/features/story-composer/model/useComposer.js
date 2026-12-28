import { useMemo, useRef, useState } from "react";
import { chaptersApi } from "../../../entities/chapter";
import { useRouter } from "../../../app/router";
import { storiesApi, useStories } from "../../../entities/story";
import {
  ESTIMATED_CHARACTERS_PER_MINUTE,
  splitTextIntoEpisodes,
} from "../../../shared/lib/textChapters";
import { toast } from "../../../shared/ui";

const TABS = [
  { id: "file", label: "Upload file" },
  { id: "paste", label: "Paste text" },
];

const count = (text) => text.trim().length;
const minutesOf = (characters) =>
  Math.max(1, Math.round(characters / ESTIMATED_CHARACTERS_PER_MINUTE));

/** The server takes 100 chapters and 10 MB of JSON per save; a big book is sent in slices of both. */
const BULK_MAX_CHAPTERS = 100;
const BULK_MAX_BYTES = 6 * 1024 * 1024;

const encoder = new TextEncoder();
const bytesOf = (episode) =>
  encoder.encode(episode.content).length + encoder.encode(episode.title).length + 64;

/**
 * Cuts the plan into save-sized slices. A 600-chapter book is ~60 MB of JSON, and one request that
 * large never reaches the handler: the connection dies while the client is still uploading, which the
 * browser reports as a bare "Failed to fetch". Slicing keeps every request small.
 */
function inBatches(episodes) {
  const batches = [];
  let batch = [];
  let bytes = 0;
  for (const episode of episodes) {
    const size = bytesOf(episode);
    if (batch.length && (batch.length >= BULK_MAX_CHAPTERS || bytes + size > BULK_MAX_BYTES)) {
      batches.push(batch);
      batch = [];
      bytes = 0;
    }
    batch.push(episode);
    bytes += size;
  }
  if (batch.length) batches.push(batch);
  return batches;
}

/** Everything the composer knows: the source, the plan it implies, and the create call. */
export function useComposer({ onClose }) {
  const { create: createStory, refresh } = useStories();
  const { navigate } = useRouter();
  const titleRef = useRef(null);
  const fileRef = useRef(null);

  const [tab, setTab] = useState("file");
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [imported, setImported] = useState(null); // { text, note }

  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [reading, setReading] = useState(false);

  const source = tab === "paste" ? text : imported?.text ?? "";
  const characters = count(source);

  const episodes = useMemo(() => {
    if (!characters) return [];
    try {
      return splitTextIntoEpisodes(source);
    } catch {
      return [];
    }
  }, [source, characters]);

  const minutes = useMemo(
    () => episodes.reduce((total, episode) => total + minutesOf(count(episode.content)), 0),
    [episodes],
  );

  /** One line per chapter, exactly as the right column prints it. */
  const rows = useMemo(
    () =>
      episodes.map((episode) => ({
        number: episode.chapterNumber,
        characters: count(episode.content),
        minutes: minutesOf(count(episode.content)),
      })),
    [episodes],
  );

  const adopt = (nextText, note) => {
    if (!nextText.trim()) {
      setImported(null);
      toast.error("Nothing to read", "The source had no usable text.");
      return;
    }
    setImported({ text: nextText, note });
  };

  const pickFile = async (file) => {
    if (!file) return;
    setReading(true);
    try {
      if (/\.epub$/i.test(file.name)) {
        const result = await chaptersApi.importEpub(file);
        const chapters = result.chapters ?? [];
        adopt(
          chapters.map((chapter) => chapter.content).filter(Boolean).join("\n\n"),
          `${file.name} · ${chapters.length} ${chapters.length === 1 ? "chapter" : "chapters"} read`,
        );
        if (!title.trim() && result.storyTitle) setTitle(result.storyTitle.trim());
      } else {
        const raw = await file.text();
        adopt(raw, `${file.name} · ${count(raw).toLocaleString("en-US")} characters read`);
        if (!title.trim() && /\.txt$/i.test(file.name)) {
          setTitle(file.name.replace(/\.txt$/i, "").replace(/[_-]+/g, " ").trim());
        }
      }
    } catch (error) {
      setImported(null);
      toast.error("Could not read that file", error.message);
    } finally {
      setReading(false);
    }
  };

  const create = async () => {
    const name = title.trim();
    if (!name) {
      titleRef.current?.focus();
      toast.error("Give the story a title first", "The title becomes the story's name in the library.");
      return;
    }
    if (!episodes.length || busy) {
      toast.error("Nothing to read yet", "Paste a text or pick a file first.");
      return;
    }

    setBusy(true);
    setProgress("Creating the story…");
    let created = null;
    try {
      created = await createStory(name);
      const batches = inBatches(episodes);
      let saved = 0;
      for (const batch of batches) {
        setProgress(`Saving ${Math.min(saved + 1, episodes.length)}–${saved + batch.length} of ${episodes.length} chapters…`);
        try {
          await chaptersApi.createMany(created.id, batch);
        } catch (error) {
          if (error?.status !== 404) throw error;
          // An older backend has no bulk route: fall back to one chapter per request.
          for (const episode of batch) {
            await chaptersApi.create({ storyId: created.id, ...episode });
          }
        }
        saved += batch.length;
      }
      await refresh();
      toast.success(
        `“${name}” created`,
        `${episodes.length} ${episodes.length === 1 ? "chapter" : "chapters"} · ${characters.toLocaleString("en-US")} characters`,
      );
      onClose();
      navigate(`/story/${created.id}`);
    } catch (error) {
      // Half a story is worse than none: a retry would have to be told which chapters are already in.
      if (created) await storiesApi.remove(created.id).catch(() => {});
      toast.error("Could not create the story", `${error.message} Nothing was saved.`);
    } finally {
      setBusy(false);
      setProgress("");
    }
  };

  return {
    tabs: TABS,
    tab,
    setTab,
    title,
    setTitle,
    titleRef,
    text,
    setText,
    imported,
    pickFile,
    fileRef,
    rows,
    characters,
    minutes,
    busy,
    progress,
    reading,
    create,
  };
}

