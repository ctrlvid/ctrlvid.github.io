/** Whether whoever uses this browser agreed to the privacy page and terms. */

const KEY = "agreed";
/** Raise this when they change in a way people should know about. */
const VERSION = "1";

const listeners = new Set<() => void>();
/** For browsers that don't let a page remember anything. */
let forNow = false;

export function hasAgreed(): boolean {
  try {
    return forNow || localStorage.getItem(KEY) === VERSION;
  } catch {
    return forNow;
  }
}

export function agree() {
  forNow = true;
  try {
    localStorage.setItem(KEY, VERSION);
  } catch {
    // They'll be asked again next time.
  }
  listeners.forEach((tell) => tell());
}

/** Forget that too, as if nobody had been here before. */
export function startAnew() {
  forNow = false;
  try {
    localStorage.clear();
  } catch {
    // Nothing was remembered.
  }
  listeners.forEach((tell) => tell());
}

export function onAgreed(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
