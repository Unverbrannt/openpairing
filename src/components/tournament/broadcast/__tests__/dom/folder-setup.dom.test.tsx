// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("sonner", async () => (await import("@/test/dom/mocks")).sonnerModule());
vi.mock("next/navigation", async () => (await import("@/test/dom/mocks")).navigationModule());
vi.mock("next-intl", async () => (await import("@/test/dom/mocks")).intlModule());
import { renderDom, screen, waitFor } from "@/test/dom";
import { fakeApi, json, type FakeApi } from "@/test/fake-api";
import { FolderSetup } from "../../folder-setup";

const PGN = '[Round "1"]\n[Board "1"]\n[White "Müller, Jörg"]\n[Black "Blau, Bert"]\n\n1. e4 e5 *\n';
const preview = { roundNumber: 1, board: 1, white: "Müller, Jörg", black: "Blau, Bert", moveCount: 2, resultTag: null, pairing: { board: 1, gameNo: null, white: "Müller, Jörg", black: "Blau, Bert" }, reason: null, error: null };

let api: FakeApi;
beforeEach(() => {
  api = fakeApi();
});
const setup = (onCreated = vi.fn(async () => {})) => ({ onCreated, ...renderDom(<FolderSetup tournamentId="t1" roundId={null} offset={0} pollSeconds={5} onCreated={onCreated} />) });

describe("FolderSetup", () => {
  it("previews the chosen folder and starts only after the confirmation", async () => {
    const files = [{ kind: "file", name: "games.pgn", getFile: async () => new File([PGN], "games.pgn") }, { kind: "file", name: "notes.txt", getFile: () => Promise.reject(new Error("must not be read")) }, { kind: "directory", name: "old" }];
    const pick = vi.fn(async () => ({ kind: "directory", name: "DGT", values: async function* () { yield* files; } }));
    vi.stubGlobal("showDirectoryPicker", pick);
    api.on("POST", "/api/tournaments/t1/broadcast/preview", json(200, { games: [preview] }));
    api.on("POST", "/api/tournaments/t1/broadcast/sources", json(201, { id: "s1" }));
    const { user, onCreated } = setup();

    await user.click(screen.getByRole("button", { name: /chooseFolder/ }));
    await screen.findByTestId("broadcast-folder-preview");
    expect(pick).toHaveBeenCalledWith({ mode: "read", id: "openpairing-broadcast" });
    expect(api.requests.map((r) => r.url)).toEqual(["/api/tournaments/t1/broadcast/preview"]);

    await user.click(screen.getByRole("button", { name: /broadcastFolder\.start/ }));
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(api.requests.at(-1)?.body).toMatchObject({ kind: "LOCAL_FOLDER", pollSeconds: 5, roundId: null, boardMapping: null });
  });

  it("offers files by hand where the browser cannot open a folder", async () => {
    vi.stubGlobal("showDirectoryPicker", undefined);
    api.on("POST", "/api/tournaments/t1/broadcast/preview", json(200, { games: [{ ...preview, pairing: null, reason: "colors-reversed" }] }));
    const { user } = setup();
    expect(screen.getByText("broadcastFolder.unsupported")).toBeTruthy();
    await user.upload(screen.getByLabelText("broadcastFolder.chooseFiles"), [new File([PGN], "games.pgn")]);
    await screen.findByText("broadcastFolder.reasonColoursReversed");
  });
});
