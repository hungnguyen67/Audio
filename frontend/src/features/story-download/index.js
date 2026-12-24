import { useCallback, useEffect, useRef, useState } from "react";
import { downloadChaptersAsMp3 } from "./api";

/** Button state machine for the merged download: idle → busy → idle. */
export function useChapterDownload(storyId) {
  const [busy, setBusy] = useState(false);
  const controller = useRef(null);

  useEffect(() => () => controller.current?.abort(), []);

  const download = useCallback(
    async (chapters, onError) => {
      controller.current?.abort();
      controller.current = new AbortController();
      setBusy(true);
      try {
        await downloadChaptersAsMp3(storyId, chapters, controller.current.signal);
      } catch (error) {
        if (!controller.current.signal.aborted) onError?.(error);
      } finally {
        setBusy(false);
      }
    },
    [storyId],
  );

  return { busy, download };
}
