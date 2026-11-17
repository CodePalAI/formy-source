import type { Metrics, PlaneMetricName } from './ports.js';

export class EmfMetrics implements Metrics {
    private values = new Map<PlaneMetricName, number>();

    count(name: PlaneMetricName, value = 1): void {
        this.values.set(name, (this.values.get(name) ?? 0) + value);
    }

    gauge(name: PlaneMetricName, value: number): void {
        this.values.set(name, value);
    }

    flush(): void {
        if (this.values.size === 0) return;
        const metrics = Array.from(this.values.keys()).map((Name) => ({ Name, Unit: 'Count' }));
        const body: Record<string, unknown> = {
            _aws: {
                Timestamp: Date.now(),
                CloudWatchMetrics: [
                    { Namespace: 'Formy/EvidencePlane', Dimensions: [[]], Metrics: metrics },
                ],
            },
        };
        for (const [k, v] of this.values) body[k] = v;
        console.log(JSON.stringify(body));
        this.values.clear();
    }
}

export class NullMetrics implements Metrics {
    count(): void {}
    gauge(): void {}
    flush(): void {}
}
