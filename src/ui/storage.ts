/** What the browser remembers between visits. */

/** localStorage throws when the browser blocks site data; the app must still work. */
export function load(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Returns false if the choice could not be kept. */
export function save(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

/** Forgets every value whose key starts with `prefix`, except those in `keep`. */
export function forget(prefix: string, keep: readonly string[]) {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(prefix) && !keep.includes(key)) localStorage.removeItem(key);
    }
  } catch {
    // Nothing is stored then, so there is nothing to forget.
  }
}
