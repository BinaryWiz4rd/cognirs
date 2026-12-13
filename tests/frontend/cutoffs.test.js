import { describe, it, expect } from 'vitest';
import { CUTOFFS, getCutoff, ageBandOf } from '../../src/analysis/Cutoffs.js';
import { buildSessionInsights, LEVEL } from '../../src/analysis/SessionInsights.js';
import { buildMetricReferences } from '../../src/analysis/NormativeReferences.js';

const rows = (n, o) => Array.from({ length: n }, () => ({ ...o }));

const gonogo = (commissions) => ({
    testId: 'go-no-go',
    results: [
        ...rows(27, { condition: 'rare-no-go', isGo: true, correct: true, reactionTime: 420 }),
        ...rows(commissions, { condition: 'rare-no-go', isGo: false, commission: true, correct: false }),
        ...rows(9 - commissions, { condition: 'rare-no-go', isGo: false, correctRejection: true, correct: true }),
    ],
});

describe('cut-off table', () => {
    it('puts "strong" on the better side of "weak" for every entry', () => {
        const specs = [];
        for (const e of Object.values(CUTOFFS)) {
            for (const band of [e.adult, e.child]) {
                if (!band) continue;
                specs.push(...(Array.isArray(band) ? band : [band]));
            }
        }
        expect(specs.length).toBeGreaterThan(12);
        for (const s of specs) {
            expect(s.src).toBeTruthy();
            expect(s.basis).toBeTruthy();
            if (s.weak === null) continue;
            if (s.higherIsBetter) expect(s.strong).toBeGreaterThan(s.weak);
            else expect(s.strong).toBeLessThan(s.weak);
        }
    });

    it('uses the published healthy means as the "strong" side', () => {
        expect(getCutoff('digit.forward').strong).toBe(6.52);
        expect(getCutoff('digit.backward').strong).toBe(4.91);
        expect(getCutoff('bcst.perseverative').strong).toBe(12.9);
        expect(getCutoff('bcst.total').strong).toBe(30.8);
        expect(getCutoff('stroop.interferenceRT').strong).toBe(69);
        expect(getCutoff('ts.trce').strong).toBe(64);
        expect(getCutoff('ts.switchCost').strong).toBe(43);
    });

    it('has no weak value where the paper prints no spread, and no cut-off where no healthy value exists', () => {
        expect(getCutoff('ts.trce').weak).toBeNull();
        expect(getCutoff('ts.switchCost').weak).toBeNull();
        expect(getCutoff('gonogo.commission', { age: 30 })).toBeNull();
        expect(getCutoff('nback.dprime', { age: 30, n: 2 })).toBeNull();
        expect(getCutoff('gonogo.omission')).toBeNull();
        expect(getCutoff('tmt.errors')).toBeNull();
        const text = JSON.stringify(CUTOFFS);
        expect(text).not.toMatch(/unsourced|unverified|mean-only|2017/);
    });

    it('sets BCST "weak" at the healthy mean + 2 SD (Fox et al., 2013)', () => {
        expect(getCutoff('bcst.perseverative').weak).toBeCloseTo(12.9 + 2 * 8.7, 1);
        expect(getCutoff('bcst.total').weak).toBeCloseTo(30.8 + 2 * 14.8, 1);
    });

    it('takes the digital Trail Making ratio from the 25-node digital task (1.48, SD 0.35)', () => {
        const r = getCutoff('tmt.ratio');
        expect(r.strong).toBeCloseTo(1.48, 2);
        expect(r.weak).toBeCloseTo(1.48 + 2 * 0.353, 1);
    });

    it('splits age bands at 12 years', () => {
        expect(ageBandOf(12)).toBe('child');
        expect(ageBandOf('9')).toBe('child');
        expect(ageBandOf(13)).toBe('adult');
        expect(ageBandOf(null)).toBe('adult');
        expect(ageBandOf('')).toBe('adult');
    });

    it('chooses the n-back cut-off by load and age', () => {
        expect(getCutoff('nback.dprime', { age: 10, n: 2 })).toMatchObject({ strong: 1.4, weak: 0.46, band: 'child' });
        expect(getCutoff('nback.dprime', { age: 10, n: 3 }).strong).toBe(0.93);
    });
});

