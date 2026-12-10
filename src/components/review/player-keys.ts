/** One frame, for clips whose real frame rate the browser does not report. */
export const FRAME = 1 / 30;
/** How far J and L jump. */
export const JUMP = 5;

export type PlayerAction =
  { kind: "toggle" } | { kind: "step"; seconds: number } | { kind: "comment" } | { kind: "help" };

/** The keys the review player answers to, as the shortcut list shows them. */
export const PLAYER_KEYS: { keys: string[]; does: string }[] = [
  { keys: ["Space", "K"], does: "Play or pause" },
  { keys: ["J"], does: `Back ${JUMP} seconds` },
  { keys: ["L"], does: `Forward ${JUMP} seconds` },
  { keys: ["←", "→"], does: "One frame back or forward" },
  { keys: ["Shift", "←", "→"], does: "Ten frames back or forward" },
  { keys: ["C"], does: "Comment at this moment" },
  { keys: ["?"], does: "Show these shortcuts" },
];

/** What a key press asks of the player, or null when it is not one of its keys. */
export function playerAction(key: string, shift: boolean): PlayerAction | null {
  switch (key) {
    case " ":
    case "k":
    case "K":
      return { kind: "toggle" };
    case "j":
    case "J":
      return { kind: "step", seconds: -JUMP };
    case "l":
    case "L":
      return { kind: "step", seconds: JUMP };
    case "ArrowLeft":
      return { kind: "step", seconds: -(shift ? 10 : 1) * FRAME };
    case "ArrowRight":
      return { kind: "step", seconds: (shift ? 10 : 1) * FRAME };
    case "c":
    case "C":
      return shift ? null : { kind: "comment" };
    case "?":
      return { kind: "help" };
    default:
      return null;
  }
}

/**
 * Whether a key press belongs to whatever has focus instead: typing in a field, a
 * menu or dialog that is open, or a button that Space presses. The clip's own
 * position slider gives its keys to the player.
 */
export function keyBelongsElsewhere(target: EventTarget | null, key: string): boolean {
  if (
    typeof document !== "undefined" &&
    document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]')
  ) {
    return true;
  }
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  if (target instanceof HTMLInputElement) return target.type !== "range";
  if (key === " " && target.closest("button, a, [role='button']")) return true;
  return false;
}
