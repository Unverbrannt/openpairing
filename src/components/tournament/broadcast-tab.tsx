"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Loader2, Pause, Play, RefreshCw, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { SectionHelp } from "@/components/ui/section-help";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  broadcastSourceFormDefaults,
  broadcastSourceFormSchema,
  BROADCAST_FOLDER_SECONDS_DEFAULT,
  BROADCAST_POLL_SECONDS_MAX,
  BROADCAST_UPLOAD_MAX_BYTES,
  type BroadcastSourceFormValues,
} from "@/lib/validations/broadcast";
import { apiFetch } from "@/lib/client/api-fetch";
import { looksLikeLiveChess } from "@/lib/broadcast/livechess/address";
import { POLL_SECONDS_MIN } from "@/lib/broadcast/backoff";
import { linkOfRow } from "@/lib/broadcast/linked";
import type { GameRow, MatchTarget, SourceRow } from "./broadcast/broadcast-rows";
import { deleteRecord } from "./broadcast/folder-access";
import { isReadHere } from "./broadcast/folder-runner";
import { FolderRow } from "./broadcast/folder-row";
import { FolderSetup } from "./broadcast/folder-setup";
import { boardsOf, BroadcastSettingsPanel } from "./broadcast/settings-panel";
import { GamesPanel, MatchDialog } from "./broadcast/games-panel";

export type { MatchTarget };

interface RoundOption {
  id: string;
  roundNumber: number;
}

interface BroadcastTabProps {
  tournamentId: string;
  rounds: RoundOption[];
  matchTargets: Record<string, MatchTarget[]>;
}

const REFRESH_MS = 4_000;
const WHOLE_TOURNAMENT = "__all__";

/** test-connection answer; `null` when the server sent a JSON null. */
type TestConnectionBody = { ok?: boolean; error?: string } | null;
/** upload answer (success counts or an error); `null` when the server sent a JSON null. */
type UploadBody = { parsedGames?: number; unmatched?: number; error?: string } | null;

/** Sources + games; a null field means that request failed (keep the old value). */
interface BroadcastSnapshot {
  sources: SourceRow[] | null;
  games: GameRow[] | null;
}

async function fetchBroadcastSnapshot(base: string): Promise<BroadcastSnapshot> {
  const [sourcesRes, gamesRes] = await Promise.all([
    apiFetch<SourceRow[]>(`${base}/sources`, { errorBody: "skip" }),
    apiFetch<GameRow[]>(`${base}/games`, { errorBody: "skip" }),
  ]);
  const sources = sourcesRes.ok ? sourcesRes.data : null;
  const games = gamesRes.ok ? gamesRes.data : null;
  return { sources, games };
}

