/**
 * Venue relay for DGT LiveChess 2 broadcast (Part B2).
 *
 * Run this on a machine on the venue LAN (e.g. the arbiter laptop) when
 * OpenPairing2 is cloud-hosted and cannot reach the LiveChess server directly.
 * It reads LiveChess locally every few seconds and POSTs the changed games to the tournament's broadcast ingest endpoint, authenticated by the
 * source's ingest token. The cloud endpoint feeds the same ingest pipeline as
 * the PGN poller.
 *
 * Usage:
 *   npx tsx scripts/broadcast-relay.ts \
 *     --livechess 192.168.1.50:1982 \
 *     --ingest https://your-openpairing2/api/tournaments/<id>/broadcast/ingest \
 *     --token <ingest-token-shown-when-the-LIVECHESS-source-was-created>
 *
 * Env equivalents: RELAY_LIVECHESS, RELAY_INGEST_URL, RELAY_INGEST_TOKEN.
 *
 * The relay uses the app's own LiveChess reader. Without it: open the Broadcast
 * tab on the computer LiveChess runs on and enter http://localhost:1982.
 */
import { parseLiveChessAddress } from "../src/lib/broadcast/livechess/address.js";
import { LiveChessReader, platformLiveChess } from "../src/lib/broadcast/livechess/reader.js";

const LOOK_MS = 5_000;

interface RelayConfig {
  livechess: string;
  ingestUrl: string;
  token: string;
}

function parseConfig(argv: string[]): RelayConfig {
  const args: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) args[a.slice(2)] = argv[++i] ?? "";
  }
  const livechess = args.livechess ?? process.env.RELAY_LIVECHESS ?? "";
  const ingestUrl = args.ingest ?? process.env.RELAY_INGEST_URL ?? "";
  const token = args.token ?? process.env.RELAY_INGEST_TOKEN ?? "";
  if (!livechess || !ingestUrl || !token) {
    console.error(
      "Missing config. Provide --livechess, --ingest and --token " +
        "(or RELAY_LIVECHESS / RELAY_INGEST_URL / RELAY_INGEST_TOKEN).",
    );
    process.exit(1);
  }
  return { livechess, ingestUrl, token };
}

/** False: not taken, sent again at the next look. */
async function postPgn(config: RelayConfig, pgn: string): Promise<boolean> {
  try {
    const res = await fetch(config.ingestUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.token}`,
      },
      body: JSON.stringify({ pgn }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      console.error(`[relay] ingest POST failed: HTTP ${res.status} ${body.slice(0, 200)}`);
      return false;
    }
    const summary = await res.json().catch(() => null);
    console.log(`[relay] ingested:`, summary ?? "(ok)");
    return true;
  } catch (err) {
    console.error("[relay] ingest POST error:", err instanceof Error ? err.message : err);
    return false;
  }
}

function main(): void {
  const config = parseConfig(process.argv.slice(2));
  const address = parseLiveChessAddress(config.livechess);
  if (!address) {
    console.error(`[relay] not a LiveChess address: ${config.livechess}`);
    process.exit(1);
  }
  console.log(`[relay] reading LiveChess at ${address.service ?? address.base}`);
  console.log(`[relay] forwarding to ${config.ingestUrl}`);

  const reader = new LiveChessReader(address, platformLiveChess);
  const sent = new Map<string, string>();
  const look = async () => {
    try {
      const changed = (await reader.read()).games.filter((g) => sent.get(g.name) !== g.pgn);
      if (changed.length > 0 && (await postPgn(config, changed.map((g) => g.pgn.trim()).join("\n\n")))) {
        for (const g of changed) sent.set(g.name, g.pgn);
      }
    } catch (err) {
      console.error("[relay] LiveChess:", err instanceof Error ? err.message : err);
    }
    setTimeout(() => void look(), LOOK_MS);
  };
  void look();

  const shutdown = () => {
    console.log("[relay] shutting down");
    reader.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main();
