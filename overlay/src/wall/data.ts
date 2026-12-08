/**
 * Polling for the wall display.
 *
 * A television shows this page for days without anyone near it. A failed request
 * therefore never surfaces as an error: the last answer stays on screen and the
 * next attempt follows after a short pause.
 */

const REQUEST_TIMEOUT_MS = 35_000;
const RETRY_MS = 15_000;

/**
 * Calls `onData` with every answer. It may return the pause until the next
 * request, for instance to ask again sooner while the server is still warming up.
 */
export function poll<T>(url: string, everyMs: number, onData: (data: T) => number | void): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const tick = async (): Promise<void> => {
    let delay = everyMs;
    const abort = new AbortController();
    const timeout = setTimeout(() => abort.abort(), REQUEST_TIMEOUT_MS);
    try {
      const resp = await fetch(url, { cache: 'no-store', signal: abort.signal, headers: { Accept: 'application/json' } });
      if (!resp.ok) throw new Error(`status ${resp.status}`);
      const data = await resp.json() as T;
      if (!stopped) delay = onData(data) ?? everyMs;
    } catch {
      delay = RETRY_MS;
    } finally {
      clearTimeout(timeout);
    }
    if (!stopped) timer = setTimeout(() => { void tick(); }, delay);
  };

  void tick();
  return () => {
    stopped = true;
    if (timer !== null) clearTimeout(timer);
  };
}
