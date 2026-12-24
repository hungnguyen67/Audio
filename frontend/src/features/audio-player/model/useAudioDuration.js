import { useEffect, useState } from "react";

/* Chapter lengths are not part of the API, so each file is asked for its header once */
const lengths = new Map();

export function useAudioDuration(url) {
  const [seconds, setSeconds] = useState(() => lengths.get(url) ?? 0);

  useEffect(() => {
    if (!url) return undefined;
    if (lengths.has(url)) {
      setSeconds(lengths.get(url));
      return undefined;
    }

    const probe = new Audio();
    probe.preload = "metadata";
    const settle = () => {
      const value = probe.duration;
      if (Number.isFinite(value) && value > 0) {
        lengths.set(url, value);
        setSeconds(value);
      }
    };

    probe.addEventListener("loadedmetadata", settle, { once: true });
    probe.addEventListener("error", settle, { once: true });
    probe.src = url;

    return () => {
      probe.removeEventListener("loadedmetadata", settle);
      probe.removeEventListener("error", settle);
      probe.removeAttribute("src");
      probe.load();
    };
  }, [url]);

  return seconds;
}
