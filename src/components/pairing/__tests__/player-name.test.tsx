import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/components/player-reports/reports", () => ({ ReportMarks: () => null }));
const { PlayerCardButton, PlayerCardScope, PlayerName } = await import("../player-card");

describe("PlayerName", () => {
  it("links to the player's own page on the public pages, in the stage it was played in", () => {
    const html = renderToStaticMarkup(
      <PlayerCardScope tournamentId="t1" publicSlug="open">
        <PlayerName id="p1" name="Auer, Anna" />
        <PlayerName id="p2" name="Beck, Ben" of="t2" />
        <PlayerCardButton id="p1" name="Auer, Anna" />
      </PlayerCardScope>,
    );
    expect(html).toContain('href="/public/tournaments/open/players/p1"');
    expect(html).toContain('href="/public/tournaments/t2/players/p2"');
    expect(html).not.toContain("<button");
  });

  it("opens the card on the dashboard and is plain text elsewhere", () => {
    expect(renderToStaticMarkup(<PlayerCardScope tournamentId="t1"><PlayerName id="p1" name="Auer, Anna" /></PlayerCardScope>)).toContain('<button type="button" class="player-name"');
    expect(renderToStaticMarkup(<PlayerName id="p1" name="Auer, Anna" />)).toBe("Auer, Anna");
  });
});
