/**
 * Unit tests for slateResolutionJob.ts
 *
 * Covers computeDenseRanks — the pure ranking helper used by the global
 * ranking pass of runResolutionJob. Tests verify dense ranking semantics:
 * ties share a rank and no rank numbers are skipped.
 */

import { describe, it, expect } from "vitest";
import { computeDenseRanks } from "./slateResolutionJob";

describe("computeDenseRanks", () => {
  it("assigns rank 1 to a single entry", () => {
    expect(computeDenseRanks([75])).toEqual([1]);
  });

  it("assigns distinct sequential ranks when all scores differ", () => {
    expect(computeDenseRanks([100, 90, 80, 70])).toEqual([1, 2, 3, 4]);
  });

  it("assigns the same rank to tied scores and skips no ranks (dense)", () => {
    // [100, 100, 90, 80, 80] → ranks [1, 1, 2, 3, 3]
    const scores = [100, 100, 90, 80, 80];
    expect(computeDenseRanks(scores)).toEqual([1, 1, 2, 3, 3]);
  });

  it("handles all identical scores — everyone tied at rank 1", () => {
    expect(computeDenseRanks([50, 50, 50])).toEqual([1, 1, 1]);
  });

  it("preserves input order when returning ranks", () => {
    // Input is already sorted descending; ranks must align positionally
    const scores = [120, 110, 110, 95, 80];
    const ranks = computeDenseRanks(scores);
    expect(ranks).toEqual([1, 2, 2, 3, 4]);
  });

  it("handles a three-way tie at the top", () => {
    const scores = [100, 100, 100, 85];
    expect(computeDenseRanks(scores)).toEqual([1, 1, 1, 2]);
  });

  it("handles ties only at the bottom", () => {
    const scores = [100, 90, 80, 80];
    expect(computeDenseRanks(scores)).toEqual([1, 2, 3, 3]);
  });

  it("returns empty array for empty input", () => {
    expect(computeDenseRanks([])).toEqual([]);
  });

  it("handles two entries tied for first place", () => {
    expect(computeDenseRanks([88, 88])).toEqual([1, 1]);
  });

  it("works with non-integer (decimal) fantasy scores", () => {
    const scores = [134.5, 120.25, 120.25, 98.0];
    expect(computeDenseRanks(scores)).toEqual([1, 2, 2, 3]);
  });
});
