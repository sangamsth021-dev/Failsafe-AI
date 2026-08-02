/**
 * A deliberately small metrics registry — no external dependency needed to
 * get counters/histograms/gauges out of the process in a format Prometheus
 * (or a hand-rolled dashboard) can scrape. Good enough for a single-process
 * demo; swap for prom-client or an OTel exporter if this ever needs to run
 * across multiple instances.
 */

type Labels = Record<string, string | number>;

function labelKey(labels: Labels = {}): string {
  const keys = Object.keys(labels).sort();
  if (keys.length === 0) return "";
  return keys.map((k) => `${k}="${String(labels[k])}"`).join(",");
}

const DEFAULT_BUCKETS_MS = [50, 100, 250, 500, 1000, 2000, 5000, 10000, Infinity];

class Counter {
  private values = new Map<string, number>();
  constructor(public readonly name: string, public readonly help: string) {}

  inc(labels: Labels = {}, value = 1): void {
    const key = labelKey(labels);
    this.values.set(key, (this.values.get(key) ?? 0) + value);
  }

  render(): string {
    const lines = [`# HELP ${this.name} ${this.help}`, `# TYPE ${this.name} counter`];
    for (const [key, value] of this.values) {
      lines.push(`${this.name}${key ? `{${key}}` : ""} ${value}`);
    }
    return lines.join("\n");
  }
}

class Gauge {
  private values = new Map<string, number>();
  constructor(public readonly name: string, public readonly help: string) {}

  set(labels: Labels = {}, value: number): void {
    this.values.set(labelKey(labels), value);
  }

  render(): string {
    const lines = [`# HELP ${this.name} ${this.help}`, `# TYPE ${this.name} gauge`];
    for (const [key, value] of this.values) {
      lines.push(`${this.name}${key ? `{${key}}` : ""} ${value}`);
    }
    return lines.join("\n");
  }
}

class Histogram {
  private buckets: number[];
  private bucketCounts = new Map<string, number[]>();
  private sums = new Map<string, number>();
  private counts = new Map<string, number>();

  constructor(public readonly name: string, public readonly help: string, buckets = DEFAULT_BUCKETS_MS) {
    this.buckets = buckets;
  }

  observe(labels: Labels = {}, value: number): void {
    const key = labelKey(labels);
    if (!this.bucketCounts.has(key)) {
      this.bucketCounts.set(key, new Array(this.buckets.length).fill(0));
    }
    const counts = this.bucketCounts.get(key)!;
    for (let i = 0; i < this.buckets.length; i++) {
      if (value <= this.buckets[i]!) counts[i]! += 1;
    }
    this.sums.set(key, (this.sums.get(key) ?? 0) + value);
    this.counts.set(key, (this.counts.get(key) ?? 0) + 1);
  }

  render(): string {
    const lines = [`# HELP ${this.name} ${this.help}`, `# TYPE ${this.name} histogram`];
    for (const [key, counts] of this.bucketCounts) {
      const labelPrefix = key ? `${key},` : "";
      this.buckets.forEach((b, i) => {
        const bucketLabel = b === Infinity ? "+Inf" : String(b);
        lines.push(`${this.name}_bucket{${labelPrefix}le="${bucketLabel}"} ${counts[i]}`);
      });
      lines.push(`${this.name}_sum{${key}} ${this.sums.get(key) ?? 0}`);
      lines.push(`${this.name}_count{${key}} ${this.counts.get(key) ?? 0}`);
    }
    return lines.join("\n");
  }
}

class MetricsRegistry {
  private counters = new Map<string, Counter>();
  private gauges = new Map<string, Gauge>();
  private histograms = new Map<string, Histogram>();

  counter(name: string, help = ""): Counter {
    if (!this.counters.has(name)) this.counters.set(name, new Counter(name, help));
    return this.counters.get(name)!;
  }

  gauge(name: string, help = ""): Gauge {
    if (!this.gauges.has(name)) this.gauges.set(name, new Gauge(name, help));
    return this.gauges.get(name)!;
  }

  histogram(name: string, help = ""): Histogram {
    if (!this.histograms.has(name)) this.histograms.set(name, new Histogram(name, help));
    return this.histograms.get(name)!;
  }

  render(): string {
    const parts = [
      ...[...this.counters.values()].map((c) => c.render()),
      ...[...this.gauges.values()].map((g) => g.render()),
      ...[...this.histograms.values()].map((h) => h.render()),
    ];
    return parts.join("\n\n") + "\n";
  }

  /** Test/dev helper — wipe all recorded values. */
  reset(): void {
    this.counters.clear();
    this.gauges.clear();
    this.histograms.clear();
  }
}

export const metrics = new MetricsRegistry();

// Pre-registered metrics used across the codebase, named up front so every
// call site agrees on the exact metric/label names.
export const modelCallsTotal = metrics.counter(
  "failsafe_model_calls_total",
  "Model calls by tier and outcome"
);
export const modelCallLatencyMs = metrics.histogram(
  "failsafe_model_call_latency_ms",
  "Latency of model calls in milliseconds"
);
export const retriesTotal = metrics.counter(
  "failsafe_retries_total",
  "Retry attempts by dependency"
);
export const circuitBreakerState = metrics.gauge(
  "failsafe_circuit_breaker_state",
  "0=closed 1=open 2=half_open, by dependency"
);
export const escalationsTotal = metrics.counter(
  "failsafe_escalations_total",
  "Escalations to a human by reason"
);
export const refundsTotal = metrics.counter(
  "failsafe_refunds_total",
  "Refund attempts by outcome"
);
