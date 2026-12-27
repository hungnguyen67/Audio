import { useMemo, useRef, useState } from "react";
import { chaptersApi } from "../../../entities/chapter";
import { useRouter } from "../../../app/router";
import { useStories } from "../../../entities/story";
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
    try {
      const created = await createStory(name);
      try {
        await chaptersApi.createMany(created.id, episodes);
      } catch (error) {
        if (error?.status !== 404) throw error;
        for (const episode of episodes) {
          await chaptersApi.create({ storyId: created.id, ...episode });
        }
      }
      await refresh();
      toast.success(
        `“${name}” created`,
        `${episodes.length} ${episodes.length === 1 ? "chapter" : "chapters"} · ${characters.toLocaleString("en-US")} characters`,
      );
      onClose();
      navigate(`/story/${created.id}`);
    } catch (error) {
      toast.error("Could not create the story", error.message);
    } finally {
      setBusy(false);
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
    reading,
    create,
  };
}

