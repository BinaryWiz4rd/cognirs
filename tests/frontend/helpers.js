/** Shared helpers for the frontend test files. */
export function metricMap(metrics) {
    return Object.fromEntries(metrics.map((m) => [m.label, m.value]));
}
