import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { NewStoryDialog } from "./ui/NewStoryDialog";

const ComposerContext = createContext(null);

/** One composer for the shell: any screen can open it, it closes back to where it was. */
export function NewStoryProvider({ children }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const value = useMemo(() => ({ openNewStory: () => setOpen(true) }), []);

  return (
    <ComposerContext.Provider value={value}>
      {children}
      {open && <NewStoryDialog onClose={close} />}
    </ComposerContext.Provider>
  );
}

export function useNewStory() {
  const context = useContext(ComposerContext);
  if (!context) throw new Error("useNewStory must be used inside <NewStoryProvider>.");
  return context;
}
