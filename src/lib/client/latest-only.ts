/**
 * Saves one value at a time, in order: what is chosen while a save is under way
 * goes out after it, only the newest. Two requests side by side could arrive in
 * the wrong order and bring an older choice back.
 */
export function latestOnly<T>(send: (value: T) => Promise<unknown>) {
  let busy = false;
  let waiting: { value: T } | null = null;
  let changes = 0;
  const run = async (value: T) => {
    busy = true;
    try {
      await send(value);
    } catch {
      // The next answer of the server shows what it kept.
    }
    busy = false;
    changes++;
    if (waiting) {
      const next = waiting.value;
      waiting = null;
      void run(next);
    }
  };
  return {
    save(value: T) {
      changes++;
      if (busy) waiting = { value };
      else void run(value);
    },
    /** A read asked for at `mark()` may be shown only if `settled(mark)`: nothing was saved in between or is still going out. */
    mark: () => (busy ? -1 : changes),
    settled: (mark: number) => !busy && mark === changes,
  };
}
