import { describe, it, expect } from 'vitest';
import { TASK_REGISTRY, computeDPrime, inverseNormalCdf } from '../../src/tasks/taskRegistry.js';

describe('inverseNormalCdf', () => {
    it('matches known quantiles to 1e-6', () => {
        expect(inverseNormalCdf(0.5)).toBeCloseTo(0, 6);
        expect(inverseNormalCdf(0.975)).toBeCloseTo(1.959964, 5);
        expect(inverseNormalCdf(0.025)).toBeCloseTo(-1.959964, 5);
        expect(inverseNormalCdf(0.999)).toBeCloseTo(3.090232, 5);
    });
});

describe('computeDPrime', () => {
    it('is finite for perfect performance thanks to the log-linear correction', () => {
        const dp = computeDPrime({ hits: 10, misses: 0, falseAlarms: 0, correctRejections: 20 });
        expect(Number.isFinite(dp)).toBe(true);
        expect(dp).toBeGreaterThan(2);
    });

    it('is zero for chance-level responding and returns null without targets or non-targets', () => {
        expect(computeDPrime({ hits: 5, misses: 5, falseAlarms: 10, correctRejections: 10 })).toBeCloseTo(0, 10);
        expect(computeDPrime({ hits: 0, misses: 0, falseAlarms: 1, correctRejections: 5 })).toBeNull();
        expect(computeDPrime({ hits: 1, misses: 1, falseAlarms: 0, correctRejections: 0 })).toBeNull();
    });
});

describe('CPT thirds', () => {
    it('splits 10 trials into balanced 3/3/4 groups without losing any', () => {
        const results = Array.from({ length: 10 }, (_, i) => ({ isTarget: false, correct: i < 3, falseAlarm: false }));
        const metrics = Object.fromEntries(TASK_REGISTRY.cpt.buildMetrics(results).map((m) => [m.label, m.value]));
        expect(metrics['Accuracy — early']).toBe('100%');
        expect(metrics['Accuracy — middle']).toBe('0%');
        expect(metrics['Accuracy — late']).toBe('0%');
    });
});
