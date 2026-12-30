"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createCounters = createCounters;
const api_1 = require("@opentelemetry/api");
const resources_1 = require("@opentelemetry/resources");
const sdk_metrics_1 = require("@opentelemetry/sdk-metrics");
class DeltaReader extends sdk_metrics_1.MetricReader {
    constructor() {
        super({ aggregationTemporalitySelector: () => sdk_metrics_1.AggregationTemporality.DELTA });
    }
    async onForceFlush() { }
    async onShutdown() { }
}
// Serial collection, one unit per reserved metric. All dimensions stay
// outside OTel. Never serialize SDK descriptors, resources or data points.
function createCounters() {
    const reader = new DeltaReader();
    const provider = new sdk_metrics_1.MeterProvider({ resource: (0, resources_1.emptyResource)(), readers: [reader], sdkMetricsEnabled: false });
    const meter = provider.getMeter("gsc-mcp");
    const instruments = new Map();
    return {
        async collect(reserved) {
            for (const { metric } of reserved) {
                let counter = instruments.get(metric);
                if (!counter) {
                    counter = meter.createCounter(metric, { valueType: api_1.ValueType.INT });
                    instruments.set(metric, counter);
                }
                counter.add(1, {}, api_1.ROOT_CONTEXT);
            }
            const { resourceMetrics, errors } = await reader.collect();
            if (errors.length)
                return [];
            const units = new Set();
            for (const scope of resourceMetrics.scopeMetrics) {
                for (const metric of scope.metrics) {
                    if (metric.dataPointType === sdk_metrics_1.DataPointType.SUM && metric.isMonotonic &&
                        metric.aggregationTemporality === sdk_metrics_1.AggregationTemporality.DELTA &&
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
