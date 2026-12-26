import { MenuItem, MenuSeparator, PopoverMenu } from "../../shared/ui";

const PLAY = ["M8 5l11 7-11 7z"];
const TRASH = ["M5 7h14", "M9 7V5h6v2", "M7 7l1 13h8l1-13"];

/** The card menu: two entries on the shared panel, which owns the placing and the way it closes. */
export function StoryMenu({ story, anchor, onClose, onPlay, onDelete }) {
  return (
    <PopoverMenu anchor={anchor} label={`Actions for ${story.title}`} onClose={onClose}>
      <MenuItem icon={PLAY} onSelect={() => onPlay(story)}>
        Play from start
      </MenuItem>
      <MenuSeparator />
      <MenuItem icon={TRASH} danger onSelect={() => onDelete(story)}>
        Delete story
      </MenuItem>
    </PopoverMenu>
  );
}
