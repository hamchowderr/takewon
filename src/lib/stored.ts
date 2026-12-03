/**
 * Small things this browser keeps between visits (the calendar's view, a guest's name on a
 * shared review), under keys that start with the product's name.
 */
const PREFIX = "takewon:";

/** The full browser-storage key for one setting. */
export function storedKey(name: string) {
  return PREFIX + name;
}

/** The saved value, or null. */
export function readStored(name: string): string | null {
  return window.localStorage.getItem(storedKey(name));
}

export function writeStored(name: string, value: string) {
  window.localStorage.setItem(storedKey(name), value);
}
