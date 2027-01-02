"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2, Search } from "lucide-react";
import { toast } from "sonner";
import { PaginationControls } from "@/components/ui/pagination-controls";
import { apiFetch } from "@/lib/client/api-fetch";
import type { PlayerDetails } from "@/lib/player-details/fields";
import type { DwzSearchPlayer } from "@/lib/rating-lists/dwz-search";

interface DsbProfileSearchProps {
  /** The fields the DSB entry fills in. */
  onSelect: (data: Partial<PlayerDetails>) => void;
}

const DSB_PAGE_SIZE = 50;

export function DsbProfileSearch({ onSelect }: DsbProfileSearchProps) {
  const t = useTranslations("publicRegistration");
  const tc = useTranslations("common");

  const [query, setQuery] = useState("");
  const [clubQuery, setClubQuery] = useState("");
  const [results, setResults] = useState<DwzSearchPlayer[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [expanded, setExpanded] = useState(false);

  async function runSearch(targetPage: number) {
    const trimmedName = query.trim();
    const trimmedClub = clubQuery.trim();
    if (trimmedName.length < 2 && trimmedClub.length < 2) return;

    setLoading(true);
    setSearched(true);
    setUnavailable(false);

    try {
      const params = new URLSearchParams();
      if (trimmedName.length >= 2) params.set("q", trimmedName);
      if (trimmedClub.length >= 2) params.set("club", trimmedClub);
      params.set("limit", String(DSB_PAGE_SIZE));
      params.set("offset", String((targetPage - 1) * DSB_PAGE_SIZE));

      const res = await apiFetch<{ available?: boolean; players?: DwzSearchPlayer[]; total?: number }>(
        `/api/public/dwz/search?${params.toString()}`,
        { errorBody: "skip" },
      );
      if (!res.ok) {
        setResults([]);
        setTotal(0);
        return;
      }
      const data = res.data;
      if (!data.available) {
        setUnavailable(true);
        setResults([]);
        setTotal(0);
        return;
      }
      setResults(data.players ?? []);
      setTotal(data.total ?? 0);
      setPage(targetPage);
    } catch {
      setResults([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }

  function handleSearch() {
    void runSearch(1);
  }

  function handleSelect(player: DwzSearchPlayer) {
    // Name format is "Lastname,Firstname" — format as "Lastname, Firstname"
    const commaIdx = player.name.indexOf(",");
    const displayName = commaIdx >= 0
      ? `${player.name.slice(0, commaIdx).trim()}, ${player.name.slice(commaIdx + 1).trim()}`
      : player.name;

    onSelect({
      name: displayName,
      ratingNational: Math.max(player.dwz || 0, 0),
      ratingInternational: 0,
      fideId: player.fideId || undefined,
      nationalId: player.nationalId || undefined,
      birthDate: player.birthDate ? `${player.birthDate}-01-01` : undefined,
      federation: player.federation || undefined,
      sex: player.sex || undefined,
      club: player.club || undefined,
      // Carry the DWZ index through approval so the resulting Player gets the
      // correct rating-preview development-coefficient cap ("+276" fix).
      dwzIndex: player.dwzIndex ?? undefined,
    });
    setExpanded(false);
    toast.success(t("profileLoaded", { name: displayName }));
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Enter") {
      e.preventDefault();
      handleSearch();
    }
  }

  if (unavailable) return null;

  return (
    <div
      style={{
        border: "1px dashed var(--bg-rule2)",
        background: "var(--bg-bg2)",
        padding: 14,
      }}
    >
      <button
        type="button"
        style={{
          display: "flex",
          width: "100%",
          alignItems: "center",
          gap: 8,
          textAlign: "left",
          fontSize: "0.8125rem",
          fontWeight: 500,
          background: "transparent",
          border: 0,
          padding: 0,
          cursor: "pointer",
          color: "var(--bg-ink)",
          font: "inherit",
        }}
        onClick={() => setExpanded(!expanded)}
        aria-expanded={expanded}
      >
        <Search
          className="h-4 w-4"
          aria-hidden="true"
          style={{ color: "var(--bg-muted)" }}
        />
        {t("findDsb")}
        <span
          style={{
            marginLeft: "auto",
            fontSize: "0.6875rem",
            color: "var(--bg-muted)",
          }}
        >
          {expanded ? t("hide") : t("autoFillDsb")}
        </span>
      </button>

      {expanded && (
        <div
          style={{
            marginTop: 12,
            display: "flex",
            flexDirection: "column",
            gap: 12,
          }}
        >
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 8,
            }}
            className="dsb-search-row"
          >
            <input
              className="bg-input"
              placeholder={t("dsbSearchPlaceholder")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={handleKeyDown}
            />
            <input
              className="bg-input"
              placeholder={t("dsbClubPlaceholder")}
              value={clubQuery}
              onChange={(e) => setClubQuery(e.target.value)}
              onKeyDown={handleKeyDown}
            />
            <button
              type="button"
              className="bg-btn ghost"
              onClick={handleSearch}
              disabled={
                loading ||
                (query.trim().length < 2 && clubQuery.trim().length < 2)
              }
            >
              {loading ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Search className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>

          {loading && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                padding: "16px 0",
              }}
            >
              <Loader2
                className="h-4 w-4 animate-spin"
                aria-hidden="true"
                style={{ color: "var(--bg-muted)" }}
              />
            </div>
          )}

          {!loading && searched && results.length === 0 && (
            <p style={{ fontSize: "0.8125rem", color: "var(--bg-muted)" }}>
              {t("noPlayersFound")}
            </p>
          )}

          {!loading && results.length > 0 && (
            <>
              <div
                style={{
                  maxHeight: 500,
                  overflow: "auto",
                  border: "1px solid var(--bg-rule)",
                }}
              >
                <table className="bg-table">
                  <thead>
                    <tr>
                      <th>{tc("name")}</th>
                      <th>DWZ</th>
                      <th>{tc("club")}</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {results.map((player) => (
                      <tr key={player.id}>
                        <td>{player.name}</td>
                        <td className="num">{player.dwz || "-"}</td>
                        <td>{player.club || "-"}</td>
                        <td className="right">
                          <button
                            type="button"
                            className="bg-btn ghost sm"
                            onClick={() => handleSelect(player)}
                          >
                            {t("use")}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <PaginationControls
                page={page}
                pageSize={DSB_PAGE_SIZE}
                total={total}
                onPageChange={(p) => void runSearch(p)}
              />
            </>
          )}
        </div>
      )}
    </div>
  );
}
