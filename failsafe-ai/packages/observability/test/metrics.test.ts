import { describe, it, expect, beforeEach } from "vitest";
import { metrics } from "../src/metrics.js";

describe("MetricsRegistry", () => {
  beforeEach(() => metrics.reset());

  it("increments counters per label combination independently", () => {
    const c = metrics.counter("test_counter", "test");
    c.inc({ tier: "primary" });
    c.inc({ tier: "primary" });
    c.inc({ tier: "secondary" });

    const rendered = c.render();
    expect(rendered).toContain('test_counter{tier="primary"} 2');
    expect(rendered).toContain('test_counter{tier="secondary"} 1');
  });

  it("records histogram observations into the correct cumulative buckets", () => {
    const h = metrics.histogram("test_latency", "test", [100, 500, Infinity]);
    h.observe({}, 50);
    h.observe({}, 300);
    h.observe({}, 9000);

    const rendered = h.render();
    // cumulative (le) semantics: the 100ms bucket only catches the 50ms sample
    expect(rendered).toContain('test_latency_bucket{le="100"} 1');
    // the 500ms bucket catches the 50ms AND the 300ms sample
    expect(rendered).toContain('test_latency_bucket{le="500"} 2');
    // +Inf catches all three
    expect(rendered).toContain('test_latency_bucket{le="+Inf"} 3');
    expect(rendered).toContain("test_latency_count{} 3");
  });

  it("tracks gauge values by label, overwriting rather than accumulating", () => {
    const g = metrics.gauge("test_state", "test");
    g.set({ dep: "stripe" }, 0);
    g.set({ dep: "stripe" }, 1);
    expect(g.render()).toContain('test_state{dep="stripe"} 1');
    expect(g.render()).not.toContain('test_state{dep="stripe"} 0');
  });

  it("render() combines all registered metric types", () => {
    metrics.counter("a_total", "help a").inc({});
    metrics.gauge("b_state", "help b").set({}, 1);
    const out = metrics.render();
    expect(out).toContain("a_total");
    expect(out).toContain("b_state");
  });
});
