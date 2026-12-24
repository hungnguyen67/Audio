import { useEditorContext } from "../model/EditorContext";
import { ModalFooter } from "../../../shared/ui";

function getSaveLabel({ saving, pending, creating }) {
  const count = pending.chapters.length;
  if (saving) return "Saving...";
  if (pending.fromTxt || pending.fromEpub || pending.fromUrl) return `Save ${count} episodes`;
  if (pending.mergedFrom) return count === 1 ? "Save 1 merged episode" : `Save ${count} merged episodes`;
  return count ? `Save ${count} chapters` : creating ? "Save story" : "Save";
}

export function EditorFooter({ onSubmit }) {
  const { state, story, actions, busy } = useEditorContext();
  const { editing, saving, pending, importStatus, status } = state;

  return (
    <ModalFooter
      secondaryLabel={editing ? "Cancel" : "Close"}
      onSecondary={editing ? () => actions.cancelEdit(story) : actions.close}
      secondaryDisabled={busy}
      primaryLabel={getSaveLabel({ saving, pending, creating: !state.storyId && !editing })}
      onPrimary={onSubmit}
      primaryDisabled={busy}
      status={importStatus}
      liveStatus={status}
    />
  );
}
