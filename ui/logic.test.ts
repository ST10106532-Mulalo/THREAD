import { expect, it } from "vitest";
import { matches, focus, empty, missing, type Entry } from "./logic";
function entry(id: string, needs: string[] = []): Entry {
  return {
    id,
    task: { ...empty, title: "Review API contract", needs },
    done: false,
    history: [],
    sources: [],
  };
}
it("recognises changed responsibility, deadline and completion", () => {
  const a = entry("1");
  a.done = true;
  const [m] = matches([a], {
    ...empty,
    title: "Review the API contract",
    owner: "Mulalo",
    due: "2027-01-01",
  });
  expect(m.reason).toBe("Already completed · Owner differs · Deadline differs");
});
it("ignores unrelated titles", () =>
  expect(
    matches([entry("1")], { ...empty, title: "Submit essay" }),
  ).toHaveLength(0));
it("prefers prerequisites, excludes blocked and limits three", () => {
  const x = focus(
    [entry("b", ["a"]), entry("c"), entry("a"), entry("d"), entry("e")],
    "2026-01-01",
  );
  expect(x.map((y) => y.e.id)).toEqual(["a", "c", "d"]);
  expect(x[0].reason).toContain("Unblocks");
});
it("prioritises late items and excludes completed ones", () => {
  const a = entry("a");
  a.task.due = "2026-01-01";
  const b = entry("b");
  b.done = true;
  expect(focus([entry("c"), b, a], "2026-01-02").map((x) => x.e.id)).toEqual([
    "a",
    "c",
  ]);
});
it("flags unknowns", () => expect(missing(empty)).toBe(true));
