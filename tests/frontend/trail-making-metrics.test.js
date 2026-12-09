import { describe, it, expect } from 'vitest';
import {
    iirtv, interItemRTs, resampleTrajectory, pathDeviation, segmentStates,
    segmentMeanSpeed, motorInhibition, switchingIndices,
} from '../../src/analysis/TrailMakingMetrics.js';
import { SeededRandom } from '../../src/utils/Random.js';
import { generatePoissonLayout, segSegDist, convexHullArea } from '../../src/utils/PoissonLayout.js';

const line = (pts, hz = 60) => {
    const t = [0], x = [pts[0][0]], y = [pts[0][1]];
    pts.slice(1).forEach(([px, py, d]) => { t.push(t[t.length - 1] + d); x.push(px); y.push(py); });
    return resampleTrajectory({ t, x, y }, hz);
};

describe('Trail Making metrics', () => {
    it('computes inter-item RTs, SD (n-1) and CV', () => {
        expect(interItemRTs([100, 400, 900])).toEqual([300, 500]);
        const v = iirtv([300, 500]);
        expect(v.meanMs).toBe(400);
        expect(v.sdMs).toBeCloseTo(Math.SQRT2 * 100, 6);
        expect(v.cv).toBeCloseTo(v.sdMs / 400, 10);
        expect(iirtv([300]).cv).toBeNull();
    });

    it('Poisson layout: seeded, non-crossing, hull >= 40%', () => {
        const a = generatePoissonLayout(new SeededRandom(5), { count: 25 });
        const b = generatePoissonLayout(new SeededRandom(5), { count: 25 });
        expect(a.cells).toEqual(b.cells);
        expect(a.coverage).toBeGreaterThanOrEqual(0.4);
        expect(convexHullArea(a.cells) / 900).toBeCloseTo(a.coverage, 10);
        for (let i = 0; i < 24; i++) {
            for (let j = i + 2; j < 24; j++) {
                expect(segSegDist(a.cells[i], a.cells[i + 1], a.cells[j], a.cells[j + 1])).toBeGreaterThan(0);
            }
        }
        expect(Math.max(...a.cells.map((c) => c.x))).toBeLessThan(30);
    });

    it('path deviation is ~0 on the ideal path and grows with a detour', () => {
        const nodes = [{ x: 0, y: 0 }, { x: 600, y: 0 }];
        const straight = line([[0, 0, 0], [600, 0, 1000]]);
        const detour   = line([[0, 0, 0], [300, 100, 500], [600, 0, 500]]);
        const s = pathDeviation(straight, nodes, [0, 1000]);
        const d = pathDeviation(detour, nodes, [0, 1000]);
        expect(s.cumulativeDistancePx).toBeCloseTo(0, 6);
        expect(s.integratedAreaPx2).toBeCloseTo(0, 6);
        expect(s.lengthRatio).toBeCloseTo(1, 2);
        expect(d.integratedAreaPx2).toBeCloseTo(30000, -3);
        expect(d.lengthRatio).toBeGreaterThan(1.02);
        expect(d.cumulativeDistancePx).toBeGreaterThan(s.cumulativeDistancePx);
    });

    it('segments travel / hesitation / search and requires a 5-sample run', () => {
        const nodes = [{ x: 600, y: 0 }];
        const rs = line([[0, 0, 0], [450, 0, 500], [480, 0, 500], [600, 0, 300], [600, 0, 600]]);
        const thr = 0.3;
        const out = segmentStates(rs, nodes, { thresholdPxPerMs: thr, nodeRadiusPx: 22, minRun: 5 });
        expect(out.travel.timeMs).toBeGreaterThan(400);
        expect(out.hesitation.timeMs).toBeGreaterThan(300);
        expect(out.hesitation.maxDurationMs).toBeGreaterThan(300);
        expect(out.search.timeMs).toBeGreaterThan(300);
        const total = out.travel.timeMs + out.hesitation.timeMs + out.search.timeMs;
        expect(total).toBeCloseTo(rs.t.length * rs.dt, 6);
        expect(segmentMeanSpeed(rs, 0, 500)).toBeCloseTo(0.9, 1);
    });

    it('inhibition: a dwell counts, a fast pass-by does not; displacement is clipped to 1', () => {
        // cursor pauses at (0,0) with the correct target at (60,0) and a false one at (0,70)
        const nodes = [{ x: 60, y: 0 }, { x: 0, y: 70 }];
        const dwell = line([[0, 0, 0], [0, 0, 120], [60, 0, 300]]);
        const out = motorInhibition(dwell, nodes, [420], { thresholdPxPerMs: 0.05, minRun: 5, captureRadiusPx: 90 });
        expect(out.nCorrect).toBe(1);
        expect(out.nFalse).toBe(1);
        expect(out.meanDisplacementCorrect).toBeCloseTo(0.216, 1);   // mean of (t-120)/300 over 50-300 ms
        expect(out.meanDisplacementCorrect).toBeLessThanOrEqual(1);
        expect(Math.abs(out.meanDisplacementFalse)).toBeLessThan(0.05);
        expect(out.inhibitionIndex).toBeGreaterThan(0.15);

        // same geometry, but the cursor sweeps through at speed: no dwell, no detection
        const fast = line([[-300, 0, 0], [300, 0, 600]]);
        const none = motorInhibition(fast, nodes, [700], { thresholdPxPerMs: 0.05, minRun: 5, captureRadiusPx: 90 });
        expect(none.nCorrect + none.nFalse).toBe(0);
        expect(none.inhibitionIndex).toBeNull();
        expect(motorInhibition(dwell, nodes, [420], {})).toBeNull();   // threshold is required
        // pausing on top of the target (inside minDistancePx) is not an approach
        const on = line([[60, 0, 0], [60, 0, 400]]);
        const onTop = motorInhibition(on, [{ x: 60, y: 0 }], [500], { thresholdPxPerMs: 0.05, minDistancePx: 22 });
        expect(onTop.nCorrect + onTop.nFalse).toBe(0);
    });

    it('switching indices: B-A, B/A and motor-corrected ratio', () => {
        const a = { totalTime: 30000, iirtv: { cv: 0.4, sdMs: 800 } };
        const b = { totalTime: 75000, iirtv: { cv: 0.6, sdMs: 2000 } };
        const s = switchingIndices(a, b, 2000);
        expect(s.difference).toBe(45000);
        expect(s.ratio).toBeCloseTo(2.5, 10);
        expect(s.ratioMotorCorrected).toBeCloseTo(73000 / 28000, 10);
        expect(s.differenceOverConnect2).toBeCloseTo(22.5, 10);
        expect(s.cvDifference).toBeCloseTo(0.2, 10);
        expect(switchingIndices({}, b)).toBeNull();
    });
});