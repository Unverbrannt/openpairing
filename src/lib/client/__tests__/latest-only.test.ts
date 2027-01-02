import { latestOnly } from "../latest-only";

const tick = () => new Promise((r) => setTimeout(r));

describe("latestOnly", () => {
  it("sends one at a time and the newest last", async () => {
    const sent: number[] = [];
    const done: (() => void)[] = [];
    const s = latestOnly<number>((n) => {
      sent.push(n);
      return new Promise<void>((r) => done.push(r));
    });
    s.save(1);
    s.save(2);
    s.save(3);
    expect(sent).toEqual([1]);
    done[0]();
    await tick();
    expect(sent).toEqual([1, 3]);
  });

  it("does not trust a read asked for before or during a save", async () => {
    let finish = () => {};
    const s = latestOnly<number>(() => new Promise<void>((r) => (finish = r)));
    const before = s.mark();
    expect(s.settled(before)).toBe(true);
    s.save(1);
    const during = s.mark();
    expect(s.settled(before)).toBe(false);
    finish();
    await tick();
    expect(s.settled(before)).toBe(false);
    expect(s.settled(during)).toBe(false);
    expect(s.settled(s.mark())).toBe(true);
  });

  it("goes on after a failed save", async () => {
    const sent: number[] = [];
    const s = latestOnly<number>(async (n) => {
      sent.push(n);
      if (n === 1) throw new Error("offline");
    });
    s.save(1);
    s.save(2);
    await tick();
    expect(sent).toEqual([1, 2]);
  });
});
