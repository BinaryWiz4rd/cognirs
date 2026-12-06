// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { DataUtils } from '../../src/utils/DataUtils.js';

describe('DataUtils Statistical Helpers', () => {
    it('computes mean, median, and sample SD accurately', () => {
        expect(DataUtils.mean([100, 200, 300])).toBe(200);
        expect(DataUtils.median([300, 100, 200])).toBe(200);
        expect(DataUtils.median([100, 200, 300, 400])).toBe(250);
        expect(DataUtils.std([100, 200])).toBeCloseTo(70.710678, 4);
    });

    it('returns null instead of NaN when sample size is less than 2', () => {
        expect(DataUtils.std([])).toBeNull();
        expect(DataUtils.std([420])).toBeNull();
        expect(DataUtils.mean([])).toBeNull();
        expect(DataUtils.median([])).toBeNull();
    });

    it('formats valid milliseconds and falls back to em-dash for invalid values', () => {
        expect(DataUtils.formatMs(245.6)).toBe('246 ms');
        expect(DataUtils.formatMs(null)).toBe('—');
        expect(DataUtils.formatMs(NaN)).toBe('—');
    });
});