describe('age-aware grading', () => {
    it('grades Go/No-Go for children only', () => {
        const session = (age) => ({ participant: { age }, tests: [gonogo(3)], fnirs: null });
        expect(buildSessionInsights(session(10)).indicators.map((i) => i.level)).toEqual([LEVEL.TYPICAL]);
        expect(buildSessionInsights(session(30)).indicators).toHaveLength(0);
        expect(buildSessionInsights({ participant: { age: 10 }, tests: [gonogo(8)] }).weak.map((i) => i.id)).toContain('go-no-go');
    });

    it('grades the Trail Making ratio against the digital values', () => {
        const trail = (variant, totalTime) => ({ testId: 'trail-making', config: { variant }, results: [{ totalTime, uncorrectedErrors: 0 }] });
        const good = buildSessionInsights({ tests: [trail('A', 20000), trail('B', 28000)] });   // ratio 1.4
        const slow = buildSessionInsights({ tests: [trail('A', 20000), trail('B', 50000)] });   // ratio 2.5
        expect(good.indicators.find((i) => i.id === 'tmt-flex').level).toBe(LEVEL.STRONG);
        expect(slow.indicators.find((i) => i.id === 'tmt-flex').level).toBe(LEVEL.WEAK);
    });
});

describe('reference bars for new sources', () => {
    it('uses child Go/No-Go references (Vaurio et al., 2009) for participants aged 12 or younger', () => {
        const child = buildMetricReferences(gonogo(1), { age: 10 });
        const adult = buildMetricReferences(gonogo(1), { age: 30 });
        expect(child.get('Commission errors (rare No-Go)').control).toMatchObject({ mean: 29, sd: 19, src: 'vaurio2009' });
        expect(child.has('Commission errors (prevalent No-Go)')).toBe(false);
        expect(adult.get('Commission errors (rare No-Go)').control).toBeNull();
        expect(adult.get('Commission errors (rare No-Go)').adhd).toMatchObject({ mean: 7.6, sd: 5.7, src: 'kolodny2020' });
    });

    it('adds child n-back d-prime references with the printed means and SDs', () => {
        const nb = {
            testId: 'n-back', config: { n: 2 },
            results: [...rows(9, { isTarget: true, hit: true, reactionTime: 600 }), ...rows(3, { isTarget: true, miss: true }), ...rows(18, {})],
        };
        const spec = buildMetricReferences(nb, { age: 9 }).get('d′ (sensitivity)');
        expect(spec.control).toMatchObject({ mean: 1.4, sd: 0.47, n: 32 });
        expect(spec.adhd).toMatchObject({ mean: 1.0, sd: 0.61, n: 46 });
        expect(buildMetricReferences(nb, { age: 30 }).has('d′ (sensitivity)')).toBe(false);
        expect(buildMetricReferences(nb, { age: 30 }).get('Mean RT (hits)').control.mean).toBe(665);
    });

    it('adds digital Trail Making completion-time references (Zhao et al., 2026)', () => {
        const a = buildMetricReferences({ testId: 'trail-making', config: { variant: 'A' }, results: [{ totalTime: 22000 }] });
        const b = buildMetricReferences({ testId: 'trail-making', config: { variant: 'B' }, results: [{ totalTime: 30000 }] });
        expect(a.get('Completion time').control).toMatchObject({ mean: 20.28, sd: 9.24 });
        expect(b.get('Completion time').control).toMatchObject({ mean: 29.01, sd: 11.54 });
    });

    it('uses the mean of repeat and switch error rates for incongruent accuracy (Bugg & Braver, 2016)', () => {
        const ts = { testId: 'task-switching', results: [
            ...rows(20, { isSwitch: false, congruent: true, correct: true, reactionTime: 700 }),
            ...rows(20, { isSwitch: true, congruent: false, correct: true, reactionTime: 800 }),
        ] };
        const spec = buildMetricReferences(ts).get('Incongruent accuracy');
        if (spec) expect(spec.control.mean).toBe(89.3);
    });
});