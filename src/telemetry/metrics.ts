import { ROOT_CONTEXT, ValueType, type Counter } from "@opentelemetry/api";
import { emptyResource } from "@opentelemetry/resources";
import { AggregationTemporality, DataPointType, MeterProvider, MetricReader } from "@opentelemetry/sdk-metrics";
import type { CountsV1 } from "./contract.js";

type Counts = CountsV1["counts"];

class DeltaReader extends MetricReader {
  constructor() {
    super({ aggregationTemporalitySelector: () => AggregationTemporality.DELTA });
  }
  protected async onForceFlush() {}
  protected async onShutdown() {}
}

// Serial collection, one unit per reserved metric. All dimensions stay
// outside OTel. Never serialize SDK descriptors, resources or data points.
export function createCounters() {
  const reader = new DeltaReader();
  const provider = new MeterProvider({ resource: emptyResource(), readers: [reader], sdkMetricsEnabled: false });
  const meter = provider.getMeter("gsc-mcp");
  const instruments = new Map<string, Counter>();
  return {
    async collect(reserved: Counts): Promise<Counts> {
      for (const { metric } of reserved) {
        let counter = instruments.get(metric);
        if (!counter) {
          counter = meter.createCounter(metric, { valueType: ValueType.INT });
          instruments.set(metric, counter);
        }
        counter.add(1, {}, ROOT_CONTEXT);
      }
      const { resourceMetrics, errors } = await reader.collect();
      if (errors.length) return [];
      const units = new Set<string>();
      for (const scope of resourceMetrics.scopeMetrics) {
        for (const metric of scope.metrics) {
          if (metric.dataPointType === DataPointType.SUM && metric.isMonotonic &&
              metric.aggregationTemporality === AggregationTemporality.DELTA &&
              metric.dataPoints.length === 1 && metric.dataPoints[0].value === 1) {
            units.add(metric.descriptor.name);
          }
        }
      }
      return reserved.filter(item => units.has(item.metric));
    },
    shutdown: () => provider.shutdown(),
  };
}
