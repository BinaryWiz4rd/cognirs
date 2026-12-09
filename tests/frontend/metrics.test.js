import { describe, it, expect } from 'vitest';
import { computeDPrime, inverseNormalCdf, summarizeCpt } from '../../src/tasks/taskRegistry.js';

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

describe('CPT block variability', () => {
    it('computes the sample SD of errors across blocks', () => {
        const block = (n, missed) => [
            { block: n, isTarget: true, correct: !missed, falseAlarm: false },
            { block: n, isTarget: false, correct: true, falseAlarm: false },
        ];
        const s = summarizeCpt([...block(1, false), ...block(2, true)]);
        expect(s.omissions).toBe(1);
        expect(s.omissionsSd).toBeCloseTo(Math.SQRT1_2, 10);
        expect(s.commissionsSd).toBe(0);
    });
});