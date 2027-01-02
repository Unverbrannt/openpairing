// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", async () => (await import("@/test/dom/mocks")).sonnerModule());
vi.mock("next/navigation", async () => (await import("@/test/dom/mocks")).navigationModule());
vi.mock("next-intl", async () => (await import("@/test/dom/mocks")).intlModule());

import { act } from "react";
import { renderDom, router, screen } from "@/test/dom";
import { fakeApi, json, type FakeApi } from "@/test/fake-api";
import { LiveRefresher } from "../../live-refresher";
import { LiveRows } from "../../live-rows";
import { RankChange, TableStatus } from "../../table-status";

const URL = "/api/public/tournaments/t1/live-version";
let api: FakeApi;
beforeEach(() => {
  vi.useFakeTimers();
  api = fakeApi();
});
afterEach(() => void vi.useRealTimers());
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe("LiveRefresher", () => {
  it("reads the page again only when something changed, and once per change", async () => {
    api.on("GET", URL, json(200, { version: "a" }));
    renderDom(<LiveRefresher url={URL} version="a" />);
    await pass(5_000);
    expect(api.sent("GET", URL).length).toBeGreaterThanOrEqual(2);
    expect(router.refresh).not.toHaveBeenCalled();
    api.on("GET", URL, json(200, { version: "b" }));
    await pass(6_000);
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it("after a lost connection the next answer brings the page up to date", async () => {
    api.on("GET", URL, json(503, {}));
    renderDom(<LiveRefresher url={URL} version="a" />);
    await pass(3_000);
    api.on("GET", URL, json(200, { version: "b" }));
    await act(async () => void window.dispatchEvent(new Event("online")));
    await pass(10);
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });
});

describe("LiveRows", () => {
  const table = (rows: [string, string][]) => (
    <LiveRows>
      <ul>
        {rows.map(([id, text]) => (
          <li key={id} data-live-row={id}>
            {text}
          </li>
        ))}
      </ul>
    </LiveRows>
  );
  const moves = (reduced: boolean) => {
    vi.spyOn(window, "matchMedia").mockReturnValue({ matches: reduced } as MediaQueryList);
    const animate = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "animate", { value: animate, configurable: true });
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      return { top: this.parentElement ? Array.from(this.parentElement.children).indexOf(this) * 40 : 0 } as DOMRect;
    });
    const { rerender } = renderDom(table([["a", "Anna 1"], ["b", "Ben 0"]]));
    expect(animate).not.toHaveBeenCalled();
    rerender(table([["b", "Ben 2"], ["a", "Anna 1"]]));
    return animate.mock.calls.map(([frames]) => Object.keys(frames[0])[0]);
  };

  it("rows glide to their new place, the changed one lights up", () => {
    expect(moves(false).sort()).toEqual(["backgroundColor", "transform", "transform"]);
  });
  it("with reduced motion nothing glides", () => {
    expect(moves(true)).toEqual(["backgroundColor"]);
  });
});

describe("the line above the table", () => {
  it("says how many games of the round are over, afterwards only the round", () => {
    const { rerender } = renderDom(<TableStatus at={{ round: 5, open: { round: 5, done: 12, total: 20 } }} />);
    expect(screen.getByTestId("table-status").textContent).toContain("standings.interim");
    rerender(<TableStatus at={{ round: 5, open: null }} />);
    expect(screen.getByTestId("table-status").textContent).toContain("standings.afterRound");
  });
  it("a change of place shows its direction; none shows nothing", () => {
    const changes = new Map([["a", 3], ["b", -1]]);
    renderDom(<>{["a", "b", "c"].map((id) => <RankChange key={id} changes={changes} id={id} />)}</>);
    expect(screen.getAllByTestId("rank-change").map((e) => e.firstChild!.textContent)).toEqual(["▲ 3", "▼ 1"]);
  });
});
