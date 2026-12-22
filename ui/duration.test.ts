import { it, expect } from "vitest";
import { duration } from "./duration";
it.each([
  [300, "5 minutes"],
  [60, "1 minute"],
  [61, "1 minute 1 second"],
  [20, "20 seconds"],
] as const)("formats the configured limit of %i seconds", (limit, label) =>
  expect(duration(limit)).toBe(label),
);