export function BroadcastTab({ tournamentId, rounds, matchTargets }: BroadcastTabProps) {
  const t = useTranslations("broadcast");
  const th = useTranslations("arbiterHelp");
  const base = `/api/tournaments/${tournamentId}/broadcast`;

  const [sources, setSources] = useState<SourceRow[] | null>(null);
  const [games, setGames] = useState<GameRow[] | null>(null);
  // Starts true: the initial load below is in flight from the first render.
  const [refreshing, setRefreshing] = useState(true);
  const [matchingGame, setMatchingGame] = useState<GameRow | null>(null);

  const applyBroadcast = useCallback((next: BroadcastSnapshot) => {
    if (next.sources) setSources(next.sources);
    if (next.games) setGames(next.games);
  }, []);

  // Manual refresh button + child mutations.
  const refetch = useCallback(async () => {
    setRefreshing(true);
    try {
      applyBroadcast(await fetchBroadcastSnapshot(base));
    } finally {
      setRefreshing(false);
    }
  }, [base, applyBroadcast]);

  // Initial load (and reload when the tournament changes). The refreshing
  // flag is reset while rendering rather than synchronously in the effect.
  const [prevBase, setPrevBase] = useState(base);
  if (base !== prevBase) {
    setPrevBase(base);
    setRefreshing(true);
  }

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const read = async () => {
      try {
        const next = await fetchBroadcastSnapshot(base);
        if (!cancelled) applyBroadcast(next);
      } catch {
        // The next read shows it.
      } finally {
        if (!cancelled) {
          setRefreshing(false);
          // The states of the boards follow by themselves.
          timer = setTimeout(() => void (document.hidden ? (timer = setTimeout(read, REFRESH_MS)) : read()), REFRESH_MS);
        }
      }
    };
    void read();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [base, applyBroadcast]);

  return (
    <div className="space-y-8" data-testid="broadcast-tab">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="bg-h2">{t("title")}</h2>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void refetch()}
            disabled={refreshing}
            title={th("broadcast.refresh")}
          >
            {refreshing ? (
              <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw aria-hidden className="h-4 w-4" />
            )}
            {t("refresh")}
          </Button>
        </div>
        <SectionHelp text={th("broadcast.section")} />
      </div>

      <SourcesPanel tournamentId={tournamentId} base={base} rounds={rounds} sources={sources} games={games ?? []} onChanged={refetch} t={t} />
      <UploadPanel base={base} onChanged={refetch} t={t} />
      <BroadcastSettingsPanel tournamentId={tournamentId} boards={boardsOf(matchTargets, rounds)} onChanged={refetch} />
      <GamesPanel
        tournamentId={tournamentId}
        games={games}
        onMatch={(game) => setMatchingGame(game)}
        onChanged={refetch}
      />

      <MatchDialog
        base={base}
        game={matchingGame}
        targets={matchingGame ? matchTargets[matchingGame.roundId] ?? [] : []}
        linkedTargetIds={
          new Set((games ?? []).map(linkOfRow).filter((x): x is string => x !== null))
        }
        onClose={() => setMatchingGame(null)}
        onChanged={refetch}
      />
    </div>
  );
}

type T = ReturnType<typeof useTranslations<"broadcast">>;

// --- Sources -----------------------------------------------------------------

