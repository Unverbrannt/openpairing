// The addresses of a DGT LiveChess 2 as an arbiter copies them from the
// browser or from LiveChess: the viewer (http://localhost:1982/liveviewer/index.html),
// a web service (http://localhost:1982/service/<id>/), host:port, ws://….
// Client-safe.

export interface LiveChessAddress {
  /** Without a slash at the end. */
  base: string;
  /** The folder of a web service, whose games are files; null: LiveChess is asked itself. */
  service: string | null;
  /** The tournament in LiveChess that was chosen, where it has several. */
  tournament: string | null;
  /** On the computer the address is opened on: only the arbiter's browser can read it. */
  local: boolean;
}

const DEFAULT_PORT = "1982";
const isLoopback = (host: string) => host === "localhost" || host.endsWith(".localhost") || host === "[::1]" || /^127\.\d+\.\d+\.\d+$/.test(host);

/** Null: no such address. */
export function parseLiveChessAddress(input: string): LiveChessAddress | null {
  const text = input.trim();
  if (!text || /\s/.test(text)) return null;
  let url: URL;
  try {
    url = new URL(/^[a-z]+:\/\//i.test(text) ? text.replace(/^ws/i, "http") : `http://${text}`);
  } catch {
    return null;
  }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
  const folder = url.pathname.replace(/\/[^/]*\.[a-z]+$/i, "").replace(/\/+$/, "");
  // LiveChess serves its viewer and its interface itself; every other folder is a web service, here or copied to a website.
  const service = folder !== "" && !/^\/(liveviewer|api)(\/|$)/i.test(folder);
  if (!service && !url.port && url.protocol === "http:") url.port = DEFAULT_PORT;
  return {
    base: url.origin,
    service: service ? `${url.origin}${folder}` : null,
    tournament: service ? null : url.hash.slice(1) || null,
    local: isLoopback(url.hostname),
  };
}

/** An address the arbiter pasted into the field for PGN addresses. */
export const looksLikeLiveChess = (input: string): boolean => /^https?:\/\/[^/]+\/(liveviewer(\/|$)|service\/[0-9a-f-]{36})/i.test(input.trim());

/** The address of one of the tournaments of a LiveChess. */
export const withTournament = (input: string, uuid: string): string => `${parseLiveChessAddress(input)!.base}/liveviewer/index.html#${uuid}`;
