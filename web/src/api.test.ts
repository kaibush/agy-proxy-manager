import { describe, it, expect } from "vitest";
import { filterNodes, safeDelay, type ProxyNode } from "./api";
const nodes = [
  {
    id: "a",
    name: "US A",
    subscription: "One",
    status: "verified",
    delay_ms: 100,
  },
  {
    id: "b",
    name: "Japan B",
    subscription: "Two",
    status: "location_restricted",
    delay_ms: 10,
  },
] as ProxyNode[];
describe("node filters", () => {
  it("does not recommend a low-latency restricted node", () => {
    expect(filterNodes(nodes, "", "", true).map((n) => n.id)).toEqual(["a"]);
  });
  it("combines search and subscription filters", () => {
    expect(filterNodes(nodes, "japan", "Two", false).map((n) => n.id)).toEqual([
      "b",
    ]);
    expect(filterNodes(nodes, "japan", "One", false)).toHaveLength(0);
  });
  it("orders unmeasured delays last", () => {
    expect(safeDelay(null)).toBe(Infinity);
    expect(safeDelay(0)).toBe(Infinity);
    expect(safeDelay(20)).toBe(20);
  });
});