function SourcesPanel({
  tournamentId,
  base,
  rounds,
  sources,
  games,
  onChanged,
  t,
}: {
  tournamentId: string;
  base: string;
  rounds: RoundOption[];
  sources: SourceRow[] | null;
  games: GameRow[];
  onChanged: () => Promise<void>;
  t: T;
}) {
  const [submitting, setSubmitting] = useState(false);
  const {
    register,
    handleSubmit,
    reset,
    setValue,
    watch,
    formState: { errors },
  } = useForm<BroadcastSourceFormValues>({
    resolver: zodResolver(broadcastSourceFormSchema),
    defaultValues: broadcastSourceFormDefaults,
  });

  const [testing, setTesting] = useState(false);
  const roundId = watch("roundId");
  const suggestResults = watch("suggestResults");
  const kind = watch("kind");
  const url = watch("url");
  const isLiveChess = kind === "LIVECHESS";
  const isFolder = kind === "LOCAL_FOLDER";
  /** Read by this browser: looked at first, then started. */
  const readHere = isReadHere({ kind, url });

  const onSubmit = handleSubmit(async (values) => {
    setSubmitting(true);
    try {
      // Lenient error body (was `.catch(() => null)`): only `error` is read.
      const res = await apiFetch(`${base}/sources`, {
        method: "POST",
        body: {
          kind: values.kind,
          url: values.url,
          pollSeconds: values.pollSeconds,
          roundId: values.roundId || null,
          boardMapping: values.offset !== 0 ? { offset: values.offset } : null,
          suggestResults: values.suggestResults,
        },
        parse: "none",
        errorBody: "lenient",
      });
      if (!res.ok) {
        toast.error(res.error ?? t("sourceCreateFailed"));
        return;
      }
      toast.success(t("sourceCreated"));
      reset(broadcastSourceFormDefaults);
      await onChanged();
    } finally {
      setSubmitting(false);
    }
  });

  const testConnection = async () => {
    setTesting(true);
    try {
      // Body read on both paths before the ok check (was `.catch(() => null)`):
      // lenient on both arms; only optional `ok` / `error` fields are read.
      const res = await apiFetch<TestConnectionBody, TestConnectionBody>(`${base}/test-connection`, {
        method: "POST",
        body: { url },
        parse: "lenient",
        errorBody: "lenient",
      });
      const body = res.ok ? res.data : res.body;
      if (res.ok && body?.ok) {
        toast.success(t("testConnectionOk"));
      } else {
        toast.error(body?.error ? `${t("testConnectionFailed")}: ${body.error}` : t("testConnectionFailed"));
      }
    } finally {
      setTesting(false);
    }
  };

  const patchSource = async (sourceId: string, data: Record<string, unknown>, okMessage: string) => {
    const res = await apiFetch(`${base}/sources/${sourceId}`, {
      method: "PATCH",
      body: data,
      parse: "none",
      errorBody: "lenient",
    });
    if (!res.ok) {
      toast.error(res.error ?? t("sourceUpdateFailed"));
      return;
    }
    toast.success(okMessage);
    await onChanged();
  };

  const chooseKind = (next: BroadcastSourceFormValues["kind"]) => {
    setValue("kind", next);
    setValue("pollSeconds", next !== "PGN_URL" ? BROADCAST_FOLDER_SECONDS_DEFAULT : broadcastSourceFormDefaults.pollSeconds);
  };

  const deleteSource = async (sourceId: string) => {
    const res = await apiFetch(`${base}/sources/${sourceId}`, {
      method: "DELETE",
      parse: "none",
      errorBody: "lenient",
    });
    if (!res.ok) {
      toast.error(res.error ?? t("sourceDeleteFailed"));
      return;
    }
    await deleteRecord(sourceId);
    toast.success(t("sourceDeleted"));
    await onChanged();
  };

  return (
    <section aria-labelledby="broadcast-sources-heading" className="space-y-4">
      <h3 id="broadcast-sources-heading" className="text-base font-semibold">
        {t("sourcesHeading")}
      </h3>

      {sources === null ? (
        <p className="text-sm text-[color:var(--bg-muted)]">{t("loading")}</p>
      ) : sources.length === 0 ? (
        <div className="bg-empty">
          <h3>{t("noSources")}</h3>
          <p>{t("noSourcesHint")}</p>
        </div>
      ) : (
        <ul className="space-y-2" data-testid="broadcast-sources">
          {sources.map((source) => (
            <li
              key={source.id}
              data-testid="broadcast-source-row"
              className="flex flex-wrap items-center gap-2 rounded-md border p-3 text-sm"
            >
              <SourceStatusBadge status={source.status} t={t} />
              <span className="font-medium">{t(`kind_${source.kind}`)}</span>
              {source.url && (
                <span className="break-all text-[color:var(--bg-muted)]">{source.url}</span>
              )}
              <span className="text-[color:var(--bg-muted)]">
                {source.roundId
                  ? t("roundScope", {
                      round: rounds.find((r) => r.id === source.roundId)?.roundNumber ?? 0,
                    })
                  : t("wholeTournament")}
              </span>
              {source.kind !== "PGN_UPLOAD" && (
                <span className="text-[color:var(--bg-muted)]">
                  {t("pollEvery", { seconds: source.pollSeconds })}
                </span>
              )}
              {source.suggestResults && <Badge variant="secondary">{t("suggestResultsBadge")}</Badge>}
              {source.status === "ACTIVE" && source.interruptedAt && <Badge variant="destructive">{t("connectionLost")}</Badge>}
              {source.lastError && (
                <span role="status" className="basis-full text-destructive">
                  {t("lastError")}: {source.lastError}
                </span>
              )}
              <span className="ml-auto flex gap-1">
                {source.kind !== "PGN_UPLOAD" &&
                  (source.status === "ACTIVE" ? (
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={t("pause")}
                      onClick={() => void patchSource(source.id, { status: "PAUSED" }, t("sourcePaused"))}
                    >
                      <Pause aria-hidden className="h-4 w-4" />
                      {t("pause")}
                    </Button>
                  ) : (
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={t("resume")}
                      onClick={() => void patchSource(source.id, { status: "ACTIVE" }, t("sourceResumed"))}
                    >
                      <Play aria-hidden className="h-4 w-4" />
                      {t("resume")}
                    </Button>
                  ))}
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={t("deleteSource")}
                  onClick={() => void deleteSource(source.id)}
                >
                  <Trash2 aria-hidden className="h-4 w-4" />
                </Button>
              </span>
              {isReadHere(source) && <FolderRow tournamentId={tournamentId} source={source} games={games} onSent={onChanged} />}
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={onSubmit} className="space-y-3 rounded-md border p-4" noValidate>
        <h4 className="text-sm font-semibold">{kind === "PGN_URL" ? t("addSourceHeading") : `${t("addSource")}: ${t(`kind_${kind}`)}`}</h4>
        {kind === "PGN_URL" && <p className="text-xs text-[color:var(--bg-muted)]">{t("addSourceHint")}</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="broadcast-kind">{t("fieldKind")}</Label>
            <Select
              items={{ PGN_URL: t("kind_PGN_URL"), LIVECHESS: t("kind_LIVECHESS"), LOCAL_FOLDER: t("kind_LOCAL_FOLDER") }}
              value={kind}
              onValueChange={(v) => v && chooseKind(v as BroadcastSourceFormValues["kind"])}
            >
              <SelectTrigger id="broadcast-kind">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="PGN_URL">{t("kind_PGN_URL")}</SelectItem>
                <SelectItem value="LIVECHESS">{t("kind_LIVECHESS")}</SelectItem>
                <SelectItem value="LOCAL_FOLDER">{t("kind_LOCAL_FOLDER")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {!isFolder && <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="broadcast-url">{isLiveChess ? t("fieldHost") : t("fieldUrl")}</Label>
            <div className="flex gap-2">
              <Input
                id="broadcast-url"
                placeholder={isLiveChess ? "http://localhost:1982/liveviewer/index.html" : "https://…/games.pgn"}
                aria-invalid={!!errors.url}
                {...register("url", { onChange: (e) => void (kind === "PGN_URL" && looksLikeLiveChess(e.target.value) && chooseKind("LIVECHESS")) })}
              />
              {isLiveChess && !readHere && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={testing || !url}
                  onClick={() => void testConnection()}
                >
                  {testing && <Loader2 aria-hidden className="h-4 w-4 animate-spin" />}
                  {t("testConnection")}
                </Button>
              )}
            </div>
            {errors.url && (
              <p role="alert" className="text-xs text-destructive">
                {t("fieldUrlInvalid")}
              </p>
            )}
            <p className="text-xs text-[color:var(--bg-muted)]">
              {isLiveChess ? t("fieldHostHelp") : t("fieldUrlHelp")}
            </p>
          </div>}
          <div className="space-y-1">
            <Label htmlFor="broadcast-poll">{t("fieldPollSeconds")}</Label>
            <Input
              id="broadcast-poll"
              type="number"
              min={0}
              step={0.5}
              max={BROADCAST_POLL_SECONDS_MAX}
              aria-invalid={!!errors.pollSeconds}
              {...register("pollSeconds", { valueAsNumber: true })}
            />
            {errors.pollSeconds && (
              <p role="alert" className="text-xs text-destructive">
                {t("fieldPollSecondsInvalid", {
                  min: POLL_SECONDS_MIN,
                  max: BROADCAST_POLL_SECONDS_MAX,
                })}
              </p>
            )}
            <p className="text-xs text-[color:var(--bg-muted)]">{t("fieldPollSecondsHelp", { min: POLL_SECONDS_MIN })}</p>
          </div>
          <div className="space-y-1">
            <Label htmlFor="broadcast-round">{t("fieldRound")}</Label>
            <Select
              items={{ [WHOLE_TOURNAMENT]: t("wholeTournament"), ...Object.fromEntries(rounds.map((r) => [r.id, t("roundScope", { round: r.roundNumber })])) }}
              value={roundId === "" ? WHOLE_TOURNAMENT : roundId}
              onValueChange={(v) => setValue("roundId", !v || v === WHOLE_TOURNAMENT ? "" : v)}
            >
              <SelectTrigger id="broadcast-round">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={WHOLE_TOURNAMENT}>{t("wholeTournament")}</SelectItem>
                {rounds.map((round) => (
                  <SelectItem key={round.id} value={round.id}>
                    {t("roundScope", { round: round.roundNumber })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-[color:var(--bg-muted)]">{t("fieldRoundHelp")}</p>
          </div>
          <div className="space-y-1">
            <Label htmlFor="broadcast-offset">{t("fieldOffset")}</Label>
            <Input
              id="broadcast-offset"
              type="number"
              aria-invalid={!!errors.offset}
              {...register("offset", { valueAsNumber: true })}
            />
            <p className="text-xs text-[color:var(--bg-muted)]">{t("fieldOffsetHelp")}</p>
          </div>
          {!readHere && <div className="flex items-center gap-2">
            <Checkbox
              id="broadcast-suggest"
              checked={suggestResults}
              onCheckedChange={(v) => setValue("suggestResults", v === true)}
            />
            <Label htmlFor="broadcast-suggest" className="font-normal">
              {t("fieldSuggestResults")}
            </Label>
          </div>}
        </div>
        {readHere ? (
          <FolderSetup
            key={kind}
            liveUrl={isFolder ? null : url}
            tournamentId={tournamentId}
            roundId={roundId || null}
            offset={watch("offset")}
            pollSeconds={watch("pollSeconds")}
            onCreated={async () => {
              reset(broadcastSourceFormDefaults);
              await onChanged();
            }}
          />
        ) : (
          <>
            <p className="text-xs text-[color:var(--bg-muted)]">{t("fieldSuggestResultsHelp")}</p>
            <Button type="submit" disabled={submitting}>
              {submitting && <Loader2 aria-hidden className="h-4 w-4 animate-spin" />}
              {t("addSource")}
            </Button>
          </>
        )}
      </form>
    </section>
  );
}

function SourceStatusBadge({ status, t }: { status: SourceRow["status"]; t: T }) {
  const variant =
    status === "ACTIVE" ? ("default" as const) : status === "ERROR" ? ("destructive" as const) : ("secondary" as const);
  return <Badge variant={variant}>{t(`status_${status}`)}</Badge>;
}

// --- Upload ------------------------------------------------------------------

function UploadPanel({
  base,
  onChanged,
  t,
}: {
  base: string;
  onChanged: () => Promise<void>;
  t: T;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  const upload = async (file: File) => {
    if (file.size > BROADCAST_UPLOAD_MAX_BYTES) {
      toast.error(t("uploadTooLarge"));
      return;
    }
    setUploading(true);
    try {
      const form = new FormData();
      form.set("file", file);
      // Body read on both paths before the ok check (was `.catch(() => null)`).
      const res = await apiFetch<UploadBody, UploadBody>(`${base}/upload`, {
        method: "POST",
        rawBody: form,
        parse: "lenient",
        errorBody: "lenient",
      });
      const body = res.ok ? res.data : res.body;
      if (!res.ok) {
        toast.error(body?.error ?? t("uploadFailed"));
        return;
      }
      toast.success(
        t("uploadDone", {
          games: body?.parsedGames ?? 0,
          unmatched: body?.unmatched ?? 0,
        }),
      );
      await onChanged();
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  return (
    <section aria-labelledby="broadcast-upload-heading" className="space-y-2">
      <h3 id="broadcast-upload-heading" className="text-base font-semibold">
        {t("uploadHeading")}
      </h3>
      <p className="text-xs text-[color:var(--bg-muted)]">{t("uploadHint")}</p>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          ref={inputRef}
          type="file"
          accept=".pgn,application/x-chess-pgn,text/plain"
          aria-label={t("uploadHeading")}
          className="max-w-xs"
          disabled={uploading}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void upload(file);
          }}
        />
        {uploading ? (
          <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
        ) : (
          <Upload aria-hidden className="h-4 w-4 text-[color:var(--bg-muted)]" />
        )}
      </div>
    </section>
  );
}
